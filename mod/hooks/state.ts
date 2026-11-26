// Stato condiviso tra hook, timer e pannello che non sta in $.state.
// Gli atomi di $.state sono dichiarati nei file che li leggono o scrivono (sync.ts, panel.tsx):
// il validatore delle mod vuole il riferimento letterale nello stesso file della chiamata.
import type { PanelSnapshot } from '../types'

export const EMPTY_SNAPSHOT: PanelSnapshot = { hash: '', isMissing: true, hasTree: false, nodes: [], issues: [] }

/**
 * Stato del polling, condiviso con il pannello: chi scrive il blueprint prende `isBusy`,
 * così il timer non ricompila a metà, e aggiorna `lastStamp` per non ricompilare dopo.
 */
export interface SyncState {
  lastStamp?: string
  isBusy: boolean
  generation: number
  failures: number
  ticksToSkip: number
}
