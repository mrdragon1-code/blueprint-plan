// Logica pura del pannello: righe dell'albero, form e operazioni di modifica. Nessun $ qui.
import type { DraftFields, DraftMode, PanelDraft, PanelIssue, PanelView } from '../types'
import type { BlueprintNode, EditOp, NodePatch, NodeType } from './vendor/core.js'

export interface Row {
  node: BlueprintNode
  depth: number
  hasChildren: boolean
  isCollapsed: boolean
}

/** Le righe visibili dell'albero: i figli di un nodo chiuso non compaiono. */
export function visibleRows(nodes: BlueprintNode[], collapsed: readonly string[]): Row[] {
  const rows: Row[] = []
  const visit = (list: BlueprintNode[], depth: number): void => {
    for (const node of list) {
      const isCollapsed = collapsed.includes(node.id)
      rows.push({ node, depth, hasChildren: node.children.length > 0, isCollapsed })
      if (!isCollapsed) visit(node.children, depth + 1)
    }
  }
  visit(nodes, 0)
  return rows
}

export interface Found {
  node: BlueprintNode
  parent?: BlueprintNode
}

export function findNode(nodes: BlueprintNode[], id: string | undefined): Found | undefined {
  if (id === undefined) return undefined
  const visit = (list: BlueprintNode[], parent: BlueprintNode | undefined): Found | undefined => {
    for (const node of list) {
      if (node.id === id) return parent ? { node, parent } : { node }
      const inside = visit(node.children, node)
      if (inside) return inside
    }
    return undefined
  }
  return visit(nodes, undefined)
}

const allNodes = (nodes: BlueprintNode[]): BlueprintNode[] => nodes.flatMap(n => [n, ...allNodes(n.children)])

/** Quanti nodi e quanti riferimenti `depends_on` toglie l'eliminazione di `node`. */
export function deleteImpact(nodes: BlueprintNode[], node: BlueprintNode): { nodes: number; references: number } {
  const removed = new Set(allNodes([node]).map(n => n.id))
  const references = allNodes(nodes)
    .filter(n => !removed.has(n.id))
    .reduce((sum, n) => sum + n.depends_on.filter(dep => removed.has(dep)).length, 0)
  return { nodes: removed.size, references }
}

/** Errori e avvisi per nodo, per i contatori nell'albero. */
export function issueCounts(issues: readonly PanelIssue[]): Map<string, { errors: number; warnings: number }> {
  const counts = new Map<string, { errors: number; warnings: number }>()
  for (const issue of issues) {
    if (issue.nodeId === undefined) continue
    const c = counts.get(issue.nodeId) ?? { errors: 0, warnings: 0 }
    if (issue.severity === 'error') c.errors += 1
    else c.warnings += 1
    counts.set(issue.nodeId, c)
  }
  return counts
}

const CHILD_TYPE: Record<NodeType, NodeType> = {
  epic: 'feature',
  feature: 'requirement',
  requirement: 'requirement',
  constraint: 'requirement',
  decision: 'decision',
  question: 'question',
}

/** I campi iniziali del form: quelli del nodo da modificare, o valori sensati per uno nuovo. */
export function initialFields(mode: DraftMode, target: BlueprintNode | undefined): DraftFields {
  if (mode === 'edit' && target) {
    return {
      id: target.id,
      title: target.title,
      type: target.type,
      priority: target.priorityDeclared ? target.priority : 'inherit',
      status: target.status,
      description: target.description ?? '',
      acceptance: target.acceptance.join('\n'),
      depends_on: target.depends_on.join(', '),
    }
  }
  const type: NodeType = mode === 'add-child' && target ? CHILD_TYPE[target.type] : mode === 'add-sibling' && target ? target.type : 'epic'
  return { id: '', title: '', type, priority: 'inherit', status: 'idea', description: '', acceptance: '', depends_on: '' }
}

const lines = (text: string): string[] => text.split('\n').map(s => s.trim()).filter(s => s !== '')
const idList = (text: string): string[] => text.split(/[,\s]+/).map(s => s.trim()).filter(s => s !== '')
/**
 * Solo i campi che la persona ha cambiato nel form rispetto a quando l'ha aperto: le chiavi non toccate
 * restano com'erano nel file (commenti compresi), anche se nel frattempo un altro editor le ha modificate.
 */
function touchedFields(fields: DraftFields, initial: DraftFields): NodePatch {
  const patch: NodePatch = {}
  if (fields.title.trim() !== initial.title.trim()) patch.title = fields.title.trim()
  if (fields.type !== initial.type) patch.type = fields.type
  if (fields.priority !== initial.priority) patch.priority = fields.priority === 'inherit' ? null : fields.priority
  if (fields.status !== initial.status) patch.status = fields.status
  if (fields.description.trim() !== initial.description.trim()) {
    const description = fields.description.trim()
    patch.description = description === '' ? null : description
  }
  // Le liste si confrontano dopo la normalizzazione: solo spazi o virgole diversi non riscrivono la chiave.
  const acceptance = lines(fields.acceptance)
  if (acceptance.join('\n') !== lines(initial.acceptance).join('\n')) patch.acceptance = acceptance
  const dependsOn = idList(fields.depends_on)
  if (dependsOn.join(',') !== idList(initial.depends_on).join(',')) patch.depends_on = dependsOn
  return patch
}

/** Le operazioni che il salvataggio del form applica, in ordine. */
export function draftOps(draft: PanelDraft): EditOp[] {
  const { fields, initial } = draft
  if (draft.mode === 'edit') {
    const id = draft.targetId ?? ''
    const newId = fields.id.trim()
    // Un ID svuotato non rinomina: resta quello di prima.
    const isRenamed = newId !== '' && newId !== initial.id
    const ops: EditOp[] = isRenamed ? [{ kind: 'rename', id, newId }] : []
    ops.push({ kind: 'update', id: isRenamed ? newId : id, patch: touchedFields(fields, initial) })
    return ops
  }

  const description = fields.description.trim()
  const node = {
    type: fields.type,
    title: fields.title.trim(),
    ...(fields.id.trim() !== '' ? { id: fields.id.trim() } : {}),
    ...(fields.priority !== 'inherit' ? { priority: fields.priority } : {}),
    ...(fields.status !== 'idea' ? { status: fields.status } : {}),
    ...(description !== '' ? { description } : {}),
    ...(lines(fields.acceptance).length > 0 ? { acceptance: lines(fields.acceptance) } : {}),
    ...(idList(fields.depends_on).length > 0 ? { depends_on: idList(fields.depends_on) } : {}),
  }
  if (draft.mode === 'add-child') return [{ kind: 'add', parentId: draft.targetId ?? '', node }]
  if (draft.mode === 'add-sibling') return [{ kind: 'add', afterId: draft.targetId ?? '', node }]
  return [{ kind: 'add', node }]
}

/**
 * La vista dopo una modifica: toglie i riferimenti a nodi che non esistono più (chiusi, in attesa di
 * conferma), sceglie il nodo da selezionare e apre `expandId`, perché il nodo selezionato resti visibile.
 */
export function viewAfterWrite(
  v: PanelView,
  nodes: BlueprintNode[],
  next: { selectedId?: string; expandId?: string; notice?: string },
): PanelView {
  const ids = new Set(allNodes(nodes).map(n => n.id))
  const selectedId = next.selectedId ?? v.selectedId
  return {
    collapsed: v.collapsed.filter(id => ids.has(id) && id !== next.expandId),
    ...(selectedId !== undefined && ids.has(selectedId) ? { selectedId } : {}),
    ...(next.notice !== undefined ? { notice: next.notice } : {}),
  }
}
