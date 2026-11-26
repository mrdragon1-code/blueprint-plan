import { type Blueprint, type BlueprintNode, type Diagnostic } from './schema.ts';
/**
 * I cicli di dipendenze, uno per componente, come percorsi chiusi: `['A', 'B', 'A']`.
 * Ogni percorso parte dal suo primo nodo in ordine di documento.
 */
export declare function dependencyCycles(blueprint: Blueprint): string[][];
export declare function validate(blueprint: Blueprint): Diagnostic[];
export interface DependencyOrder {
    /** Ordine suggerito: ogni nodo viene dopo quelli da cui dipende; a parità, ordine di documento. */
    order: BlueprintNode[];
    /** Nodi che stanno in un ciclo o dipendono da un ciclo, quindi non ordinabili. */
    blocked: BlueprintNode[];
}
/** Ordine topologico stabile di tutti i nodi. Le dipendenze verso ID inesistenti sono ignorate. */
export declare function dependencyOrder(blueprint: Blueprint): DependencyOrder;
