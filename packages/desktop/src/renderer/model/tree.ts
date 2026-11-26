// L'albero dei nodi come righe da mostrare, e le informazioni che servono alle azioni sull'albero.

import { DEFAULT_PRIORITY, walk, type BlueprintNode, type Diagnostic, type NodeType, type Priority } from '@blueprint-plan/core'

export interface IssueCount {
  errors: number
  warnings: number
}

export interface Row {
  /** Chiave stabile anche con ID duplicati: la posizione nell'albero. */
  key: string
  node: BlueprintNode
  depth: number
  parentId: string | undefined
  /** La priorità del genitore: è quella che il nodo eredita se non ne dichiara una. */
  parentPriority: Priority
  hasChildren: boolean
  collapsed: boolean
  issues: IssueCount
}

const NO_ISSUES: IssueCount = { errors: 0, warnings: 0 }

/** Errori e avvisi per nodo. La diagnostica senza nodo (sintassi, progetto) resta solo nell'elenco. */
export function issueCounts(diagnostics: readonly Diagnostic[]): Map<string, IssueCount> {
  const counts = new Map<string, IssueCount>()
  for (const d of diagnostics) {
    if (d.nodeId === undefined) continue
    const c = counts.get(d.nodeId) ?? { errors: 0, warnings: 0 }
    if (d.severity === 'error') c.errors += 1
    else c.warnings += 1
    counts.set(d.nodeId, c)
  }
  return counts
}

/** Le righe visibili: i figli dei nodi chiusi non compaiono. */
export function visibleRows(
  nodes: BlueprintNode[],
  collapsed: ReadonlySet<string>,
  issues: ReadonlyMap<string, IssueCount>,
): Row[] {
  const rows: Row[] = []
  const visit = (list: BlueprintNode[], depth: number, parent: BlueprintNode | undefined, prefix: string) => {
    list.forEach((node, index) => {
      const key = prefix === '' ? String(index) : `${prefix}.${index}`
      const isCollapsed = collapsed.has(node.id)
      rows.push({
        key,
        node,
        depth,
        parentId: parent?.id,
        parentPriority: parent?.priority ?? DEFAULT_PRIORITY,
        hasChildren: node.children.length > 0,
        collapsed: isCollapsed,
        issues: issues.get(node.id) ?? NO_ISSUES,
      })
      if (!isCollapsed) visit(node.children, depth + 1, node, key)
    })
  }
  visit(nodes, 0, undefined, '')
  return rows
}

export interface Located {
  node: BlueprintNode
  parent: BlueprintNode | undefined
}

/** Il primo nodo con questo ID e il suo genitore. */
export function findNode(nodes: BlueprintNode[], id: string): Located | undefined {
  const search = (list: BlueprintNode[], parent: BlueprintNode | undefined): Located | undefined => {
    for (const node of list) {
      if (node.id === id) return { node, parent }
      const found = search(node.children, node)
      if (found) return found
    }
    return undefined
  }
  return search(nodes, undefined)
}

export function allIds(nodes: BlueprintNode[]): string[] {
  const ids: string[] = []
  walk(nodes, node => {
    ids.push(node.id)
  })
  return ids
}

/** Quanti nodi toglie l'eliminazione di `node` e quanti `depends_on` di altri nodi ripulisce. */
export function deleteImpact(nodes: BlueprintNode[], node: BlueprintNode): { nodes: number; references: number } {
  const removed = new Set(allIds([node]))
  let references = 0
  walk(nodes, other => {
    if (!removed.has(other.id)) references += other.depends_on.filter(dep => removed.has(dep)).length
  })
  return { nodes: removed.size, references }
}

/** Il nodo da selezionare dopo l'eliminazione: il fratello precedente, il successivo o il genitore. */
export function selectionAfterDelete(nodes: BlueprintNode[], id: string): string | undefined {
  const located = findNode(nodes, id)
  if (!located) return undefined
  const siblings = located.parent?.children ?? nodes
  const index = siblings.findIndex(n => n.id === id)
  return siblings[index - 1]?.id ?? siblings[index + 1]?.id ?? located.parent?.id
}

const CHILD_TYPE: Record<NodeType, NodeType> = {
  epic: 'feature',
  feature: 'requirement',
  requirement: 'requirement',
  constraint: 'requirement',
  decision: 'decision',
  question: 'question',
}

/** Il tipo proposto per un nodo nuovo: un figlio scende di livello, un fratello copia il tipo, la radice è un epic. */
export function newNodeType(where: 'child' | 'sibling' | 'root', target: BlueprintNode | undefined): NodeType {
  if (where === 'child' && target) return CHILD_TYPE[target.type]
  if (where === 'sibling' && target) return target.type
  return 'epic'
}

/** Quanti Must effettivi ci sono, per la barra in alto. */
export function mustCount(nodes: BlueprintNode[]): number {
  let count = 0
  walk(nodes, node => {
    if (node.priority === 'must') count += 1
  })
  return count
}
