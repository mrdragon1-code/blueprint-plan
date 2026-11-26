import { type EditOp } from './edit.ts';
import { type BlueprintNode } from './schema.ts';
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
/** Le proposte per il blueprint `source`, le più gravi per prime. Un YAML illeggibile non ne ha. */
export declare function advise(source: string): AdviceResult;
/**
 * L'ordine proposto per dei fratelli: per priorità, poi per rank, poi come sono; ma un nodo viene sempre
 * dopo i fratelli da cui dipende, e questi prendono l'urgenza di chi li aspetta.
 * `undefined` se le dipendenze tra fratelli formano un ciclo.
 */
export declare function siblingOrder(siblings: BlueprintNode[]): BlueprintNode[] | undefined;
