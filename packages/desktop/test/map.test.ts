import { compile, type BlueprintNode } from '@blueprint-plan/core'
import { describe, expect, it } from 'vitest'

import { MAP_NODE_WIDTH, layoutMap } from '../src/renderer/model/map'

const SOURCE = `version: 1
project:
  name: Prova
nodes:
  - id: A
    type: epic
    title: Primo
    children:
      - id: A.ONE
        type: feature
        title: Uno
      - id: A.TWO
        type: feature
        title: Due
        depends_on: [A.ONE, B.X]
  - id: B
    type: epic
    title: Secondo
    children:
      - id: B.X
        type: feature
        title: Ics
        depends_on: [A]
`

function nodes(): BlueprintNode[] {
  const result = compile(SOURCE)
  if (!result.blueprint) throw new Error('blueprint di prova non valido')
  return result.blueprint.nodes
}

describe('layoutMap', () => {
  it('dispone tutti i nodi visibili, i figli a destra del genitore', () => {
    const { nodes: placed } = layoutMap(nodes(), new Set(), new Map(), false)
    expect(placed.map(n => n.node.id)).toEqual(['A', 'A.ONE', 'A.TWO', 'B', 'B.X'])
    const x = (id: string) => placed.find(n => n.node.id === id)!.x
    expect(x('A.ONE')).toBeGreaterThanOrEqual(x('A') + MAP_NODE_WIDTH)
    // Nessuna sovrapposizione tra fratelli.
    const one = placed.find(n => n.node.id === 'A.ONE')!
    const two = placed.find(n => n.node.id === 'A.TWO')!
    expect(Math.abs(one.y - two.y)).toBeGreaterThanOrEqual(60)
  })

  it('collega genitori e figli; le dipendenze solo se richieste', () => {
    const without = layoutMap(nodes(), new Set(), new Map(), false)
    expect(without.edges.every(e => e.kind === 'child')).toBe(true)
    expect(without.edges).toHaveLength(3)
    const withDeps = layoutMap(nodes(), new Set(), new Map(), true)
    expect(withDeps.edges.filter(e => e.kind === 'dependency').map(e => [e.source, e.target])).toEqual([
      ['0.1', '0.0'],
      ['0.1', '1.0'],
      ['1.0', '0'],
    ])
  })

  it('con un nodo chiuso le dipendenze partono e arrivano al suo antenato visibile', () => {
    const { nodes: placed, edges } = layoutMap(nodes(), new Set(['B']), new Map(), true)
    expect(placed.map(n => n.node.id)).toEqual(['A', 'A.ONE', 'A.TWO', 'B'])
    expect(placed.find(n => n.node.id === 'B')?.collapsed).toBe(true)
    const deps = edges.filter(e => e.kind === 'dependency').map(e => [e.source, e.target])
    // A.TWO dipende da B.X, nascosto dentro B; B.X dipende da A, e la freccia parte da B.
    expect(deps).toEqual([
      ['0.1', '0.0'],
      ['0.1', '1'],
      ['1', '0'],
    ])
  })

  it('sceglie i lati delle dipendenze per non attraversare i nodi', () => {
    const { edges } = layoutMap(nodes(), new Set(), new Map(), true)
    const side = (source: string, target: string) => {
      const e = edges.find(x => x.kind === 'dependency' && x.source === source && x.target === target)!
      return [e.sourceSide, e.targetSide]
    }
    // Stessa colonna: a destra tutti e due. Verso la colonna a sinistra: esce a sinistra.
    expect(side('0.1', '0.0')).toEqual(['right', 'right'])
    expect(side('1.0', '0')).toEqual(['left', 'right'])
  })

  it('ignora le dipendenze verso nodi che non esistono', () => {
    const list = nodes()
    list[0]!.children[0]!.depends_on.push('NESSUNO')
    const { edges } = layoutMap(list, new Set(), new Map(), true)
    expect(edges.some(e => e.target === undefined)).toBe(false)
    expect(edges.filter(e => e.source === '0.0')).toHaveLength(0)
  })
})
