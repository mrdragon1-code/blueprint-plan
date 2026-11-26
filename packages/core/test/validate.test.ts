import { describe, expect, it } from 'vitest';
import { compile, dependencyOrder, validate } from '../src/index.ts';
import { load, withNodes } from './helpers.ts';

const check = (nodesYaml: string) => validate(load(withNodes(nodesYaml)));
const summary = (nodesYaml: string) => check(nodesYaml).map((d) => `${d.severity}:${d.code}:${d.nodeId}`);

describe('validate: errori', () => {
  it('nessuna diagnostica su un blueprint corretto', () => {
    expect(
      check(`
  - { id: A, type: epic, title: A }
  - { id: B, type: epic, title: B, depends_on: [A] }
`),
    ).toEqual([]);
  });

  it('ID duplicati, anche tra livelli diversi', () => {
    const diagnostics = check(`
  - id: A
    type: epic
    title: A
    children:
      - { id: A, type: feature, title: A2 }
`);
    expect(diagnostics).toEqual([
      {
        severity: 'error',
        code: 'duplicate-id',
        message: 'ID duplicato "A": è già usato in nodes[0].',
        path: ['nodes', 0, 'children', 0, 'id'],
        nodeId: 'A',
      },
    ]);
  });

  it('dipendenze verso nodi inesistenti', () => {
    const [d] = check('  - { id: A, type: epic, title: A, depends_on: [X] }\n');
    expect(d).toMatchObject({ severity: 'error', code: 'unknown-dependency', path: ['nodes', 0, 'depends_on', 0] });
    expect(d!.message).toBe('"A" dipende da "X", che non esiste.');
  });

  it('cicli diretti, indiretti e autodipendenze', () => {
    const diagnostics = check(`
  - { id: A, type: epic, title: A, depends_on: [C] }
  - { id: B, type: epic, title: B, depends_on: [A] }
  - { id: C, type: epic, title: C, depends_on: [B] }
  - { id: D, type: epic, title: D, depends_on: [D] }
  - { id: E, type: epic, title: E, depends_on: [A] }
`);
    expect(diagnostics.map((d) => d.message).sort()).toEqual([
      'Ciclo di dipendenze: A → C → B → A.',
      'Ciclo di dipendenze: D → D.',
    ]);
    expect(diagnostics.every((d) => d.code === 'dependency-cycle' && d.severity === 'error')).toBe(true);
  });

  it('trova i cicli anche passando per un ID duplicato', () => {
    const codes = check(`
  - { id: A, type: epic, title: A }
  - { id: B, type: epic, title: B, depends_on: [A] }
  - { id: A, type: epic, title: A2, depends_on: [B] }
`).map((d) => d.code);
    expect(codes).toEqual(['duplicate-id', 'dependency-cycle']);
  });

  it('compile aggiunge riga e colonna e non produce Markdown se ci sono errori', () => {
    const result = compile(withNodes('  - id: A\n    type: epic\n    title: A\n    depends_on: [Z]\n'));
    expect(result.ok).toBe(false);
    expect(result.markdown).toBeUndefined();
    expect(result.diagnostics).toMatchObject([{ code: 'unknown-dependency', line: 8, column: 18 }]);
  });
});

describe('validate: avvisi', () => {
  it('figlio con priorità più alta del genitore', () => {
    expect(
      summary(`
  - id: A
    type: epic
    title: A
    priority: could
    children:
      - { id: B, type: feature, title: B, priority: must, acceptance: [ok] }
      - { id: C, type: feature, title: C, priority: wont }
      - { id: D, type: feature, title: D }
`),
    ).toEqual(['warning:child-priority-higher:B']);
  });

  it('must senza acceptance solo su requirement e feature foglia', () => {
    expect(
      summary(`
  - id: E
    type: epic
    title: E
    priority: must
    children:
      - { id: R, type: requirement, title: R }
      - { id: F, type: feature, title: F, acceptance: [ok] }
      - { id: K, type: constraint, title: K }
      - id: P
        type: feature
        title: P
        children:
          - { id: P1, type: requirement, title: P1, acceptance: [ok] }
      - id: Z
        type: feature
        title: Solo domande e decisioni sotto
        children:
          - { id: Z1, type: question, title: Z1, status: agreed }
          - { id: Z2, type: decision, title: Z2 }
  - { id: S, type: requirement, title: S, priority: should }
`),
    ).toEqual(['warning:must-without-acceptance:R', 'warning:must-without-acceptance:Z']);
  });

  it('question aperta su un must o sotto un must', () => {
    expect(
      summary(`
  - id: E
    type: epic
    title: E
    priority: must
    children:
      - { id: Q1, type: question, title: Aperta }
      - { id: Q2, type: question, title: Risolta, status: agreed }
      - { id: Q3, type: question, title: Declassata, priority: could }
  - { id: Q4, type: question, title: Top, priority: must }
  - { id: Q5, type: question, title: Should }
`),
    ).toEqual([
      'warning:open-question-under-must:Q1',
      'warning:open-question-under-must:Q3',
      'warning:open-question-under-must:Q4',
    ]);
  });

  it('gli avvisi non bloccano compile', () => {
    const result = compile(withNodes('  - { id: R, type: requirement, title: R, priority: must }\n'));
    expect(result.ok).toBe(true);
    expect(result.markdown).toContain('[R] R');
    expect(result.diagnostics).toMatchObject([{ severity: 'warning', code: 'must-without-acceptance', line: 5 }]);
  });
});

describe('dependencyOrder', () => {
  it('ordina prima le dipendenze, stabile rispetto al documento', () => {
    const bp = load(
      withNodes(`
  - { id: C, type: epic, title: C, depends_on: [B, A] }
  - { id: A, type: epic, title: A }
  - { id: B, type: epic, title: B, depends_on: [A, A] }
  - { id: D, type: epic, title: D }
`),
    );
    const { order, blocked } = dependencyOrder(bp);
    expect(order.map((n) => n.id)).toEqual(['A', 'B', 'C', 'D']);
    expect(blocked).toEqual([]);
  });

  it('esclude i nodi in un ciclo e quelli che ne dipendono', () => {
    const bp = load(
      withNodes(`
  - { id: A, type: epic, title: A, depends_on: [B] }
  - { id: B, type: epic, title: B, depends_on: [A] }
  - { id: C, type: epic, title: C, depends_on: [A] }
  - { id: D, type: epic, title: D, depends_on: [MISSING] }
`),
    );
    const { order, blocked } = dependencyOrder(bp);
    expect(order.map((n) => n.id)).toEqual(['D']);
    expect(blocked.map((n) => n.id)).toEqual(['A', 'B', 'C']);
  });
});
