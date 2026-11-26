import { type RenderOptions } from './render.ts';
import type { Blueprint, Diagnostic } from './schema.ts';
export * from './schema.ts';
export { parse, type ParseResult, type SourcePosition } from './parse.ts';
export { validate, dependencyOrder, dependencyCycles, type DependencyOrder } from './validate.ts';
export { render, hashSource, extractSourceHash, safeSourcePath, HASH_MARKER, type RenderOptions } from './render.ts';
export { coverage, citedIds, type Coverage, type CoverageItem } from './coverage.ts';
export { advise, siblingOrder, type Advice, type AdviceOption, type AdviceResult, type AdviceRule } from './advise.ts';
export { CLAUDE_SCHEMA, CLAUDE_SYSTEM, MAX_REQUEST_CHARS, checkClaudeAnswer, claudePrompt, type ClaudeAnswer, type ClaudeProposal, type ClaudeRejected, type ClaudeRequest, type ClaudeTask, } from './claude.ts';
export { renderArchitecture, type ArchitectureOptions } from './architecture.ts';
export { edit, suggestId, type EditChanges, type EditError, type EditErrorCode, type EditOp, type EditResult, type MoveDirection, type NewNode, type NodePatch, } from './edit.ts';
export interface CompileResult {
    /** Vero se non ci sono errori (gli avvisi sono ammessi). */
    ok: boolean;
    blueprint?: Blueprint;
    /** Diagnostica di parse e validazione, con riga e colonna quando note. */
    diagnostics: Diagnostic[];
    /** Presente solo se `ok`. */
    markdown?: string;
    sourceHash: string;
}
/** Parse, validazione e render in un solo passo. */
export declare function compile(source: string, options?: Omit<RenderOptions, 'sourceHash'>): CompileResult;
