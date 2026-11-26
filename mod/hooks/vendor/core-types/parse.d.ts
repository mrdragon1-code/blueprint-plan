import { type Blueprint, type Diagnostic, type Path } from './schema.ts';
export interface SourcePosition {
    line: number;
    column: number;
}
export interface ParseResult {
    /** Assente se ci sono errori di struttura. */
    blueprint?: Blueprint;
    diagnostics: Diagnostic[];
    /** Posizione nel sorgente del percorso dato, o del suo antenato più vicino che esiste. */
    locate: (path: Path) => SourcePosition | undefined;
}
export declare function parse(source: string): ParseResult;
