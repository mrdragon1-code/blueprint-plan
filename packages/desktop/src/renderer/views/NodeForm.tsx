import { useEffect, useRef, useState, type KeyboardEvent } from 'react'

import { NODE_TYPES, PRIORITIES, STATUSES, type BlueprintNode, type Diagnostic, type EditOp, type Priority } from '@blueprint-plan/core'

import { INHERIT, fieldsOf, opFor, type FieldName } from '../model/form'
import { PRIORITY_LABEL, STATUS_LABEL, TYPE_LABEL } from '../text'

/** I campi con un suggerimento sotto, collegato per i lettori di schermo. */
const HINTED: ReadonlySet<FieldName> = new Set(['id', 'acceptance', 'depends_on', 'rank'])

/** L'esito di una modifica: l'ID del nodo dopo la modifica, o il testo dell'errore. */
export type ApplyResult = { ok: true; id: string } | { ok: false; error: string }

interface NodeFormProps {
  node: BlueprintNode
  /** La priorità che il nodo eredita se non ne dichiara una. */
  inheritedPriority: Priority
  diagnostics: Diagnostic[]
  editable: boolean
  /** Cambia a ogni richiesta di portare il cursore sul titolo (Invio nell'albero, nodo appena creato). */
  focusTitle: number
  onApply(op: EditOp): ApplyResult
  onSelect(id: string): void
  /**
   * Modifiche non applicate che vanno perse, e lo si dice: `rejected` alla chiusura del form con modifiche
   * rifiutate (un ID già usato), `replaced` quando il campo cambia sotto (ricarica dal disco, Annulla).
   */
  onDraftsLost(fields: string[], reason: 'rejected' | 'replaced'): void
}

const FIELD_LABEL: Record<FieldName, string> = {
  id: 'ID',
  title: 'Titolo',
  type: 'Tipo',
  priority: 'Priorità',
  status: 'Stato',
  description: 'Descrizione',
  acceptance: 'Criteri di accettazione',
  depends_on: 'Dipende da',
  rank: 'Ordine',
}

/**
 * I campi si applicano quando si esce dal campo (o con Invio); i menu subito. Finché un valore
 * non è applicato resta come bozza nel campo, con l'eventuale errore sotto.
 */
