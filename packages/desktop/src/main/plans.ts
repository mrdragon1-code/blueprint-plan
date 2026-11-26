// I piani della Plan Mode di Claude Code, per il controllo di copertura dei Must.

import { readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

import type { PlanFile, PlanInfo } from '../shared/api'

/** Dove Claude Code salva i piani della Plan Mode. */
export function plansDir(): string {
  return join(homedir(), '.claude', 'plans')
}

/** I piani più recenti per primi. Una cartella mancante vuol dire nessun piano. */
export async function listPlans(dir: string, limit = 30): Promise<PlanInfo[]> {
  const names = await readdir(dir).catch(() => [] as string[])
  const plans = await Promise.all(
    names
      .filter(name => name.toLowerCase().endsWith('.md'))
      .map(async name => {
        const path = join(dir, name)
        const info = await stat(path).catch(() => undefined)
        return info?.isFile() ? { path, name, modified: info.mtimeMs } : undefined
      }),
  )
  return plans
    .filter(p => p !== undefined)
    .sort((a, b) => b.modified - a.modified)
    .slice(0, limit)
}

/** Un piano è testo: un file più grande è quasi certamente un file sbagliato. */
export const MAX_PLAN_BYTES = 2 * 1024 * 1024

export async function readPlan(path: string): Promise<PlanFile> {
  const info = await stat(path)
  if (!info.isFile()) throw new Error('non è un file')
  if (info.size > MAX_PLAN_BYTES) throw new Error('è più grande di 2 MB, troppo per un piano')
  return { path, name: basename(path), text: await readFile(path, 'utf8') }
}
