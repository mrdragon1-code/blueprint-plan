import { expect, test } from 'claude-code/testing'
import type { On } from 'claude-code'

const ROOT = '/progetto'

const VALID = `version: 1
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

const BROKEN = `version: 1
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

const PLAN_REMINDER = 'Plan mode is active.'

/** Il motore passa percorsi assoluti nativi (su Windows `C:\progetto\...`): qui tornano in forma `/progetto/...`. */
const key = (path: string) => path.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')

/** Sotto la mod, al posto del motore: un file system in memoria, la radice e la riga di stato. */
function engine(on: On, files: Record<string, string>, { failWrites = false, dirs = [] as string[] } = {}) {
  const statuses: (string | undefined)[] = []
  on('session.root', () => ({ value: ROOT }))
  on('fs.exists', (_, e) => ({ value: key(e.path) in files || dirs.includes(key(e.path)) }))
  on('fs.read', (_, e) => {
    const text = files[key(e.path)]
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: text }
  })
  on('fs.write', (_, e) => {
    if (failWrites) throw new Error('EACCES')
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
  return { files, statuses }
}

/** `/blueprint <args>` digitato dalla persona nel terminale. */
const typed = (args: string) =>
  ({
    command: 'blueprint',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 100 },
  }) as const

const planMode = (reminder: 'full' | 'sparse') =>
  ({
    type: 'plan_mode',
    text: PLAN_REMINDER,
    origin: { kind: 'engine' },
    detail: { reminder, planFilePath: '/piani/piano.md', hasPlan: false },
  }) as const

test('/blueprint build scrive il Markdown e aggiorna la riga di stato', async ($, on) => {
  const { files, statuses } = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const ran = await $.command.run(typed('build'))

  const markdown = files[`${ROOT}/.blueprint/requirements.md`]
  expect(markdown).toContain('CORE.LOGIN')
  expect(ran.text).toContain('Markdown aggiornato')
  expect(statuses.at(-1)).toBe('Blueprint: 2 Must · 0 Should · 0 errori · 0 avvisi')

  const again = await $.command.run(typed('build'))
  expect(again.text).toContain('Markdown già aggiornato')
})

test('in Plan Mode il promemoria completo riceve il blueprint intero', async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const result = await $.prompt.attachment(planMode('full'))

  expect(result.text?.startsWith(PLAN_REMINDER)).toBe(true)
  expect(result.text).toContain('## Blueprint del progetto (da blueprint.yaml)')
  expect(result.text).toContain('CORE.LOGIN')
})

test('il promemoria breve riceve una sola riga', async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const result = await $.prompt.attachment(planMode('sparse'))

  expect(result.text).toBe(
    `${PLAN_REMINDER}\n\nBlueprint Plan: il piano deve rispettare il blueprint del progetto (.blueprint/requirements.md), coprire tutti i Must e citarne gli ID.`,
  )
})

test('senza blueprint il promemoria resta com è e la riga di stato si svuota', async ($, on) => {
  const { statuses } = engine(on, {})

  const result = await $.prompt.attachment(planMode('full'))

  expect(result.text).toBe(PLAN_REMINDER)
  expect(statuses.at(-1)).toBe(undefined)
})

test('un blueprint con errori non scrive il Markdown e lo dice al modello', async ($, on) => {
  const { files } = engine(on, { [`${ROOT}/blueprint.yaml`]: BROKEN })

  const result = await $.prompt.attachment(planMode('sparse'))
  const injected = await $.command.run(typed('inject'))

  expect(files[`${ROOT}/.blueprint/requirements.md`]).toBe(undefined)
  expect(result.text).toContain('Il blueprint contiene errori')
  expect(result.text).toContain('INESISTENTE')
  expect(injected.text).toContain('Blueprint non iniettato')
  expect(injected.context).toBe(undefined)
})

test('/blueprint inject mette il blueprint nel contesto del modello', async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const ran = await $.command.run(typed('inject'))

  expect(ran.text).toContain('Blueprint aggiunto al contesto')
  expect(ran.context?.[0]).toContain('CORE.LOGIN')
})

test('/blueprint check non scrive file', async ($, on) => {
  const { files } = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const ran = await $.command.run(typed('check'))

  expect(ran.text).toContain('Nessun errore né avviso.')
  expect(files[`${ROOT}/.blueprint/requirements.md`]).toBe(undefined)
})

