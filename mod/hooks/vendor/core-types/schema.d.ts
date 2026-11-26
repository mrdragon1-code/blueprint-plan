export declare const SCHEMA_VERSION = 1;
export declare const NODE_TYPES: readonly ['epic', 'feature', 'requirement', 'constraint', 'decision', 'question'];
export type NodeType = (typeof NODE_TYPES)[number];
/** Priorità MoSCoW, dalla più alta alla più bassa. */
export declare const PRIORITIES: readonly ['must', 'should', 'could', 'wont'];
export type Priority = (typeof PRIORITIES)[number];
export declare const STATUSES: readonly ['idea', 'agreed', 'done'];
export type Status = (typeof STATUSES)[number];
/** Priorità di un nodo di primo livello che non la dichiara. */
export declare const DEFAULT_PRIORITY: Priority;
export declare const DEFAULT_STATUS: Status;
/** Formato degli ID: lettera iniziale, poi lettere, cifre, `_`, `-` o `.`. */
export declare const ID_PATTERN: RegExp;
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
export type DiagnosticCode = 'yaml-syntax' | 'invalid-structure' | 'unsupported-version' | 'missing-field' | 'invalid-value' | 'invalid-id' | 'unknown-key' | 'duplicate-id' | 'unknown-dependency' | 'dependency-cycle' | 'child-priority-higher' | 'must-without-acceptance' | 'open-question-under-must';
export type Lang = 'it' | 'en';
export declare const DEFAULT_LANG: Lang;
/** Indice della priorità: 0 = must (la più alta). */
export declare function priorityRank(priority: Priority): number;
/** Percorso leggibile: `['nodes', 0, 'id']` diventa `nodes[0].id`. */
export declare function formatPath(path: Path): string;
/** Visita in profondità, in ordine di documento, con il percorso YAML e il genitore. */
export declare function walk(nodes: BlueprintNode[], visit: (node: BlueprintNode, path: Path, ancestors: BlueprintNode[]) => void): void;
