// Assistente a regole locali: trova priorità e struttura incoerenti e propone correzioni applicabili.
// Ogni proposta è una sequenza di modifiche del core (`edit`), provata in anticipo: quelle che non si
// applicano o che aggiungono errori vengono scartate. Ciò che le regole non sanno scrivere (criteri di
// accettazione, scomposizione di un epic) è segnalato con `needsClaude`.

import { edit, type EditError, type EditOp } from './edit.ts';
import { parse } from './parse.ts';
import { priorityRank, walk, type Blueprint, type BlueprintNode, type Priority, type Status } from './schema.ts';
import { dependencyCycles, validate } from './validate.ts';

export type AdviceRule =
  | 'dependency-cycle'
  | 'child-priority-higher'
  | 'dependency-priority'
  | 'done-with-open-dependencies'
  | 'sibling-order'
  | 'duplicate-rank'
  | 'must-without-acceptance'
  | 'epic-without-children'
  | 'open-question-under-must';

export interface AdviceOption {
  label: string;
  ops: EditOp[];
  /** Il sorgente dopo le modifiche, per l'anteprima. */
  source: string;
  /** Errori e avvisi del blueprint dopo le modifiche. */
  errors: number;
  warnings: number;
}

export interface Advice {
  /** Stabile finché il problema resta lo stesso: regola e nodi coinvolti. */
  id: string;
  rule: AdviceRule;
  /** I nodi coinvolti, il principale per primo. */
  nodeIds: string[];
  message: string;
  /** Le correzioni possibili, la consigliata per prima. Vuota se serve una persona o Claude. */
  options: AdviceOption[];
  /** Le regole non sanno scrivere il contenuto mancante: lo può proporre Claude. */
  needsClaude: boolean;
}

export interface AdviceResult {
  advice: Advice[];
  /** Errori e avvisi del blueprint così com'è, per confrontarli con quelli dopo ogni correzione. */
  errors: number;
  warnings: number;
}

const PRIORITY: Record<Priority, string> = { must: 'Must', should: 'Should', could: 'Could', wont: "Won't" };
const STATUS: Record<Status, string> = { idea: 'idea', agreed: 'concordato', done: 'fatto' };

export interface Counts {
  errors: number;
  warnings: number;
}

/** Errori e avvisi di un sorgente; `undefined` se lo YAML non si legge. */
export function counts(source: string): Counts | undefined {
  const parsed = parse(source);
  if (!parsed.blueprint) return undefined;
  const all = [...parsed.diagnostics, ...validate(parsed.blueprint)];
  const errors = all.filter((d) => d.severity === 'error').length;
  return { errors, warnings: all.length - errors };
}

/** Gli ID che una modifica tocca, per riconoscere quelle su ID ripetuti. */
function touchedIds(op: EditOp): string[] {
  switch (op.kind) {
    case 'add':
      return [op.parentId, op.afterId].filter((id) => id !== undefined);
    case 'reorder':
      return op.parentId === undefined ? op.order : [op.parentId, ...op.order];
    default:
      return [op.id];
  }
}

/** Gli ID che compaiono più di una volta: una modifica per ID colpirebbe un nodo a caso. */
export function repeatedIds(blueprint: Blueprint): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  walk(blueprint.nodes, (node) => {
    if (seen.has(node.id)) repeated.add(node.id);
    seen.add(node.id);
  });
  return repeated;
}

export type TryResult =
  | { ok: true; source: string; errors: number; warnings: number }
  | { ok: false; reason: 'repeated-id'; id: string }
  | { ok: false; reason: 'not-applicable'; error: EditError }
  | { ok: false; reason: 'no-change' | 'more-errors' };

/**
 * Applica le modifiche in ordine, senza scrivere nulla. Fallisce se una tocca un ID ripetuto,
 * se non si applica, se non cambia nulla o se aggiunge errori.
 */
export function tryOps(source: string, ops: EditOp[], before: Counts, repeated: ReadonlySet<string>): TryResult {
  for (const op of ops) {
    const id = touchedIds(op).find((t) => repeated.has(t));
    if (id !== undefined) return { ok: false, reason: 'repeated-id', id };
  }
  let current = source;
  for (const op of ops) {
    const result = edit(current, op);
    if (!result.ok) return { ok: false, reason: 'not-applicable', error: result.error };
    current = result.source;
  }
  if (current === source) return { ok: false, reason: 'no-change' };
  const after = counts(current);
  if (!after || after.errors > before.errors) return { ok: false, reason: 'more-errors' };
  return { ok: true, source: current, ...after };
}

function simulate(source: string, label: string, ops: EditOp[], before: Counts, repeated: ReadonlySet<string>): AdviceOption | undefined {
  const result = tryOps(source, ops, before, repeated);
  return result.ok ? { label, ops, source: result.source, errors: result.errors, warnings: result.warnings } : undefined;
}

