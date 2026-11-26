import { describe, expect, it } from 'vitest';
import { compile, edit, suggestId, type EditOp, type EditResult } from '../src/index.ts';
import { EXAMPLES, load, readExample, withNodes } from './helpers.ts';

const BASE = withNodes(`  # Commento sopra il primo nodo
  - id: CORE
    type: epic
    title: Nucleo # commento in linea
    priority: must
    children:
      - id: CORE.LOGIN
        type: requirement
        title: Accesso
        acceptance:
          - Entra con email e password.
      # Commento prima di un fratello
      - id: CORE.LOGOUT
        type: requirement
        title: Uscita
  - id: UI
    type: epic
    title: Interfaccia
    depends_on: [CORE.LOGIN, CORE]
`);

/** Applica e pretende che riesca. */
function apply(source: string, op: EditOp): Extract<EditResult, { ok: true }> {
  const result = edit(source, op);
  if (!result.ok) throw new Error(`edit fallito: ${JSON.stringify(result.error)}`);
  return result;
}

const ids = (source: string): string[] => {
  const out: string[] = [];
  const visit = (nodes: { id: string; children: unknown[] }[]): void =>
    nodes.forEach((n) => {
      out.push(n.id);
      visit(n.children as { id: string; children: unknown[] }[]);
    });
  visit(load(source).nodes);
  return out;
};

describe('edit: conservazione del file', () => {
  it.each(EXAMPLES)('un update che non cambia nulla lascia %s identico byte per byte', (name) => {
    const source = readExample(name);
    const first = load(source).nodes[0]!;
    expect(apply(source, { kind: 'update', id: first.id, patch: {} }).source).toBe(source);
  });

  it('conserva i commenti e i fine riga CRLF', () => {
    const crlf = BASE.replace(/\n/g, '\r\n');
    const result = apply(crlf, { kind: 'update', id: 'CORE.LOGIN', patch: { priority: 'could' } });
    expect(result.source).toContain('# Commento sopra il primo nodo\r\n');
    expect(result.source).toContain('title: Nucleo # commento in linea\r\n');
    expect(result.source).toContain('# Commento prima di un fratello\r\n');
    expect(result.source).not.toMatch(/[^\r]\n/);
  });

  it('rifiuta un sorgente non analizzabile senza toccarlo', () => {
    const broken = 'nodes: [unterminated';
    expect(edit(broken, { kind: 'delete', id: 'X' })).toEqual({ ok: false, source: broken, error: { code: 'unparseable' } });
  });
});

describe('edit: add', () => {
  it('aggiunge in coda ai figli con ID dal prefisso del genitore', () => {
    const result = apply(BASE, { kind: 'add', parentId: 'CORE', node: { type: 'requirement', title: 'Recupero password' } });
    expect(result.id).toBe('CORE.RECUPERO_PASSWORD');
    expect(ids(result.source)).toEqual(['CORE', 'CORE.LOGIN', 'CORE.LOGOUT', 'CORE.RECUPERO_PASSWORD', 'UI']);
  });

  it('aggiunge subito dopo un fratello e alla radice', () => {
    const after = apply(BASE, { kind: 'add', afterId: 'CORE.LOGIN', node: { type: 'feature', title: 'MFA' } });
    expect(after.id).toBe('CORE.MFA');
    expect(ids(after.source)).toEqual(['CORE', 'CORE.LOGIN', 'CORE.MFA', 'CORE.LOGOUT', 'UI']);
    const root = apply(BASE, { kind: 'add', node: { type: 'epic', title: 'Fatturazione', priority: 'could' } });
    expect(root.id).toBe('FATTURAZIONE');
    expect(load(root.source).nodes.at(-1)).toMatchObject({ id: 'FATTURAZIONE', priority: 'could', priorityDeclared: true });
  });

  it('crea children e nodes quando mancano o sono vuoti', () => {
    const leaf = apply(BASE, { kind: 'add', parentId: 'UI', node: { type: 'feature', title: 'Tema' } });
    expect(ids(leaf.source)).toContain('UI.TEMA');
    const empty = apply(withNodes('  []\n').replace('nodes:\n  []', 'nodes: []'), { kind: 'add', node: { type: 'epic', title: 'Primo' } });
    expect(empty.source).toContain('nodes:\n  - id: PRIMO');
    expect(ids(empty.source)).toEqual(['PRIMO']);
  });

  it('rifiuta ID non validi o duplicati e dipendenze sconosciute', () => {
    expect(edit(BASE, { kind: 'add', node: { id: '1X', type: 'epic', title: 'X' } })).toMatchObject({ ok: false, error: { code: 'invalid-id' } });
    expect(edit(BASE, { kind: 'add', node: { id: 'UI', type: 'epic', title: 'X' } })).toMatchObject({ ok: false, error: { code: 'duplicate-id', subject: 'UI' } });
    expect(edit(BASE, { kind: 'add', node: { type: 'epic', title: 'X', depends_on: ['NOPE'] } })).toMatchObject({
      ok: false,
      error: { code: 'unknown-dependency', subject: 'NOPE' },
    });
    expect(edit(BASE, { kind: 'add', node: { type: 'epic', title: '  ' } })).toMatchObject({ ok: false, error: { code: 'invalid-value', subject: 'title' } });
  });

  it('suggestId aggiunge un suffisso se lo slug è già preso e toglie gli accenti', () => {
    expect(suggestId(BASE, 'Interfaccia')).toBe('INTERFACCIA');
    expect(suggestId(BASE, 'Accesso', 'CORE')).toBe('CORE.ACCESSO');
    expect(suggestId(withNodes('  - { id: CORE.LOGIN, type: epic, title: L }\n'), 'login', 'CORE')).toBe('CORE.LOGIN-2');
    expect(suggestId(BASE, "Già fatto è più facile")).toBe('GIA_FATTO_E');
    expect(suggestId(BASE, '42 cose')).toBe('N42_COSE');
  });
});

