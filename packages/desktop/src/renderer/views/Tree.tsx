import { useEffect, useRef, type KeyboardEvent } from 'react'

import type { MoveDirection } from '@blueprint-plan/core'

import type { Row } from '../model/tree'
import { PRIORITY_LABEL, STATUS_LABEL, TYPE_LABEL } from '../text'

export type AddWhere = 'root' | 'sibling' | 'child'

interface TreeProps {
  rows: Row[]
  selectedId: string | undefined
  /** Falso quando lo YAML non si legge: l'albero mostra l'ultima versione valida e non si modifica. */
  editable: boolean
  onSelect(id: string): void
  onToggle(id: string): void
  onAdd(where: AddWhere): void
  onMove(how: MoveDirection): void
  onDelete(): void
  /** Invio su un nodo: porta al suo titolo nel form. */
  onEdit(): void
}

export function Tree({ rows, selectedId, editable, onSelect, onToggle, onAdd, onMove, onDelete, onEdit }: TreeProps) {
  const selectedIndex = rows.findIndex(r => r.node.id === selectedId)
  const selected = rows[selectedIndex]
  const itemRefs = useRef(new Map<string, HTMLDivElement>())

  useEffect(() => {
    if (selected) itemRefs.current.get(selected.key)?.scrollIntoView({ block: 'nearest' })
  }, [selected])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const go = (index: number) => {
      const row = rows[index]
      if (row) onSelect(row.node.id)
    }
    if (event.altKey) {
      const how: Record<string, MoveDirection> = { ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'indent', ArrowLeft: 'outdent' }
      const direction = how[event.key]
      if (direction && selected && editable) {
        event.preventDefault()
        onMove(direction)
      }
      return
    }
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        go(selectedIndex < 0 ? 0 : selectedIndex + 1)
        break
      case 'ArrowUp':
        event.preventDefault()
        go(selectedIndex < 0 ? 0 : selectedIndex - 1)
        break
      case 'Home':
        event.preventDefault()
        go(0)
        break
      case 'End':
        event.preventDefault()
        go(rows.length - 1)
        break
      case 'ArrowRight':
        if (!selected) break
        event.preventDefault()
        if (selected.hasChildren && selected.collapsed) onToggle(selected.node.id)
        else if (selected.hasChildren) go(selectedIndex + 1)
        break
      case 'ArrowLeft':
        if (!selected) break
        event.preventDefault()
        if (selected.hasChildren && !selected.collapsed) onToggle(selected.node.id)
        else if (selected.parentId !== undefined) onSelect(selected.parentId)
        break
      case 'Enter':
        if (selected) {
          event.preventDefault()
          onEdit()
        }
        break
      case 'Delete':
        if (selected && editable) {
          event.preventDefault()
          onDelete()
        }
        break
    }
  }

  const canAct = editable && selected !== undefined
  return (
    <section className="tree-pane" aria-label="Albero dei nodi">
      <div className="toolbar" role="toolbar" aria-label="Azioni sui nodi">
        <ToolButton label="Aggiungi un nodo radice" text="+ Radice" disabled={!editable} onClick={() => onAdd('root')} />
        <ToolButton label="Aggiungi un nodo dopo quello selezionato" text="+ Fratello" disabled={!canAct} onClick={() => onAdd('sibling')} />
        <ToolButton label="Aggiungi un figlio al nodo selezionato" text="+ Figlio" disabled={!canAct} onClick={() => onAdd('child')} />
        <span className="toolbar-break" />
        <ToolButton label="Sposta su" shortcut="Alt+↑" text="↑" disabled={!canAct} onClick={() => onMove('up')} />
        <ToolButton label="Sposta giù" shortcut="Alt+↓" text="↓" disabled={!canAct} onClick={() => onMove('down')} />
        <ToolButton label="Sposta dentro il nodo precedente" shortcut="Alt+→" text="→" disabled={!canAct} onClick={() => onMove('indent')} />
        <ToolButton label="Sposta fuori dal genitore" shortcut="Alt+←" text="←" disabled={!canAct} onClick={() => onMove('outdent')} />
        <ToolButton label="Elimina il nodo selezionato" shortcut="Canc" text="Elimina" danger disabled={!canAct} onClick={onDelete} />
      </div>
      {rows.length === 0 ? (
        <div className="empty">
          <p>Il blueprint non ha ancora nodi.</p>
          <button type="button" className="button primary" disabled={!editable} onClick={() => onAdd('root')}>
            Aggiungi il primo nodo
          </button>
        </div>
      ) : (
        <div
          className="tree"
          role="tree"
          aria-label="Nodi del blueprint"
          tabIndex={0}
          aria-activedescendant={selected ? `row-${selected.key}` : undefined}
          onKeyDown={onKeyDown}
        >
          {rows.map(row => (
            <TreeRow
              key={row.key}
              row={row}
              selected={row === selected}
              ref={element => {
                if (element) itemRefs.current.set(row.key, element)
                else itemRefs.current.delete(row.key)
              }}
              onSelect={() => onSelect(row.node.id)}
              onToggle={() => onToggle(row.node.id)}
            />
          ))}
        </div>
      )}
    </section>
  )
}

