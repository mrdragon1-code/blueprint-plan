import { describe, expect, it } from 'vitest';
import { parse } from '../src/index.ts';
import { load, withNodes } from './helpers.ts';

const codesOf = (source: string): string[] => parse(source).diagnostics.map((d) => d.code);

describe('parse', () => {
  it('normalizza i campi facoltativi', () => {
    const bp = load(
      withNodes(`
  - id: A
    type: epic
    title: "  Titolo  "
`),
    );
    expect(bp.project).toEqual({ name: 'Test', constraints: [], non_goals: [] });
    expect(bp.nodes[0]).toEqual({
      id: 'A',
      type: 'epic',
      title: 'Titolo',
      priority: 'should',
      priorityDeclared: false,
      acceptance: [],
      depends_on: [],
      status: 'idea',
      children: [],
    });
  });

  it('fa ereditare la priorità dai genitori', () => {
    const bp = load(
      withNodes(`
  - id: A
    type: epic
    title: A
    priority: must
    children:
      - id: B
        type: feature
        title: B
        children:
          - { id: C, type: requirement, title: C, priority: could, rank: 2 }
`),
    );
    const b = bp.nodes[0]!.children[0]!;
    expect(b.priority).toBe('must');
    expect(b.priorityDeclared).toBe(false);
    expect(b.children[0]).toMatchObject({ priority: 'could', priorityDeclared: true, rank: 2 });
  });

  it('legge tutti i campi del progetto', () => {
    const bp = load(`version: 1
project:
  name: P
  vision: V
  context: C
  constraints: [x, y]
  non_goals: [z]
nodes: []
`);
    expect(bp.project).toEqual({ name: 'P', vision: 'V', context: 'C', constraints: ['x', 'y'], non_goals: ['z'] });
    expect(bp.nodes).toEqual([]);
  });

  it('segnala YAML non valido con riga e colonna', () => {
    const result = parse('version: 1\nproject: { name: x\nnodes: []\n');
    expect(result.blueprint).toBeUndefined();
    expect(result.diagnostics[0]).toMatchObject({ severity: 'error', code: 'yaml-syntax' });
    expect(result.diagnostics[0]!.line).toBeGreaterThan(0);
  });

  it('segnala le chiavi YAML duplicate come errore di sintassi', () => {
    expect(codesOf('version: 1\nversion: 1\nproject: { name: x }\nnodes: []\n')).toContain('yaml-syntax');
  });

  it('trasforma in diagnostica, senza eccezioni, gli alias YAML che esplodono', () => {
    const levels = ['a: &a [x, x, x, x, x, x, x, x, x, x]'];
    for (let i = 1; i < 8; i++) {
      const prev = String.fromCharCode(96 + i);
      const name = String.fromCharCode(97 + i);
      levels.push(`${name}: &${name} [${Array(10).fill(`*${prev}`).join(', ')}]`);
    }
    const result = parse(`${levels.join('\n')}\n`);
    expect(result.blueprint).toBeUndefined();
    expect(result.diagnostics.map((d) => d.code)).toEqual(['yaml-syntax']);
  });

  it('riduce a una riga titoli e nome del progetto', () => {
    const bp = load(`version: 1
project:
  name: |
    Nome
    lungo
nodes:
  - id: A
    type: epic
    title: >-
      Titolo


      su più righe
`);
    expect(bp.project.name).toBe('Nome lungo');
    expect(bp.nodes[0]!.title).toBe('Titolo su più righe');
  });

  it('rifiuta una radice che non è una mappa', () => {
    expect(codesOf('- a\n- b\n')).toEqual(['invalid-structure']);
    expect(codesOf('')).toEqual(['invalid-structure']);
  });

  it('richiede version 1', () => {
    expect(codesOf('project: { name: x }\nnodes: []\n')).toEqual(['missing-field']);
    expect(codesOf('version: 2\nproject: { name: x }\nnodes: []\n')).toEqual(['unsupported-version']);
    expect(codesOf('version: "1"\nproject: { name: x }\nnodes: []\n')).toEqual(['unsupported-version']);
  });

  it('richiede project.name e nodes', () => {
    expect(codesOf('version: 1\nnodes: []\n')).toEqual(['missing-field']);
    expect(codesOf('version: 1\nproject: {}\nnodes: []\n')).toEqual(['missing-field']);
    expect(codesOf('version: 1\nproject: { name: "  " }\nnodes: []\n')).toEqual(['invalid-value']);
    expect(codesOf('version: 1\nproject: { name: x }\n')).toEqual(['missing-field']);
    expect(codesOf('version: 1\nproject: { name: x }\nnodes: {}\n')).toEqual(['invalid-structure']);
  });

  it('segnala i campi obbligatori mancanti di un nodo', () => {
    const result = parse(withNodes('  - { title: Senza id né tipo }\n'));
    expect(result.blueprint).toBeUndefined();
    expect(result.diagnostics.map((d) => d.message)).toEqual([
      'Manca il campo obbligatorio nodes[0].id.',
      'Manca il campo obbligatorio nodes[0].type.',
    ]);
  });

  it('rifiuta ID non validi, anche numerici', () => {
    expect(codesOf(withNodes('  - { id: 1AUTH, type: epic, title: x }\n'))).toEqual(['invalid-id']);
    expect(codesOf(withNodes('  - { id: 42, type: epic, title: x }\n'))).toEqual(['invalid-id']);
    expect(codesOf(withNodes('  - { id: "A B", type: epic, title: x }\n'))).toEqual(['invalid-id']);
  });

  it('controlla il formato degli ID in depends_on, senza ripulirli', () => {
    const result = parse(withNodes('  - { id: A, type: epic, title: x, depends_on: [" B ", "C D", ok.ID] }\n'));
    expect(result.blueprint).toBeUndefined();
    expect(result.diagnostics.map((d) => [d.code, d.path.join('.')])).toEqual([
      ['invalid-id', 'nodes.0.depends_on.0'],
      ['invalid-id', 'nodes.0.depends_on.1'],
    ]);
    expect(codesOf(withNodes('  - { id: A, type: epic, title: x, depends_on: B }\n'))).toEqual(['invalid-value']);
  });

  it('tratta i campi facoltativi vuoti (null) come assenti', () => {
    const bp = load(
      withNodes(`  - id: A
    type: epic
    title: x
    priority:
    rank:
    description:
    acceptance:
    depends_on:
    status:
    children:
`),
    );
    expect(bp.nodes[0]).toMatchObject({ priority: 'should', priorityDeclared: false, acceptance: [], depends_on: [], status: 'idea', children: [] });
    expect(bp.nodes[0]).not.toHaveProperty('rank');
    expect(bp.nodes[0]).not.toHaveProperty('description');
  });

  it('rifiuta valori fuori dagli enum e tipi sbagliati', () => {
    const source = withNodes(`
  - id: A
    type: story
    title: x
    priority: high
    status: open
    rank: 0
    acceptance: solo un testo
    depends_on: [B, 3]
    children: nope
`);
    const result = parse(source);
    expect(result.blueprint).toBeUndefined();
    expect(result.diagnostics.map((d) => [d.code, d.path.join('.')])).toEqual([
      ['invalid-value', 'nodes.0.type'],
      ['invalid-value', 'nodes.0.priority'],
      ['invalid-value', 'nodes.0.status'],
      ['invalid-value', 'nodes.0.acceptance'],
      ['invalid-id', 'nodes.0.depends_on.1'],
      ['invalid-value', 'nodes.0.rank'],
      ['invalid-structure', 'nodes.0.children'],
    ]);
  });

  it('trova gli errori anche nei nodi annidati, con la riga giusta', () => {
    const source = withNodes(`  - id: A
    type: epic
    title: A
    children:
      - id: B
        type: nope
        title: B
`);
    const [diagnostic] = parse(source).diagnostics;
    expect(diagnostic).toMatchObject({ code: 'invalid-value', path: ['nodes', 0, 'children', 0, 'type'], line: 10, column: 15 });
  });

  it('avvisa delle chiavi sconosciute senza bloccare', () => {
    const result = parse(withNodes('  - { id: A, type: epic, title: x, prority: must }\n'));
    expect(result.blueprint).toBeDefined();
    expect(result.diagnostics).toMatchObject([{ severity: 'warning', code: 'unknown-key', path: ['nodes', 0, 'prority'] }]);
  });

  it('locate risale al nodo esistente più vicino', () => {
    const result = parse(withNodes('  - id: A\n    type: epic\n    title: x\n'));
    expect(result.locate(['nodes', 0, 'id'])).toEqual({ line: 5, column: 9 });
    expect(result.locate(['nodes', 0, 'depends_on', 3])).toEqual({ line: 5, column: 5 });
  });
});
