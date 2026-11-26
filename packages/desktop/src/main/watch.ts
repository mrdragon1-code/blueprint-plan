// Sorveglia blueprint.yaml e segnala solo i cambiamenti veri, fatti da altri.

import { watch, type FSWatcher } from 'node:fs'
import { basename, dirname } from 'node:path'

import type { FileEvent } from '../shared/api'
import { hashText, readIfExists } from './files'

export interface FileWatcher {
  /** Il testo con questo hash è nostro (appena caricato o salvato): non va segnalato. */
  markKnown(hash: string): void
  /** Rilegge il file e segnala se è cambiato rispetto all'ultima versione nota. */
  check(): Promise<void>
  close(): void
}

export interface WatchOptions {
  /** Un salvataggio produce più eventi di seguito: si aspetta che smettano. */
  debounceMs?: number
  /** Se falso non apre il watcher di sistema: `check` va chiamato a mano (nei test). */
  useFsWatch?: boolean
}

/**
 * Sorveglia la cartella e non il file: molti editor salvano scrivendo un file nuovo e rinominandolo,
 * e un watcher sul file perderebbe le modifiche successive.
 */
export function watchBlueprint(
  path: string,
  knownHash: string,
  onEvent: (event: FileEvent) => void,
  { debounceMs = 300, useFsWatch = true }: WatchOptions = {},
): FileWatcher {
  let lastHash: string | undefined = knownHash
  let timer: ReturnType<typeof setTimeout> | undefined
  let running: Promise<void> | undefined
  let again = false
  let closed = false
  const name = normalizeName(basename(path))

  const readAndCompare = async () => {
    const text = await readIfExists(path).catch(() => null)
    if (closed || text === null) return
    if (text === undefined) {
      if (lastHash === undefined) return
      lastHash = undefined
      onEvent({ kind: 'removed' })
      return
    }
    const hash = hashText(text)
    if (hash === lastHash) return
    lastHash = hash
    onEvent({ kind: 'changed', text, hash })
  }

  // Un controllo alla volta; se ne arriva un altro mentre gira, si ripete alla fine.
  const check = async (): Promise<void> => {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      do {
        again = false
        await readAndCompare()
      } while (again && !closed)
    })()
    try {
      await running
    } finally {
      running = undefined
    }
  }

  const schedule = () => {
    if (closed) return
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = undefined
      void check()
    }, debounceMs)
  }

  let watcher: FSWatcher | undefined
  if (useFsWatch) {
    watcher = watch(dirname(path), { persistent: false }, (_type, filename) => {
      // Senza nome (succede su alcune piattaforme) non si sa quale file è cambiato: si controlla.
      if (filename === null || normalizeName(filename.toString()) === name) schedule()
    })
    // Cartella eliminata o non più accessibile: il controllo successivo lo segnala come file rimosso.
    watcher.on('error', schedule)
  }

  return {
    markKnown(hash) {
      lastHash = hash
    },
    check,
    close() {
      closed = true
      if (timer) clearTimeout(timer)
      watcher?.close()
    },
  }
}

/** Su Windows e macOS i nomi dei file non distinguono maiuscole e minuscole. */
function normalizeName(name: string): string {
  return process.platform === 'linux' ? name : name.toLowerCase()
}
