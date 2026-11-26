// Modifiche puntuali a blueprint.yaml che conservano commenti e formattazione.
// Lavora sul Document di `yaml` (non sul modello normalizzato) e indirizza i nodi per ID.

import { isMap, isScalar, isSeq, parseDocument, type Document, type YAMLMap, YAMLSeq } from 'yaml';
import { ID_PATTERN, NODE_TYPES, PRIORITIES, STATUSES, type NodeType, type Priority, type Status } from './schema.ts';

/** Campi di un nodo modificabili; `null` toglie la chiave dal file (la priorità torna ereditata). */
export interface NodePatch {
  type?: NodeType;
  title?: string;
  priority?: Priority | null;
  status?: Status | null;
  description?: string | null;
  acceptance?: string[] | null;
  depends_on?: string[] | null;
  rank?: number | null;
}

export interface NewNode extends Omit<NodePatch, 'type' | 'title'> {
  type: NodeType;
  title: string;
  /** Se manca viene proposto con `suggestId`. */
  id?: string;
}

export type MoveDirection = 'up' | 'down' | 'indent' | 'outdent';

export type EditOp =
  /** In coda ai figli di `parentId` (alla radice se manca), oppure subito dopo `afterId`. */
  | { kind: 'add'; parentId?: string; afterId?: string; node: NewNode }
  | { kind: 'update'; id: string; patch: NodePatch }
  /** Cambia l'ID e riscrive i `depends_on` che lo citano. */
  | { kind: 'rename'; id: string; newId: string }
  | { kind: 'move'; id: string; how: MoveDirection }
  /** Toglie il nodo con i suoi figli e ripulisce i `depends_on` che puntavano a loro. */
  | { kind: 'delete'; id: string }
  /**
   * Mette i figli di `parentId` (i nodi radice se manca) nell'ordine di `order`, che deve contenere
   * tutti e soli i loro ID. I commenti restano attaccati ai loro nodi.
   */
  | { kind: 'reorder'; parentId?: string; order: string[] };

export type EditErrorCode =
  | 'unparseable'
  | 'not-found'
  | 'ambiguous-id'
  | 'invalid-id'
  | 'duplicate-id'
  | 'unknown-dependency'
  | 'invalid-value'
  | 'at-edge';

export interface EditError {
  code: EditErrorCode;
  /** L'ID o il campo a cui si riferisce l'errore. */
  subject?: string;
}

export interface EditChanges {
  /** ID tolti con `delete`, il nodo e i suoi discendenti. */
  removed: string[];
  /** Riferimenti `depends_on` riscritti (`rename`) o tolti (`delete`). */
  references: number;
}

export type EditResult =
  | { ok: true; source: string; id: string; changes: EditChanges }
  | { ok: false; source: string; error: EditError };

interface Located {
  map: YAMLMap;
  /** La lista che lo contiene: `nodes` o i `children` del genitore. */
  seq: YAMLSeq;
  parent?: Located;
}

const fail = (source: string, code: EditErrorCode, subject?: string): EditResult => ({
  ok: false,
  source,
  error: subject === undefined ? { code } : { code, subject },
});

const idOf = (map: YAMLMap): string | undefined => {
  const value = map.get('id');
  return typeof value === 'string' ? value : undefined;
};

/** Tutti i nodi del documento per ID, anche quelli che il parse scarterebbe; gli ID ripetuti restano ripetuti. */
function index(doc: Document): Map<string, Located[]> {
  const found = new Map<string, Located[]>();
  const visit = (seq: unknown, parent: Located | undefined): void => {
    if (!isSeq(seq)) return;
    for (const item of seq.items) {
      if (!isMap(item)) continue;
      const here: Located = parent ? { map: item, seq, parent } : { map: item, seq };
      const id = idOf(item);
      if (id !== undefined) found.set(id, [...(found.get(id) ?? []), here]);
      visit(item.get('children', true), here);
    }
  };
  visit(doc.get('nodes', true), undefined);
  return found;
}

const subtreeIds = (map: YAMLMap): string[] => {
  const ids: string[] = [];
  const visit = (m: YAMLMap): void => {
    const id = idOf(m);
    if (id !== undefined) ids.push(id);
    const children = m.get('children', true);
    if (isSeq(children)) for (const child of children.items) if (isMap(child)) visit(child);
  };
  visit(map);
  return ids;
};

