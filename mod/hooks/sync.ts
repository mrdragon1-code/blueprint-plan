// Build, riga di stato e stato del pannello sempre allineati; scritture del blueprint senza doppie build.
import { atom, update, type EngineInterface } from 'claude-code'

import type { PanelSnapshot } from '../types'
import { build, resolvePath, sourceStamp, statusLine, type BuildOutcome, type Settings } from './blueprint'
import { EMPTY_SNAPSHOT, type SyncState } from './state'
import { edit, hashSource, type EditChanges, type EditError, type EditOp } from './vendor/core.js'

// Lo stesso atomo di panel.tsx: stesso riferimento e stessa forma.
const snapshot = atom({ plugin: 'blueprint-plan', key: 'snapshot' } as const, EMPTY_SNAPSHOT, { shape: 'snapshot-1' })

/** Quello che il pannello disegna di una build. */
export function toSnapshot(outcome: BuildOutcome): PanelSnapshot {
  if (outcome.kind === 'missing') return EMPTY_SNAPSHOT
  return {
    hash: outcome.sourceHash,
    isMissing: false,
    hasTree: outcome.blueprint !== undefined,
    nodes: outcome.blueprint?.nodes ?? [],
    issues: outcome.diagnostics.map(d => ({
      severity: d.severity,
      message: d.message,
      ...(d.nodeId !== undefined ? { nodeId: d.nodeId } : {}),
      ...(d.line !== undefined ? { line: d.line } : {}),
    })),
  }
}

/** Compila il blueprint (scrivendo il Markdown se `write`), aggiorna la riga di stato e il pannello. */
export async function refresh($: EngineInterface, settings: Settings, { write = true } = {}) {
  const outcome = await build($, settings, { write })
  $.ui.status(statusLine(outcome, settings.lang))
  await update($, snapshot, () => toSnapshot(outcome))
  return outcome
}

/** Firma del sorgente, o `undefined` se non si riesce a leggerla (il prossimo giro ritenta). */
export async function tryStamp($: EngineInterface, settings: Settings): Promise<string | undefined> {
  try {
    return await sourceStamp($, settings)
  } catch {
    return undefined
  }
}

export type WriteOutcome =
  /** Scritto. `warning`: il blueprint è salvato ma il Markdown non si è potuto aggiornare. */
  | { kind: 'written'; id: string; changes: EditChanges; warning?: string }
  /** Il file è cambiato su disco dopo che il pannello l'aveva letto: nulla è stato scritto. */
  | { kind: 'conflict' }
  /** Un'altra scrittura o una build è in corso. */
  | { kind: 'busy' }
  | { kind: 'rejected'; error: EditError }

/**
 * Applica le operazioni in ordine al blueprint e lo scrive, solo se il file è ancora quello
 * con hash `expectedHash`. Poi ricompila una volta e segna la firma, così il polling non ricompila di nuovo.
 */
export async function writeBlueprint(
  $: EngineInterface,
  settings: Settings,
  sync: SyncState,
  expectedHash: string,
  ops: readonly EditOp[],
): Promise<WriteOutcome> {
  if (sync.isBusy) return { kind: 'busy' }
  sync.isBusy = true
  try {
    const path = resolvePath(await $.session.root(), settings.source)
    const source = await $.fs.read(path)
    if (hashSource(source) !== expectedHash) {
      await refresh($, settings)
      return { kind: 'conflict' }
    }

    let next = source
    let id = ''
    const changes: EditChanges = { removed: [], references: 0 }
    for (const op of ops) {
      const result = edit(next, op)
      if (!result.ok) return { kind: 'rejected', error: result.error }
      next = result.source
      id = result.id
      changes.removed.push(...result.changes.removed)
      changes.references += result.changes.references
    }

    if (next !== source) await $.fs.write(path, next)
    const stamp = await tryStamp($, settings)
    try {
      await refresh($, settings)
    } catch (err) {
      // Il blueprint è già scritto: il pannello deve vederlo anche se il Markdown non si aggiorna.
      // Il polling ritenterà la build completa, perché la firma non viene segnata.
      await refresh($, settings, { write: false })
      return { kind: 'written', id, changes, warning: err instanceof Error ? err.message : String(err) }
    }
    sync.lastStamp = stamp
    sync.failures = 0
    sync.ticksToSkip = 0
    return { kind: 'written', id, changes }
  } finally {
    sync.isBusy = false
  }
}

/**
 * `refresh` sotto lo stesso lucchetto delle scritture del pannello e del polling:
 * `undefined` se un'altra build o scrittura è in corso.
 */
export async function refreshExclusive($: EngineInterface, settings: Settings, sync: SyncState, options: { write?: boolean } = {}) {
  if (sync.isBusy) return undefined
  sync.isBusy = true
  try {
    return await refresh($, settings, options)
  } finally {
    sync.isBusy = false
  }
}
