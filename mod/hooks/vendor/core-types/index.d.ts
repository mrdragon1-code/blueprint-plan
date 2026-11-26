import { type RenderOptions } from './render.ts';
import type { Blueprint, Diagnostic } from './schema.ts';
export * from './schema.ts';
export { parse, type ParseResult, type SourcePosition } from './parse.ts';
export { validate, dependencyOrder, type DependencyOrder } from './validate.ts';
export { render, hashSource, extractSourceHash, HASH_MARKER, type RenderOptions } from './render.ts';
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
