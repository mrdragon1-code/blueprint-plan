// Tipi del formato blueprint.yaml, versione 1, e del modello normalizzato.

export const SCHEMA_VERSION = 1;

export const NODE_TYPES = ['epic', 'feature', 'requirement', 'constraint', 'decision', 'question'] as const;
export type NodeType = (typeof NODE_TYPES)[number];

/** Priorità MoSCoW, dalla più alta alla più bassa. */
export const PRIORITIES = ['must', 'should', 'could', 'wont'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const STATUSES = ['idea', 'agreed', 'done'] as const;
export type Status = (typeof STATUSES)[number];

/** Priorità di un nodo di primo livello che non la dichiara. */
export const DEFAULT_PRIORITY: Priority = 'should';
export const DEFAULT_STATUS: Status = 'idea';

/** Formato degli ID: lettera iniziale, poi lettere, cifre, `_`, `-` o `.`. */
export const ID_PATTERN = /^[A-Za-z][A-Za-z0-9_.-]*$/;

export interface Project {
  name: string;
  vision?: string;
  context?: string;
  constraints: string[];
  non_goals: string[];
}

/**
 * Nodo normalizzato: i campi facoltativi del YAML hanno già il loro valore.
 * `priority` è quella effettiva (ereditata dal genitore se non dichiarata);
 * `priorityDeclared` dice se era scritta nel file.
 */
export interface BlueprintNode {
  id: string;
  type: NodeType;
  title: string;
  priority: Priority;
  priorityDeclared: boolean;
  rank?: number;
  description?: string;
  acceptance: string[];
  depends_on: string[];
  status: Status;
  children: BlueprintNode[];
}

export interface Blueprint {
  version: typeof SCHEMA_VERSION;
  project: Project;
  nodes: BlueprintNode[];
}

export type Severity = 'error' | 'warning';

/** Percorso nel documento YAML, per esempio `['nodes', 0, 'children', 2, 'id']`. */
export type Path = (string | number)[];

export interface Diagnostic {
  severity: Severity;
  code: DiagnosticCode;
  message: string;
  path: Path;
  nodeId?: string;
  /** Riga e colonna a base 1, quando la posizione nel sorgente è nota. */
  line?: number;
  column?: number;
}

export type DiagnosticCode =
  // parse
  | 'yaml-syntax'
  | 'invalid-structure'
  | 'unsupported-version'
  | 'missing-field'
  | 'invalid-value'
  | 'invalid-id'
  | 'unknown-key'
  // validate: errori
  | 'duplicate-id'
  | 'unknown-dependency'
  | 'dependency-cycle'
  // validate: avvisi
  | 'child-priority-higher'
  | 'must-without-acceptance'
  | 'open-question-under-must';

export type Lang = 'it' | 'en';
export const DEFAULT_LANG: Lang = 'it';

/** Indice della priorità: 0 = must (la più alta). */
export function priorityRank(priority: Priority): number {
  return PRIORITIES.indexOf(priority);
}

/** Percorso leggibile: `['nodes', 0, 'id']` diventa `nodes[0].id`. */
export function formatPath(path: Path): string {
  return path.reduce<string>((acc, part) => (typeof part === 'number' ? `${acc}[${part}]` : acc ? `${acc}.${part}` : part), '');
}

/** Visita in profondità, in ordine di documento, con il percorso YAML e il genitore. */
export function walk(
  nodes: BlueprintNode[],
  visit: (node: BlueprintNode, path: Path, ancestors: BlueprintNode[]) => void,
): void {
  const go = (list: BlueprintNode[], base: Path, ancestors: BlueprintNode[]): void => {
    list.forEach((node, i) => {
      const path: Path = [...base, i];
      visit(node, path, ancestors);
      go(node.children, [...path, 'children'], [...ancestors, node]);
    });
  };
  go(nodes, ['nodes'], []);
}
