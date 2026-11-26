import { expect, test, type Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { viewAfterWrite } from './panel-model'
import { ROOT, engine, typed } from './test-support'

const SOURCE = `${ROOT}/blueprint.yaml`
const MARKDOWN = `${ROOT}/.blueprint/requirements.md`

const TREE = `version: 1
project:
  name: Prova
nodes:
  # Il nucleo del prodotto
  - id: CORE
    type: epic
    title: Nucleo
    priority: must
    children:
      - id: CORE.LOGIN
        type: requirement
        title: Accesso
        acceptance:
          - Entra con email e password.
      - id: CORE.LOGOUT
        type: requirement
        title: Uscita
  - id: UI
    type: epic
    title: Interfaccia
    depends_on: [CORE.LOGIN]
`

const PANE = {
  plugin: 'blueprint-plan',
  component: 'Pane',
  requestId: 'blueprint',
  surface: 'terminal',
  props: {
    title: 'Blueprint',
    isFocused: true,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

/** Apre il pannello con `/blueprint open`, che prima compila il file. */
async function openPane($: Engine, on: On, files: Record<string, string>) {
  const fs = engine(on, files)
  const opened = await $.command.run(typed('open'))
  const ui = await $.ui.mount(PANE)
  return { ...fs, opened, ui }
}

test('/blueprint open mostra l albero con priorità e avvisi per nodo', async ($, on) => {
  const { opened, ui } = await openPane($, on, { [SOURCE]: TREE })

  expect(opened.text).toBe('Pannello Blueprint aperto.')
  expect((await ui.find({ type: 'Button', key: 'node:CORE' }))?.text).toBe('›▾ M CORE  Nucleo')
  // CORE.LOGOUT è un Must ereditato senza criteri di accettazione: un avviso.
  expect((await ui.find({ type: 'Button', key: 'node:CORE.LOGOUT' }))?.text).toContain('M CORE.LOGOUT  Uscita ⚠1')
  expect((await ui.find({ type: 'Button', key: 'node:UI' }))?.text).toContain('S UI  Interfaccia')
  await ui.unmount()
})

test('premere un nodo lo seleziona, ripremerlo chiude i figli', async ($, on) => {
  const { ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.press({ key: 'node:CORE' })
  expect(await ui.find({ type: 'Button', key: 'node:CORE.LOGIN' })).toBe(undefined)

  await ui.press({ key: 'node:CORE' })
  await ui.press({ key: 'node:UI' })
  expect((await ui.find({ type: 'Text', text: /UI — Interfaccia/ }))?.text).toBe('UI — Interfaccia')
  await ui.unmount()
})

test('cambiare la priorità riscrive lo YAML con i commenti e ricompila il Markdown', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.select({ key: 'detail:priority', value: 'could' })

  expect(files[SOURCE]).toBe(TREE.replace('    priority: must\n', '    priority: could\n'))
  expect(files[SOURCE]).toContain('# Il nucleo del prodotto')
  expect(files[MARKDOWN]).toContain('### [CORE] Nucleo\n\n**Tipo:** epic · **Priorità:** Could')
  expect((await ui.find({ type: 'Button', key: 'node:CORE' }))?.text).toBe('›▾ C CORE  Nucleo')
  await ui.unmount()
})

test('il form aggiunge un figlio con l ID dal prefisso del genitore', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.press({ key: 'add-child' })
  expect((await ui.find({ type: 'Text', text: /Nuovo figlio di CORE/ }))?.text).toBe('Nuovo figlio di CORE')
  await ui.input({ key: 'field:title', text: 'Recupero password' })

  expect(files[SOURCE]).toContain('- id: CORE.RECUPERO_PASSWORD\n        type: feature\n        title: Recupero password')
  expect((await ui.find({ type: 'Text', text: /Salvato/ }))?.text).toBe('Salvato CORE.RECUPERO_PASSWORD.')
  await ui.unmount()
})

test('un ID già usato resta nel form con l errore, senza scrivere', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.press({ key: 'add-child' })
  await ui.input({ key: 'field:title', text: 'Altro', kind: 'change' })
  await ui.input({ key: 'field:id', text: 'CORE.LOGIN', kind: 'change' })
  await ui.press({ key: 'save' })

  expect(files[SOURCE]).toBe(TREE)
  expect((await ui.find({ type: 'Text', text: /esiste già/ }))?.text).toBe("L'ID CORE.LOGIN esiste già.")
  await ui.press({ key: 'cancel' })
  expect(await ui.find({ type: 'Button', key: 'node:CORE' })).not.toBe(undefined)
  await ui.unmount()
})

test('rinominare dal form riscrive i depends_on', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.press({ key: 'node:CORE.LOGIN' })
  await ui.press({ key: 'edit' })
  await ui.input({ key: 'field:id', text: 'CORE.SIGNIN', kind: 'change' })
  await ui.press({ key: 'save' })

  expect(files[SOURCE]).toContain('- id: CORE.SIGNIN')
  expect(files[SOURCE]).toContain('depends_on: [CORE.SIGNIN]')
  expect(files[SOURCE]).toContain('- Entra con email e password.')
  await ui.unmount()
})