export function NodeForm({ node, inheritedPriority, diagnostics, editable, focusTitle, onApply, onSelect, onDraftsLost }: NodeFormProps) {
  const [drafts, setDrafts] = useState<Partial<Record<FieldName, string>>>({})
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({})
  const titleRef = useRef<HTMLInputElement>(null)
  const fields = fieldsOf(node)
  const value = (field: FieldName) => drafts[field] ?? fields[field]

  const lost = useRef(onDraftsLost)
  lost.current = onDraftsLost
  const draftsNow = useRef(drafts)
  draftsNow.current = drafts

  // Se un campo cambia sotto la bozza (ricarica dal disco, Annulla), vale il valore nuovo.
  const previous = useRef(fields)
  const fieldsKey = JSON.stringify(fields)
  useEffect(() => {
    const changed = (Object.keys(fields) as FieldName[]).filter(f => fields[f] !== previous.current[f])
    previous.current = fields
    if (changed.length === 0) return
    const replaced = changed.filter(f => draftsNow.current[f] !== undefined && draftsNow.current[f] !== fields[f])
    if (replaced.length > 0) lost.current(replaced.map(f => FIELD_LABEL[f]), 'replaced')
    const drop = <T,>(record: Partial<Record<FieldName, T>>) => {
      const next = { ...record }
      for (const f of changed) delete next[f]
      return next
    }
    setDrafts(drop)
    setErrors(drop)
    // Dipende dal contenuto dei campi, non dall’oggetto `fields`, che è nuovo a ogni render.
  }, [fieldsKey])

  // Alla chiusura del form (altro nodo selezionato) le modifiche rifiutate non restano nascoste.
  const rejected = useRef<FieldName[]>([])
  rejected.current = (Object.keys(errors) as FieldName[]).filter(f => errors[f] !== undefined && drafts[f] !== undefined)
  useEffect(
    () => () => {
      if (rejected.current.length > 0) lost.current(rejected.current.map(f => FIELD_LABEL[f]), 'rejected')
    },
    [],
  )

  useEffect(() => {
    if (focusTitle === 0) return
    titleRef.current?.focus()
    titleRef.current?.select()
  }, [focusTitle])

  const change = (field: FieldName, text: string) => {
    setDrafts(d => ({ ...d, [field]: text }))
    setErrors(e => (e[field] === undefined ? e : { ...e, [field]: undefined }))
  }
  const forget = (field: FieldName) => {
    setDrafts(({ [field]: _drop, ...rest }) => rest)
    setErrors(({ [field]: _drop, ...rest }) => rest)
  }
  const commit = (field: FieldName, text: string = value(field)) => {
    const op = opFor(node, field, text)
    if (!op) return forget(field)
    const result = onApply(op)
    if (result.ok) {
      forget(field)
      if (result.id !== node.id) onSelect(result.id)
    } else {
      setDrafts(d => ({ ...d, [field]: text }))
      setErrors(e => ({ ...e, [field]: result.error }))
    }
  }

  const inputKeys = (field: FieldName) => (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit(field)
    } else if (event.key === 'Escape') {
      forget(field)
    }
  }
  const areaKeys = (field: FieldName) => (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && event.ctrlKey) {
      event.preventDefault()
      commit(field)
    } else if (event.key === 'Escape') {
      forget(field)
    }
  }

  const text = (field: FieldName) => ({
    id: `field-${field}`,
    value: value(field),
    disabled: !editable,
    'aria-invalid': errors[field] !== undefined,
    'aria-describedby': errors[field] !== undefined ? `error-${field}` : HINTED.has(field) ? `hint-${field}` : undefined,
    onChange: (event: { target: { value: string } }) => change(field, event.target.value),
    onBlur: () => commit(field),
  })
  const error = (field: FieldName) =>
    errors[field] !== undefined && (
      <p className="field-error" id={`error-${field}`} role="alert">
        {errors[field]}
      </p>
    )

  return (
    <section className="form-pane" aria-label={`Nodo ${node.id}`}>
      <header className="form-header">
        <h2>{node.title}</h2>
        <p className="muted mono">{node.id}</p>
      </header>

      {diagnostics.length > 0 && (
        <ul className="node-issues" aria-label="Problemi di questo nodo">
          {diagnostics.map((d, i) => (
            <li key={i} className={d.severity}>
              <span className="issue-mark" aria-hidden="true">
                {d.severity === 'error' ? '●' : '▲'}
              </span>
              <span className="sr-only">{d.severity === 'error' ? 'Errore: ' : 'Avviso: '}</span>
              {d.message}
            </li>
          ))}
        </ul>
      )}

      <div className="field">
        <label htmlFor="field-title">Titolo</label>
        <input ref={titleRef} type="text" {...text('title')} onKeyDown={inputKeys('title')} />
        {error('title')}
      </div>

      <div className="field">
        <label htmlFor="field-id">ID</label>
        <input type="text" className="mono" spellCheck={false} {...text('id')} onKeyDown={inputKeys('id')} />
        {error('id') || (
          <p className="hint" id="hint-id">
            Cambiarlo aggiorna anche le dipendenze che lo citano.
          </p>
        )}
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="field-type">Tipo</label>
          <select id="field-type" value={value('type')} disabled={!editable} onChange={e => commit('type', e.target.value)}>
            {NODE_TYPES.map(t => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="field-priority">Priorità</label>
          <select id="field-priority" value={value('priority')} disabled={!editable} onChange={e => commit('priority', e.target.value)}>
            <option value={INHERIT}>Ereditata ({PRIORITY_LABEL[inheritedPriority]})</option>
            {PRIORITIES.map(p => (
              <option key={p} value={p}>
                {PRIORITY_LABEL[p]}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="field-status">Stato</label>
          <select id="field-status" value={value('status')} disabled={!editable} onChange={e => commit('status', e.target.value)}>
            {STATUSES.map(s => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
      </div>
      {error('type') || error('priority') || error('status')}

      <div className="field">
        <label htmlFor="field-description">Descrizione</label>
        <textarea rows={4} {...text('description')} onKeyDown={areaKeys('description')} />
        {error('description')}
      </div>

      <div className="field">
        <label htmlFor="field-acceptance">Criteri di accettazione</label>
        <textarea rows={4} {...text('acceptance')} onKeyDown={areaKeys('acceptance')} />
        {error('acceptance') || (
          <p className="hint" id="hint-acceptance">
            Uno per riga, verificabile: «premendo Invio l'attività compare in cima».
          </p>
        )}
      </div>

      <div className="field">
        <label htmlFor="field-depends_on">Dipende da</label>
        <input type="text" className="mono" spellCheck={false} {...text('depends_on')} onKeyDown={inputKeys('depends_on')} />
        {error('depends_on') || (
          <p className="hint" id="hint-depends_on">
            ID separati da virgola, per esempio TASKS.CREATE, AUTH
          </p>
        )}
      </div>

      <div className="field narrow">
        <label htmlFor="field-rank">Ordine</label>
        <input type="text" inputMode="numeric" {...text('rank')} onKeyDown={inputKeys('rank')} />
        {error('rank') || (
          <p className="hint" id="hint-rank">
            Facoltativo: 1, 2, 3… tra nodi della stessa priorità.
          </p>
        )}
      </div>
    </section>
  )
}
