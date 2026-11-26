import { compile, type BlueprintNode } from '@blueprint-plan/core'
import { describe, expect, it } from 'vitest'

import { fieldsOf, opFor, type FieldName } from '../src/renderer/model/form'
import { deleteImpact, findNode, issueCounts, mustCount, newNodeType, selectionAfterDelete, visibleRows } from '../src/renderer/model/tree'

const SOURCE = `version: 1
project:
  name: Prova
nodes:
  - id: A
    type: epic
    title: Primo
    priority: must
    children:
      - id: A.ONE
        type: feature
        title: Uno
        acceptance: [Funziona]
      - id: A.TWO
        type: feature
        title: Due
        priority: could
        depends_on: [A.ONE]
  - id: B
    type: epic
    title: Secondo
    depends_on: [A.TWO]
  - id: C
    type: requirement
    title: Terzo
    priority: should
    rank: 2
    description: |
      Su due righe.
`

function nodes(): BlueprintNode[] {
  const result = compile(SOURCE)
  if (!result.blueprint) throw new Error('blueprint di prova non valido')
  return result.blueprint.nodes
}

function node(id: string): BlueprintNode {
  const found = findNode(nodes(), id)
  if (!found) throw new Error(`nodo ${id} mancante`)
  return found.node
}

describe('albero', () => {
  it('mostra le righe in ordine, con profondità ed ereditarietà', () => {
    const rows = visibleRows(nodes(), new Set(), new Map())
    expect(rows.map(r => [r.node.id, r.depth, r.parentPriority])).toEqual([
      ['A', 0, 'should'],
      ['A.ONE', 1, 'must'],
      ['A.TWO', 1, 'must'],
      ['B', 0, 'should'],
      ['C', 0, 'should'],
    ])
    expect(rows.map(r => r.key)).toEqual(['0', '0.0', '0.1', '1', '2'])
  })

  it('nasconde i figli dei nodi chiusi', () => {
    const rows = visibleRows(nodes(), new Set(['A']), new Map())
    expect(rows.map(r => r.node.id)).toEqual(['A', 'B', 'C'])
    expect(rows[0]?.collapsed).toBe(true)
  })

  it('conta errori e avvisi per nodo', () => {
    const counts = issueCounts([
      { severity: 'error', code: 'duplicate-id', message: '', path: [], nodeId: 'A' },
      { severity: 'warning', code: 'child-priority-higher', message: '', path: [], nodeId: 'A' },
      { severity: 'warning', code: 'yaml-syntax', message: '', path: [] },
    ])
    expect(counts.get('A')).toEqual({ errors: 1, warnings: 1 })
    expect(counts.size).toBe(1)
  })

  it("calcola cosa toglie un'eliminazione", () => {
    const list = nodes()
    expect(findNode(list, 'A')?.parent).toBeUndefined()
    expect(findNode(list, 'A.TWO')?.parent?.id).toBe('A')
    // A, A.ONE, A.TWO; B dipende da A.TWO (A.TWO verso A.ONE è interno).
    expect(deleteImpact(list, node('A'))).toEqual({ nodes: 3, references: 1 })
  })

  it("dopo l'eliminazione seleziona il fratello precedente, il successivo o il genitore", () => {
    const list = nodes()
    expect(selectionAfterDelete(list, 'B')).toBe('A')
    expect(selectionAfterDelete(list, 'A')).toBe('B')
    expect(selectionAfterDelete(list, 'A.ONE')).toBe('A.TWO')
  })

  it('propone il tipo dei nodi nuovi', () => {
    expect(newNodeType('child', node('A'))).toBe('feature')
    expect(newNodeType('sibling', node('A'))).toBe('epic')
    expect(newNodeType('root', undefined)).toBe('epic')
  })

  it('conta i Must effettivi, ereditati compresi', () => {
    expect(mustCount(nodes())).toBe(2)
  })
})

describe('form', () => {
  it('mostra i campi del nodo, con la priorità vuota se ereditata', () => {
    expect(fieldsOf(node('A.ONE'))).toMatchObject({ priority: '', acceptance: 'Funziona', depends_on: '', rank: '' })
    expect(fieldsOf(node('C'))).toMatchObject({ priority: 'should', rank: '2' })
  })

  it('non produce modifiche se il valore non cambia', () => {
    const c = node('C')
    const fields = fieldsOf(c)
    for (const field of Object.keys(fields) as FieldName[]) expect(opFor(c, field, fields[field])).toBeUndefined()
    expect(opFor(c, 'description', 'Su due righe.')).toBeUndefined()
  })

  it('traduce i campi nelle modifiche del core', () => {
    const two = node('A.TWO')
    expect(opFor(two, 'id', ' A.DUE ')).toEqual({ kind: 'rename', id: 'A.TWO', newId: 'A.DUE' })
    expect(opFor(two, 'priority', '')).toEqual({ kind: 'update', id: 'A.TWO', patch: { priority: null } })
    expect(opFor(two, 'acceptance', ' uno \n\n due ')).toEqual({ kind: 'update', id: 'A.TWO', patch: { acceptance: ['uno', 'due'] } })
    expect(opFor(two, 'depends_on', 'A.ONE, B C')).toEqual({ kind: 'update', id: 'A.TWO', patch: { depends_on: ['A.ONE', 'B', 'C'] } })
    expect(opFor(two, 'depends_on', '  ')).toEqual({ kind: 'update', id: 'A.TWO', patch: { depends_on: null } })
    expect(opFor(two, 'rank', '3')).toEqual({ kind: 'update', id: 'A.TWO', patch: { rank: 3 } })
    expect(opFor(node('C'), 'rank', '')).toEqual({ kind: 'update', id: 'C', patch: { rank: null } })
  })
})
