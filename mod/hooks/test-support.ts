// Il motore finto dei test: file system in memoria, radice del progetto, riga di stato e comandi.
import type { On } from 'claude-code'

export const ROOT = '/progetto'

export const VALID = `version: 1
project:
  name: Prova
  vision: Un progetto di prova.
nodes:
  - id: CORE
    type: epic
    title: Nucleo
    priority: must
    children:
      - id: CORE.LOGIN
        type: requirement
        title: Accesso
        priority: must
        acceptance:
          - L'utente entra con email e password.
`

export const BROKEN = `version: 1
project:
  name: Prova
nodes:
  - id: CORE
    type: requirement
    title: Nucleo
    priority: must
    acceptance: [Funziona.]
    depends_on: [INESISTENTE]
`

export const PLAN_REMINDER = 'Plan mode is active.'

/** Il motore passa percorsi assoluti nativi (su Windows `C:\progetto\...`): qui tornano in forma `/progetto/...`. */
export const key = (path: string) => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

/** Sotto la mod, al posto del motore: un file system in memoria, la radice e la riga di stato. */
export function engine(
  on: On,
  files: Record<string, string>,
  { failWrites = false, dirs = [] as string[], readOnly = [] as string[], unreadable = [] as string[], quietToasts = false } = {},
) {
  const statuses: (string | undefined)[] = []
  on('session.root', () => ({ value: ROOT }))
  on('fs.exists', (_, e) => ({ value: key(e.path) in files || dirs.includes(key(e.path)) }))
  on('fs.read', (_, e) => {
    const text = files[key(e.path)]
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    if (unreadable.includes(key(e.path))) throw new Error(`EIO ${e.path}`)
    return { value: text }
  })
  on('fs.write', (_, e) => {
    if (failWrites || readOnly.includes(key(e.path))) throw new Error('EACCES')
    files[key(e.path)] = e.text
    return { value: undefined }
  })
  on('fs.stat', (_, e) => ({
    value: { kind: dirs.includes(key(e.path)) ? 'dir' : 'file', size: files[key(e.path)]?.length ?? 0, mtimeMs: 1, isLink: false },
  }))
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'blueprint' } }))
  on('clock.every', () => ({ value: undefined }))
  on('prompt.attachment', (_, e) => ({ text: e.text }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  // Chi vuole leggere i toast li raccoglie con un suo hook: `quietToasts` lascia libero questo.
  if (!quietToasts) on('ui.toast', () => ({ value: undefined }))
  return { files, statuses }
}

/** `/blueprint <args>` digitato dalla persona nel terminale. */
export const typed = (args: string) =>
  ({
    command: 'blueprint',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  }) as const

export const planMode = (reminder: 'full' | 'sparse') =>
  ({
    type: 'plan_mode',
    text: PLAN_REMINDER,
    origin: { kind: 'engine' },
    detail: { reminder, planFilePath: '/piani/piano.md', hasPlan: false },
  }) as const
