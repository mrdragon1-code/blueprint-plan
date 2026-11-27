import type { EngineInterface, Register } from 'claude-code'

import { injectionText, readSettings, report, resolvePath, strings, type Settings } from './blueprint'
import { openPanel, registerPanel } from './panel'
import { initTemplate } from './init'
import { panelText } from './panel-text'
import { MAX_REJECTIONS, coverageReport, missingIds, missingList, planCoverage, planText } from './plan-check'
import type { CoverageItem } from './vendor/core.js'
import type { SyncState } from './state'
import { refresh, refreshExclusive, tryStamp } from './sync'

const COMMAND = 'blueprint'
const POLL_MS = 2000
/** Dopo errori consecutivi il polling salta sempre più giri, fino a questo massimo (circa un minuto). */
const MAX_SKIPPED_TICKS = 30

/** Quello che il comando legge e lascia nello stato della mod. */
interface CommandContext {
  sync: SyncState
  /** Il file del piano dell'ultima Plan Mode, se noto. */
  planFilePath: string | undefined
  onInjected: (hash: string) => void
}

/** Il comando `/blueprint <azione> [argomento]`. */
async function runCommand($: EngineInterface, settings: Settings, ctx: CommandContext, action: string, argument: string) {
  const { sync, onInjected } = ctx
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
    case 'init': {
      const path = resolvePath(await $.session.root(), settings.source)
      // `$.fs` non ha una scrittura esclusiva: il modello si prepara prima, così tra il controllo e la
      // scrittura non resta altro da attendere. Un file creato da altri proprio in quell'istante verrebbe
      // sovrascritto: è un comando lanciato a mano, su un file che di solito non esiste ancora.
      const template = initTemplate(settings.lang)
      if (await $.fs.exists(path)) return { text: s.initExists(path) }
      await $.fs.write(path, template)
      await refreshExclusive($, settings, sync)
      return { text: s.initCreated(path) }
    }
    case 'coverage': {
      const path = argument !== '' ? resolvePath(await $.session.root(), argument) : ctx.planFilePath
      const result = await planCoverage($, settings, path)
      const t = planText(settings.lang)
      if (result.kind === 'no-blueprint') return { text: result.text }
      if (result.kind === 'no-plan') return { text: t.noPlan }
      if (result.kind === 'unreadable') return { text: t.planUnreadable(result.path) }
      return { text: coverageReport(result.coverage, settings.lang) }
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
  /** Il file del piano, dal promemoria della Plan Mode: serve al controllo di copertura. */
  let planFilePath: string | undefined
  /** Rifiuti consecutivi del piano in modalità block. */
  let rejections = 0

  registerPanel(on, settings, sync)

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await $.command.register({
      name: COMMAND,
      description: 'Blueprint Plan: compila blueprint.yaml e lo dà alla Plan Mode',
      argumentHint: 'build | inject | check | open | coverage [piano] | init',
    })

    sync.generation += 1
    const generation = sync.generation
    timer?.cancel()
    sync.lastStamp = undefined
    sync.failures = 0
    sync.ticksToSkip = 0
    injectedHash = undefined
    planFilePath = undefined
    rejections = 0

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
    if (e.type === 'plan_mode' && e.detail !== undefined && e.agentId === undefined) planFilePath = e.detail.planFilePath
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

  // Uscita dalla Plan Mode: il conteggio dei rifiuti riparte; il percorso del piano resta per /blueprint coverage.
  on('prompt.attachment', { type: 'plan_mode_exit' }, async ($, e, next) => {
    rejections = 0
    return next(e)
  })

  // Il piano presentato all'utente deve citare i Must del blueprint (opzione planCheck).
  on('tool.call', { tool: 'ExitPlanMode' }, async ($, e, next) => {
    if (settings.planCheck === 'off' || e.agentId !== undefined) return next(e)
    // Solo la verifica sta nel try: `next` (il dialogo dell'utente) parte una volta sola, fuori.
    let missing: CoverageItem[] = []
    try {
      const check = await planCoverage($, settings, planFilePath)
      // Senza blueprint valido o senza piano leggibile il controllo non ferma nulla.
      if (check.kind === 'ok') missing = check.coverage.missing
    } catch {
      missing = []
    }
    if (missing.length === 0) {
      rejections = 0
      return next(e)
    }
    const t = planText(settings.lang)
    if (settings.planCheck === 'block' && rejections < MAX_REJECTIONS) {
      rejections += 1
      $.ui.toast(t.toastBlocked(missingIds(missing), rejections, MAX_REJECTIONS))
      return { deny: t.deny(missingList(missing), planFilePath ?? '') }
    }
    // warn, o block oltre il limite: il piano arriva all'utente con un avviso, e il modello sa cosa manca.
    rejections = 0
    $.ui.toast(t.toast(missingIds(missing)))
    const ran = await next(e)
    return ran.deny !== undefined ? ran : { ...ran, context: [...(ran.context ?? []), t.context(missingList(missing))] }
    // Se l'hook fallisce: con il dialogo già partito ne ripete l'esito (non lo riapre), altrimenti lo apre.
  }).catch(($, e, next) => next(e))

  on('command.run', { command: COMMAND }, async ($, e) => {
    // L'azione è la prima parola; l'argomento è il resto così com'è, senza le virgolette esterne
    // (un percorso con spazi resta intero).
    const args = e.args.trim()
    const first = args.split(/\s+/)[0] ?? ''
    const action = (first || 'build').toLowerCase()
    const argument = args.slice(first.length).trim().replace(/^(["'])(.*)\1$/, '$2')
    const ctx: CommandContext = {
      sync,
      planFilePath,
      onInjected: hash => {
        injectedHash = hash
      },
    }
    try {
      return await runCommand($, settings, ctx, action, argument)
    } catch (err) {
      return { text: strings(settings.lang).failed(err instanceof Error ? err.message : String(err)) }
    }
  }).catch(() => ({ text: strings(settings.lang).unexpected }))
}
