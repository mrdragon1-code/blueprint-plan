import { describe, expect, it } from 'vitest';

import { CLAUDE_SCHEMA, checkClaudeAnswer, claudePrompt, parse } from '../src/index.ts';

const SOURCE = `version: 1
project:
  name: Prova
nodes:
  # commento da conservare
  - id: TASKS
    type: epic
    title: Attività
    priority: must
    children:
      - id: TASKS.CREATE
        type: requirement
        title: Creare
  - id: EMPTY
    type: epic
    title: Vuoto
`;

const node = (source: string, id: string) => {
  const found: { id: string; acceptance: string[]; children: unknown[]; title: string }[] = [];
  const visit = (list: { id: string; acceptance: string[]; children: unknown[]; title: string }[]) =>
    list.forEach((n) => {
      found.push(n);
      visit(n.children as typeof list);
    });
  visit(parse(source).blueprint!.nodes as unknown as typeof found);
  return found.find((n) => n.id === id);
};

describe('claudePrompt', () => {
  it('struttura: contiene il blueprint e i problemi da risolvere', () => {
    const prompt = claudePrompt({ task: 'structure', source: SOURCE, focus: ['TASKS.CREATE è Must senza criteri'] });
    expect(prompt).toContain('<blueprint>\n' + SOURCE);
    expect(prompt).toContain('- TASKS.CREATE è Must senza criteri');
    expect(prompt).not.toContain('<piano>');
  });

  it('piano: contiene il piano e i Must non citati', () => {
    const prompt = claudePrompt({ task: 'plan', source: SOURCE, focus: [], planText: '1. Fare TASKS', missing: ['TASKS.CREATE: Creare'] });
    expect(prompt).toContain('<piano>\n1. Fare TASKS\n</piano>');
    expect(prompt).toContain('- TASKS.CREATE: Creare');
  });

  it('lo schema è JSON valido e chiede solo aggiunte e modifiche', () => {
    const schema = JSON.parse(JSON.stringify(CLAUDE_SCHEMA));
    expect(schema.properties.proposals.items.properties.changes.items.properties.action.enum).toEqual(['update', 'add_child']);
  });
});

