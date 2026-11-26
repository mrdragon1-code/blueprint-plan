import { useEffect, useMemo, useRef, useState } from 'react'

import { coverage, type Blueprint, type CoverageItem } from '@blueprint-plan/core'

import type { PlanInfo } from '../../shared/api'
import { TYPE_LABEL } from '../text'

const api = window.blueprint

/** Il piano da controllare: un file (di solito della Plan Mode) o un testo incollato. */
export type PlanSource = { kind: 'file'; path: string; name: string; text: string } | { kind: 'text'; text: string }

interface CoverageViewProps {
  /** Il blueprint letto; con errori di validazione la copertura si calcola lo stesso. */
  blueprint: Blueprint | undefined
  plan: PlanSource | undefined
  onPlan(plan: PlanSource | undefined): void
  onSelect(id: string): void
  /** Chiede a Claude come migliorare il piano; `missing` sono i Must che non cita, come «ID: titolo». */
  onAskClaude(planText: string, missing: string[]): void
  claudeBusy: boolean
}

const TEXT = '__text'
const when = (ms: number) => new Date(ms).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })

/** Quali Must del blueprint il piano cita per ID, con la stessa regola del controllo della mod. */
export function CoverageView({ blueprint, plan, onPlan, onSelect, onAskClaude, claudeBusy }: CoverageViewProps) {
  const [plans, setPlans] = useState<PlanInfo[]>()
  const [error, setError] = useState<string>()

  // Le scelte arrivano anche mentre una lettura è in corso: vale solo la più recente, e nessuna
  // dopo la chiusura della scheda.
  const planRef = useRef(plan)
  planRef.current = plan
  const request = useRef(0)
  const change = (next: PlanSource) => {
    request.current += 1
    onPlan(next)
  }

  const readFile = async (path: string) => {
    const mine = ++request.current
    const file = await api.readPlan(path).catch(() => null)
    if (mine !== request.current) return
    if (file) {
      setError(undefined)
      onPlan({ kind: 'file', ...file })
    } else {
      setError('Il piano non si legge più: forse è stato spostato o eliminato. Scegline un altro.')
    }
  }

  // All'apertura della scheda: l'elenco aggiornato, e il piano già scelto riletto dal disco
  // (Claude può averlo cambiato). Senza piano si parte dal più recente.
  useEffect(() => {
    const opened = request.current
    void api.listPlans().then(list => {
      setPlans(list)
      // Se nel frattempo l'utente ha scelto qualcosa, o la scheda è chiusa, la sua scelta resta.
      if (request.current !== opened) return
      const current = planRef.current
      const first = list[0]
      if (current?.kind === 'file') void readFile(current.path)
      else if (current === undefined && first) void readFile(first.path)
    })
    return () => {
      request.current += 1
    }
    // Solo all'apertura della scheda.
  }, [])

  const choose = async () => {
    try {
      const file = await api.choosePlan()
      if (file) {
        setError(undefined)
        change({ kind: 'file', ...file })
      }
    } catch (err) {
      // Electron antepone il nome del canale: resta solo il motivo.
      const reason = (err instanceof Error ? err.message : String(err)).replace(/^.*Error: /, '')
      setError(`Il piano scelto non si legge (${reason}). Scegline un altro.`)
    }
  }

  const selectValue = plan === undefined ? '' : plan.kind === 'text' ? TEXT : plan.path
  const listed = plans ?? []
  // Un piano scelto con il dialogo fuori dall'elenco resta tra le opzioni.
  const extra = plan?.kind === 'file' && !listed.some(p => p.path === plan.path) ? plan : undefined

  return (
    <div className="coverage">
      <div className="coverage-source">
        <div className="field">
          <label htmlFor="plan-select">Piano da controllare</label>
          <select
            id="plan-select"
            value={selectValue}
            onChange={e => {
              const value = e.target.value
              if (value === TEXT) change({ kind: 'text', text: plan?.kind === 'text' ? plan.text : '' })
              else if (value !== '') void readFile(value)
            }}
          >
            {selectValue === '' && <option value="">Nessun piano scelto</option>}
            {extra && <option value={extra.path}>{extra.name}</option>}
            {listed.map(p => (
              <option key={p.path} value={p.path}>
                {p.name} · {when(p.modified)}
              </option>
            ))}
            <option value={TEXT}>Testo incollato</option>
          </select>
        </div>
        <button type="button" className="button" onClick={() => void choose()}>
          Scegli un file…
        </button>
        {plan?.kind === 'file' && (
          <button type="button" className="button" title="Rileggi il piano dal disco" onClick={() => void readFile(plan.path)}>
            Ricarica
          </button>
        )}
      </div>
      {error !== undefined && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      {plan?.kind === 'text' && (
        <div className="field">
          <label htmlFor="plan-text">Testo del piano</label>
          <textarea
            id="plan-text"
            rows={8}
            value={plan.text}
            placeholder="Incolla qui il piano di Claude."
            onChange={e => change({ kind: 'text', text: e.target.value })}
          />
        </div>
      )}

      {plan === undefined && plans !== undefined && listed.length === 0 && (
        <div className="empty">
          <p>Nessun piano in ~/.claude/plans.</p>
          <p className="muted">Fai pianificare Claude in Plan Mode, oppure scegli un file o incolla il testo del piano.</p>
        </div>
      )}

      {plan !== undefined && (
        <CoverageResult blueprint={blueprint} text={plan.text} onSelect={onSelect} onAskClaude={onAskClaude} claudeBusy={claudeBusy} />
      )}
    </div>
  )
}

interface CoverageResultProps {
  blueprint: Blueprint | undefined
  text: string
  onSelect(id: string): void
  onAskClaude(planText: string, missing: string[]): void
  claudeBusy: boolean
}

function CoverageResult({ blueprint, text, onSelect, onAskClaude, claudeBusy }: CoverageResultProps) {
  const result = useMemo(() => (blueprint && text.trim() !== '' ? coverage(blueprint, text) : undefined), [blueprint, text])
  if (!blueprint) return <p className="muted">Lo YAML non si legge: correggilo per calcolare la copertura.</p>
  if (!result) return <p className="muted">Il piano è vuoto.</p>
  const total = result.required.length
  if (total === 0) return <p className="muted">Il blueprint non ha Must da fare: non c'è niente da coprire.</p>
  const done = result.covered.length
  return (
    <section className="coverage-result" aria-label="Risultato">
      <p className="coverage-summary">
        <strong>
          {done} di {total}
        </strong>{' '}
        Must citati nel piano{result.missing.length === 0 ? ': coperti tutti.' : '.'}
      </p>
      <div className="bar" role="img" aria-label={`${done} di ${total} Must citati`}>
        <div className="bar-fill" style={{ width: `${(done / total) * 100}%` }} />
      </div>

      {result.missing.length > 0 && (
        <>
          <h3>Mancano nel piano</h3>
          <ItemList items={result.missing} onSelect={onSelect} />
        </>
      )}
      {done > 0 && (
        <details>
          <summary>Citati ({done})</summary>
          <ItemList items={result.covered} onSelect={onSelect} />
        </details>
      )}
      <div className="coverage-claude">
        <button
          type="button"
          className="button"
          disabled={claudeBusy}
          title={claudeBusy ? 'Claude sta già lavorando a una richiesta' : undefined}
          onClick={() => onAskClaude(text, result.missing.map(m => `${m.id}: ${m.title}`))}
        >
          Chiedi a Claude come migliorare il piano
        </button>
        <span className="muted small">Le risposte compaiono nella scheda Assistente.</span>
      </div>
      <p className="muted small">
        Contano i Must ancora da fare, senza domande e decisioni. Un Must con figli Must conta attraverso i figli. Un ID vale solo
        scritto intero: CORE non copre CORE.LOGIN.
      </p>
    </section>
  )
}

function ItemList({ items, onSelect }: { items: CoverageItem[]; onSelect(id: string): void }) {
  return (
    <ul className="coverage-list">
      {items.map(item => (
        <li key={item.id}>
          <button type="button" className="problem" onClick={() => onSelect(item.id)}>
            <span className="mono">{item.id}</span>
            <span className="problem-message">{item.title}</span>
            <span className="muted">{TYPE_LABEL[item.type]}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