test('eliminare chiede conferma e ripulisce i riferimenti', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.press({ key: 'node:CORE.LOGIN' })
  await ui.press({ key: 'delete' })
  expect((await ui.find({ type: 'Text', text: /Eliminare/ }))?.text).toContain('Eliminare CORE.LOGIN? Verranno tolti 1 nodo e 1 riferimento')
  await ui.press({ key: 'cancel-delete' })
  expect(files[SOURCE]).toBe(TREE)

  await ui.press({ key: 'delete' })
  await ui.press({ key: 'confirm-delete' })
  expect(files[SOURCE]).not.toContain('CORE.LOGIN')
  expect(files[SOURCE]).not.toContain('depends_on')
  expect((await ui.find({ type: 'Text', text: /Eliminato/ }))?.text).toBe('Eliminato CORE.LOGIN: 1 nodo, 1 riferimento ripulito.')
  await ui.unmount()
})

test('se il file cambia su disco il pannello non scrive e ricarica', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })
  const external = TREE.replace('title: Uscita', 'title: Logout')
  files[SOURCE] = external

  await ui.select({ key: 'detail:priority', value: 'could' })

  expect(files[SOURCE]).toBe(external)
  expect((await ui.find({ type: 'Text', text: /cambiato su disco/ }))?.text).toContain('Il file è cambiato su disco')
  expect((await ui.find({ type: 'Button', key: 'node:CORE.LOGOUT' }))?.text).toContain('Logout')
  await ui.unmount()
})

test('spostamenti: un nodo in cima non sale e lo dice', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.press({ key: 'move-up' })
  expect(files[SOURCE]).toBe(TREE)
  expect((await ui.find({ type: 'Text', text: /spostare/ }))?.text).toBe('Il nodo non si può spostare in quella direzione.')

  await ui.press({ key: 'move-down' })
  expect(files[SOURCE]?.indexOf('- id: UI')).toBeLessThan(files[SOURCE]?.indexOf('- id: CORE\n') ?? 0)
  await ui.unmount()
})

test('senza file il pannello spiega come iniziare', async ($, on) => {
  const { ui } = await openPane($, on, {})

  expect((await ui.find({ type: 'Text' }))?.text).toContain('Nessun blueprint in blueprint.yaml')
  await ui.unmount()
})

test('con errori di struttura il pannello elenca i problemi', async ($, on) => {
  const { ui } = await openPane($, on, { [SOURCE]: 'version: 1\nproject:\n  name: Prova\nnodes:\n  - id: X\n' })

  expect((await ui.find({ type: 'Text', text: /errori di struttura/ }))?.text).toContain('errori di struttura')
  expect((await ui.find({ type: 'Text', text: /type/ }))?.text).toContain('blueprint.yaml:5')
  await ui.unmount()
})

test('in inglese i pulsanti parlano inglese', { options: { lang: 'en' } }, async ($, on) => {
  const { opened, ui } = await openPane($, on, { [SOURCE]: TREE })

  expect(opened.text).toBe('Blueprint panel opened.')
  expect((await ui.find({ type: 'Button', key: 'edit' }))?.text).toBe('Edit')
  await ui.unmount()
})