interface TreeRowProps {
  row: Row
  selected: boolean
  ref: (element: HTMLDivElement | null) => void
  onSelect(): void
  onToggle(): void
}

function TreeRow({ row, selected, ref, onSelect, onToggle }: TreeRowProps) {
  const { node, depth, hasChildren, collapsed, issues } = row
  return (
    <div
      ref={ref}
      id={`row-${row.key}`}
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={selected}
      aria-expanded={hasChildren ? !collapsed : undefined}
      className={`row${selected ? ' selected' : ''}${node.status === 'done' ? ' done' : ''}`}
      style={{ paddingLeft: 8 + depth * 18 }}
      onClick={onSelect}
    >
      <span
        className={`chevron${hasChildren ? '' : ' leaf'}`}
        aria-hidden="true"
        onClick={event => {
          if (!hasChildren) return
          event.stopPropagation()
          onToggle()
        }}
      >
        {hasChildren ? (collapsed ? '▸' : '▾') : ''}
      </span>
      <span
        className={`priority p-${node.priority}${node.priorityDeclared ? '' : ' inherited'}`}
        title={node.priorityDeclared ? `Priorità ${PRIORITY_LABEL[node.priority]}` : `Priorità ${PRIORITY_LABEL[node.priority]}, ereditata`}
      >
        {PRIORITY_LABEL[node.priority]}
      </span>
      <span className="row-text">
        <span className="row-id">{node.id}</span>
        <span className="row-title">{node.title}</span>
      </span>
      <span className="row-meta">
        <span className="sr-only">
          {TYPE_LABEL[node.type]}, {STATUS_LABEL[node.status]}
        </span>
        {issues.errors > 0 && (
          <span className="count error" title={`${issues.errors} ${issues.errors === 1 ? 'errore' : 'errori'}`}>
            {issues.errors}
          </span>
        )}
        {issues.warnings > 0 && (
          <span className="count warning" title={`${issues.warnings} ${issues.warnings === 1 ? 'avviso' : 'avvisi'}`}>
            {issues.warnings}
          </span>
        )}
      </span>
    </div>
  )
}

interface ToolButtonProps {
  label: string
  text: string
  shortcut?: string
  danger?: boolean
  disabled: boolean
  onClick(): void
}

function ToolButton({ label, text, shortcut, danger, disabled, onClick }: ToolButtonProps) {
  const tip = shortcut ? `${label} (${shortcut})` : label
  return (
    <button type="button" className={`tool${danger ? ' danger' : ''}`} aria-label={label} title={tip} disabled={disabled} onClick={onClick}>
      {text}
    </button>
  )
}