interface Located {
  node: BlueprintNode;
  /** Dalla radice al genitore. */
  ancestors: BlueprintNode[];
}

const higher = (a: Priority, b: Priority) => priorityRank(a) < priorityRank(b);

/** Le proposte per il blueprint `source`, le più gravi per prime. Un YAML illeggibile non ne ha. */
export function advise(source: string): AdviceResult {
  const parsed = parse(source);
  const before = counts(source);
  if (!parsed.blueprint || !before) return { advice: [], errors: 0, warnings: 0 };
  const blueprint = parsed.blueprint;

  const byId = new Map<string, Located>();
  walk(blueprint.nodes, (node, _path, ancestors) => {
    if (!byId.has(node.id)) byId.set(node.id, { node, ancestors });
  });
  const repeated = repeatedIds(blueprint);

  const advice: Advice[] = [];
  const add = (item: Omit<Advice, 'id' | 'options' | 'needsClaude'>, options: (AdviceOption | undefined)[], needsClaude = false) => {
    const valid = options.filter((o): o is AdviceOption => o !== undefined);
    // Una correzione che non si applica non è una proposta; senza correzioni resta solo ciò che va segnalato.
    if (options.length > 0 && valid.length === 0) return;
    advice.push({ id: `${item.rule}:${item.nodeIds.join(',')}`, ...item, options: valid, needsClaude });
  };
  const sim = (label: string, ops: EditOp[]) => simulate(source, label, ops, before, repeated);

  cycleAdvice(blueprint, byId, add, sim);
  childPriorityAdvice(blueprint, add, sim);
  dependencyPriorityAdvice(blueprint, byId, add, sim);
  doneAdvice(blueprint, byId, add, sim);
  siblingOrderAdvice(blueprint, add, sim);
  rankAdvice(blueprint, add, sim);
  contentAdvice(blueprint, add);

  return { advice, ...before };
}

type Add = (item: Omit<Advice, 'id' | 'options' | 'needsClaude'>, options: (AdviceOption | undefined)[], needsClaude?: boolean) => void;
type Sim = (label: string, ops: EditOp[]) => AdviceOption | undefined;

const withoutDependency = (node: BlueprintNode, dep: string): EditOp => {
  const rest = node.depends_on.filter((d) => d !== dep);
  return { kind: 'update', id: node.id, patch: { depends_on: rest.length === 0 ? null : rest } };
};

/** Un ciclo si rompe togliendo una dipendenza: prima quella verso il nodo meno importante. */
function cycleAdvice(blueprint: Blueprint, byId: Map<string, Located>, add: Add, sim: Sim): void {
  for (const cycle of dependencyCycles(blueprint)) {
    const edges = cycle.slice(0, -1).map((from, i) => ({ from: byId.get(from)!.node, to: byId.get(cycle[i + 1]!)!.node }));
    edges.sort(
      (a, b) => priorityRank(b.to.priority) - priorityRank(a.to.priority) || priorityRank(b.from.priority) - priorityRank(a.from.priority),
    );
    add(
      {
        rule: 'dependency-cycle',
        nodeIds: cycle.slice(0, -1),
        message: `Ciclo di dipendenze: ${cycle.join(' → ')}. Nessuno dei nodi può partire per primo: togli una dipendenza.`,
      },
      edges.map(({ from, to }) => sim(`Togli la dipendenza di ${from.id} da ${to.id}`, [withoutDependency(from, to.id)])),
    );
  }
}

/** Un figlio più importante del genitore: si alza il genitore o il figlio torna a ereditare. */
function childPriorityAdvice(blueprint: Blueprint, add: Add, sim: Sim): void {
  walk(blueprint.nodes, (node, _path, ancestors) => {
    const parent = ancestors[ancestors.length - 1];
    if (!parent || !node.priorityDeclared || !higher(node.priority, parent.priority)) return;
    add(
      {
        rule: 'child-priority-higher',
        nodeIds: [node.id, parent.id],
        message: `${node.id} è ${PRIORITY[node.priority]} ma il genitore ${parent.id} è ${PRIORITY[parent.priority]}: una parte non conta più dell'insieme.`,
      },
      [
        sim(`Alza ${parent.id} a ${PRIORITY[node.priority]}`, [{ kind: 'update', id: parent.id, patch: { priority: node.priority } }]),
        sim(`${node.id} eredita la priorità del genitore (${PRIORITY[parent.priority]})`, [
          { kind: 'update', id: node.id, patch: { priority: null } },
        ]),
      ],
    );
  });
}