describe('edit: update', () => {
  it('cambia i campi e toglie quelli impostati a null', () => {
    const result = apply(BASE, {
      kind: 'update',
      id: 'CORE',
      patch: { priority: null, status: 'agreed', description: 'Le basi.', acceptance: ['Uno', ' ', 'Due'], rank: 2 },
    });
    const core = load(result.source).nodes[0]!;
    expect(core).toMatchObject({ priorityDeclared: false, status: 'agreed', description: 'Le basi.', acceptance: ['Uno', 'Due'], rank: 2 });
    expect(result.source).toContain('title: Nucleo # commento in linea');
  });

  it('mantiene lo stile a flusso di depends_on e lo toglie se resta vuoto', () => {
    const changed = apply(BASE, { kind: 'update', id: 'UI', patch: { depends_on: ['CORE'] } });
    expect(changed.source).toContain('depends_on: [CORE]');
    const cleared = apply(BASE, { kind: 'update', id: 'UI', patch: { depends_on: [] } });
    expect(cleared.source).not.toContain('depends_on');
  });

  it('rifiuta valori non validi, dipendenze da sé stesso e ID ambigui', () => {
    expect(edit(BASE, { kind: 'update', id: 'UI', patch: { depends_on: ['UI'] } })).toMatchObject({ ok: false, error: { code: 'unknown-dependency' } });
    expect(edit(BASE, { kind: 'update', id: 'UI', patch: { rank: 0 } })).toMatchObject({ ok: false, error: { code: 'invalid-value', subject: 'rank' } });
    expect(edit(BASE, { kind: 'update', id: 'NOPE', patch: {} })).toMatchObject({ ok: false, error: { code: 'not-found' } });
    const dup = withNodes('  - { id: A, type: epic, title: A }\n  - { id: A, type: epic, title: B }\n');
    expect(edit(dup, { kind: 'update', id: 'A', patch: { title: 'C' } })).toMatchObject({ ok: false, error: { code: 'ambiguous-id' } });
  });
});

describe('edit: rename', () => {
  it('riscrive i riferimenti', () => {
    const result = apply(BASE, { kind: 'rename', id: 'CORE.LOGIN', newId: 'CORE.SIGNIN' });
    expect(result.changes.references).toBe(1);
    expect(result.source).toContain('depends_on: [CORE.SIGNIN, CORE]');
    expect(compile(result.source).ok).toBe(true);
  });

  it('rifiuta un ID già usato', () => {
    expect(edit(BASE, { kind: 'rename', id: 'CORE.LOGIN', newId: 'UI' })).toMatchObject({ ok: false, error: { code: 'duplicate-id' } });
  });
});

