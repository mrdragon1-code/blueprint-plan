import type { EngineInterface, Register, Timer } from 'claude-code'

import { build, injectionText, readSettings, report, sourceStamp, statusLine, strings, type Settings } from './blueprint'

const COMMAND = 'blueprint'
const POLL_MS = 2000
/** Dopo errori consecutivi il polling salta sempre più giri, fino a questo massimo (circa un minuto). */
const MAX_SKIPPED_TICKS = 30

/** Compila il blueprint, aggiorna il Markdown e la riga di stato. */
async function refresh($: EngineInterface, settings: Settings) {
  const outcome = await build($, settings)
  $.ui.status(statusLine(outcome, settings.lang))
  return outcome
}

/** Firma del sorgente, o `undefined` se non si riesce a leggerla (il prossimo giro ritenta). */
async function tryStamp($: EngineInterface, settings: Settings): Promise<string | undefined> {
  try {
    return await sourceStamp($, settings)
  } catch {
    return undefined
  }
}

/** Il comando `/blueprint <azione>`. */
async function runCommand($: EngineInterface, settings: Settings, action: string, onInjected: (hash: string) => void) {
  const s = strings(settings.lang)
  switch (action) {
    case 'build': {
      const outcome = await refresh($, settings)
      return { text: report(outcome, settings, { built: true }) }
    }
    case 'check': {
      const outcome = await build($, settings, { write: false })
      $.ui.status(statusLine(outcome, settings.lang))
      return { text: report(outcome, settings, { built: false }) }
    }
    case 'inject': {
      const outcome = await refresh($, settings)
      const text = report(outcome, settings, { built: true })
      if (outcome.kind === 'missing') return { text }
      if (!outcome.ok) return { text: `${text}\n${s.notInjected}` }
      const context = injectionText(outcome, settings)
      if (context === undefined) return { text }
      onInjected(outcome.sourceHash)
      return { text: `${text}\n${s.injected}`, context: [context] }
    }
    default:
      return { text: s.usage }
  }
}

export const register: Register = (on, options) => {
  const settings = readSettings(options)
  // Stato della mod: riparte da capo a ogni ricarica, che ferma anche i timer.
  let lastStamp: string | undefined
  let timer: Timer | undefined
  /** Cresce a ogni avvio di sessione: un giro di polling partito prima non tocca più lo stato. */
  let generation = 0
  let isBusy = false
  let failures = 0
  let ticksToSkip = 0
  /** Hash del blueprint appena dato al modello con `/blueprint inject`, per non ripeterlo intero. */
  let injectedHash: string | undefined

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({
      name: COMMAND,
      description: 'Blueprint Plan: compila blueprint.yaml e lo dà alla Plan Mode',
      argumentHint: 'build | inject | check',
    })

    generation += 1
    const current = generation
    timer?.cancel()
    lastStamp = undefined
    failures = 0
    ticksToSkip = 0
    injectedHash = undefined

    // Primo build subito, per la riga di stato; un errore qui non deve bloccare l'avvio.
    const stamp = await tryStamp($, settings)
    try {
      await refresh($, settings)
      lastStamp = stamp
    } catch {
      // Ritenta il polling.
    }

    // Ricompila quando il blueprint cambia su disco. Un solo timer anche dopo resume o clear.
    timer = $.clock.every(POLL_MS, () => {
      if (isBusy) return
      if (ticksToSkip > 0) {
        ticksToSkip -= 1
        return
      }
      isBusy = true
      void (async () => {
        const seen = await tryStamp($, settings)
        if (current !== generation || seen === undefined || seen === lastStamp) return
        try {
          await refresh($, settings)
        } catch {
          // Errore persistente (per esempio scrittura negata): ritenta sempre più di rado.
          failures += 1
          ticksToSkip = Math.min(2 ** failures, MAX_SKIPPED_TICKS)
          return
        }
        if (current !== generation) return
        failures = 0
        // Solo dopo una build riuscita: se fallisce, un giro successivo ritenta.
        lastStamp = seen
      })()
        .catch(() => undefined)
        .finally(() => {
          isBusy = false
        })
    })

    return result
  })

  // Iniezione automatica: il blueprint va in coda al promemoria della Plan Mode.
  on('prompt.attachment', { type: 'plan_mode' }, async ($, e, next) => {
    const result = await next(e)
    if (!settings.autoInject || e.type !== 'plan_mode' || result.text === null) return result

    try {
      const outcome = await refresh($, settings)
      // Appena dato con `/blueprint inject` e non cambiato: basta il richiamo breve, una volta.
      const justInjected = outcome.kind === 'compiled' && outcome.sourceHash === injectedHash
      injectedHash = undefined
      const isSparse = e.detail?.reminder === 'sparse' || justInjected
      const extra =
        outcome.kind === 'compiled' && outcome.ok && isSparse
          ? strings(settings.lang).sparse(settings.output)
          : injectionText(outcome, settings)

      return extra === undefined ? result : { text: `${result.text}\n\n${extra}` }
    } catch {
      // Un errore di lettura o scrittura non deve far perdere il promemoria della Plan Mode.
      return result
    }
  })

  on('command.run', { command: COMMAND }, async ($, e) => {
    const action = (e.args.trim().split(/\s+/)[0] || 'build').toLowerCase()
    try {
      return await runCommand($, settings, action, hash => {
        injectedHash = hash
      })
    } catch (err) {
      return { text: strings(settings.lang).failed(err instanceof Error ? err.message : String(err)) }
    }
  })
}
