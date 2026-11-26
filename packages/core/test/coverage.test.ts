import { describe, expect, it } from 'vitest';
import { citedIds, coverage, renderArchitecture } from '../src/index.ts';
import { EXAMPLES, load, readExample, withNodes } from './helpers.ts';

const BP = load(
  withNodes(`  - id: CORE
    type: epic
    title: Nucleo
    priority: must
    children:
      - { id: CORE.LOGIN, type: requirement, title: Accesso }
      - { id: CORE.LOGIN2, type: requirement, title: Accesso bis }
      - id: CORE.SESSION
        type: feature
        title: Sessione
        children:
          - { id: CORE.SESSION.TTL, type: requirement, title: Scadenza, priority: should }
      - { id: CORE.DONE, type: requirement, title: Già fatto, status: done }
      - { id: CORE.Q, type: question, title: Quale provider? }
      - { id: CORE.D, type: decision, title: Usiamo JWT }
  - { id: SOLO, type: requirement, title: Must senza figli, priority: must }
  - { id: NICE, type: feature, title: Opzionale, priority: could }
`),
);

const ids = (items: { id: string }[]) => items.map((i) => i.id);

describe('citedIds', () => {
  it('riconosce gli ID come token interi, anche in Markdown e a fine frase', () => {
    const cited = citedIds('Passo 1 [CORE.LOGIN]: vedi **SOLO** e `CORE.SESSION.TTL`. Fine CORE.');
    expect(cited.has('CORE.LOGIN')).toBe(true);
    expect(cited.has('SOLO')).toBe(true);
    expect(cited.has('CORE.SESSION.TTL')).toBe(true);
    expect(cited.has('CORE')).toBe(true);
    expect(cited.has('CORE.LOGIN2')).toBe(false);
  });

  it('ignora gli ID dentro percorsi e URL', () => {
    const cited = citedIds('Vedi https://example.com/CORE.LOGIN e docs/SOLO.md e C:\\progetto\\AUTH.');
    expect(cited.has('CORE.LOGIN')).toBe(false);
    expect(cited.has('SOLO.md')).toBe(false);
    expect(cited.has('SOLO')).toBe(false);
    expect(cited.has('AUTH')).toBe(false);
  });

  it('riconosce le parti di un composto con trattini e un ID che finisce con un punto', () => {
    const cited = citedIds('Da CORE.LOGIN-CORE.SESSION, in stile SOLO-like; poi A.');
    expect(cited.has('CORE.LOGIN')).toBe(true);
    expect(cited.has('CORE.SESSION')).toBe(true);
    expect(cited.has('SOLO')).toBe(true);
    expect(cited.has('A.')).toBe(true);
    expect(cited.has('A')).toBe(true);
  });

  it('un ID più lungo non cita quello più corto e viceversa', () => {
    expect(citedIds('CORE.LOGIN2').has('CORE.LOGIN')).toBe(false);
    expect(citedIds('CORE.LOGIN').has('CORE')).toBe(false);
  });
});

describe('coverage', () => {
  it('richiede i Must da fare senza discendenti Must, escluse domande e decisioni', () => {
    const result = coverage(BP, '');
    expect(ids(result.required)).toEqual(['CORE.LOGIN', 'CORE.LOGIN2', 'CORE.SESSION', 'SOLO']);
    expect(ids(result.missing)).toEqual(ids(result.required));
  });

  it('citare l epic non copre i figli; citare un discendente Should copre il Must', () => {
    const result = coverage(BP, 'Prima CORE, poi CORE.SESSION.TTL e SOLO.');
    expect(ids(result.covered)).toEqual(['CORE.SESSION', 'SOLO']);
    expect(ids(result.missing)).toEqual(['CORE.LOGIN', 'CORE.LOGIN2']);
  });

  it('un piano che cita tutto è coperto', () => {
    const result = coverage(BP, 'CORE.LOGIN, CORE.LOGIN2, CORE.SESSION, SOLO');
    expect(result.missing).toEqual([]);
    expect(result.covered).toHaveLength(4);
  });

  it('senza Must non c è nulla da richiedere', () => {
    expect(coverage(load(withNodes('  - { id: A, type: epic, title: A }\n')), 'niente').required).toEqual([]);
  });
});

describe('renderArchitecture', () => {
  it.each(EXAMPLES)('golden: %s', async (name) => {
    const markdown = renderArchitecture(load(readExample(name)), {
      sourcePath: `examples/${name}.blueprint.yaml`,
      requirementsPath: '.blueprint/requirements.md',
    });
    await expect(markdown).toMatchFileSnapshot(`./golden/${name}.architecture.it.md`);
  });

  it('elenca componenti, ADR e domande aperte, in inglese', () => {
    const markdown = renderArchitecture(BP, { lang: 'en', sourceHash: 'abc' });
    expect(markdown).toContain('<!-- blueprint-source-sha256: abc -->');
    expect(markdown).toContain('### Nucleo (`CORE`)');
    expect(markdown).toContain('**Requirements:** `CORE.LOGIN`, `CORE.LOGIN2`, `CORE.SESSION`, `CORE.SESSION.TTL`, `CORE.DONE`');
    expect(markdown).toContain('### ADR `CORE.D` — Usiamo JWT');
    expect(markdown).toContain('- `CORE.Q` — Quale provider?');
    expect(markdown).not.toContain('## Build order');
  });
});
