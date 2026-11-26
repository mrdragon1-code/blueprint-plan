import { expect, test, type Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { ROOT, VALID, engine, planMode, typed } from './test-support'

const PLAN = '/piani/piano.md'
const COVERED = '# Piano\n\n1. Implementare [CORE.LOGIN] con email e password.\n'
const UNCOVERED = '# Piano\n\n1. Preparare il progetto [CORE].\n'

/** Un ExitPlanMode del modello: sotto la mod, al posto del motore, l'approvazione dell'utente. */
function exitPlanMode(on: On) {
  const calls: number[] = []
  const toasts: string[] = []
  on('tool.call', () => {
    calls.push(1)
    return { result: { plan: null, isAgent: false }, text: 'User has approved your plan.' }
  })
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  return { calls, toasts }
}

/** Entra in Plan Mode (la mod annota il file del piano) e prepara il piano. */
async function planning($: Engine, on: On, plan: string) {
  const fs = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID, [PLAN]: plan }, { quietToasts: true })
  const exit = exitPlanMode(on)
  await $.prompt.attachment(planMode('full'))
  return { ...fs, ...exit }
}

test('block: un piano che non cita un Must torna al modello con la lista', async ($, on) => {
  const { calls, toasts } = await planning($, on, UNCOVERED)

  const ran = await $.tool.call({ tool: 'ExitPlanMode' })

  expect(ran.deny).toContain('CORE.LOGIN — Accesso')
  expect(ran.deny).toContain(PLAN)
  expect(calls).toEqual([])
  expect(toasts.at(-1)).toBe('Blueprint Plan: il piano non cita i Must CORE.LOGIN; Claude lo sta correggendo (tentativo 1 di 2).')
})

test('block: dopo due rifiuti il piano arriva all utente con un avviso', async ($, on) => {
  const { calls, toasts } = await planning($, on, UNCOVERED)

  await $.tool.call({ tool: 'ExitPlanMode' })
  await $.tool.call({ tool: 'ExitPlanMode' })
  const third = await $.tool.call({ tool: 'ExitPlanMode' })

  expect(third.deny).toBe(undefined)
  expect(calls).toHaveLength(1)
  expect(third.context?.[0]).toContain('il piano approvato non cita questi requisiti Must')
  expect(toasts.at(-1)).toBe('Il piano non cita i Must CORE.LOGIN.')
})

test('un piano che copre i Must passa senza note', async ($, on) => {
  const { calls } = await planning($, on, COVERED)

  const ran = await $.tool.call({ tool: 'ExitPlanMode' })

  expect(ran.deny).toBe(undefined)
  expect(ran.context).toBe(undefined)
  expect(calls).toHaveLength(1)
})

test('warn: il piano passa subito e il modello riceve cosa manca', { options: { planCheck: 'warn' } }, async ($, on) => {
  const { calls } = await planning($, on, UNCOVERED)

  const ran = await $.tool.call({ tool: 'ExitPlanMode' })

  expect(calls).toHaveLength(1)
  expect(ran.context?.[0]).toContain('CORE.LOGIN — Accesso')
})

test('off: nessun controllo', { options: { planCheck: 'off' } }, async ($, on) => {
  const { calls } = await planning($, on, UNCOVERED)

  const ran = await $.tool.call({ tool: 'ExitPlanMode' })

  expect(calls).toHaveLength(1)
  expect(ran.context).toBe(undefined)
})

test('senza file del piano noto il controllo non ferma nulla', async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID }, { quietToasts: true })
  const { calls } = exitPlanMode(on)

  const ran = await $.tool.call({ tool: 'ExitPlanMode' })

  expect(ran.deny).toBe(undefined)
  expect(calls).toHaveLength(1)
})

test('/blueprint coverage usa il piano della Plan Mode o quello indicato', async ($, on) => {
  const { files } = await planning($, on, UNCOVERED)
  files[`${ROOT}/altro-piano.md`] = COVERED

  const last = await $.command.run(typed('coverage'))
  const other = await $.command.run(typed('coverage altro-piano.md'))

  expect(last.text).toBe('Copertura dei Must: 0/1.\nMancano:\n- CORE.LOGIN — Accesso')
  expect(other.text).toBe('Copertura dei Must: 1/1.\nIl piano cita tutti i requisiti Must del blueprint.')
})

