// Testi dell'interfaccia.

import type { EditError, NodeType, Priority, Status } from '@blueprint-plan/core'

export const PRIORITY_LABEL: Record<Priority, string> = {
  must: 'Must',
  should: 'Should',
  could: 'Could',
  wont: "Won't",
}

export const TYPE_LABEL: Record<NodeType, string> = {
  epic: 'Epic',
  feature: 'Funzione',
  requirement: 'Requisito',
  constraint: 'Vincolo',
  decision: 'Decisione',
  question: 'Domanda',
}

export const STATUS_LABEL: Record<Status, string> = {
  idea: 'Idea',
  agreed: 'Concordato',
  done: 'Fatto',
}

/** Cosa non è andato in una modifica, con il modo di rimediare. */
export function editErrorText(error: EditError): string {
  const s = error.subject
  switch (error.code) {
    case 'unparseable':
      return 'Lo YAML ha un errore di sintassi: correggilo nella scheda YAML, poi riprova.'
    case 'not-found':
      return `Il nodo ${s ?? ''} non c'è più nel file: forse è stato modificato da un'altra parte.`
    case 'ambiguous-id':
      return `Ci sono più nodi con ID ${s ?? ''}: rinominane uno nella scheda YAML, poi riprova.`
    case 'invalid-id':
      return `«${s ?? ''}» non è un ID valido: deve iniziare con una lettera e contenere solo lettere, cifre, _ - .`
    case 'duplicate-id':
      return `L'ID ${s ?? ''} è già usato da un altro nodo: scegline uno diverso.`
    case 'unknown-dependency':
      return `Nessun nodo ha ID ${s ?? ''}: controlla le dipendenze.`
    case 'invalid-value':
      return s === 'title'
        ? 'Il titolo non può essere vuoto.'
        : s === 'rank'
          ? "L'ordine deve essere un numero intero da 1 in su, oppure vuoto."
          : s === 'order'
            ? 'I nodi da riordinare non corrispondono più al file: riprova.'
            : `Valore non valido per ${s ?? 'il campo'}.`
    case 'at-edge':
      return 'Il nodo non può spostarsi oltre in quella direzione.'
  }
}

export const SAVE_FAILED = (message: string) => `Salvataggio non riuscito: ${message}. Le modifiche restano qui: riprova.`
export const OPEN_FAILED = (message: string) => `Il file non si apre: ${message}. Scegli un altro file o riprova.`
