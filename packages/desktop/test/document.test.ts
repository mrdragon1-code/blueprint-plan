import { describe, expect, it } from 'vitest'

import type { OpenedFile } from '../src/shared/api'
import { EMPTY_DOC, HISTORY_LIMIT, docReducer, isDirty, type DocAction, type DocState } from '../src/renderer/model/document'

const file: OpenedFile = { path: '/p/blueprint.yaml', name: 'blueprint.yaml', text: 'A', hash: 'hA' }
const run = (...actions: DocAction[]) => actions.reduce(docReducer, EMPTY_DOC)
const opened = (...actions: DocAction[]): DocState => run({ type: 'opened', file }, ...actions)

describe('docReducer', () => {
  it('apre il file senza modifiche e senza cronologia', () => {
    const s = opened()
    expect(s).toMatchObject({ text: 'A', savedText: 'A', diskHash: 'hA', past: [], future: [] })
    expect(isDirty(s)).toBe(false)
  })

  it('annulla e ripete le modifiche', () => {
    const s = opened({ type: 'edit', text: 'B' }, { type: 'edit', text: 'C' })
    expect(isDirty(s)).toBe(true)
    const undone = docReducer(docReducer(s, { type: 'undo' }), { type: 'undo' })
    expect(undone.text).toBe('A')
    expect(isDirty(undone)).toBe(false)
    expect(docReducer(undone, { type: 'redo' }).text).toBe('B')
  })

  it('una modifica nuova cancella i passi da ripetere', () => {
    const s = opened({ type: 'edit', text: 'B' }, { type: 'undo' }, { type: 'edit', text: 'C' })
    expect(s.future).toEqual([])
  })

  it('raggruppa la digitazione ravvicinata nello stesso passo', () => {
    const s = opened(
      { type: 'edit', text: 'A1', tag: 'yaml', at: 1000 },
      { type: 'edit', text: 'A12', tag: 'yaml', at: 1500 },
      { type: 'edit', text: 'A123', tag: 'yaml', at: 3000 },
    )
    expect(s.past).toEqual(['A', 'A12'])
  })

  it('tiene al massimo HISTORY_LIMIT passi', () => {
    let s = opened()
    for (let i = 0; i < HISTORY_LIMIT + 10; i++) s = docReducer(s, { type: 'edit', text: `T${i}` })
    expect(s.past).toHaveLength(HISTORY_LIMIT)
  })

  it('dopo il salvataggio non ci sono modifiche e la versione su disco è quella salvata', () => {
    const s = opened({ type: 'edit', text: 'B' }, { type: 'saved', text: 'B', hash: 'hB' })
    expect(isDirty(s)).toBe(false)
    expect(s.diskHash).toBe('hB')
  })

  it('un salvataggio di un testo vecchio lascia le modifiche arrivate nel frattempo', () => {
    const s = opened({ type: 'edit', text: 'B' }, { type: 'edit', text: 'C' }, { type: 'saved', text: 'B', hash: 'hB' })
    expect(isDirty(s)).toBe(true)
  })

  it('senza modifiche carica da solo il file cambiato su disco, annullabile', () => {
    const s = opened({ type: 'file-event', event: { kind: 'changed', text: 'D', hash: 'hD' } })
    expect(s).toMatchObject({ text: 'D', savedText: 'D', diskHash: 'hD', notice: { kind: 'reloaded' } })
    expect(docReducer(s, { type: 'undo' }).text).toBe('A')
  })

  it('ignora il proprio salvataggio visto dal watcher', () => {
    const s = opened({ type: 'edit', text: 'B' }, { type: 'saved', text: 'B', hash: 'hB' })
    expect(docReducer(s, { type: 'file-event', event: { kind: 'changed', text: 'B', hash: 'hB' } })).toBe(s)
  })

  it('con modifiche in corso avvisa invece di sovrascrivere', () => {
    const s = opened({ type: 'edit', text: 'B' }, { type: 'file-event', event: { kind: 'changed', text: 'D', hash: 'hD' } })
    expect(s.text).toBe('B')
    expect(s.notice).toEqual({ kind: 'changed-on-disk', text: 'D', hash: 'hD' })
  })

  it('«tieni le mie» fa sovrascrivere al prossimo salvataggio la versione vista', () => {
    const s = opened(
      { type: 'edit', text: 'B' },
      { type: 'file-event', event: { kind: 'changed', text: 'D', hash: 'hD' } },
      { type: 'keep-mine' },
    )
    expect(s).toMatchObject({ text: 'B', diskHash: 'hD', notice: undefined })
    expect(isDirty(s)).toBe(true)
  })

  it('«carica da disco» dopo un conflitto prende il disco e si può annullare', () => {
    const s = opened({ type: 'edit', text: 'B' }, { type: 'save-conflict', text: 'D', hash: 'hD' }, { type: 'take-disk' })
    expect(s).toMatchObject({ text: 'D', savedText: 'D', diskHash: 'hD', notice: undefined })
    expect(docReducer(s, { type: 'undo' }).text).toBe('B')
  })

  it('un file eliminato resta da salvare, anche senza modifiche', () => {
    const s = opened({ type: 'file-event', event: { kind: 'removed' } })
    expect(s.diskHash).toBeUndefined()
    expect(isDirty(s)).toBe(true)
    expect(s.notice).toEqual({ kind: 'removed' })
  })

  it('senza file aperto ignora le modifiche', () => {
    expect(run({ type: 'edit', text: 'X' })).toBe(EMPTY_DOC)
  })
})
