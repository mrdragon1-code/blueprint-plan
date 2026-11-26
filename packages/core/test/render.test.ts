import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { compile, extractSourceHash, hashSource, render } from '../src/index.ts';
import { EXAMPLES, load, readExample, withNodes } from './helpers.ts';

describe('esempi', () => {
  it.each(EXAMPLES)('%s si valida e si converte senza errori né avvisi', (name) => {
    const result = compile(readExample(name));
    expect(result.diagnostics).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.markdown).toBeDefined();
  });
});

describe('golden', () => {
  it.each(EXAMPLES)('%s in italiano', async (name) => {
    const { markdown } = compile(readExample(name), { sourcePath: `${name}.blueprint.yaml` });
    await expect(markdown).toMatchFileSnapshot(`./golden/${name}.it.md`);
  });

  it.each(EXAMPLES)('%s in inglese', async (name) => {
    const { markdown } = compile(readExample(name), { lang: 'en', sourcePath: `${name}.blueprint.yaml` });
    await expect(markdown).toMatchFileSnapshot(`./golden/${name}.en.md`);
  });

  it('blueprint con un ciclo (render diretto, senza validazione)', async () => {
    const bp = load(
      withNodes(`
  - { id: A, type: epic, title: Alfa, depends_on: [B] }
  - { id: B, type: epic, title: Beta, depends_on: [A] }
  - id: C
    type: question
    title: Domanda?
    description: |
      Riga 1

      # Non è un titolo
      - [ ] né un criterio
`),
    );
    await expect(render(bp)).toMatchFileSnapshot('./golden/edge-cases.it.md');
  });
});

describe('render', () => {
  it("usa l'italiano come lingua predefinita", () => {
    const md = render(load(withNodes('  - { id: A, type: epic, title: A }\n')));
    expect(md).toContain('## Direttive di pianificazione');
    expect(md).toContain('Copri tutti i requisiti Must (al momento non ce ne sono).');
    expect(md).not.toContain('blueprint-source-sha256');
  });

  it("ripulisce sourcePath da ciò che romperebbe l'intestazione", () => {
    const md = render(load(withNodes('  - { id: A, type: epic, title: A }\n')), { sourcePath: 'a-->b`c\nd.yaml' });
    expect(md.split('\n')[0]).toBe('<!-- File generato da Blueprint Plan a partire da abcd.yaml. Non modificarlo: modifica la sorgente e rigeneralo. -->');
    expect(md).toContain('`abcd.yaml`');
    const nested = render(load(withNodes('  - { id: A, type: epic, title: A }\n')), { sourcePath: 'x---`>>.yaml' });
    expect(nested.split('\n')[0]).not.toMatch(/-->.*-->/);
    expect(render(load(withNodes('  - { id: A, type: epic, title: A }\n')), { sourcePath: '`' })).toContain('`blueprint.yaml`');
  });

  it('oltre il sesto livello di titolo indica il genitore', () => {
    const deep = withNodes(`
  - id: L0
    type: epic
    title: L0
    children:
      - id: L1
        type: feature
        title: L1
        children:
          - id: L2
            type: feature
            title: L2
            children:
              - id: L3
                type: feature
                title: L3
                children:
                  - { id: L4, type: requirement, title: L4, acceptance: [ok] }
`);
    const md = render(load(deep));
    expect(md).toContain('###### [L3] L3\n\n**Tipo:** funzionalità · **Priorità:** Should · **Stato:** idea\n');
    expect(md).toContain('###### [L4] L4\n\n**Tipo:** requisito · **Priorità:** Should · **Stato:** idea · **Genitore:** `L3`\n');
  });

  it('elenca gli ID must nelle direttive e le domande aperte', () => {
    const md = render(
      load(
        withNodes(`
  - { id: M1, type: requirement, title: Uno, priority: must, acceptance: [ok] }
  - { id: Q, type: question, title: Dubbio }
  - { id: M2, type: constraint, title: Due, priority: must }
`),
      ),
    );
    expect(md).toContain('3. Copri tutti i requisiti Must: `M1`, `M2`.');
    expect(md).toContain("5. Prima di decidere, chiarisci con l'utente le domande aperte: `Q`.");
    expect(md).toContain('6. Non scrivere codice prima che il piano sia stato approvato.');
  });
});

describe('hash della sorgente', () => {
  it('coincide con SHA-256 di Node, anche con caratteri non ASCII', () => {
    for (const text of ['', 'abc', 'Priorità è “alta” — 🚀', 'x'.repeat(1000)]) {
      expect(hashSource(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'));
    }
  });

  it('ignora la differenza tra CRLF e LF', () => {
    expect(hashSource('a\r\nb\r\n')).toBe(hashSource('a\nb\n'));
  });

  it('si rilegge dal Markdown generato', () => {
    const source = readExample('todo-app');
    const { markdown } = compile(source);
    expect(extractSourceHash(markdown!)).toBe(hashSource(source));
    expect(extractSourceHash('# niente')).toBeUndefined();
  });
});