/** Ogni nodo del documento, anche senza ID, in ordine di documento. */
function nodeMaps(doc: Document): YAMLMap[] {
  const maps: YAMLMap[] = [];
  const visit = (seq: unknown): void => {
    if (!isSeq(seq)) return;
    for (const item of seq.items) {
      if (!isMap(item)) continue;
      maps.push(item);
      visit(item.get('children', true));
    }
  };
  visit(doc.get('nodes', true));
  return maps;
}

/**
 * Riscrive i riferimenti in `depends_on`, scritto come lista o come valore singolo:
 * `change` dà il nuovo ID, lo stesso per lasciarlo, `null` per toglierlo. Restituisce quanti ne ha toccati.
 */
function rewriteDependencies(doc: Document, change: (id: string) => string | null): number {
  let touched = 0;
  for (const map of nodeMaps(doc)) {
    const deps: unknown = map.get('depends_on', true);
    if (isScalar(deps)) {
      if (typeof deps.value !== 'string') continue;
      const next = change(deps.value);
      if (next === deps.value) continue;
      touched += 1;
      if (next === null) map.delete('depends_on');
      else deps.value = next;
      continue;
    }
    if (!isSeq(deps)) continue;
    const before = deps.items.length;
    const kept = deps.items.filter((item) => {
      if (!isScalar(item) || typeof item.value !== 'string') return true;
      const next = change(item.value);
      if (next === null) return false;
      if (next !== item.value) {
        item.value = next;
        touched += 1;
      }
      return true;
    });
    if (kept.length === before) continue;
    touched += before - kept.length;
    deps.items = kept;
    if (kept.length === 0) map.delete('depends_on');
  }
  return touched;
}

/** La lista dei figli di un nodo, creata in stile a blocchi se manca. */
function childrenOf(doc: Document, map: YAMLMap): YAMLSeq {
  const existing = map.get('children', true);
  if (isSeq(existing)) {
    if (existing.items.length === 0) existing.flow = false;
    return existing;
  }
  const seq = new YAMLSeq(doc.schema);
  map.set('children', seq);
  return seq;
}

function rootNodes(doc: Document): YAMLSeq {
  const existing = doc.get('nodes', true);
  if (isSeq(existing)) {
    if (existing.items.length === 0) existing.flow = false;
    return existing;
  }
  const seq = new YAMLSeq(doc.schema);
  doc.set('nodes', seq);
  return seq;
}

/** Toglie la chiave `children` rimasta vuota dopo uno spostamento o un'eliminazione. */
function dropEmptyChildren(owner: Located | undefined): void {
  if (!owner) return;
  const children = owner.map.get('children', true);
  if (isSeq(children) && children.items.length === 0) owner.map.delete('children');
}

const trimmed = (value: string): string => value.trim();
const cleanList = (values: string[]): string[] => values.map(trimmed).filter((v) => v !== '');

/** Controlla i valori di una patch; restituisce il primo errore. */
function checkPatch(patch: NodePatch, ids: Set<string>, self: string | undefined): EditError | undefined {
  if (patch.type !== undefined && !NODE_TYPES.includes(patch.type)) return { code: 'invalid-value', subject: 'type' };
  if (patch.title !== undefined && trimmed(patch.title) === '') return { code: 'invalid-value', subject: 'title' };
  if (patch.priority != null && !PRIORITIES.includes(patch.priority)) return { code: 'invalid-value', subject: 'priority' };
  if (patch.status != null && !STATUSES.includes(patch.status)) return { code: 'invalid-value', subject: 'status' };
  if (patch.rank != null && !(Number.isInteger(patch.rank) && patch.rank >= 1)) return { code: 'invalid-value', subject: 'rank' };
  for (const dep of patch.depends_on ?? []) {
    const id = trimmed(dep);
    if (id === '') continue;
    if (id === self || !ids.has(id)) return { code: 'unknown-dependency', subject: id };
  }
  return undefined;
}

