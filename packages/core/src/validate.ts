// Regole sul contenuto di un blueprint già analizzato.
// Errori: ID duplicati, dipendenze verso nodi inesistenti, cicli.
// Avvisi: figlio più prioritario del genitore, must senza acceptance, question aperta sotto un must.

import { formatPath, priorityRank, walk, type Blueprint, type BlueprintNode, type Diagnostic, type Path } from './schema.ts';

interface Entry {
  node: BlueprintNode;
  path: Path;
  index: number;
}

interface Index {
  /** Prima occorrenza di ogni ID, in ordine di documento. */
  byId: Map<string, Entry>;
  /** Tutte le occorrenze, anche quelle con ID duplicato. */
  all: Entry[];
  /** Dipendenze verso ID esistenti, senza ripetizioni; per un ID duplicato, l'unione di tutte le occorrenze. */
  deps: Map<string, string[]>;
}

function indexNodes(blueprint: Blueprint): Index {
  const byId = new Map<string, Entry>();
  const all: Entry[] = [];
  walk(blueprint.nodes, (node, path) => {
    const entry = { node, path, index: all.length };
    all.push(entry);
    if (!byId.has(node.id)) byId.set(node.id, entry);
  });
  const deps = new Map<string, string[]>();
  for (const { node } of all) {
    const known = node.depends_on.filter((d) => byId.has(d));
    deps.set(node.id, [...new Set([...(deps.get(node.id) ?? []), ...known])]);
  }
  return { byId, all, deps };
}

/** Componenti fortemente connesse (Tarjan) del grafo delle dipendenze che formano un ciclo. */
function findCycles(graph: Map<string, string[]>): string[][] {
  let counter = 0;
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const deps = (id: string): string[] => graph.get(id) ?? [];

  const strongConnect = (id: string): void => {
    index.set(id, counter);
    low.set(id, counter);
    counter++;
    stack.push(id);
    onStack.add(id);
    for (const dep of deps(id)) {
      if (!index.has(dep)) {
        strongConnect(dep);
        low.set(id, Math.min(low.get(id)!, low.get(dep)!));
      } else if (onStack.has(dep)) {
        low.set(id, Math.min(low.get(id)!, index.get(dep)!));
      }
    }
    if (low.get(id) === index.get(id)) {
      const component: string[] = [];
      let member: string;
      do {
        member = stack.pop()!;
        onStack.delete(member);
        component.push(member);
      } while (member !== id);
      if (component.length > 1 || deps(id).includes(id)) cycles.push(component);
    }
  };

  for (const id of graph.keys()) if (!index.has(id)) strongConnect(id);
  return cycles;
}

/** Un percorso chiuso dentro la componente, a partire dal suo primo nodo in ordine di documento. */
function cyclePath(component: string[], { byId, deps }: Index): string[] {
  const members = new Set(component);
  const start = [...component].sort((a, b) => byId.get(a)!.index - byId.get(b)!.index)[0]!;
  const previous = new Map<string, string>();
  const queue = [start];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const dep of deps.get(current) ?? []) {
      if (!members.has(dep)) continue;
      if (dep === start) {
        const path = [current];
        while (path[0] !== start) path.unshift(previous.get(path[0]!)!);
        return [...path, start];
      }
      if (!previous.has(dep)) {
        previous.set(dep, current);
        queue.push(dep);
      }
    }
  }
  return [start, start];
}

/**
 * I cicli di dipendenze, uno per componente, come percorsi chiusi: `['A', 'B', 'A']`.
 * Ogni percorso parte dal suo primo nodo in ordine di documento.
 */
export function dependencyCycles(blueprint: Blueprint): string[][] {
  const index = indexNodes(blueprint);
  return findCycles(index.deps).map((component) => cyclePath(component, index));
}

