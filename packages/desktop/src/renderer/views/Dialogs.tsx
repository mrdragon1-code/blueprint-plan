import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'

import { NODE_TYPES, type BlueprintNode, type NodeType } from '@blueprint-plan/core'

import { TYPE_LABEL } from '../text'

export interface ModalProps {
  title: string
  /** Più larga, per contenuti lunghi come l'aiuto. */
  wide?: boolean
  /** Un'azione accanto al titolo: è il primo elemento con il focus. */
  headerAction?: ReactNode
  children: ReactNode
  onClose(): void
}

/** Finestra modale nativa: tiene il focus dentro, Esc chiude, alla chiusura il focus torna dov'era. */
export function Modal({ title, wide = false, headerAction, children, onClose }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    return () => {
      dialog.close()
      previous?.focus()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={`modal${wide ? ' wide' : ''}`}
      aria-label={title}
      onCancel={event => {
        event.preventDefault()
        onClose()
      }}
    >
      <div className="modal-header">
        <h2>{title}</h2>
        {headerAction}
      </div>
      {children}
    </dialog>
  )
}

interface ConfirmDeleteProps {
  node: BlueprintNode
  impact: { nodes: number; references: number }
  onConfirm(): void
  onCancel(): void
}

export function ConfirmDelete({ node, impact, onConfirm, onCancel }: ConfirmDeleteProps) {
  const children = impact.nodes - 1
  return (
    <Modal title={`Eliminare «${node.title}»?`} onClose={onCancel}>
      <p>
        Il nodo <span className="mono">{node.id}</span> viene tolto dal blueprint
        {children > 0 && (
          <>
            {' '}
            insieme a {children === 1 ? 'un nodo figlio' : `${children} nodi figli`}
          </>
        )}
        .
      </p>
      {impact.references > 0 && (
        <p>
          {impact.references === 1
            ? 'Viene tolto anche un riferimento nelle dipendenze di altri nodi.'
            : `Vengono tolti anche ${impact.references} riferimenti nelle dipendenze di altri nodi.`}
        </p>
      )}
      <p className="muted">Puoi tornare indietro con Ctrl+Z finché non chiudi l'app.</p>
      <div className="modal-actions">
        <button type="button" className="button" autoFocus onClick={onCancel}>
          Annulla
        </button>
        <button type="button" className="button danger" onClick={onConfirm}>
          Elimina il nodo
        </button>
      </div>
    </Modal>
  )
}

export interface AddRequest {
  title: string
  type: NodeType
  /** Vuoto: l'ID lo propone il core dal titolo. */
  id: string
}

interface AddNodeProps {
  /** Dove va il nodo, per il titolo della finestra: «sotto TASKS», «dopo TASKS.CREATE», «alla radice». */
  placement: string
  initialType: NodeType
  suggestId(title: string): string
  /** Restituisce il testo dell'errore se il nodo non si può aggiungere. */
  onAdd(request: AddRequest): string | undefined
  onCancel(): void
}

export function AddNode({ placement, initialType, suggestId, onAdd, onCancel }: AddNodeProps) {
  const [title, setTitle] = useState('')
  const [type, setType] = useState<NodeType>(initialType)
  const [id, setId] = useState('')
  const [error, setError] = useState<string>()
  const suggestion = title.trim() === '' ? '' : suggestId(title.trim())

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (title.trim() === '') {
      setError('Scrivi un titolo per il nodo.')
      return
    }
    const failure = onAdd({ title: title.trim(), type, id: id.trim() })
    if (failure !== undefined) setError(failure)
  }

  return (
    <Modal title={`Nuovo nodo ${placement}`} onClose={onCancel}>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="add-title">Titolo</label>
          <input
            id="add-title"
            type="text"
            autoFocus
            value={title}
            aria-invalid={error !== undefined}
            aria-describedby={error !== undefined ? 'add-error' : undefined}
            onChange={e => {
              setTitle(e.target.value)
              setError(undefined)
            }}
          />
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="add-type">Tipo</label>
            <select id="add-type" value={type} onChange={e => setType(e.target.value as NodeType)}>
              {NODE_TYPES.map(t => (
                <option key={t} value={t}>
                  {TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="add-id">ID</label>
            <input
              id="add-id"
              type="text"
              className="mono"
              spellCheck={false}
              value={id}
              placeholder={suggestion}
              aria-describedby="add-id-hint"
              onChange={e => {
                setId(e.target.value)
                setError(undefined)
              }}
            />
          </div>
        </div>
        <p className="hint" id="add-id-hint">
          Lascia l'ID vuoto per usare quello proposto dal titolo.
        </p>
        {error !== undefined && (
          <p className="field-error" id="add-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button" onClick={onCancel}>
            Annulla
          </button>
          <button type="submit" className="button primary">
            Aggiungi il nodo
          </button>
        </div>
      </form>
    </Modal>
  )
}

interface ConfirmClaudeProps {
  /** Vero se insieme al blueprint parte anche il testo del piano. */
  withPlan: boolean
  onConfirm(): void
  onCancel(): void
}

/** La prima volta, prima di mandare qualcosa a Claude: cosa parte, con quale account, cosa può fare. */
export function ConfirmClaude({ withPlan, onConfirm, onCancel }: ConfirmClaudeProps) {
  return (
    <Modal title="Inviare il blueprint a Claude?" onClose={onCancel}>
      <p>
        Claude riceve il testo del blueprint{withPlan ? ' e quello del piano' : ''} e risponde con delle proposte. La richiesta usa il
        tuo account di Claude Code e conta nei tuoi limiti d'uso.
      </p>
      <p>
        Claude non può leggere altri file né modificare nulla: le sue proposte compaiono nella scheda Assistente e si applicano solo
        quando le confermi.
      </p>
      <p className="muted">
        {withPlan
          ? 'Questa domanda non comparirà più, né per il piano né per il solo blueprint.'
          : 'Questa domanda non comparirà più per il blueprint; per un piano te lo chiederò di nuovo.'}
      </p>
      <div className="modal-actions">
        <button type="button" className="button" autoFocus onClick={onCancel}>
          Annulla
        </button>
        <button type="button" className="button primary" onClick={onConfirm}>
          Invia a Claude
        </button>
      </div>
    </Modal>
  )
}
