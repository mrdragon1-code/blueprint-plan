import { describe, expect, it } from 'vitest';

import { advise, parse, siblingOrder, validate, type Advice, type AdviceRule } from '../src/index.ts';

const header = `version: 1
project:
  name: Prova
nodes:
`;

const only = (source: string, rule: AdviceRule): Advice[] => advise(source).advice.filter((a) => a.rule === rule);
const one = (source: string, rule: AdviceRule): Advice => {
  const found = only(source, rule);
  expect(found).toHaveLength(1);
  return found[0]!;
};
const codes = (source: string) => {
  const parsed = parse(source);
  return parsed.blueprint ? validate(parsed.blueprint).map((d) => d.code) : ['unparseable'];
};
const ids = (source: string) => parse(source).blueprint!.nodes.map((n) => n.id);

describe('advise', () => {
  it('non propone nulla per uno YAML illeggibile o per un blueprint in ordine', () => {
    expect(advise('nodes: [').advice).toEqual([]);
    const clean = `${header}  - id: A
    type: requirement
    title: Uno
    priority: must
    acceptance: [Funziona]
  - id: B
    type: requirement
    title: Due
    priority: could
`;
    expect(advise(clean)).toEqual({ advice: [], errors: 0, warnings: 0 });
  });

  it('figlio più importante del genitore: alza il genitore o fa ereditare il figlio', () => {
    const source = `${header}  - id: P
    type: epic
    title: Genitore
    priority: could
    children:
      # commento da conservare
      - id: P.C
        type: requirement
        title: Figlio
        priority: should
`;
    const a = one(source, 'child-priority-higher');
    expect(a.nodeIds).toEqual(['P.C', 'P']);
    expect(a.options.map((o) => o.label)).toEqual(['Alza P a Should', 'P.C eredita la priorità del genitore (Could)']);
    for (const option of a.options) {
      expect(codes(option.source)).not.toContain('child-priority-higher');
      expect(option.source).toContain('# commento da conservare');
      expect(option.warnings).toBe(advise(source).warnings - 1);
    }
  });

  it('dipendenza meno importante: alza anche gli antenati, abbassa o toglie la dipendenza', () => {
    const source = `${header}  - id: A
    type: requirement
    title: Importante
    priority: must
    acceptance: [Ok]
    depends_on: [S.D]
  - id: S
    type: feature
    title: Contenitore
    priority: could
    children:
      - id: S.D
        type: requirement
        title: Dipendenza
`;
    const a = one(source, 'dependency-priority');
    expect(a.nodeIds).toEqual(['A', 'S.D']);
    expect(a.options.map((o) => o.label)).toEqual([
      'Alza S.D a Must (e S)',
      'Abbassa A a Could',
      'Togli la dipendenza di A da S.D',
    ]);
    const raised = parse(a.options[0]!.source).blueprint!;
    expect(raised.nodes[1]!.priority).toBe('must');
    expect(raised.nodes[1]!.children[0]!.priority).toBe('must');
    expect(codes(a.options[0]!.source)).not.toContain('child-priority-higher');
    expect(parse(a.options[2]!.source).blueprint!.nodes[0]!.depends_on).toEqual([]);
  });

  it('non segnala le dipendenze già fatte o da nodi fatti', () => {
    const source = `${header}  - id: A
    type: requirement
    title: Uno
    priority: must
    acceptance: [Ok]
    depends_on: [B]
  - id: B
    type: requirement
    title: Due
    priority: could
    status: done
`;
    expect(only(source, 'dependency-priority')).toEqual([]);
  });

  it('ciclo: propone di togliere prima la dipendenza verso il nodo meno importante', () => {
    const source = `${header}  - id: A
    type: requirement
    title: Uno
    priority: must
    acceptance: [Ok]
    depends_on: [B]
  - id: B
    type: requirement
    title: Due
    priority: must
    acceptance: [Ok]
    depends_on: [C]
  - id: C
    type: requirement
    title: Tre
    priority: could
    depends_on: [A]
`;
    const a = one(source, 'dependency-cycle');
    expect(a.nodeIds).toEqual(['A', 'B', 'C']);
    expect(a.options[0]!.label).toBe('Togli la dipendenza di B da C');
    for (const option of a.options) {
      expect(option.errors).toBe(0);
      expect(codes(option.source)).not.toContain('dependency-cycle');
    }
  });

  it('nodo fatto con dipendenze aperte: riporta il nodo o chiude le dipendenze', () => {
    const source = `${header}  - id: A
    type: requirement
    title: Uno
    status: done
    depends_on: [B, C]
  - id: B
    type: requirement
    title: Due
  - id: C
    type: requirement
    title: Tre
    status: done
`;
    const a = one(source, 'done-with-open-dependencies');
    expect(a.nodeIds).toEqual(['A', 'B']);
    expect(a.options.map((o) => o.label)).toEqual(['Riporta A a «concordato»', 'Segna come fatto B']);
    expect(parse(a.options[1]!.source).blueprint!.nodes[1]!.status).toBe('done');
  });

  it('fratelli fuori ordine: priorità, rank, poi dipendenze tra fratelli prima di tutto', () => {
    const source = `${header}  - id: LOW
    type: requirement
    title: Basso
    priority: could
  - id: HIGH2
    type: requirement
    title: Alto con rank 2
    priority: should
    rank: 2
  - id: HIGH1
    type: requirement
    title: Alto con rank 1
    priority: should
    rank: 1
  - id: BASE
    type: requirement
    title: Base di HIGH1
    priority: should
    rank: 3
`;
    const withDep = source.replace('    rank: 1\n', '    rank: 1\n    depends_on: [BASE]\n');
    const a = one(withDep, 'sibling-order');
    expect(a.message).toContain('Ordine proposto: BASE, HIGH1, HIGH2, LOW.');
    expect(ids(a.options[0]!.source)).toEqual(['BASE', 'HIGH1', 'HIGH2', 'LOW']);
    expect(ids(one(source, 'sibling-order').options[0]!.source)).toEqual(['HIGH1', 'HIGH2', 'BASE', 'LOW']);
  });

  it('siblingOrder rifiuta un ciclo tra fratelli', () => {
    const blueprint = parse(`${header}  - id: A
    type: requirement
    title: Uno
    depends_on: [B]
  - id: B
    type: requirement
    title: Due
    depends_on: [A]
`).blueprint!;
    expect(siblingOrder(blueprint.nodes)).toBeUndefined();
  });

  it('rank ripetuti tra fratelli della stessa priorità: li rinumera', () => {
    const source = `${header}  - id: A
    type: requirement
    title: Uno
    rank: 2
  - id: B
    type: requirement
    title: Due
    rank: 2
  - id: C
    type: requirement
    title: Tre
    rank: 5
`;
    const a = one(source, 'duplicate-rank');
    expect(a.options[0]!.label).toBe('Rinumera: A = 1, B = 2, C = 3');
    expect(parse(a.options[0]!.source).blueprint!.nodes.map((n) => n.rank)).toEqual([1, 2, 3]);
  });

  it('segnala ciò che serve scrivere (Claude) e le domande aperte, senza correzioni', () => {
    const source = `${header}  - id: E
    type: epic
    title: Vuoto
    priority: should
  - id: M
    type: requirement
    title: Senza criteri
    priority: must
    children:
      - id: M.Q
        type: question
        title: Quale database?
`;
    const result = advise(source).advice;
    const byRule = (rule: AdviceRule) => result.find((a) => a.rule === rule)!;
    expect(byRule('epic-without-children')).toMatchObject({ nodeIds: ['E'], options: [], needsClaude: true });
    expect(byRule('must-without-acceptance')).toMatchObject({ nodeIds: ['M'], options: [], needsClaude: true });
    expect(byRule('open-question-under-must')).toMatchObject({ nodeIds: ['M.Q'], options: [], needsClaude: false });
  });

  it('scarta le correzioni che non si applicano (ID duplicato)', () => {
    const source = `${header}  - id: P
    type: epic
    title: Genitore
    priority: could
    children:
      - id: X
        type: requirement
        title: Figlio
        priority: must
        acceptance: [Ok]
  - id: X
    type: requirement
    title: Doppione
`;
    // Ogni correzione tocca P o X; quelle su X sono ambigue, quella su P si applica.
    const a = one(source, 'child-priority-higher');
    expect(a.options.map((o) => o.label)).toEqual(['Alza P a Must']);
  });

  it('non propone correzioni che toccano un ID ripetuto', () => {
    const source = `${header}  - id: X
    type: requirement
    title: Primo
    rank: 1
  - id: Y
    type: requirement
    title: Secondo
    rank: 1
  - id: X
    type: requirement
    title: Doppione
`;
    // Rinumerare toccherebbe X, che è ripetuto: la proposta sparisce invece di colpire il nodo sbagliato.
    expect(only(source, 'duplicate-rank')).toEqual([]);
    expect(only(source, 'sibling-order')).toEqual([]);
  });

  it('il riordino è una sola modifica anche con molti fratelli', () => {
    const many = Array.from(
      { length: 120 },
      (_, i) => `  - id: N${i}
    type: requirement
    title: Nodo ${i}
    priority: ${i < 60 ? 'could' : 'should'}
`,
    ).join('');
    const started = performance.now();
    const a = one(`${header}${many}`, 'sibling-order');
    expect(a.options[0]!.ops).toHaveLength(1);
    expect(ids(a.options[0]!.source).slice(0, 2)).toEqual(['N60', 'N61']);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it('id stabili e un elenco per gravità', () => {
    const source = `${header}  - id: A
    type: requirement
    title: Uno
    priority: could
    depends_on: [A]
  - id: E
    type: epic
    title: Vuoto
`;
    const rules = advise(source).advice.map((a) => a.rule);
    expect(rules[0]).toBe('dependency-cycle');
    expect(rules.at(-1)).toBe('epic-without-children');
    expect(advise(source).advice.map((a) => a.id)).toEqual(advise(source).advice.map((a) => a.id));
  });
});
