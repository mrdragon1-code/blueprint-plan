// I campi del form di un nodo e la modifica del core che corrisponde a ciascuno.

import type { BlueprintNode, EditOp, NodeType, NodePatch, Priority, Status } from '@blueprint-plan/core'

export type FieldName = 'id' | 'title' | 'type' | 'priority' | 'status' | 'description' | 'acceptance' | 'depends_on' | 'rank'

/** I valori dei campi come testo, come stanno nel form. */
export type Fields = Record<FieldName, string>

/** Valore del menu della priorità quando il nodo non la dichiara e la eredita. */
export const INHERIT = ''

export function fieldsOf(node: BlueprintNode): Fields {
  return {
    id: node.id,
    title: node.title,
    type: node.type,
    priority: node.priorityDeclared ? node.priority : INHERIT,
    status: node.status,
    description: node.description ?? '',
    acceptance: node.acceptance.join('\n'),
    depends_on: node.depends_on.join(', '),
    rank: node.rank === undefined ? '' : String(node.rank),
  }
}

/** Una voce per riga, senza righe vuote. */
export const lines = (text: string): string[] =>
  text
    .split('\n')
    .map(s => s.trim())
    .filter(s => s !== '')

/** ID separati da virgole o spazi. */
export const idList = (text: string): string[] =>
  text
    .split(/[,\s]+/)
    .map(s => s.trim())
    .filter(s => s !== '')

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i])

/**
 * La modifica che porta il campo `field` di `node` al valore `value`, o `undefined` se non cambia nulla.
 * Un campo svuotato toglie la chiave dal file.
 */
export function opFor(node: BlueprintNode, field: FieldName, value: string): EditOp | undefined {
  const id = node.id
  const update = (patch: NodePatch): EditOp => ({ kind: 'update', id, patch })
  switch (field) {
    case 'id': {
      const newId = value.trim()
      return newId === id ? undefined : { kind: 'rename', id, newId }
    }
    case 'title':
      return value.trim() === node.title ? undefined : update({ title: value.trim() })
    case 'type':
      return value === node.type ? undefined : update({ type: value as NodeType })
    case 'priority': {
      const declared = node.priorityDeclared ? node.priority : INHERIT
      if (value === declared) return undefined
      return update({ priority: value === INHERIT ? null : (value as Priority) })
    }
    case 'status':
      return value === node.status ? undefined : update({ status: value as Status })
    case 'description': {
      const text = value.trim()
      if (text === (node.description ?? '').trim()) return undefined
      return update({ description: text === '' ? null : text })
    }
    case 'acceptance': {
      const list = lines(value)
      if (sameList(list, node.acceptance)) return undefined
      return update({ acceptance: list.length === 0 ? null : list })
    }
    case 'depends_on': {
      const list = idList(value)
      if (sameList(list, node.depends_on)) return undefined
      return update({ depends_on: list.length === 0 ? null : list })
    }
    case 'rank': {
      const text = value.trim()
      if (text === (node.rank === undefined ? '' : String(node.rank))) return undefined
      // Un valore non intero arriva al core, che lo rifiuta con il suo errore.
      return update({ rank: text === '' ? null : Number(text) })
    }
  }
}
