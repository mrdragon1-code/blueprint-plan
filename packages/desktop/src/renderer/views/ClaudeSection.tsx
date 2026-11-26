import type { AdviceOption, ClaudeAnswer, ClaudeProposal, ClaudeTask, EditOp } from '@blueprint-plan/core'

import { AdviceCard } from './AssistantView'

/** A che punto è la richiesta a Claude. */
export type ClaudeState =
  | { status: 'idle' }
  | { status: 'running'; task: ClaudeTask }
  | { status: 'done'; task: ClaudeTask; output: unknown; costUsd?: number; seconds?: number }
  | { status: 'error'; task: ClaudeTask; message: string }

interface ClaudeSectionProps {
  state: ClaudeState
  /** La risposta controllata sul testo `text`; `undefined` finché il controllo non è pronto. */
  answer: ClaudeAnswer | undefined
  text: string
  /** Il controllo sta per essere rifatto su un testo più nuovo: per ora le proposte non si applicano. */
  updating: boolean
  editable: boolean
  /** Errori e avvisi del blueprint adesso, per mostrare l'effetto di ogni proposta. */
  current: { errors: number; warnings: number }
  onAsk(task: ClaudeTask): void
  onCancel(): void
  onApply(option: AdviceOption, basis: string): string | undefined
  onSelect(id: string): void
  onCopy(text: string): void
}

const TASK: Record<ClaudeTask, string> = {
  structure: 'completare il blueprint',
  plan: 'migliorare il piano',
}

/** I nodi che una proposta tocca, per i collegamenti nella scheda. */
function nodesOf(ops: EditOp[]): string[] {
  const ids = ops.flatMap(op =>
    op.kind === 'add' ? [op.parentId, op.node.id] : op.kind === 'reorder' ? [op.parentId] : [op.id],
  )
  return [...new Set(ids.filter((id): id is string => id !== undefined))]
}

/**
 * Il secondo livello dell'assistente: Claude propone ciò che le regole non sanno scrivere.
 * Le sue proposte passano dagli stessi controlli e si applicano solo con un clic.
 */
export function ClaudeSection({ state, answer, text, updating, editable, current, onAsk, onCancel, onApply, onSelect, onCopy }: ClaudeSectionProps) {
  const running = state.status === 'running'
  return (
    <section className="claude" aria-label="Claude">
      <div className="claude-head">
        <h3>Claude</h3>
        {/* Lo stesso pulsante cambia funzione: chi lo preme non perde il focus quando la richiesta parte. */}
        <button type="button" className={`button${running ? '' : ' primary'}`} onClick={running ? onCancel : () => onAsk('structure')}>
          {running
            ? 'Annulla la richiesta'
            : state.status === 'done' && state.task === 'structure'
              ? 'Chiedi di nuovo a Claude'
              : 'Chiedi a Claude di completare il blueprint'}
        </button>
      </div>
      <p className="muted small">
        Per ciò che le regole non sanno scrivere: criteri di accettazione, epic da scomporre, requisiti ambigui. Per un piano,
        usa la scheda Copertura.
      </p>

      {/* Sempre presente, con il testo che cambia: così i lettori di schermo annunciano ogni passaggio. */}
      <p role="status" className={running ? 'claude-status' : 'sr-only'}>
        {running
          ? `Claude sta lavorando per ${TASK[state.task]}: di solito bastano pochi secondi.`
          : state.status === 'done' && answer
            ? `Risposta di Claude pronta: ${answer.proposals.length} ${answer.proposals.length === 1 ? 'proposta' : 'proposte'}, ${answer.notes.length} ${answer.notes.length === 1 ? 'suggerimento' : 'suggerimenti'}.`
            : ''}
      </p>
      {state.status === 'error' && (
        <p className="field-error" role="alert">
          {state.message}
        </p>
      )}

      {state.status === 'done' && !answer && (
        <p role="status" className="muted">
          Controllo delle proposte di Claude…
        </p>
      )}
      {state.status === 'done' && answer && (
        <div className="claude-answer">
          <p className="muted small">
            Risposta per {TASK[state.task]}
            {state.seconds !== undefined && ` in ${state.seconds.toLocaleString('it-IT')} s`}
            {state.costUsd !== undefined && ` · costo indicativo ${state.costUsd.toLocaleString('it-IT', { style: 'currency', currency: 'USD' })}`}
            . Ogni proposta è già provata sul blueprint attuale: niente si applica da solo.
          </p>

          {answer.notes.length > 0 && (
            <div className="claude-notes">
              <div className="claude-head">
                <h4>{state.task === 'plan' ? 'Suggerimenti per il piano' : 'Osservazioni'}</h4>
                <button type="button" className="button" onClick={() => onCopy(answer.notes.map(n => `- ${n}`).join('\n'))}>
                  Copia
                </button>
              </div>
              <ul>
                {answer.notes.map((note, i) => (
                  <li key={i}>{note}</li>
                ))}
              </ul>
            </div>
          )}

          {answer.proposals.length > 0 ? (
            <ul className="advice-list">
              {answer.proposals.map((proposal: ClaudeProposal, i) => (
                <AdviceCard
                  key={`${i}:${proposal.label}`}
                  advice={{ message: proposal.rationale || proposal.label, nodeIds: nodesOf(proposal.ops), options: [proposal] }}
                  result={current}
                  text={text}
                  updating={updating}
                  editable={editable}
                  onApply={onApply}
                  onSelect={onSelect}
                />
              ))}
            </ul>
          ) : (
            <p className="muted">Nessuna modifica al blueprint da proporre{answer.rejected.length > 0 ? ' che si possa applicare' : ''}.</p>
          )}

          {answer.rejected.length > 0 && (
            <details>
              <summary>Scartate ({answer.rejected.length})</summary>
              <ul className="claude-rejected">
                {answer.rejected.map((r, i) => (
                  <li key={i}>
                    <strong>{r.label}</strong>: {r.reason}.
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </section>
  )
}
