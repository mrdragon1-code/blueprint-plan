import { useEffect, useMemo, useState, type ReactNode } from 'react'

import type { Advice, AdviceOption, AdviceResult } from '@blueprint-plan/core'

import { diffHunks } from '../model/diff'

interface AssistantViewProps {
  result: AdviceResult
  /** Il testo su cui sono state calcolate le proposte: l'anteprima mostra le differenze da qui. */
  text: string
  /** Le proposte stanno per essere ricalcolate su un testo più nuovo: per ora non si applicano. */
  updating: boolean
  editable: boolean
  /** Applica la correzione calcolata su `basis` come un solo passo annullabile; restituisce l'errore, se c'è. */
  onApply(option: AdviceOption, basis: string): string | undefined
  onSelect(id: string): void
  /** In cima alla vista: la sezione di Claude. */
  top?: ReactNode
}

/**
 * L'assistente a regole locali: correzioni di priorità e struttura da applicare con un clic,
 * contenuti che le regole non sanno scrivere, cose da sapere.
 */
export function AssistantView({ result, text, updating, editable, onApply, onSelect, top }: AssistantViewProps) {
  const fixes = result.advice.filter(a => a.options.length > 0)
  const toWrite = result.advice.filter(a => a.options.length === 0 && a.needsClaude)
  const notes = result.advice.filter(a => a.options.length === 0 && !a.needsClaude)

  if (result.advice.length === 0) {
    return (
      <div className="assistant">
        {top}
        <div className="empty">
          <p>Nessun suggerimento: priorità e struttura sono coerenti.</p>
          <p className="muted">L'assistente ricontrolla il blueprint a ogni modifica.</p>
        </div>
      </div>
    )
  }

  const props = { result, text, updating, editable, onApply, onSelect }
  return (
    <div className="assistant">
      {top}
      {updating && (
        <p className="muted small" role="status">
          Aggiornamento dei suggerimenti…
        </p>
      )}
      {fixes.length > 0 && (
        <AdviceGroup title="Da correggere" hint="Ogni correzione è già provata: non aggiunge errori, e Ctrl+Z la annulla." items={fixes} {...props} />
      )}
      {toWrite.length > 0 && (
        <AdviceGroup
          title="Da scrivere"
          hint="Le regole non sanno inventare questi contenuti: completali nel form del nodo."
          items={toWrite}
          {...props}
        />
      )}
      {notes.length > 0 && <AdviceGroup title="Da sapere" items={notes} {...props} />}
    </div>
  )
}

interface AdviceGroupProps extends AssistantViewProps {
  title: string
  hint?: string
  items: Advice[]
}

function AdviceGroup({ title, hint, items, ...props }: AdviceGroupProps) {
  return (
    <section className="advice-group" aria-label={title}>
      <h3>
        {title} <span className="muted">({items.length})</span>
      </h3>
      {hint !== undefined && <p className="muted small">{hint}</p>}
      <ul className="advice-list">
        {items.map(advice => (
          <AdviceCard key={advice.id} advice={advice} {...props} />
        ))}
      </ul>
    </section>
  )
}

/** Ciò che una scheda mostra: un problema (o il perché di una proposta), i nodi coinvolti, le correzioni. */
export type CardItem = Pick<Advice, 'message' | 'nodeIds' | 'options'>

interface AdviceCardProps {
  advice: CardItem
  result: Pick<AdviceResult, 'errors' | 'warnings'>
  text: string
  updating: boolean
  editable: boolean
  onApply(option: AdviceOption, basis: string): string | undefined
  onSelect(id: string): void
}

export function AdviceCard({ advice, result, text, updating, editable, onApply, onSelect }: AdviceCardProps) {
  // L'anteprima aperta segue l'opzione per nome: con le proposte ricalcolate l'ordine può cambiare.
  const [preview, setPreview] = useState<string>()
  const [error, setError] = useState<string>()
  // Un errore vale per le opzioni di allora: ricalcolate le proposte, sparisce.
  const optionsKey = advice.options.map(o => o.label).join('\n')
  useEffect(() => setError(undefined), [optionsKey, text])
  const apply = (option: AdviceOption) => {
    const failure = onApply(option, text)
    setError(failure)
  }
  return (
    <li className="advice">
      <p>{advice.message}</p>
      <div className="chips" role="group" aria-label="Nodi coinvolti">
        {advice.nodeIds.map(id => (
          <button key={id} type="button" className="chip mono" title={`Seleziona ${id}`} onClick={() => onSelect(id)}>
            {id}
          </button>
        ))}
      </div>
      {advice.options.map((option, i) => {
        const open = preview === option.label
        return (
          <div key={option.label} className="advice-option">
            <div className="advice-option-row">
              <span className="option-label">
                {option.label}
                {i === 0 && advice.options.length > 1 && <span className="tag">consigliata</span>}
              </span>
              <button type="button" className="button" aria-expanded={open} onClick={() => setPreview(open ? undefined : option.label)}>
                {open ? 'Nascondi le modifiche' : 'Mostra le modifiche'}
              </button>
              <button
                type="button"
                className="button primary"
                disabled={!editable || updating}
                title={updating ? 'Attendi l’aggiornamento dei suggerimenti' : undefined}
                onClick={() => apply(option)}
              >
                Applica
              </button>
            </div>
            <p className="muted small">{effect(option, result)}</p>
            {open && <Diff before={text} after={option.source} />}
          </div>
        )
      })}
      {error !== undefined && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </li>
  )
}

const delta = (after: number, before: number) => (after === before ? '' : ` (${after > before ? '+' : '−'}${Math.abs(after - before)})`)

/** Errori e avvisi dopo la correzione, con la differenza da adesso; se ne aggiunge, lo dice. */
function effect(option: AdviceOption, result: Pick<AdviceResult, 'errors' | 'warnings'>): string {
  const errors = `${option.errors} ${option.errors === 1 ? 'errore' : 'errori'}${delta(option.errors, result.errors)}`
  const warnings = `${option.warnings} ${option.warnings === 1 ? 'avviso' : 'avvisi'}${delta(option.warnings, result.warnings)}`
  const more = option.warnings > result.warnings ? ': risolve questo, ma crea un avviso da sistemare dopo' : ''
  return `Dopo: ${errors} · ${warnings}${more}`
}

function Diff({ before, after }: { before: string; after: string }) {
  const hunks = useMemo(() => diffHunks(before, after), [before, after])
  const changed = hunks.flatMap(h => h.lines.filter(l => l.kind !== 'same'))
  return (
    <div className="diff" role="region" aria-label="Modifiche allo YAML">
      {/* Per i lettori di schermo solo le righe cambiate, in un elenco; il confronto visivo è nascosto. */}
      <ul className="sr-only">
        {changed.map((line, i) => (
          <li key={i}>
            {line.kind === 'added' ? 'Aggiunta' : 'Tolta'}: {line.text.trim() || 'riga vuota'}
          </li>
        ))}
      </ul>
      <div aria-hidden="true">
        {hunks.map((hunk, h) => (
          <div key={h}>
            {hunk.skipped > 0 && <div className="diff-skip">… {hunk.skipped} righe uguali</div>}
            {hunk.lines.map((line, l) => (
              <div key={l} className={`diff-line ${line.kind}`}>
                <span className="diff-mark">{line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '}</span>
                {line.text || ' '}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
