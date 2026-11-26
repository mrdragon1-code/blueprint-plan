import { type NodeType, type Priority, type Status } from './schema.ts';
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
{
    kind: 'add';
    parentId?: string;
    afterId?: string;
    node: NewNode;
} | {
    kind: 'update';
    id: string;
    patch: NodePatch;
}
/** Cambia l'ID e riscrive i `depends_on` che lo citano. */
 | {
    kind: 'rename';
    id: string;
    newId: string;
} | {
    kind: 'move';
    id: string;
    how: MoveDirection;
}
/** Toglie il nodo con i suoi figli e ripulisce i `depends_on` che puntavano a loro. */
 | {
    kind: 'delete';
    id: string;
}
/**
 * Mette i figli di `parentId` (i nodi radice se manca) nell'ordine di `order`, che deve contenere
 * tutti e soli i loro ID. I commenti restano attaccati ai loro nodi.
 */
 | {
    kind: 'reorder';
    parentId?: string;
    order: string[];
};
export type EditErrorCode = 'unparseable' | 'not-found' | 'ambiguous-id' | 'invalid-id' | 'duplicate-id' | 'unknown-dependency' | 'invalid-value' | 'at-edge';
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
export type EditResult = {
    ok: true;
    source: string;
    id: string;
    changes: EditChanges;
} | {
    ok: false;
    source: string;
    error: EditError;
};
/** Propone un ID libero: il prefisso del genitore più lo slug del titolo (`CORE.LOGIN`), con `-2`, `-3` se serve. */
export declare function suggestId(source: string, title: string, parentId?: string): string;
/** Applica un'operazione al sorgente. Non valida il risultato: lo fa `compile` sul nuovo sorgente. */
export declare function edit(source: string, op: EditOp): EditResult;
