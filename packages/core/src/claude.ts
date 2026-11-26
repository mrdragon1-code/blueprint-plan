// Il secondo livello dell'assistente: ciò che le regole locali non sanno scrivere lo propone Claude.
// Qui c'è tutto ciò che non dipende da come si chiama Claude: lo schema della risposta, il prompt,
// e il controllo delle proposte, che passano dalle stesse simulazioni dell'assistente locale.

import { counts, repeatedIds, tryOps, type TryResult } from './advise.ts';
import type { EditOp, NewNode, NodePatch } from './edit.ts';
import { parse } from './parse.ts';
import { NODE_TYPES, PRIORITIES, type NodeType, type Priority } from './schema.ts';

export type ClaudeTask = 'structure' | 'plan';

export interface ClaudeRequest {
  task: ClaudeTask;
  /** Il blueprint.yaml attuale. */
  source: string;
  /** Ciò che l'assistente locale ha segnalato senza saperlo correggere, in parole. */
  focus: string[];
  /** Solo per `plan`: il testo del piano e i Must che non cita. */
  planText?: string;
  missing?: string[];
}

/** Oltre questa lunghezza (blueprint + piano) la richiesta non parte: sarebbe lenta e costosa. */
export const MAX_REQUEST_CHARS = 200_000;
const MAX_PROPOSALS = 8;

/** Lo schema che Claude deve rispettare (`--json-schema`): solo aggiunte e modifiche, mai eliminazioni. */
export const CLAUDE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['proposals', 'notes'],
  properties: {
    proposals: {
      type: 'array',
      maxItems: MAX_PROPOSALS,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'rationale', 'changes'],
        properties: {
          title: { type: 'string', description: 'Cosa fa la proposta, in poche parole, con un verbo.' },
          rationale: { type: 'string', description: 'Perché serve, in una o due frasi.' },
          changes: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['action', 'id'],
              properties: {
                action: { enum: ['update', 'add_child'] },
                id: {
                  type: 'string',
                  description: 'update: ID del nodo da modificare. add_child: ID del genitore, o stringa vuota per la radice.',
                },
                new_id: { type: 'string', description: 'Solo add_child: ID del nodo nuovo, con il prefisso del genitore.' },
                title: { type: 'string' },
                type: { enum: [...NODE_TYPES] },
                priority: { enum: [...PRIORITIES] },
                description: { type: 'string' },
                acceptance: { type: 'array', items: { type: 'string' } },
                depends_on: { type: 'array', items: { type: 'string' } },
              },
            },
          },
        },
      },
    },
    notes: {
      type: 'array',
      items: { type: 'string' },
      description: 'Suggerimenti che non sono modifiche al blueprint, per esempio sul piano.',
    },
  },
} as const;

/** Le regole fisse per Claude, aggiunte al suo prompt di sistema. */
export const CLAUDE_SYSTEM = `Lavori dentro Blueprint Plan, un editor di requisiti per la pianificazione del software.
Ricevi un blueprint.yaml: un albero di nodi con id, type (${NODE_TYPES.join(', ')}), title, priority MoSCoW (${PRIORITIES.join(', ')}; se manca, il nodo eredita quella del genitore), status, description, acceptance (criteri di accettazione), depends_on (ID da cui dipende), children.
Rispondi solo con l'oggetto JSON dello schema richiesto, senza altro testo.
Regole:
- Ogni proposta risolve un solo problema ed è indipendente dalle altre. Al massimo ${MAX_PROPOSALS} proposte, le più utili per prime.
- "update" modifica un nodo esistente: scrivi solo i campi che cambiano. Una lista (acceptance, depends_on) sostituisce quella che c'era.
- "add_child" aggiunge un nodo sotto un genitore esistente: dai title, type e un new_id che non esiste ancora, nella forma GENITORE.NOME (lettere maiuscole, cifre, . _ -).
- Usa solo ID che esistono nel blueprint, oppure i new_id delle proposte.
- I criteri di accettazione sono verificabili da chi prova il software: uno per voce, un comportamento osservabile, senza "dovrebbe".
- Non cambiare priorità o tipi senza spiegarlo in rationale. Non proporre eliminazioni.
- Scrivi in italiano, in modo concreto e breve.`;