/**
 * Un nodo dipende da uno meno importante: per farlo serve prima l'altro, che quindi conta almeno quanto lui.
 * Alzare la dipendenza alza anche i suoi antenati meno importanti, perché non resti un figlio sopra il genitore.
 */
function dependencyPriorityAdvice(blueprint: Blueprint, byId: Map<string, Located>, add: Add, sim: Sim): void {
  const seen = new Set<string>();
  walk(blueprint.nodes, (node) => {
    if (seen.has(node.id)) return;
    seen.add(node.id);
    if (node.status === 'done' || node.priority === 'wont') return;
    for (const depId of new Set(node.depends_on)) {
      const dep = byId.get(depId);
      if (!dep || dep.node.status === 'done' || !higher(node.priority, dep.node.priority)) continue;
      const target = node.priority;
      const lower = dep.ancestors.filter((a) => higher(target, a.priority));
      const raise: EditOp[] = [...lower, dep.node].map((n) => ({ kind: 'update', id: n.id, patch: { priority: target } }));
      const raisedAncestors = lower.length > 0 ? ` (e ${lower.map((a) => a.id).join(', ')})` : '';
      add(
        {
          rule: 'dependency-priority',
          nodeIds: [node.id, dep.node.id],
          message: `${node.id} (${PRIORITY[node.priority]}) dipende da ${dep.node.id} (${PRIORITY[dep.node.priority]}): per fare ${node.id} serve prima ${dep.node.id}, che quindi conta almeno quanto lui.`,
        },
        [
          sim(`Alza ${dep.node.id} a ${PRIORITY[target]}${raisedAncestors}`, raise),
          sim(`Abbassa ${node.id} a ${PRIORITY[dep.node.priority]}`, [
            { kind: 'update', id: node.id, patch: { priority: dep.node.priority } },
          ]),
          sim(`Togli la dipendenza di ${node.id} da ${dep.node.id}`, [withoutDependency(node, dep.node.id)]),
        ],
      );
    }
  });
}

/** Un nodo fatto che dipende da nodi non fatti: uno dei due stati è sbagliato. */
function doneAdvice(blueprint: Blueprint, byId: Map<string, Located>, add: Add, sim: Sim): void {
  const seen = new Set<string>();
  walk(blueprint.nodes, (node) => {
    if (seen.has(node.id) || node.status !== 'done') return;
    seen.add(node.id);
    const open = [...new Set(node.depends_on)].map((id) => byId.get(id)?.node).filter((d) => d !== undefined && d.status !== 'done');
    if (open.length === 0) return;
    const ids = open.map((d) => d!.id);
    add(
      {
        rule: 'done-with-open-dependencies',
        nodeIds: [node.id, ...ids],
        message: `${node.id} è fatto ma dipende da ${ids.join(', ')}, che non ${ids.length === 1 ? 'lo è' : 'lo sono'}.`,
      },
      [
        sim(`Riporta ${node.id} a «${STATUS.agreed}»`, [{ kind: 'update', id: node.id, patch: { status: 'agreed' } }]),
        sim(
          `Segna come fatt${ids.length === 1 ? 'o' : 'i'} ${ids.join(', ')}`,
          ids.map((id) => ({ kind: 'update', id, patch: { status: 'done' } })),
        ),
      ],
    );
  });
}

type SortKey = [priority: number, rank: number, index: number];
const less = (a: SortKey, b: SortKey) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
};

/**
 * L'ordine proposto per dei fratelli: per priorità, poi per rank, poi come sono; ma un nodo viene sempre
 * dopo i fratelli da cui dipende, e questi prendono l'urgenza di chi li aspetta.
 * `undefined` se le dipendenze tra fratelli formano un ciclo.
 */
export function siblingOrder(siblings: BlueprintNode[]): BlueprintNode[] | undefined {
  const ids = new Set(siblings.map((s) => s.id));
  const placed = new Set<string>();
  const result: BlueprintNode[] = [];
  const own = new Map<string, SortKey>(
    siblings.map((n, i) => [n.id, [priorityRank(n.priority), n.rank ?? Number.POSITIVE_INFINITY, i]]),
  );
  // L'urgenza di un nodo è la più alta tra la sua e quella dei fratelli che dipendono da lui, anche indirettamente.
  const urgency = new Map(own);
  for (let changed = true, rounds = 0; changed && rounds <= siblings.length; rounds++) {
    changed = false;
    for (const s of siblings) {
      for (const dep of s.depends_on) {
        if (!ids.has(dep) || dep === s.id) continue;
        if (less(urgency.get(s.id)!, urgency.get(dep)!)) {
          urgency.set(dep, urgency.get(s.id)!);
          changed = true;
        }
      }
    }
  }
  const before = (a: BlueprintNode, b: BlueprintNode) => {
    const ua = urgency.get(a.id)!;
    const ub = urgency.get(b.id)!;
    // A parità di urgenza (un nodo e ciò che aspetta) decide l'ordine proprio.
    return less(ua, ub) || (!less(ub, ua) && less(own.get(a.id)!, own.get(b.id)!));
  };
  while (result.length < siblings.length) {
    const ready = siblings.filter((s) => !placed.has(s.id) && s.depends_on.every((d) => !ids.has(d) || d === s.id || placed.has(d)));
    if (ready.length === 0) return undefined;
    const next = ready.reduce((best, s) => (before(s, best) ? s : best));
    placed.add(next.id);
    result.push(next);
  }
  return result;
}

