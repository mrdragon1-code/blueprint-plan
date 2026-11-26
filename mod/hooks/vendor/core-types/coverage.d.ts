import { type Blueprint, type NodeType } from './schema.ts';
export interface CoverageItem {
    id: string;
    title: string;
    type: NodeType;
}
export interface Coverage {
    /** I Must che il piano deve citare, in ordine di documento. */
    required: CoverageItem[];
    covered: CoverageItem[];
    missing: CoverageItem[];
}
/**
 * Gli ID citati in un testo, come token interi: `CORE` non è citato da `CORE.LOGIN`,
 * né `CORE.LOGIN` da `CORE.LOGIN2`. Valgono anche:
 * - il token senza il punto finale di una frase (e quello con, per un ID che finisce con `.`);
 * - le parti di un composto con trattini (`CORE.LOGIN-CORE.SIGNUP`, `CORE.LOGIN-style`).
 * Non vale un token dentro un percorso o un URL (preceduto da `/` o `\`).
 */
export declare function citedIds(text: string): Set<string>;
/**
 * Un Must conta se è lavoro ancora da fare (non `done`) e non ha discendenti Must: un epic Must
 * conta attraverso i suoi figli Must, così citare l'epic non copre tutto. Un Must conta come coperto
 * se il piano cita lui o uno dei suoi discendenti.
 */
export declare function coverage(blueprint: Blueprint, planText: string): Coverage;
