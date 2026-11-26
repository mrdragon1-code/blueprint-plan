import { type Blueprint, type Lang } from './schema.ts';
export interface RenderOptions {
    lang?: Lang;
    /** Hash della sorgente, da `hashSource`. Se manca, l'intestazione non lo riporta. */
    sourceHash?: string;
    /** Nome del file sorgente mostrato nell'intestazione. */
    sourcePath?: string;
}
/** Marcatore leggibile dalla mod per capire se il Markdown è aggiornato rispetto allo YAML. */
export declare const HASH_MARKER = "blueprint-source-sha256";
/** Il percorso finisce in un commento HTML e in un codice inline: niente `-->`, backtick o a capo. */
export declare function safeSourcePath(path: string | undefined): string;
export declare function render(blueprint: Blueprint, options?: RenderOptions): string;
/** Legge l'hash della sorgente dall'intestazione di un Markdown generato. */
export declare function extractSourceHash(markdown: string): string | undefined;
/** SHA-256 esadecimale della sorgente, con i fine riga normalizzati (CRLF → LF). */
export declare function hashSource(source: string): string;
