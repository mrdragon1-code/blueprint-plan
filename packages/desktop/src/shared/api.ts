// Contratto tra il processo principale e il renderer: canali IPC e tipi scambiati.

import type { ClaudeRequest } from '@blueprint-plan/core'

/** Il blueprint aperto, così com'è su disco. */
export interface OpenedFile {
  path: string
  /** Nome del file, per il titolo e per l'intestazione del Markdown. */
  name: string
  text: string
  /** SHA-256 del testo esatto su disco: serve a riconoscere le modifiche fatte da altri. */
  hash: string
}

export type SaveResult =
  | { kind: 'saved'; hash: string }
  /** Il file su disco non è più quello da cui si era partiti: niente scritto. */
  | { kind: 'conflict'; text: string; hash: string }
  /** Il file non esiste più su disco: niente scritto. */
  | { kind: 'missing' }
  | { kind: 'failed'; message: string }

export type FileEvent =
  /** Il file è cambiato su disco per mano di altri (editor, Claude Code, la mod). */
  | { kind: 'changed'; text: string; hash: string }
  | { kind: 'removed' }

/** Un piano della Plan Mode di Claude Code, nell'elenco dei recenti. */
export interface PlanInfo {
  path: string
  name: string
  /** Ultima modifica, in millisecondi. */
  modified: number
}

export interface PlanFile {
  path: string
  name: string
  text: string
}

export type ClaudeResult =
  /** `output` è il JSON grezzo dello schema: il renderer lo controlla con il core sul testo attuale. */
  | { kind: 'ok'; output: unknown; costUsd?: number; seconds?: number }
  | { kind: 'error'; message: string }
  | { kind: 'cancelled' }

export interface BlueprintApi {
  /** Mostra il dialogo di apertura. `null` se l'utente annulla. */
  openDialog(): Promise<OpenedFile | null>
  /** All'avvio: il file passato da riga di comando, altrimenti l'ultimo usato, se esiste ancora. */
  openInitial(): Promise<OpenedFile | null>
  /**
   * Salva nel file aperto. Con `expectedHash` scrive solo se il disco ha ancora quella versione;
   * con `null` scrive comunque (per ricreare un file eliminato).
   */
  save(text: string, expectedHash: string | null): Promise<SaveResult>
  /** Chiede conferma prima di perdere modifiche non salvate. */
  confirmDiscard(): Promise<boolean>
  /** Il renderer segnala se ha modifiche non salvate: il processo principale chiede conferma alla chiusura. */
  setDirty(dirty: boolean): void
  /**
   * Ascolta le richieste di aprire un blueprint arrivate da fuori (doppio clic con l'app già aperta).
   * Il renderer chiede conferma se serve, poi chiama `openPending`: il percorso resta nel processo principale.
   */
  onOpenRequest(listener: () => void): () => void
  /** Apre il blueprint dell'ultima richiesta arrivata da fuori. */
  openPending(): Promise<OpenedFile | null>
  /** I piani recenti della Plan Mode (in ~/.claude/plans), dal più nuovo. */
  listPlans(): Promise<PlanInfo[]>
  /** Legge un piano dell'elenco o scelto prima con `choosePlan`; `null` se non è tra questi o non si legge. */
  readPlan(path: string): Promise<PlanFile | null>
  /** Mostra il dialogo per scegliere un piano. `null` se l'utente annulla. */
  choosePlan(): Promise<PlanFile | null>
  /** Chiede a Claude Code (con il login dell'utente, senza strumenti) le proposte per il blueprint. Una alla volta. */
  askClaude(request: ClaudeRequest): Promise<ClaudeResult>
  /** Interrompe la richiesta a Claude in corso, se c'è. */
  cancelClaude(): void
  /** Copia un testo negli appunti. */
  copyText(text: string): void
  /** Ascolta i cambiamenti del file su disco. Restituisce la funzione che smette di ascoltare. */
  onFileEvent(listener: (event: FileEvent) => void): () => void
}

export const CHANNELS = {
  openDialog: 'file:open-dialog',
  openInitial: 'file:open-initial',
  save: 'file:save',
  confirmDiscard: 'dialog:confirm-discard',
  setDirty: 'doc:set-dirty',
  fileEvent: 'file:event',
  openRequest: 'file:open-request',
  openPending: 'file:open-pending',
  listPlans: 'plans:list',
  readPlan: 'plans:read',
  choosePlan: 'plans:choose',
  askClaude: 'claude:ask',
  cancelClaude: 'claude:cancel',
  copyText: 'clipboard:write',
} as const