test('/blueprint coverage senza piano spiega come indicarlo, in inglese', { options: { lang: 'en' } }, async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const ran = await $.command.run(typed('coverage'))

  expect(ran.text).toBe('No plan to check: enter Plan Mode, or name the file with /blueprint coverage <path>.')
})

test('architecture: scrive architecture.md accanto ai requisiti e lo cita nella Plan Mode', { options: { architecture: true } }, async ($, on) => {
  const { files } = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  const built = await $.command.run(typed('build'))
  const reminder = await $.prompt.attachment(planMode('full'))

  expect(files[`${ROOT}/.blueprint/architecture.md`]).toContain('# Architettura: Prova')
  expect(built.text).toContain('architecture.md')
  expect(reminder.text).toContain("Lo scheletro dell'architettura da completare nel piano è in .blueprint/architecture.md")
})

test('architecture spenta: nessun file in più', async ($, on) => {
  const { files } = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })

  await $.command.run(typed('build'))

  expect(files[`${ROOT}/.blueprint/architecture.md`]).toBe(undefined)
})

test('architecture: un architecture.md scritto a mano non viene sovrascritto', { options: { architecture: true } }, async ($, on) => {
  const mine = '# La mia architettura\n'
  const { files } = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID, [`${ROOT}/.blueprint/architecture.md`]: mine })

  const built = await $.command.run(typed('build'))

  expect(files[`${ROOT}/.blueprint/architecture.md`]).toBe(mine)
  expect(built.text).toContain('esiste già e non è generato da Blueprint Plan')
})

test('se la verifica fallisce il piano passa e l utente decide, una volta sola', async ($, on) => {
  // Il blueprint esiste ma non si legge: la verifica lancia, il controllo lascia passare.
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID, [PLAN]: UNCOVERED }, { quietToasts: true, unreadable: [`${ROOT}/blueprint.yaml`] })
  const { calls } = exitPlanMode(on)
  await $.prompt.attachment(planMode('full'))

  const ran = await $.tool.call({ tool: 'ExitPlanMode' })

  expect(ran.deny).toBe(undefined)
  expect(calls).toHaveLength(1)
})

test('/blueprint coverage accetta un percorso con spazi, anche tra virgolette', async ($, on) => {
  const { files } = engine(on, { [`${ROOT}/blueprint.yaml`]: VALID })
  files[`${ROOT}/piani/mio  piano.md`] = COVERED

  const plain = await $.command.run(typed('coverage piani/mio  piano.md'))
  const quoted = await $.command.run(typed('COVERAGE "piani/mio  piano.md"'))

  expect(plain.text).toContain('Copertura dei Must: 1/1.')
  expect(quoted.text).toContain('Copertura dei Must: 1/1.')
})

test('block: l avviso all utente dice quale tentativo è', async ($, on) => {
  const { toasts } = await planning($, on, UNCOVERED)

  await $.tool.call({ tool: 'ExitPlanMode' })
  await $.tool.call({ tool: 'ExitPlanMode' })

  expect(toasts).toEqual([
    'Blueprint Plan: il piano non cita i Must CORE.LOGIN; Claude lo sta correggendo (tentativo 1 di 2).',
    'Blueprint Plan: il piano non cita i Must CORE.LOGIN; Claude lo sta correggendo (tentativo 2 di 2).',
  ])
})

test('architecture: nessun rimando nella Plan Mode finché il file non è stato scritto', { options: { architecture: true } }, async ($, on) => {
  engine(on, { [`${ROOT}/blueprint.yaml`]: VALID }, { readOnly: [`${ROOT}/.blueprint/architecture.md`] })

  const reminder = await $.prompt.attachment(planMode('full'))

  expect(reminder.text).toContain('CORE.LOGIN')
  expect(reminder.text).not.toContain("Lo scheletro dell'architettura")
})
