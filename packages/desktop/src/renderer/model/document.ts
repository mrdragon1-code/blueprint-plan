// Stato del blueprint aperto: il testo in modifica, la versione su disco, la cronologia per annullare.
// Il testo YAML è la fonte di verità: albero, anteprima e problemi si ricavano da lui.

import type { FileEvent, OpenedFile } from '../../shared/api'

/** Avvisi su ciò che è successo al file su disco, mostrati in una barra sopra il lavoro. */
export type Notice =
  /** Il file è cambiato su disco mentre c'erano modifiche non salvate. */
  | { kind: 'changed-on-disk'; text: string; hash: string }
  /** Il salvataggio è stato rifiutato perché il file su disco era cambiato. */
  | { kind: 'conflict'; text: string; hash: string }
  /** Il file è stato eliminato dal disco: salvare lo ricrea. */
  | { kind: 'removed' }
  /** Nessuna modifica in sospeso: il testo nuovo dal disco è stato caricato da solo. */
  | { kind: 'reloaded' }

export interface DocState {
  file: { path: string; name: string } | undefined
  text: string
  /** Il testo dell'ultimo caricamento o salvataggio: se diverso da `text` ci sono modifiche. */
  savedText: string
  /** Hash della versione su disco da cui si parte; `undefined` se il file non c'è più. */
  diskHash: string | undefined
  past: string[]
  future: string[]
  /** Per raggruppare in un solo passo di annullamento le modifiche di seguito (la digitazione nello YAML). */
  lastTag: string | undefined
  lastAt: number
  notice: Notice | undefined
}

export type DocAction =
  | { type: 'opened'; file: OpenedFile }
  /** `tag` raggruppa le modifiche dello stesso tipo fatte a meno di un secondo l'una dall'altra. */
  | { type: 'edit'; text: string; tag?: string; at?: number }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'saved'; text: string; hash: string }
  | { type: 'save-conflict'; text: string; hash: string }
  | { type: 'save-missing' }
  | { type: 'file-event'; event: FileEvent }
  /** Prende la versione su disco dell'avviso, scartando le modifiche (si possono recuperare con Annulla). */
  | { type: 'take-disk' }
  /** Tiene le modifiche: il prossimo salvataggio sovrascrive la versione su disco appena vista. */
  | { type: 'keep-mine' }
  | { type: 'dismiss-notice' }

export const HISTORY_LIMIT = 200
const GROUP_MS = 1000

export const EMPTY_DOC: DocState = {
  file: undefined,
  text: '',
  savedText: '',
  diskHash: undefined,
  past: [],
  future: [],
  lastTag: undefined,
  lastAt: 0,
  notice: undefined,
}

export function isDirty(state: DocState): boolean {
  return state.file !== undefined && (state.text !== state.savedText || state.diskHash === undefined)
}

const pushed = (past: string[], text: string) => [...past, text].slice(-HISTORY_LIMIT)

/** Sostituisce il testo con uno nuovo, come passo annullabile. */
function replaceText(state: DocState, text: string): DocState {
  if (text === state.text) return state
  return { ...state, text, past: pushed(state.past, state.text), future: [], lastTag: undefined }
}

export function docReducer(state: DocState, action: DocAction): DocState {
  switch (action.type) {
    case 'opened':
      return {
        ...EMPTY_DOC,
        file: { path: action.file.path, name: action.file.name },
        text: action.file.text,
        savedText: action.file.text,
        diskHash: action.file.hash,
      }
    case 'edit': {
      if (state.file === undefined || action.text === state.text) return state
      const at = action.at ?? Date.now()
      const grouped = action.tag !== undefined && action.tag === state.lastTag && at - state.lastAt < GROUP_MS
      return {
        ...state,
        text: action.text,
        past: grouped ? state.past : pushed(state.past, state.text),
        future: [],
        lastTag: action.tag,
        lastAt: at,
      }
    }
    case 'undo': {
      const previous = state.past.at(-1)
      if (previous === undefined) return state
      return { ...state, text: previous, past: state.past.slice(0, -1), future: [state.text, ...state.future], lastTag: undefined }
    }
    case 'redo': {
      const [next, ...rest] = state.future
      if (next === undefined) return state
      return { ...state, text: next, past: pushed(state.past, state.text), future: rest, lastTag: undefined }
    }
    case 'saved': {
      const notice = state.notice?.kind === 'reloaded' ? state.notice : undefined
      return { ...state, savedText: action.text, diskHash: action.hash, notice }
    }
    case 'save-conflict':
      return { ...state, notice: { kind: 'conflict', text: action.text, hash: action.hash } }
    case 'save-missing':
      return { ...state, diskHash: undefined, notice: { kind: 'removed' } }
    case 'file-event': {
      const { event } = action
      if (state.file === undefined) return state
      if (event.kind === 'removed') return { ...state, diskHash: undefined, notice: { kind: 'removed' } }
      // Il nostro stesso salvataggio, visto dal watcher: niente da fare.
      if (event.hash === state.diskHash) return state
      if (!isDirty(state)) {
        return { ...replaceText(state, event.text), savedText: event.text, diskHash: event.hash, notice: { kind: 'reloaded' } }
      }
      return { ...state, notice: { kind: 'changed-on-disk', text: event.text, hash: event.hash } }
    }
    case 'take-disk': {
      const { notice } = state
      if (notice?.kind !== 'changed-on-disk' && notice?.kind !== 'conflict') return state
      return { ...replaceText(state, notice.text), savedText: notice.text, diskHash: notice.hash, notice: undefined }
    }
    case 'keep-mine': {
      const { notice } = state
      if (notice?.kind !== 'changed-on-disk' && notice?.kind !== 'conflict') return state
      return { ...state, diskHash: notice.hash, notice: undefined }
    }
    case 'dismiss-notice':
      return state.notice === undefined ? state : { ...state, notice: undefined }
  }
}