export function validate(blueprint: Blueprint): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const index = indexNodes(blueprint);
  const { byId, all } = index;

  const seen = new Map<string, Path>();
  for (const { node, path } of all) {
    const first = seen.get(node.id);
    if (first) {
      diagnostics.push({
        severity: 'error',
        code: 'duplicate-id',
        message: `ID duplicato "${node.id}": è già usato in ${formatPath(first)}.`,
        path: [...path, 'id'],
        nodeId: node.id,
      });
    } else {
      seen.set(node.id, path);
    }
  }

  for (const { node, path } of all) {
    node.depends_on.forEach((dep, i) => {
      if (!byId.has(dep)) {
        diagnostics.push({
          severity: 'error',
          code: 'unknown-dependency',
          message: `"${node.id}" dipende da "${dep}", che non esiste.`,
          path: [...path, 'depends_on', i],
          nodeId: node.id,
        });
      }
    });
  }

  for (const cycle of dependencyCycles(blueprint)) {
    const start = byId.get(cycle[0]!)!;
    diagnostics.push({
      severity: 'error',
      code: 'dependency-cycle',
      message: `Ciclo di dipendenze: ${cycle.join(' → ')}.`,
      path: [...start.path, 'depends_on'],
      nodeId: start.node.id,
    });
  }

  walk(blueprint.nodes, (node, path, ancestors) => {
    const parent = ancestors[ancestors.length - 1];

    if (parent && node.priorityDeclared && priorityRank(node.priority) < priorityRank(parent.priority)) {
      diagnostics.push({
        severity: 'warning',
        code: 'child-priority-higher',
        message: `"${node.id}" è ${node.priority}, più prioritario del genitore "${parent.id}" (${parent.priority}).`,
        path: [...path, 'priority'],
        nodeId: node.id,
      });
    }

    const isRequirementLike = (n: BlueprintNode): boolean => n.type === 'requirement' || n.type === 'feature';
    // Foglia: nessun figlio requirement o feature a cui delegare i criteri (question e decision non contano).
    const isLeafRequirement = isRequirementLike(node) && !node.children.some(isRequirementLike);
    if (isLeafRequirement && node.priority === 'must' && node.acceptance.length === 0) {
      diagnostics.push({
        severity: 'warning',
        code: 'must-without-acceptance',
        message: `"${node.id}" è must ma non ha criteri di accettazione (acceptance).`,
        path,
        nodeId: node.id,
      });
    }

    if (node.type === 'question' && node.status === 'idea') {
      const mustOwner = [node, ...ancestors].reverse().find((n) => n.priority === 'must');
      if (mustOwner) {
        const where = mustOwner === node ? 'è must' : `è sotto il must "${mustOwner.id}"`;
        diagnostics.push({
          severity: 'warning',
          code: 'open-question-under-must',
          message: `La domanda "${node.id}" è ancora aperta e ${where}: rispondi prima di pianificare.`,
          path,
          nodeId: node.id,
        });
      }
    }
  });

  return diagnostics;
}

export interface DependencyOrder {
  /** Ordine suggerito: ogni nodo viene dopo quelli da cui dipende; a parità, ordine di documento. */
  order: BlueprintNode[];
  /** Nodi che stanno in un ciclo o dipendono da un ciclo, quindi non ordinabili. */
  blocked: BlueprintNode[];
}

/** Ordine topologico stabile di tutti i nodi. Le dipendenze verso ID inesistenti sono ignorate. */
export function dependencyOrder(blueprint: Blueprint): DependencyOrder {
  const { byId, deps } = indexNodes(blueprint);
  const entries = [...byId.values()];
  const pending = new Map<string, number>();
  const dependents = new Map<string, string[]>();
  for (const [id, list] of deps) {
    pending.set(id, list.length);
    for (const dep of list) dependents.set(dep, [...(dependents.get(dep) ?? []), id]);
  }

  const order: BlueprintNode[] = [];
  const done = new Set<string>();
  for (;;) {
    const next = entries.find(({ node }) => !done.has(node.id) && pending.get(node.id) === 0);
    if (!next) break;
    done.add(next.node.id);
    order.push(next.node);
    for (const dependent of dependents.get(next.node.id) ?? []) {
      pending.set(dependent, pending.get(dependent)! - 1);
    }
  }
  const blocked = entries.filter(({ node }) => !done.has(node.id)).map(({ node }) => node);
  return { order, blocked };
}