/** Scrive i campi della patch: un valore scalare esistente cambia sul posto, così i suoi commenti restano. */
function applyPatch(doc: Document, map: YAMLMap, patch: NodePatch): void {
  const setScalar = (key: string, value: string | number): void => {
    const node = map.get(key, true);
    if (isScalar(node)) node.value = value;
    else map.set(key, value);
  };
  const setList = (key: string, values: string[], flow: boolean): void => {
    if (values.length === 0) {
      map.delete(key);
      return;
    }
    const seq = doc.createNode(values) as YAMLSeq;
    const existing = map.get(key, true);
    seq.flow = isSeq(existing) ? Boolean(existing.flow) : flow;
    map.set(key, seq);
  };

  if (patch.type !== undefined) setScalar('type', patch.type);
  if (patch.title !== undefined) setScalar('title', trimmed(patch.title));
  for (const key of ['priority', 'status'] as const) {
    const value = patch[key];
    if (value === null) map.delete(key);
    else if (value !== undefined) setScalar(key, value);
  }
  if (patch.rank === null) map.delete('rank');
  else if (patch.rank !== undefined) setScalar('rank', patch.rank);
  if (patch.description !== undefined) {
    const text = patch.description === null ? '' : patch.description.trim();
    if (text === '') map.delete('description');
    else setScalar('description', text);
  }
  if (patch.acceptance !== undefined) setList('acceptance', cleanList(patch.acceptance ?? []), false);
  if (patch.depends_on !== undefined) setList('depends_on', cleanList(patch.depends_on ?? []), true);
}

/** Slug in maiuscolo dal titolo: lettere senza accenti, cifre e `_`; al massimo tre parole. */
function slug(title: string): string {
  const words = title
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter((w) => w !== '');
  const base = words.slice(0, 3).join('_') || 'NODE';
  return /^[A-Z]/.test(base) ? base : `N${base}`;
}

