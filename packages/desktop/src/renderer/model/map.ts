// La mappa del blueprint: gerarchia come albero da sinistra a destra, dipendenze come archi tratteggiati.

import dagre from '@dagrejs/dagre'

import { walk, type BlueprintNode } from '@blueprint-plan/core'

import { visibleRows, type IssueCount, type Row } from './tree'

export const MAP_NODE_WIDTH = 240
export const MAP_NODE_HEIGHT = 60

export interface MapNode {
  /** La chiave della riga nell'albero: unica anche con ID duplicati. */
  key: string
  node: BlueprintNode
  issues: IssueCount
  /** Ha figli nascosti perché il nodo è chiuso nell'albero. */
  collapsed: boolean
  /** Angolo in alto a sinistra. */
  x: number
  y: number
}

export type Side = 'left' | 'right'

export interface MapEdge {
  id: string
  source: string
  target: string
  kind: 'child' | 'dependency'
  /** Da quale lato l'arco esce dal nodo di partenza ed entra in quello di arrivo. */
  sourceSide: Side
  targetSide: Side
}

export interface MapLayout {
  nodes: MapNode[]
  edges: MapEdge[]
}

/**
 * Dispone i nodi visibili (quelli chiusi nell'albero nascondono i figli anche qui).
 * Il layout segue solo la gerarchia, così la forma non cambia accendendo le dipendenze.
 * Una dipendenza da o verso un nodo nascosto parte o arriva al suo antenato visibile.
 */
export function layoutMap(
  nodes: BlueprintNode[],
  collapsed: ReadonlySet<string>,
  issues: ReadonlyMap<string, IssueCount>,
  showDependencies: boolean,
): MapLayout {
  const rows = visibleRows(nodes, collapsed, issues)
  const graph = new dagre.graphlib.Graph()
  graph.setGraph({ rankdir: 'LR', nodesep: 16, ranksep: 56, marginx: 16, marginy: 16 })
  graph.setDefaultEdgeLabel(() => ({}))

  const edges: MapEdge[] = []
  const keyOfVisible = new Map<string, string>()
  for (const row of rows) {
    if (!keyOfVisible.has(row.node.id)) keyOfVisible.set(row.node.id, row.key)
    graph.setNode(row.key, { width: MAP_NODE_WIDTH, height: MAP_NODE_HEIGHT })
    const parentKey = parentOf(row)
    if (parentKey !== undefined) {
      graph.setEdge(parentKey, row.key)
      edges.push({ id: `child:${row.key}`, source: parentKey, target: row.key, kind: 'child', sourceSide: 'right', targetSide: 'left' })
    }
  }
  dagre.layout(graph)

  const xOf = (key: string) => (graph.node(key) as { x: number }).x
  if (showDependencies) {
    const visibleKeyOf = visibleAncestors(nodes, keyOfVisible)
    const seen = new Set<string>()
    // Tutti i nodi, anche quelli nascosti: come le frecce entranti, anche le uscenti passano all'antenato visibile.
    walk(nodes, node => {
      const source = visibleKeyOf.get(node.id)
      if (source === undefined) return
      for (const dep of node.depends_on) {
        const target = visibleKeyOf.get(dep)
        const id = `dep:${source}->${target}`
        if (target === undefined || target === source || seen.has(id)) continue
        seen.add(id)
        edges.push({ id, source, target, kind: 'dependency', ...sides(xOf(source), xOf(target)) })
      }
    })
  }

  return {
    nodes: rows.map(row => {
      const { x, y } = graph.node(row.key) as { x: number; y: number }
      return {
        key: row.key,
        node: row.node,
        issues: row.issues,
        collapsed: row.collapsed,
        x: x - MAP_NODE_WIDTH / 2,
        y: y - MAP_NODE_HEIGHT / 2,
      }
    }),
    edges,
  }
}

/**
 * I lati di una dipendenza: verso destra esce a destra ed entra a sinistra, verso sinistra il contrario;
 * nella stessa colonna esce ed entra a destra, come una parentesi, senza attraversare i nodi.
 */
function sides(sourceX: number, targetX: number): { sourceSide: Side; targetSide: Side } {
  if (Math.abs(sourceX - targetX) < 1) return { sourceSide: 'right', targetSide: 'right' }
  return sourceX < targetX ? { sourceSide: 'right', targetSide: 'left' } : { sourceSide: 'left', targetSide: 'right' }
}

/** La chiave del genitore si ricava da quella della riga: `0.2.1` sta sotto `0.2`. */
function parentOf(row: Row): string | undefined {
  const cut = row.key.lastIndexOf('.')
  return cut < 0 ? undefined : row.key.slice(0, cut)
}

/** Per ogni ID, la chiave del nodo visibile che lo rappresenta: lui stesso o l'antenato chiuso più vicino. */
function visibleAncestors(nodes: BlueprintNode[], keyOfVisible: ReadonlyMap<string, string>): Map<string, string> {
  const result = new Map<string, string>()
  const visit = (list: BlueprintNode[], shownBy: string | undefined) => {
    for (const node of list) {
      // Un nodo visibile rappresenta sé stesso; uno nascosto, l'antenato visibile più vicino.
      const key = keyOfVisible.get(node.id) ?? shownBy
      if (key !== undefined && !result.has(node.id)) result.set(node.id, key)
      visit(node.children, key)
    }
  }
  visit(nodes, undefined)
  return result
}