/** Il testo della richiesta per il compito scelto. */
export function claudePrompt(request: ClaudeRequest): string {
  const focus =
    request.focus.length > 0
      ? `Problemi che le regole locali hanno trovato ma non sanno risolvere:\n${request.focus.map((f) => `- ${f}`).join('\n')}\n\n`
      : '';
  const blueprint = `<blueprint>\n${request.source}\n</blueprint>`;
  if (request.task === 'structure') {
    return `Compito: completa e migliora il blueprint dove le regole locali non bastano.
Prima i problemi elencati (criteri di accettazione mancanti, epic da scomporre in funzioni o requisiti), poi, se ne vedi, requisiti ambigui o mancanti rispetto alla visione del progetto.
In notes metti eventuali osservazioni che non si traducono in modifiche.

${focus}${blueprint}`;
  }
  const missing =
    request.missing && request.missing.length > 0
      ? `Must del blueprint che il piano non cita:\n${request.missing.map((m) => `- ${m}`).join('\n')}\n\n`
      : 'Il piano cita tutti i Must del blueprint.\n\n';
  return `Compito: il piano qui sotto deve realizzare il blueprint. Valutalo e aiuta a migliorarlo.
In notes scrivi i suggerimenti per il piano, uno per voce, citando gli ID dei requisiti: Must non coperti, passi vaghi, ordine che non rispetta depends_on, scelte architetturali senza motivazione, rischi.
Nelle proposte metti solo modifiche al blueprint che renderebbero il piano migliore (per esempio criteri di accettazione mancanti o requisiti ambigui).

${missing}${focus}${blueprint}

<piano>
${request.planText ?? ''}
</piano>`;
}

/** Una proposta di Claude controllata: si applica come una correzione dell'assistente locale. */
export interface ClaudeProposal {
  label: string;
  rationale: string;
  ops: EditOp[];
  source: string;
  errors: number;
  warnings: number;
}

export interface ClaudeRejected {
  label: string;
  reason: string;
}

export interface ClaudeAnswer {
  proposals: ClaudeProposal[];
  notes: string[];
  /** Proposte scartate, con il motivo: Claude può sbagliare un ID o una forma. */
  rejected: ClaudeRejected[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);
const texts = (v: unknown): string[] | undefined =>
  Array.isArray(v) && v.every((s) => typeof s === 'string') ? v.map((s: string) => s.trim()).filter((s) => s !== '') : undefined;

/** Una modifica dello schema di Claude come operazione del core, o il motivo per cui non lo è. */
function toOp(raw: unknown): EditOp | string {
  if (!isObject(raw)) return 'una modifica non ha la forma attesa';
  // Un campo `null` vale come assente: lo schema non lo prevede, ma una risposta può contenerlo.
  const change = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== null));
  const id = typeof change['id'] === 'string' ? change['id'].trim() : undefined;
  if (id === undefined) return 'una modifica non dice quale nodo tocca';
  const type = change['type'];
  const priority = change['priority'];
  if (type !== undefined && !NODE_TYPES.includes(type as NodeType)) return `tipo sconosciuto: ${String(type)}`;
  if (priority !== undefined && !PRIORITIES.includes(priority as Priority)) return `priorità sconosciuta: ${String(priority)}`;
  const fields: NodePatch = {};
  const title = text(change['title']);
  const description = text(change['description']);
  const acceptance = texts(change['acceptance']);
  const dependsOn = texts(change['depends_on']);
  if (change['acceptance'] !== undefined && acceptance === undefined) return 'i criteri di accettazione non sono una lista di testi';
  if (change['depends_on'] !== undefined && dependsOn === undefined) return 'le dipendenze non sono una lista di ID';
  if (title !== undefined) fields.title = title;
  if (type !== undefined) fields.type = type as NodeType;
  if (priority !== undefined) fields.priority = priority as Priority;
  if (description !== undefined) fields.description = description;
  if (acceptance !== undefined) fields.acceptance = acceptance.length > 0 ? acceptance : null;
  if (dependsOn !== undefined) fields.depends_on = dependsOn.length > 0 ? dependsOn : null;

  if (change['action'] === 'update') {
    if (id === '') return 'una modifica non dice quale nodo tocca';
    if (Object.keys(fields).length === 0) return `la modifica di ${id} non cambia nessun campo`;
    return { kind: 'update', id, patch: fields };
  }
  if (change['action'] === 'add_child') {
    if (fields.title === undefined) return 'un nodo nuovo non ha il titolo';
    const node: NewNode = { ...fields, type: fields.type ?? 'requirement', title: fields.title };
    const newId = text(change['new_id']);
    if (newId !== undefined) node.id = newId;
    return id === '' ? { kind: 'add', node } : { kind: 'add', parentId: id, node };
  }
  return `azione sconosciuta: ${String(change['action'])}`;
}

