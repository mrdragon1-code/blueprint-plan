import { type EditError, type EditOp } from './edit.ts';
import { type Blueprint, type BlueprintNode } from './schema.ts';
export type AdviceRule = 'dependency-cycle' | 'child-priority-higher' | 'dependency-priority' | 'done-with-open-dependencies' | 'sibling-order' | 'duplicate-rank' | 'must-without-acceptance' | 'epic-without-children' | 'open-question-under-must';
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
export interface Counts {
    errors: number;
    warnings: number;
}
/** Errori e avvisi di un sorgente; `undefined` se lo YAML non si legge. */
export declare function counts(source: string): Counts | undefined;
/** Gli ID che compaiono più di una volta: una modifica per ID colpirebbe un nodo a caso. */
export declare function repeatedIds(blueprint: Blueprint): Set<string>;
export type TryResult = {
    ok: true;
    source: string;
    errors: number;
    warnings: number;
} | {
    ok: false;
    reason: 'repeated-id';
    id: string;
} | {
    ok: false;
    reason: 'not-applicable';
    error: EditError;
} | {
    ok: false;
    reason: 'no-change' | 'more-errors';
};
/**
 * Applica le modifiche in ordine, senza scrivere nulla. Fallisce se una tocca un ID ripetuto,
 * se non si applica, se non cambia nulla o se aggiunge errori.
 */
export declare function tryOps(source: string, ops: EditOp[], before: Counts, repeated: ReadonlySet<string>): TryResult;
/** Le proposte per il blueprint `source`, le più gravi per prime. Un YAML illeggibile non ne ha. */
export declare function advise(source: string): AdviceResult;
/**
 * L'ordine proposto per dei fratelli: per priorità, poi per rank, poi come sono; ma un nodo viene sempre
 * dopo i fratelli da cui dipende, e questi prendono l'urgenza di chi li aspetta.
 * `undefined` se le dipendenze tra fratelli formano un ciclo.
 */
export declare function siblingOrder(siblings: BlueprintNode[]): BlueprintNode[] | undefined;
