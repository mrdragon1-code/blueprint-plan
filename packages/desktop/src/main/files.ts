// Lettura e scrittura di blueprint.yaml, con il controllo che il file non sia cambiato nel frattempo.

import { createHash, randomBytes } from 'node:crypto'
import { chmod, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

import type { OpenedFile, SaveResult } from '../shared/api'

/** SHA-256 del testo esatto, fine riga compresi: anche un cambio di soli fine riga è una modifica. */
export function hashText(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export async function readBlueprint(path: string): Promise<OpenedFile> {
  const text = await readFile(path, 'utf8')
  return { path, name: basename(path), text, hash: hashText(text) }
}

/** Il testo su disco, o `undefined` se il file non esiste. */
export async function readIfExists(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch (err) {
    if (isCode(err, 'ENOENT')) return undefined
    throw err
  }
}

/**
 * Salva `text` in `path`. Con `expectedHash` scrive solo se il disco ha ancora quella versione:
 * altrimenti restituisce il conflitto con il testo attuale, senza scrivere.
 */
export async function saveBlueprint(path: string, text: string, expectedHash: string | null): Promise<SaveResult> {
  try {
    if (expectedHash !== null) {
      const current = await readIfExists(path)
      if (current === undefined) return { kind: 'missing' }
      const currentHash = hashText(current)
      if (currentHash !== expectedHash) return { kind: 'conflict', text: current, hash: currentHash }
    }
    await writeAtomic(path, text)
    return { kind: 'saved', hash: hashText(text) }
  } catch (err) {
    return { kind: 'failed', message: err instanceof Error ? err.message : String(err) }
  }
}

/** Errori di Windows quando un altro programma (antivirus, indicizzatore, editor) tiene aperto il file. */
const BUSY = ['EPERM', 'EBUSY', 'EACCES']
const RENAME_ATTEMPTS = 4

/**
 * Scrive in un file temporaneo accanto e lo rinomina: chi legge vede il file vecchio o quello nuovo,
 * mai uno scritto a metà. Se la rinomina resta bloccata, scrive direttamente.
 *
 * Un collegamento simbolico resta tale: si scrive nel file a cui punta. Un file con più collegamenti
 * fisici si scrive direttamente, perché la rinomina lo staccherebbe dagli altri. La rinomina dà al file
 * i permessi predefiniti della cartella (su Windows le ACL ereditate), come fanno gli editor.
 */
export async function writeAtomic(path: string, text: string): Promise<void> {
  const target = await realpath(path).catch(() => path)
  const info = await stat(target).catch(() => undefined)
  if (info !== undefined && info.nlink > 1) {
    await writeFile(target, text, 'utf8')
    return
  }
  const tmp = join(dirname(target), `.${basename(target)}.${randomBytes(6).toString('hex')}.tmp`)
  const mode = info?.mode
  await writeFile(tmp, text, 'utf8')
  try {
    if (mode !== undefined) await chmod(tmp, mode)
    for (let attempt = 1; ; attempt++) {
      try {
        await rename(tmp, target)
        return
      } catch (err) {
        if (!BUSY.some(code => isCode(err, code)) || attempt >= RENAME_ATTEMPTS) throw err
        await new Promise(resolve => setTimeout(resolve, 50 * attempt))
      }
    }
  } catch (err) {
    await unlink(tmp).catch(() => undefined)
    if (!BUSY.some(code => isCode(err, code))) throw err
    await writeFile(target, text, 'utf8')
  }
}

function isCode(err: unknown, code: string): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === code
}