/** Fratelli fuori ordine di priorità (o con un nodo prima di ciò da cui dipende): si riordinano. */
function siblingOrderAdvice(blueprint: Blueprint, add: Add, sim: Sim): void {
  const check = (siblings: BlueprintNode[], parent: BlueprintNode | undefined) => {
    const ids = siblings.map((s) => s.id);
    if (siblings.length < 2 || new Set(ids).size !== ids.length) return;
    const order = siblingOrder(siblings);
    if (!order) return;
    const target = order.map((s) => s.id);
    if (target.every((id, i) => id === ids[i])) return;
    const where = parent ? `I figli di ${parent.id}` : 'I nodi radice';
    const linked = siblings.some((s) => s.depends_on.some((d) => d !== s.id && ids.includes(d)));
    const problem = linked ? 'non sono in ordine: prima ciò da cui altri dipendono, poi per priorità' : 'non sono in ordine di priorità';
    add(
      {
        rule: 'sibling-order',
        nodeIds: parent ? [parent.id, ...target] : target,
        message: `${where} ${problem}. Ordine proposto: ${target.join(', ')}.`,
      },
      [
        sim(
          parent ? `Riordina i figli di ${parent.id}` : 'Riordina i nodi radice',
          [parent ? { kind: 'reorder', parentId: parent.id, order: target } : { kind: 'reorder', order: target }],
        ),
      ],
    );
  };
  check(blueprint.nodes, undefined);
  walk(blueprint.nodes, (node) => check(node.children, node));
}

/** Due fratelli della stessa priorità con lo stesso rank: si rinumerano nell'ordine attuale. */
function rankAdvice(blueprint: Blueprint, add: Add, sim: Sim): void {
  const check = (siblings: BlueprintNode[], parent: BlueprintNode | undefined) => {
    for (const priority of new Set(siblings.map((s) => s.priority))) {
      const ranked = siblings.filter((s) => s.priority === priority && s.rank !== undefined);
      const values = ranked.map((s) => s.rank!);
      if (new Set(values).size === values.length) continue;
      const sorted = [...ranked].sort((a, b) => a.rank! - b.rank! || siblings.indexOf(a) - siblings.indexOf(b));
      const where = parent ? `tra i figli ${PRIORITY[priority]} di ${parent.id}` : `tra i nodi radice ${PRIORITY[priority]}`;
      add(
        {
          rule: 'duplicate-rank',
          nodeIds: sorted.map((s) => s.id),
          message: `Rank ripetuti ${where}: ${sorted.map((s) => `${s.id} (${s.rank})`).join(', ')}.`,
        },
        [
          sim(
            `Rinumera: ${sorted.map((s, i) => `${s.id} = ${i + 1}`).join(', ')}`,
            sorted.map((s, i) => ({ kind: 'update', id: s.id, patch: { rank: i + 1 } })),
          ),
        ],
      );
    }
  };
  check(blueprint.nodes, undefined);
  walk(blueprint.nodes, (node) => check(node.children, node));
}

/** Ciò che le regole possono solo segnalare: contenuti da scrivere e domande da chiudere. */
function contentAdvice(blueprint: Blueprint, add: Add): void {
  for (const d of validate(blueprint)) {
    if (d.nodeId === undefined) continue;
    if (d.code === 'must-without-acceptance') {
      add(
        {
          rule: 'must-without-acceptance',
          nodeIds: [d.nodeId],
          message: `${d.nodeId} è Must ma non ha criteri di accettazione: senza, il piano non sa quando è finito.`,
        },
        [],
        true,
      );
    } else if (d.code === 'open-question-under-must') {
      add({ rule: 'open-question-under-must', nodeIds: [d.nodeId], message: d.message }, []);
    }
  }
  walk(blueprint.nodes, (node) => {
    if (node.type !== 'epic' || node.children.length > 0 || node.status === 'done') return;
    add(
      {
        rule: 'epic-without-children',
        nodeIds: [node.id],
        message: `L'epic ${node.id} non ha figli: va scomposto in funzioni o requisiti prima di pianificarlo.`,
      },
      [],
      true,
    );
  });
}
