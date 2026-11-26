import { describe, expect, it } from 'vitest'

import { diffHunks, diffLines } from '../src/renderer/model/diff'

const text = (...lines: string[]) => lines.join('\n')

describe('diffLines', () => {
  it('testi uguali: solo righe uguali', () => {
    expect(diffLines('a\nb', 'a\nb').every(l => l.kind === 'same')).toBe(true)
  })

  it('riconosce righe aggiunte, tolte e cambiate', () => {
    const lines = diffLines(text('a', 'b', 'c', 'd'), text('a', 'B', 'c', 'd', 'e'))
    expect(lines).toEqual([
      { kind: 'same', text: 'a' },
      { kind: 'removed', text: 'b' },
      { kind: 'added', text: 'B' },
      { kind: 'same', text: 'c' },
      { kind: 'same', text: 'd' },
      { kind: 'added', text: 'e' },
    ])
  })

  it('ignora la differenza tra CRLF e LF', () => {
    expect(diffLines('a\r\nb', 'a\nb').every(l => l.kind === 'same')).toBe(true)
  })

  it('riconosce uno spostamento come riga tolta e aggiunta', () => {
    const lines = diffLines(text('x', 'y', 'z'), text('y', 'z', 'x'))
    expect(lines.filter(l => l.kind !== 'same')).toEqual([
      { kind: 'removed', text: 'x' },
      { kind: 'added', text: 'x' },
    ])
  })
})

describe('diffHunks', () => {
  const before = Array.from({ length: 20 }, (_, i) => `riga ${i}`).join('\n')

  it('mostra solo le parti cambiate con il contesto, e quante righe salta', () => {
    const after = before.replace('riga 10', 'RIGA 10')
    const hunks = diffHunks(before, after, 2)
    expect(hunks).toHaveLength(1)
    expect(hunks[0]!.skipped).toBe(8)
    expect(hunks[0]!.lines.map(l => l.text)).toEqual(['riga 8', 'riga 9', 'riga 10', 'RIGA 10', 'riga 11', 'riga 12'])
  })

  it('unisce le modifiche vicine e separa quelle lontane', () => {
    const near = diffHunks(before, before.replace('riga 3', 'X').replace('riga 6', 'Y'), 2)
    expect(near).toHaveLength(1)
    const far = diffHunks(before, before.replace('riga 1\n', 'X\n').replace('riga 17', 'Y'), 2)
    expect(far).toHaveLength(2)
    expect(far[1]!.skipped).toBeGreaterThan(0)
  })

  it('nessuna differenza, nessuna parte', () => {
    expect(diffHunks(before, before)).toEqual([])
  })
})
