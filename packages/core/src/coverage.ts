// Copertura di un piano: quali requisiti Must del blueprint il testo del piano cita, e quali no.

import { walk, type Blueprint, type BlueprintNode, type NodeType } from './schema.ts';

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

/** Domande e decisioni non sono lavoro da pianificare: come nella matrice delle priorità. */
const isWork = (node: BlueprintNode): boolean => node.type !== 'question' && node.type !== 'decision';
const isMustWork = (node: BlueprintNode): boolean => node.priority === 'must' && isWork(node);

const descendants = (node: BlueprintNode): BlueprintNode[] => node.children.flatMap((c) => [c, ...descendants(c)]);

/**
 * Gli ID citati in un testo, come token interi: `CORE` non è citato da `CORE.LOGIN`,
 * né `CORE.LOGIN` da `CORE.LOGIN2`. Valgono anche:
 * - il token senza il punto finale di una frase (e quello con, per un ID che finisce con `.`);
 * - le parti di un composto con trattini (`CORE.LOGIN-CORE.SIGNUP`, `CORE.LOGIN-style`).
 * Non vale un token dentro un percorso o un URL (preceduto da `/` o `\`).
 */
export function citedIds(text: string): Set<string> {
  const ids = new Set<string>();
  for (const match of text.matchAll(/[A-Za-z][A-Za-z0-9_.-]*/g)) {
    const before = text[match.index - 1];
    if (before === '/' || before === '\\') continue;
    const token = match[0];
    const variants = [token, token.replace(/[._-]+$/, '')];
    if (token.includes('-')) variants.push(...token.split('-').map((part) => part.replace(/[._]+$/, '')));
    for (const v of variants) if (/^[A-Za-z]/.test(v)) ids.add(v);
  }
  return ids;
}

/**
 * Un Must conta se è lavoro ancora da fare (non `done`) e non ha discendenti Must: un epic Must
 * conta attraverso i suoi figli Must, così citare l'epic non copre tutto. Un Must conta come coperto
 * se il piano cita lui o uno dei suoi discendenti.
 */
export function coverage(blueprint: Blueprint, planText: string): Coverage {
  const cited = citedIds(planText);
  const required: CoverageItem[] = [];
  const covered: CoverageItem[] = [];
  const missing: CoverageItem[] = [];
  walk(blueprint.nodes, (node) => {
    if (!isMustWork(node) || node.status === 'done') return;
    const below = descendants(node);
    if (below.some(isMustWork)) return;
    const item: CoverageItem = { id: node.id, title: node.title, type: node.type };
    required.push(item);
    if (cited.has(node.id) || below.some((d) => cited.has(d.id))) covered.push(item);
    else missing.push(item);
  });
  return { required, covered, missing };
}