describe('edit: move', () => {
  it('sposta su e giù tra fratelli, portandosi dietro i commenti', () => {
    const down = apply(BASE, { kind: 'move', id: 'CORE.LOGIN', how: 'down' });
    expect(ids(down.source)).toEqual(['CORE', 'CORE.LOGOUT', 'CORE.LOGIN', 'UI']);
    expect(down.source).toMatch(/# Commento prima di un fratello\n\s+- id: CORE.LOGOUT/);
    expect(edit(BASE, { kind: 'move', id: 'CORE', how: 'up' })).toMatchObject({ ok: false, error: { code: 'at-edge' } });
    expect(edit(BASE, { kind: 'move', id: 'UI', how: 'down' })).toMatchObject({ ok: false, error: { code: 'at-edge' } });
  });

  it('indenta sotto il fratello precedente e dedenta dopo il genitore', () => {
    const indented = apply(BASE, { kind: 'move', id: 'CORE.LOGOUT', how: 'indent' });
    expect(load(indented.source).nodes[0]!.children[0]!.children.map((n) => n.id)).toEqual(['CORE.LOGOUT']);
    const outdented = apply(BASE, { kind: 'move', id: 'CORE.LOGIN', how: 'outdent' });
    expect(load(outdented.source).nodes.map((n) => n.id)).toEqual(['CORE', 'CORE.LOGIN', 'UI']);
    expect(edit(BASE, { kind: 'move', id: 'CORE', how: 'indent' })).toMatchObject({ ok: false, error: { code: 'at-edge' } });
    expect(edit(BASE, { kind: 'move', id: 'UI', how: 'outdent' })).toMatchObject({ ok: false, error: { code: 'at-edge' } });
  });

  it('toglie children quando resta vuoto', () => {
    let source = apply(BASE, { kind: 'move', id: 'CORE.LOGIN', how: 'outdent' }).source;
    source = apply(source, { kind: 'move', id: 'CORE.LOGOUT', how: 'outdent' }).source;
    expect(source).not.toContain('children');
  });
});

describe('edit: reorder', () => {
  it('riordina i figli e porta con sé i commenti', () => {
    const out = apply(BASE, { kind: 'reorder', parentId: 'CORE', order: ['CORE.LOGOUT', 'CORE.LOGIN'] }).source;
    expect(ids(out)).toEqual(['CORE', 'CORE.LOGOUT', 'CORE.LOGIN', 'UI']);
    expect(out.indexOf('# Commento prima di un fratello')).toBeLessThan(out.indexOf('id: CORE.LOGOUT'));
    expect(out).toContain('title: Nucleo # commento in linea');
  });

  it('riordina i nodi radice', () => {
    expect(ids(apply(BASE, { kind: 'reorder', order: ['UI', 'CORE'] }).source)).toEqual(['UI', 'CORE', 'CORE.LOGIN', 'CORE.LOGOUT']);
  });

  it('rifiuta un elenco che non corrisponde ai fratelli', () => {
    for (const order of [['CORE.LOGIN'], ['CORE.LOGIN', 'CORE.LOGIN'], ['CORE.LOGIN', 'UI'], ['CORE.LOGIN', 'CORE.LOGOUT', 'UI']]) {
      const result = edit(BASE, { kind: 'reorder', parentId: 'CORE', order });
      expect(result).toMatchObject({ ok: false, error: { code: 'invalid-value', subject: 'order' } });
      expect(result.source).toBe(BASE);
    }
    expect(edit(BASE, { kind: 'reorder', parentId: 'UI', order: [] })).toMatchObject({ ok: false });
    expect(edit(BASE, { kind: 'reorder', parentId: 'NESSUNO', order: [] })).toMatchObject({ ok: false, error: { code: 'not-found' } });
  });
});

describe('edit: delete', () => {
  it('toglie il sottoalbero e ripulisce i depends_on', () => {
    const result = apply(BASE, { kind: 'delete', id: 'CORE' });
    expect(result.changes).toEqual({ removed: ['CORE', 'CORE.LOGIN', 'CORE.LOGOUT'], references: 2 });
    expect(ids(result.source)).toEqual(['UI']);
    expect(result.source).not.toContain('depends_on');
    expect(compile(result.source).ok).toBe(true);
  });

  it('lascia i riferimenti agli altri nodi', () => {
    const result = apply(BASE, { kind: 'delete', id: 'CORE.LOGIN' });
    expect(result.changes.references).toBe(1);
    expect(result.source).toContain('depends_on: [CORE]');
  });
});

describe('edit: depends_on scritto come valore singolo e ID ripetuti', () => {
  const SCALAR = withNodes(`  - { id: A, type: epic, title: A }
  - id: B
    type: epic
    title: B
    depends_on: A
`);

  it('rename riscrive anche un depends_on scalare', () => {
    const result = apply(SCALAR, { kind: 'rename', id: 'A', newId: 'Z' });
    expect(result.changes.references).toBe(1);
    expect(result.source).toContain('depends_on: Z');
  });

  it('delete toglie un depends_on scalare che puntava al nodo', () => {
    const result = apply(SCALAR, { kind: 'delete', id: 'A' });
    expect(result.changes.references).toBe(1);
    expect(result.source).not.toContain('depends_on');
  });

  it('delete non ripulisce i riferimenti a un ID che esiste ancora altrove', () => {
    const dup = withNodes(`  - id: P
    type: epic
    title: P
    children:
      - { id: X, type: feature, title: X1 }
  - { id: X, type: epic, title: X2 }
  - { id: Y, type: epic, title: Y, depends_on: [X] }
`);
    const result = apply(dup, { kind: 'delete', id: 'P' });
    expect(result.changes).toEqual({ removed: ['P', 'X'], references: 0 });
    expect(result.source).toContain('depends_on: [X]');
  });
});
