import type { EngineInterface, Register } from 'claude-code'

import { injectionText, readSettings, report, strings, type Settings } from './blueprint'
import { openPanel, registerPanel } from './panel'
import { panelText } from './panel-text'
import type { SyncState } from './state'
import { refresh, refreshExclusive, tryStamp } from './sync'

const COMMAND = 'blueprint'
const POLL_MS = 2000
/** Dopo errori consecutivi il polling salta sempre più giri, fino a questo massimo (circa un minuto). */
const MAX_SKIPPED_TICKS = 30

/** Il comando `/blueprint <azione>`. */
async function runCommand(
  $: EngineInterface,
  settings: Settings,
  sync: SyncState,
  action: string,
  onInjected: (hash: string) => void,
) {
  const s = strings(settings.lang)
  const busy = { text: s.busy }
  switch (action) {
    case 'build': {
      const outcome = await refreshExclusive($, settings, sync)
      return outcome ? { text: report(outcome, settings, { built: true }) } : busy
    }
    case 'check': {
      const outcome = await refreshExclusive($, settings, sync, { write: false })
      return outcome ? { text: report(outcome, settings, { built: false }) } : busy
    }
    case 'inject': {
      const outcome = await refreshExclusive($, settings, sync)
      if (!outcome) return busy
      const text = report(outcome, settings, { built: true })
      if (outcome.kind === 'missing') return { text }
      if (!outcome.ok) return { text: `${text}\n${s.notInjected}` }
      const context = injectionText(outcome, settings)
      if (context === undefined) return { text }
      onInjected(outcome.sourceHash)
      return { text: `${text}\n${s.injected}`, context: [context] }
    }
    case 'open': {
      // Il pannello si apre comunque: se una build è in corso, sarà lei ad aggiornarlo.
      // Se il Markdown non si può scrivere il pannello serve lo stesso: basta compilare.
      await refreshExclusive($, settings, sync).catch(() => refresh($, settings, { write: false }))
      await openPanel($, settings)
      return { text: panelText(settings.lang).opened }
    }
    default:
      return { text: s.usage }
  }
}

/** Un giro del polling: ricompila se il blueprint è cambiato su disco. */
async function pollOnce($: EngineInterface, settings: Settings, sync: SyncState, generation: number) {
  const seen = await tryStamp($, settings)
  if (generation !== sync.generation || seen === undefined || seen === sync.lastStamp) return
  try {
    await refresh($, settings)
  } catch {
    // Errore persistente (per esempio scrittura negata): ritenta sempre più di rado.
    sync.failures += 1
    sync.ticksToSkip = Math.min(2 ** sync.failures, MAX_SKIPPED_TICKS)
    return
  }
  if (generation !== sync.generation) return
  sync.failures = 0
  // Solo dopo una build riuscita: se fallisce, un giro successivo ritenta.
  sync.lastStamp = seen
}

export const register: Register = (on, options) => {
  const settings = readSettings(options)
  // Stato della mod: riparte da capo a ogni ricarica, che ferma anche i timer.
  const sync: SyncState = { isBusy: false, generation: 0, failures: 0, ticksToSkip: 0 }
  let timer: { cancel: () => void } | undefined
  /** Hash del blueprint appena dato al modello con `/blueprint inject`, per non ripeterlo intero. */
  let injectedHash: string | undefined

  registerPanel(on, settings, sync)

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({
      name: COMMAND,
      description: 'Blueprint Plan: compila blueprint.yaml e lo dà alla Plan Mode',
      argumentHint: 'build | inject | check | open',
    })

    sync.generation += 1
    const generation = sync.generation
    timer?.cancel()
    sync.lastStamp = undefined
    sync.failures = 0
    sync.ticksToSkip = 0
    injectedHash = undefined

    // Primo build subito, per la riga di stato; un errore qui non deve bloccare l'avvio.
    const stamp = await tryStamp($, settings)
    try {
      // Se un giro del polling di prima è ancora in corso, la build la rifà il polling.
      if (await refreshExclusive($, settings, sync)) sync.lastStamp = stamp
    } catch {
      // Ritenta il polling.
    }

    // Ricompila quando il blueprint cambia su disco. Un solo timer anche dopo resume o clear.
    timer = $.clock.every(POLL_MS, () => {
      if (sync.isBusy) return
      if (sync.ticksToSkip > 0) {
        sync.ticksToSkip -= 1
        return
      }
      sync.isBusy = true
      void pollOnce($, settings, sync, generation)
        .catch(() => undefined)
        .finally(() => {
          sync.isBusy = false
        })
    })

    return result
  })

  // Iniezione automatica: il blueprint va in coda al promemoria della Plan Mode.
  on('prompt.attachment', { type: 'plan_mode' }, async ($, e, next) => {
    const result = await next(e)
    if (!settings.autoInject || e.type !== 'plan_mode' || result.text === null) return result

    try {
      // Mentre il pannello o il polling scrivono, o se il Markdown non si può scrivere, si compila soltanto:
      // il modello riceve comunque il blueprint.
      const outcome =
        (await refreshExclusive($, settings, sync).catch(() => undefined)) ?? (await refresh($, settings, { write: false }))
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
      return await runCommand($, settings, sync, action, hash => {
        injectedHash = hash
      })
    } catch (err) {
      return { text: strings(settings.lang).failed(err instanceof Error ? err.message : String(err)) }
    }
  })
}
