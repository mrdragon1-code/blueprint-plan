import type { Diagnostic } from '@blueprint-plan/core'

interface ProblemsProps {
  diagnostics: Diagnostic[]
  onPick(diagnostic: Diagnostic): void
}

/** Errori e avvisi del validatore. Un clic porta al nodo, o alla riga dello YAML. */
export function Problems({ diagnostics, onPick }: ProblemsProps) {
  const errors = diagnostics.filter(d => d.severity === 'error').length
  const warnings = diagnostics.length - errors
  return (
    <section className="problems" aria-label="Problemi">
      <header className="problems-header">
        <h2>Problemi</h2>
        <span className="muted">
          {errors} {errors === 1 ? 'errore' : 'errori'} · {warnings} {warnings === 1 ? 'avviso' : 'avvisi'}
        </span>
      </header>
      {diagnostics.length === 0 ? (
        <p className="muted problems-empty">Nessun problema: il blueprint è valido.</p>
      ) : (
        <ul className="problem-list">
          {diagnostics.map((d, i) => (
            <li key={i}>
              <button type="button" className={`problem ${d.severity}`} onClick={() => onPick(d)}>
                <span className="issue-mark" aria-hidden="true">
                  {d.severity === 'error' ? '●' : '▲'}
                </span>
                <span className="sr-only">{d.severity === 'error' ? 'Errore: ' : 'Avviso: '}</span>
                <span className="problem-message">{d.message}</span>
                {d.nodeId !== undefined && <span className="mono muted">{d.nodeId}</span>}
                {d.line !== undefined && <span className="muted">riga {d.line}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