test('con autoInject spento la Plan Mode non riceve nulla', { options: { autoInject: false } }, async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const result = await $.prompt.attachment(planMode('full'))

  expect(result.text).toBe(PLAN_REMINDER)
})

test('le opzioni scelgono file, lingua e soglia di troncamento', {
  options: { source: 'docs/bp.yaml', output: 'out/req.md', lang: 'en', maxChars: 1000 },
}, async ($, on) => {
  const big = VALID.replace('Un progetto di prova.', 'x'.repeat(3000))
  const { files } = engine(on, { [`${ROOT}/docs/bp.yaml`]: big })

  const result = await $.prompt.attachment(planMode('full'))

  expect(files[`${ROOT}/out/req.md`]).toContain('CORE')
  expect(result.text).toContain('## Project blueprint (from docs/bp.yaml)')
  expect(result.text).toContain('read the full file out/req.md')
})

test('la sessione registra /blueprint e mostra subito lo stato', async ($, on) => {
  const { statuses } = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })

  expect(statuses.at(-1)).toBe('Blueprint: 2 Must · 0 Should · 0 errori · 0 avvisi')
})

test('un output fuori dal progetto torna al predefinito', {
  options: { output: '../fuori.md' },
}, async ($, on) => {
  const { files } = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  await $.command.run(typed('build'))

  expect(files[`${ROOT}/.blueprint/requirements.md`]).toContain('CORE.LOGIN')
  expect(Object.keys(files).some(path => path.includes('fuori'))).toBe(false)
})

test('un output uguale al sorgente non lo sovrascrive', { options: { output: 'blueprint.yaml' } }, async ($, on) => {
  const { files } = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  await $.command.run(typed('build'))

  expect(files[`${ROOT}/blueprint.yaml`]).toBe(VALID)
  expect(files[`${ROOT}/.blueprint/requirements.md`]).toContain('CORE.LOGIN')
})

test('un errore di scrittura lascia intatto il promemoria della Plan Mode e l avvio', async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID }, { failWrites: true })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: ROOT, surface: 'terminal', isInteractive: true })
  const result = await $.prompt.attachment(planMode('full'))

  expect(result.text).toBe(PLAN_REMINDER)
})

test('dopo /blueprint inject il primo promemoria completo riceve solo il richiamo', async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  await $.command.run(typed('inject'))
  const first = await $.prompt.attachment(planMode('full'))
  const second = await $.prompt.attachment(planMode('full'))

  expect(first.text).toContain('Blueprint Plan: il piano deve rispettare il blueprint')
  expect(first.text).not.toContain('CORE.LOGIN')
  expect(second.text).toContain('CORE.LOGIN')
})

test('l azione del comando non distingue maiuscole e minuscole', async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const ran = await $.command.run(typed('CHECK'))

  expect(ran.text).toContain('Nessun errore né avviso.')
})

test('un errore di scrittura nel comando diventa un messaggio, non un eccezione', async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID }, { failWrites: true })

  const ran = await $.command.run(typed('build'))

  expect(ran.text).toContain('Blueprint Plan non è riuscito a leggere o scrivere i file:')
})

test('un sorgente che è una cartella conta come mancante', async ($, on) => {
  engine(on, {}, { dirs: [`${ROOT}/blueprint.yaml`] })

  const ran = await $.command.run(typed('check'))

  expect(ran.text).toContain('Nessun blueprint trovato')
})

test('le opzioni non valide sono segnalate da /blueprint check', {
  options: { source: '  ', output: '../fuori.md', maxChars: 10 },
}, async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const ran = await $.command.run(typed('check'))

  expect(ran.text).toContain('Opzione source non valida')
  expect(ran.text).toContain('Opzione output non valida (../fuori.md)')
  expect(ran.text).toContain('Opzione maxChars non valida (10): uso 40000.')
})

test('il troncamento taglia a fine riga', { options: { maxChars: 1000 } }, async ($, on) => {
  const big = VALID.replace('Un progetto di prova.', 'parola '.repeat(400))
  const { files } = engine(on, { [`${ROOT}/blueprint.yaml`]: big })

  const result = await $.prompt.attachment(planMode('full'))
  const body = result.text?.split('\n\n[Documento troncato')[0] ?? ''
  const markdown = files[`${ROOT}/.blueprint/requirements.md`] ?? ''

  expect(result.text).toContain('comprese le direttive di pianificazione in fondo')
  expect(markdown.split('\n')).toContain(body.split('\n').at(-1))
})