test('dopo un conflitto il secondo Salva non riporta indietro i campi cambiati fuori dal pannello', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.press({ key: 'node:CORE.LOGOUT' })
  await ui.press({ key: 'edit' })
  await ui.input({ key: 'field:title', text: 'Logout', kind: 'change' })
  // Intanto un altro editor segna il nodo come fatto.
  const external = TREE.replace('        title: Uscita\n', '        title: Uscita\n        status: done\n')
  files[SOURCE] = external

  await ui.press({ key: 'save' })
  expect(files[SOURCE]).toBe(external)
  expect((await ui.find({ type: 'Text', text: /cambiato su disco/ }))?.text).toContain('Il file è cambiato su disco')

  await ui.press({ key: 'save' })
  expect(files[SOURCE]).toContain('        title: Logout\n        status: done\n')
  await ui.unmount()
})

test('Invio in un campo su più righe non salva il form', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.press({ key: 'node:CORE.LOGIN' })
  await ui.press({ key: 'edit' })
  await ui.input({ key: 'field:acceptance', text: 'Entra con email e password.\nEsce dopo 30 minuti.' })

  expect(files[SOURCE]).toBe(TREE)
  await ui.press({ key: 'save' })
  expect(files[SOURCE]).toContain('          - Entra con email e password.\n          - Esce dopo 30 minuti.\n')
  await ui.unmount()
})

test('indentare sotto un nodo chiuso lo apre, così il nodo resta visibile', async ($, on) => {
  const { files, ui } = await openPane($, on, { [SOURCE]: TREE })

  await ui.press({ key: 'node:CORE' }) // già selezionato: lo chiude
  await ui.press({ key: 'node:UI' })
  await ui.press({ key: 'move-indent' })

  expect(files[SOURCE]).toContain('      - id: UI\n')
  expect((await ui.find({ type: 'Button', key: 'node:UI' }))?.text).toContain('› ')
  await ui.unmount()
})

test('se il Markdown non si aggiorna il pannello lo dice, ma il blueprint è salvato', async ($, on) => {
  const fs = engine(on, { [SOURCE]: TREE }, { readOnly: [MARKDOWN] })
  await $.command.run(typed('open'))
  const ui = await $.ui.mount(PANE)

  await ui.select({ key: 'detail:status', value: 'agreed' })

  expect(fs.files[SOURCE]).toContain('    status: agreed\n')
  expect((await ui.find({ type: 'Text', text: /Markdown non è stato aggiornato/ }))?.text).toContain('Blueprint salvato')
  await ui.unmount()
})

test('con ID ripetuti ogni riga dell albero ha la sua chiave', async ($, on) => {
  const dup = TREE.replace('- id: CORE.LOGOUT', '- id: CORE.LOGIN')
  const { ui } = await openPane($, on, { [SOURCE]: dup })

  expect(await ui.find({ type: 'Button', key: 'node:CORE.LOGIN' })).not.toBe(undefined)
  expect((await ui.find({ type: 'Button', key: 'node:CORE.LOGIN#2' }))?.text).toContain('Uscita')
  await ui.unmount()
})

test('dopo una modifica la vista dimentica i nodi che non esistono più', () => {
  const nodes = [{ id: 'A', type: 'epic', title: 'A', priority: 'must', priorityDeclared: true, acceptance: [], depends_on: [], status: 'idea', children: [] }] as const
  const next = viewAfterWrite({ selectedId: 'GONE', collapsed: ['A', 'GONE'], confirmDeleteId: 'GONE', notice: 'vecchio' }, [...nodes] as never, {
    notice: 'nuovo',
  })

  expect(next).toEqual({ collapsed: ['A'], notice: 'nuovo' })
  expect(viewAfterWrite({ collapsed: ['A'] }, [...nodes] as never, { selectedId: 'A', expandId: 'A' })).toEqual({ collapsed: [], selectedId: 'A' })
})
