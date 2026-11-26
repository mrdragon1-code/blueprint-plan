import type { EditOp } from './edit.ts';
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
export declare const MAX_REQUEST_CHARS = 200000;
/** Lo schema che Claude deve rispettare (`--json-schema`): solo aggiunte e modifiche, mai eliminazioni. */
export declare const CLAUDE_SCHEMA: {
    readonly type: 'object';
    readonly additionalProperties: false;
    readonly required: readonly ['proposals', 'notes'];
    readonly properties: {
        readonly proposals: {
            readonly type: 'array';
            readonly maxItems: 8;
            readonly items: {
                readonly type: 'object';
                readonly additionalProperties: false;
                readonly required: readonly ['title', 'rationale', 'changes'];
                readonly properties: {
                    readonly title: {
                        readonly type: 'string';
                        readonly description: 'Cosa fa la proposta, in poche parole, con un verbo.';
                    };
                    readonly rationale: {
                        readonly type: 'string';
                        readonly description: 'Perché serve, in una o due frasi.';
                    };
                    readonly changes: {
                        readonly type: 'array';
                        readonly minItems: 1;
                        readonly items: {
                            readonly type: 'object';
                            readonly additionalProperties: false;
                            readonly required: readonly ['action', 'id'];
                            readonly properties: {
                                readonly action: {
                                    readonly enum: readonly ['update', 'add_child'];
                                };
                                readonly id: {
                                    readonly type: 'string';
                                    readonly description: 'update: ID del nodo da modificare. add_child: ID del genitore, o stringa vuota per la radice.';
                                };
                                readonly new_id: {
                                    readonly type: 'string';
                                    readonly description: 'Solo add_child: ID del nodo nuovo, con il prefisso del genitore.';
                                };
                                readonly title: {
                                    readonly type: 'string';
                                };
                                readonly type: {
                                    readonly enum: readonly ["epic", "feature", "requirement", "constraint", "decision", "question"];
                                };
                                readonly priority: {
                                    readonly enum: readonly ["must", "should", "could", "wont"];
                                };
                                readonly description: {
                                    readonly type: 'string';
                                };
                                readonly acceptance: {
                                    readonly type: 'array';
                                    readonly items: {
                                        readonly type: 'string';
                                    };
                                };
                                readonly depends_on: {
                                    readonly type: 'array';
                                    readonly items: {
                                        readonly type: 'string';
                                    };
                                };
                            };
                        };
                    };
                };
            };
        };
        readonly notes: {
            readonly type: 'array';
            readonly items: {
                readonly type: 'string';
            };
            readonly description: 'Suggerimenti che non sono modifiche al blueprint, per esempio sul piano.';
        };
    };
};
/** Le regole fisse per Claude, aggiunte al suo prompt di sistema. */
export declare const CLAUDE_SYSTEM: string;
/** Il testo della richiesta per il compito scelto. */
export declare function claudePrompt(request: ClaudeRequest): string;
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
/**
 * Controlla la risposta di Claude rispetto al blueprint `source`: ogni proposta viene tradotta in
 * operazioni del core e simulata. Si tiene solo ciò che si applica senza aggiungere errori.
 */
export declare function checkClaudeAnswer(output: unknown, source: string): ClaudeAnswer;
