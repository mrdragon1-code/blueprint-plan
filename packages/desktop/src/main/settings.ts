// Impostazioni dell'app, in un file JSON nella cartella dei dati dell'utente.

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { writeAtomic } from './files'

export interface Settings {
  /** L'ultimo blueprint aperto, da riaprire all'avvio. */
  lastFile?: string
}

const FILE = 'settings.json'

export async function loadSettings(dir: string): Promise<Settings> {
  try {
    const data: unknown = JSON.parse(await readFile(join(dir, FILE), 'utf8'))
    if (typeof data !== 'object' || data === null) return {}
    const lastFile = (data as { lastFile?: unknown }).lastFile
    return typeof lastFile === 'string' ? { lastFile } : {}
  } catch {
    // File mancante o rovinato: si riparte dalle impostazioni predefinite.
    return {}
  }
}

export async function saveSettings(dir: string, settings: Settings): Promise<void> {
  await writeAtomic(join(dir, FILE), `${JSON.stringify(settings, null, 2)}\n`)
}