function reasonOf(result: Exclude<TryResult, { ok: true }>): string {
  switch (result.reason) {
    case 'repeated-id':
      return `tocca ${result.id}, un ID ripetuto nel blueprint`;
    case 'no-change':
      return 'è già nel blueprint (applicata, o uguale a com’era)';
    case 'more-errors':
      return 'aggiungerebbe errori al blueprint';
    case 'not-applicable': {
      const subject = result.error.subject ?? '';
      switch (result.error.code) {
        case 'not-found':
          return `il nodo ${subject} non esiste`;
        case 'duplicate-id':
          return `l'ID ${subject} è già usato`;
        case 'invalid-id':
          return `«${subject}» non è un ID valido`;
        case 'unknown-dependency':
          return `dipende da ${subject}, che non esiste`;
        default:
          return `non si applica (${result.error.code}${subject ? `: ${subject}` : ''})`;
      }
    }
  }
}

/**
 * Controlla la risposta di Claude rispetto al blueprint `source`: ogni proposta viene tradotta in
 * operazioni del core e simulata. Si tiene solo ciò che si applica senza aggiungere errori.
 */
export function checkClaudeAnswer(output: unknown, source: string): ClaudeAnswer {
  const answer: ClaudeAnswer = { proposals: [], notes: [], rejected: [] };
  if (!isObject(output)) {
    answer.rejected.push({ label: 'Risposta', reason: 'Claude non ha risposto nel formato atteso' });
    return answer;
  }
  answer.notes = texts(output['notes']) ?? [];
  const parsed = parse(source);
  const before = counts(source);
  const list = Array.isArray(output['proposals']) ? output['proposals'] : [];
  if (!parsed.blueprint || !before) {
    for (const p of list) answer.rejected.push({ label: (isObject(p) && text(p['title'])) || 'Proposta', reason: 'lo YAML non si legge' });
    return answer;
  }
  const repeated = repeatedIds(parsed.blueprint);
  list.slice(MAX_PROPOSALS).forEach((p, i) => {
    const label = (isObject(p) && text(p['title'])) || `Proposta ${MAX_PROPOSALS + i + 1}`;
    answer.rejected.push({ label, reason: `oltre il limite di ${MAX_PROPOSALS} proposte per risposta` });
  });
  list.slice(0, MAX_PROPOSALS).forEach((p, i) => {
    const label = (isObject(p) && text(p['title'])) || `Proposta ${i + 1}`;
    if (!isObject(p) || !Array.isArray(p['changes']) || p['changes'].length === 0) {
      answer.rejected.push({ label, reason: 'non contiene modifiche' });
      return;
    }
    const ops: EditOp[] = [];
    for (const change of p['changes']) {
      const op = toOp(change);
      if (typeof op === 'string') {
        answer.rejected.push({ label, reason: op });
        return;
      }
      ops.push(op);
    }
    const result = tryOps(source, ops, before, repeated);
    if (!result.ok) {
      answer.rejected.push({ label, reason: reasonOf(result) });
      return;
    }
    answer.proposals.push({
      label,
      rationale: text(p['rationale']) ?? '',
      ops,
      source: result.source,
      errors: result.errors,
      warnings: result.warnings,
    });
  });
  return answer;
}