describe('checkClaudeAnswer', () => {
  it('traduce e applica una modifica e un figlio nuovo, conservando i commenti', () => {
    const answer = checkClaudeAnswer(
      {
        proposals: [
          {
            title: 'Aggiungi i criteri a TASKS.CREATE',
            rationale: 'Senza criteri il piano non sa quando ha finito.',
            changes: [{ action: 'update', id: 'TASKS.CREATE', acceptance: ['Premendo Invio compare in cima.', '  '] }],
          },
          {
            title: 'Scomponi EMPTY',
            rationale: 'Un epic vuoto non si pianifica.',
            changes: [{ action: 'add_child', id: 'EMPTY', new_id: 'EMPTY.FIRST', title: 'Primo passo', priority: 'should' }],
          },
        ],
        notes: ['Cita TASKS.CREATE nel piano.', ''],
      },
      SOURCE,
    );
    expect(answer.rejected).toEqual([]);
    expect(answer.notes).toEqual(['Cita TASKS.CREATE nel piano.']);
    expect(answer.proposals.map((p) => p.label)).toEqual(['Aggiungi i criteri a TASKS.CREATE', 'Scomponi EMPTY']);
    const [criteria, child] = answer.proposals;
    expect(node(criteria!.source, 'TASKS.CREATE')!.acceptance).toEqual(['Premendo Invio compare in cima.']);
    expect(criteria!.source).toContain('# commento da conservare');
    expect(node(child!.source, 'EMPTY.FIRST')).toMatchObject({ title: 'Primo passo' });
    expect(child!.ops).toEqual([
      { kind: 'add', parentId: 'EMPTY', node: { type: 'requirement', title: 'Primo passo', priority: 'should', id: 'EMPTY.FIRST' } },
    ]);
  });

  it('una proposta con più modifiche è un tutto: se una non va, la scarta intera', () => {
    const answer = checkClaudeAnswer(
      {
        proposals: [
          {
            title: 'Due modifiche',
            rationale: '',
            changes: [
              { action: 'update', id: 'TASKS.CREATE', title: 'Creare un’attività' },
              { action: 'update', id: 'NESSUNO', title: 'X' },
            ],
          },
        ],
        notes: [],
      },
      SOURCE,
    );
    expect(answer.proposals).toEqual([]);
    expect(answer.rejected).toEqual([{ label: 'Due modifiche', reason: 'il nodo NESSUNO non esiste' }]);
  });

  it('scarta forme sbagliate, ID già usati e modifiche che non cambiano nulla, dicendo perché', () => {
    const answer = checkClaudeAnswer(
      {
        proposals: [
          { title: 'Tipo inventato', rationale: '', changes: [{ action: 'update', id: 'TASKS', type: 'story' }] },
          { title: 'ID già usato', rationale: '', changes: [{ action: 'add_child', id: 'TASKS', new_id: 'EMPTY', title: 'X' }] },
          { title: 'Uguale', rationale: '', changes: [{ action: 'update', id: 'TASKS', title: 'Attività' }] },
          { title: 'Vuota', rationale: '', changes: [] },
          { title: 'Dipendenza inventata', rationale: '', changes: [{ action: 'update', id: 'TASKS', depends_on: ['ALTRO'] }] },
          'non un oggetto',
        ],
        notes: [],
      },
      SOURCE,
    );
    expect(answer.proposals).toEqual([]);
    expect(answer.rejected.map((r) => [r.label, r.reason])).toEqual([
      ['Tipo inventato', 'tipo sconosciuto: story'],
      ['ID già usato', "l'ID EMPTY è già usato"],
      ['Uguale', 'è già nel blueprint (applicata, o uguale a com’era)'],
      ['Vuota', 'non contiene modifiche'],
      ['Dipendenza inventata', 'dipende da ALTRO, che non esiste'],
      ['Proposta 6', 'non contiene modifiche'],
    ]);
  });

  it('un nodo nuovo senza new_id prende un ID proposto dal titolo', () => {
    const answer = checkClaudeAnswer(
      { proposals: [{ title: 'Figlio', rationale: '', changes: [{ action: 'add_child', id: 'EMPTY', title: 'Primo passo' }] }], notes: [] },
      SOURCE,
    );
    expect(answer.rejected).toEqual([]);
    expect(node(answer.proposals[0]!.source, 'EMPTY.PRIMO_PASSO')).toBeDefined();
  });

  it('oltre le 8 proposte le scarta dicendolo', () => {
    const many = Array.from({ length: 10 }, (_, i) => ({
      title: `P${i}`,
      rationale: '',
      changes: [{ action: 'update', id: 'TASKS.CREATE', description: `Descrizione ${i}` }],
    }));
    const answer = checkClaudeAnswer({ proposals: many, notes: [] }, SOURCE);
    expect(answer.proposals).toHaveLength(8);
    expect(answer.rejected.map((r) => r.label)).toEqual(['P8', 'P9']);
    expect(answer.rejected[0]!.reason).toContain('oltre il limite');
  });

  it('un campo null vale come assente', () => {
    const answer = checkClaudeAnswer(
      {
        proposals: [
          {
            title: 'Con null',
            rationale: 'x',
            changes: [{ action: 'update', id: 'TASKS.CREATE', type: null, priority: null, depends_on: null, acceptance: ['Ok.'] }],
          },
        ],
        notes: [],
      },
      SOURCE,
    );
    expect(answer.rejected).toEqual([]);
    expect(answer.proposals[0]!.ops).toEqual([{ kind: 'update', id: 'TASKS.CREATE', patch: { acceptance: ['Ok.'] } }]);
  });

  it('una risposta senza la forma attesa diventa una sola voce scartata', () => {
    expect(checkClaudeAnswer('testo libero', SOURCE)).toEqual({
      proposals: [],
      notes: [],
      rejected: [{ label: 'Risposta', reason: 'Claude non ha risposto nel formato atteso' }],
    });
  });

  it('non tocca gli ID ripetuti', () => {
    const repeated = `${SOURCE}  - id: EMPTY
    type: requirement
    title: Doppione
`;
    const answer = checkClaudeAnswer(
      { proposals: [{ title: 'Su un doppione', rationale: '', changes: [{ action: 'update', id: 'EMPTY', title: 'Nuovo' }] }], notes: [] },
      repeated,
    );
    expect(answer.rejected).toEqual([{ label: 'Su un doppione', reason: 'tocca EMPTY, un ID ripetuto nel blueprint' }]);
  });
});
