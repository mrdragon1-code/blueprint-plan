import { readFileSync } from 'node:fs';
import { parse, type Blueprint } from '../src/index.ts';

export const EXAMPLES = ['todo-app', 'saas'] as const;

export function readExample(name: (typeof EXAMPLES)[number]): string {
  return readFileSync(new URL(`../../../examples/${name}.blueprint.yaml`, import.meta.url), 'utf8');
}

/** Analizza un YAML che deve essere strutturalmente valido. */
export function load(source: string): Blueprint {
  const result = parse(source);
  if (!result.blueprint) {
    throw new Error(`Parse fallito: ${result.diagnostics.map((d) => d.message).join(' | ')}`);
  }
  return result.blueprint;
}

/** Costruisce un blueprint minimo con i nodi dati in YAML (già indentati per stare sotto `nodes:`). */
export function withNodes(nodesYaml: string): string {
  return `version: 1\nproject:\n  name: Test\nnodes:\n${nodesYaml}`;
}