/** Propone un ID libero: il prefisso del genitore più lo slug del titolo (`CORE.LOGIN`), con `-2`, `-3` se serve. */
export function suggestId(source: string, title: string, parentId?: string): string {
  const doc = parseDocument(source.replace(/\r\n/g, '\n'));
  const taken = new Set(index(doc).keys());
  const base = parentId ? `${parentId}.${slug(title)}` : slug(title);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

/** Applica un'operazione al sorgente. Non valida il risultato: lo fa `compile` sul nuovo sorgente. */
export function edit(source: string, op: EditOp): EditResult {
  const crlf = source.includes('\r\n');
  const doc = parseDocument(crlf ? source.replace(/\r\n/g, '\n') : source);
  if (doc.errors.length > 0 || (doc.contents !== null && !isMap(doc.contents))) return fail(source, 'unparseable');

  const found = index(doc);
  const ids = new Set(found.keys());
  const locate = (id: string): Located | EditError => {
    const locs = found.get(id);
    if (!locs) return { code: 'not-found', subject: id };
    if (locs.length > 1) return { code: 'ambiguous-id', subject: id };
    return locs[0]!;
  };
  const isError = (value: Located | EditError): value is EditError => 'code' in value;
  const done = (id: string, changes: EditChanges = { removed: [], references: 0 }): EditResult => {
    const text = doc.toString({ lineWidth: 0, flowCollectionPadding: false });
    return { ok: true, source: crlf ? text.replace(/\n/g, '\r\n') : text, id, changes };
  };

  switch (op.kind) {
    case 'add': {
      if (!NODE_TYPES.includes(op.node.type)) return fail(source, 'invalid-value', 'type');
      if (trimmed(op.node.title) === '') return fail(source, 'invalid-value', 'title');

      // Dove va il nodo, e quale genitore dà il prefisso all'ID proposto.
      let seq: YAMLSeq;
      let at: number;
      let parentId: string | undefined;
      if (op.afterId !== undefined) {
        const after = locate(op.afterId);
        if (isError(after)) return fail(source, after.code, after.subject);
        seq = after.seq;
        at = seq.items.indexOf(after.map) + 1;
        parentId = after.parent ? idOf(after.parent.map) : undefined;
      } else if (op.parentId !== undefined) {
        const parent = locate(op.parentId);
        if (isError(parent)) return fail(source, parent.code, parent.subject);
        seq = childrenOf(doc, parent.map);
        at = seq.items.length;
        parentId = op.parentId;
      } else {
        seq = rootNodes(doc);
        at = seq.items.length;
      }

      const id = op.node.id === undefined || trimmed(op.node.id) === '' ? suggestId(source, op.node.title, parentId) : trimmed(op.node.id);
      if (!ID_PATTERN.test(id)) return fail(source, 'invalid-id', id);
      if (ids.has(id)) return fail(source, 'duplicate-id', id);
      const { id: _ignored, type, title, ...rest } = op.node;
      const problem = checkPatch(rest, ids, id);
      if (problem) return fail(source, problem.code, problem.subject);

      const map = doc.createNode({ id, type, title: trimmed(title) }) as YAMLMap;
      applyPatch(doc, map, rest);
      seq.items.splice(at, 0, map);
      return done(id);
    }

    case 'update': {
      const target = locate(op.id);
      if (isError(target)) return fail(source, target.code, target.subject);
      const problem = checkPatch(op.patch, ids, op.id);
      if (problem) return fail(source, problem.code, problem.subject);
      applyPatch(doc, target.map, op.patch);
      return done(op.id);
    }

    case 'rename': {
      const target = locate(op.id);
      if (isError(target)) return fail(source, target.code, target.subject);
      const newId = trimmed(op.newId);
      if (newId === op.id) return done(op.id);
      if (!ID_PATTERN.test(newId)) return fail(source, 'invalid-id', newId);
      if (ids.has(newId)) return fail(source, 'duplicate-id', newId);
      const idNode = target.map.get('id', true);
      if (isScalar(idNode)) idNode.value = newId;
      else target.map.set('id', newId);
      const references = rewriteDependencies(doc, (dep) => (dep === op.id ? newId : dep));
      return done(newId, { removed: [], references });
    }

    case 'move': {
      const target = locate(op.id);
      if (isError(target)) return fail(source, target.code, target.subject);
      const { seq, map, parent } = target;
      const i = seq.items.indexOf(map);
      switch (op.how) {
        case 'up':
        case 'down': {
          const j = op.how === 'up' ? i - 1 : i + 1;
          if (j < 0 || j >= seq.items.length) return fail(source, 'at-edge', op.id);
          [seq.items[i], seq.items[j]] = [seq.items[j]!, seq.items[i]!];
          return done(op.id);
        }
        case 'indent': {
          const previous = seq.items[i - 1];
          if (!isMap(previous)) return fail(source, 'at-edge', op.id);
          seq.items.splice(i, 1);
          childrenOf(doc, previous).items.push(map);
          return done(op.id);
        }
        case 'outdent': {
          if (!parent) return fail(source, 'at-edge', op.id);
          seq.items.splice(i, 1);
          dropEmptyChildren(parent);
          parent.seq.items.splice(parent.seq.items.indexOf(parent.map) + 1, 0, map);
          return done(op.id);
        }
      }
      return fail(source, 'invalid-value', 'how');
    }

    case 'reorder': {
      let seq: unknown;
      if (op.parentId !== undefined) {
        const parent = locate(op.parentId);
        if (isError(parent)) return fail(source, parent.code, parent.subject);
        seq = parent.map.get('children', true);
      } else {
        seq = doc.get('nodes', true);
      }
      if (!isSeq(seq)) return fail(source, 'invalid-value', 'order');
      const list = seq;
      const current = list.items.map((item) => (isMap(item) ? idOf(item) : undefined));
      const valid =
        current.every((id) => id !== undefined) &&
        new Set(current).size === current.length &&
        op.order.length === current.length &&
        new Set(op.order).size === op.order.length &&
        op.order.every((id) => current.includes(id));
      // L'elenco non corrisponde ai fratelli di adesso (file cambiato, ID ripetuti): niente a metà.
      if (!valid) return fail(source, 'invalid-value', 'order');
      list.items = op.order.map((id) => list.items[current.indexOf(id)]!);
      return done(op.order[0] ?? op.parentId ?? '');
    }

    case 'delete': {
      const target = locate(op.id);
      if (isError(target)) return fail(source, target.code, target.subject);
      const removed = subtreeIds(target.map);
      target.seq.items.splice(target.seq.items.indexOf(target.map), 1);
      dropEmptyChildren(target.parent);
      // Con ID ripetuti nel file, un ID che esiste ancora altrove non è sparito: i suoi riferimenti restano.
      const remaining = new Set(index(doc).keys());
      const gone = new Set(removed.filter((id) => !remaining.has(id)));
      const references = rewriteDependencies(doc, (dep) => (gone.has(dep) ? null : dep));
      return done(op.id, { removed, references });
    }
  }
}
