// Processo principale: la finestra, i dialoghi e l'accesso ai file. Il renderer non tocca il disco.

import { app, BrowserWindow, clipboard, dialog, ipcMain, session, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { join, resolve } from 'node:path'

import { CLAUDE_SCHEMA, CLAUDE_SYSTEM, MAX_REQUEST_CHARS, claudePrompt, type ClaudeRequest } from '@blueprint-plan/core'

import { CHANNELS, type ClaudeResult, type FileEvent, type OpenedFile, type SaveResult } from '../shared/api'
import { askClaude } from './claude'
import { readBlueprint, saveBlueprint } from './files'
import { listPlans, plansDir, readPlan } from './plans'
import { loadSettings, saveSettings } from './settings'
import { watchBlueprint, type FileWatcher } from './watch'

/** Dopo un errore della pagina si ricarica al massimo tante volte in questo intervallo. */
const MAX_RELOADS = 2
const CRASH_WINDOW_MS = 10_000

let win: BrowserWindow | undefined
/** Il file aperto: il renderer può salvare solo qui, non dove vuole. */
let current: { path: string; watcher: FileWatcher } | undefined
let dirty = false
/** La richiesta a Claude in corso: una alla volta, annullabile. */
let claudeRun: AbortController | undefined

const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every(s => typeof s === 'string')

/** Controlla la forma di una richiesta del renderer: è l'unico modo in cui un testo arriva a Claude. */
function toClaudeRequest(value: unknown): ClaudeRequest | string {
  if (typeof value !== 'object' || value === null) return 'Richiesta non valida.'
  const r = value as Record<string, unknown>
  if ((r['task'] !== 'structure' && r['task'] !== 'plan') || typeof r['source'] !== 'string' || !isStringList(r['focus'])) {
    return 'Richiesta non valida.'
  }
  if (r['planText'] !== undefined && typeof r['planText'] !== 'string') return 'Richiesta non valida.'
  if (r['missing'] !== undefined && !isStringList(r['missing'])) return 'Richiesta non valida.'
  const request: ClaudeRequest = { task: r['task'], source: r['source'], focus: r['focus'] }
  if (typeof r['planText'] === 'string') request.planText = r['planText']
  if (r['missing'] !== undefined) request.missing = r['missing']
  const size = request.source.length + (request.planText?.length ?? 0) + request.focus.join('').length
  if (size > MAX_REQUEST_CHARS) return 'Il blueprint e il piano sono troppo lunghi per una richiesta a Claude.'
  return request
}

/** I piani che il renderer può leggere: quelli elencati e quelli scelti dall'utente nel dialogo. */
const allowedPlans = new Set<string>()
/** Un blueprint chiesto da una seconda istanza, in attesa che il renderer lo apra. */
let pendingPath: string | undefined

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1000,
    minHeight: 640,
    title: 'Blueprint Plan',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  })
  window.setMenu(null)
  window.once('ready-to-show', () => window.show())

  // L'app non naviga e non apre finestre: un link nell'anteprima non deve sostituire l'interfaccia.
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

  // Senza menu servono a mano gli strumenti di sviluppo, solo in sviluppo.
  if (!app.isPackaged) {
    window.webContents.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') window.webContents.toggleDevTools()
    })
  }

  window.on('close', event => {
    if (!dirty) return
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning',
      buttons: ['Esci senza salvare', 'Annulla'],
      defaultId: 1,
      cancelId: 1,
      title: 'Blueprint Plan',
      message: 'Ci sono modifiche non salvate.',
      detail: 'Se esci adesso, le modifiche al blueprint vanno perse.',
    })
    if (choice === 1) event.preventDefault()
  })
  // Se il renderer cade, le modifiche in memoria sono perse: la pagina riparte dal file su disco.
  // Se cade di nuovo subito, non si riprova all'infinito: si avvisa e si lascia decidere.
  let crashes: number[] = []
  window.webContents.on('render-process-gone', (_event, details) => {
    dirty = false
    if (details.reason === 'clean-exit') return
    const now = Date.now()
    crashes = [...crashes.filter(t => now - t < CRASH_WINDOW_MS), now]
    if (crashes.length <= MAX_RELOADS) {
      window.webContents.reload()
      return
    }
    dialog.showErrorBox(
      'Blueprint Plan',
      "La finestra si è chiusa più volte di seguito per un errore. Il file su disco non è stato toccato: chiudi l'app e riaprila.",
    )
  })
  window.on('closed', () => {
    claudeRun?.abort()
    claudeRun = undefined
    current?.watcher.close()
    current = undefined
    win = undefined
  })

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) void window.loadURL(devUrl)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  return window
}

/** Solo la pagina principale della nostra finestra può usare i canali. */
function trusted(event: IpcMainInvokeEvent | IpcMainEvent): boolean {
  return win !== undefined && event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame
}

function send(event: FileEvent) {
  win?.webContents.send(CHANNELS.fileEvent, event)
}

/** Apre `path`, lo sorveglia e lo ricorda per il prossimo avvio. */
async function openPath(path: string): Promise<OpenedFile> {
  const file = await readBlueprint(path)
  current?.watcher.close()
  current = { path, watcher: watchBlueprint(path, file.hash, send) }
  dirty = false
  const dir = app.getPath('userData')
  await saveSettings(dir, { ...(await loadSettings(dir)), lastFile: path }).catch(() => undefined)
  return file
}

/** Su Windows e macOS i percorsi non distinguono maiuscole e minuscole. */
function samePath(a: string, b: string): boolean {
  return process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase()
}

/** Il primo argomento che sembra un blueprint: `blueprint-plan percorso/blueprint.yaml`. */
function pathFromArgs(argv: readonly string[]): string | undefined {
  const arg = argv.slice(1).find(a => !a.startsWith('-') && /\.ya?ml$/i.test(a))
  return arg === undefined ? undefined : resolve(arg)
}

function registerIpc() {
  ipcMain.handle(CHANNELS.openDialog, async event => {
    if (!trusted(event) || !win) return null
    const result = await dialog.showOpenDialog(win, {
      title: 'Apri un blueprint',
      properties: ['openFile'],
      filters: [
        { name: 'Blueprint YAML', extensions: ['yaml', 'yml'] },
        { name: 'Tutti i file', extensions: ['*'] },
      ],
    })
    const path = result.filePaths[0]
    if (result.canceled || path === undefined) return null
    return openPath(path)
  })

  ipcMain.handle(CHANNELS.openInitial, async event => {
    if (!trusted(event)) return null
    // Un file chiesto da una seconda istanza prima che la pagina fosse pronta.
    if (pendingPath !== undefined) {
      const path = pendingPath
      pendingPath = undefined
      return openPath(path).catch(() => null)
    }
    // Una volta sola: ricaricare la pagina non deve riaprire il file da capo.
    if (current) return readBlueprint(current.path).catch(() => null)
    const path = pathFromArgs(process.argv) ?? (await loadSettings(app.getPath('userData'))).lastFile
    if (path === undefined) return null
    // Il file può essere stato spostato o eliminato: in quel caso si parte senza file.
    return openPath(path).catch(() => null)
  })

  ipcMain.handle(CHANNELS.openPending, async event => {
    if (!trusted(event) || pendingPath === undefined) return null
    const path = pendingPath
    pendingPath = undefined
    return openPath(path)
  })

  ipcMain.handle(CHANNELS.listPlans, async event => {
    if (!trusted(event)) return []
    const plans = await listPlans(plansDir())
    for (const plan of plans) allowedPlans.add(plan.path)
    return plans
  })

  ipcMain.handle(CHANNELS.readPlan, async (event, path: unknown) => {
    if (!trusted(event) || typeof path !== 'string' || !allowedPlans.has(path)) return null
    return readPlan(path).catch(() => null)
  })

  ipcMain.handle(CHANNELS.choosePlan, async event => {
    if (!trusted(event) || !win) return null
    const result = await dialog.showOpenDialog(win, {
      title: 'Scegli il piano da controllare',
      defaultPath: plansDir(),
      properties: ['openFile'],
      filters: [
        { name: 'Piani', extensions: ['md', 'markdown', 'txt'] },
        { name: 'Tutti i file', extensions: ['*'] },
      ],
    })
    const path = result.filePaths[0]
    if (result.canceled || path === undefined) return null
    allowedPlans.add(path)
    // Se non si legge, l'errore arriva al renderer, che lo mostra.
    return readPlan(path)
  })

  ipcMain.handle(CHANNELS.askClaude, async (event, value: unknown): Promise<ClaudeResult> => {
    if (!trusted(event)) return { kind: 'error', message: 'Richiesta non autorizzata.' }
    const request = toClaudeRequest(value)
    if (typeof request === 'string') return { kind: 'error', message: request }
    if (claudeRun) return { kind: 'error', message: 'Claude sta già lavorando a una richiesta: attendi o annullala.' }
    const run = new AbortController()
    claudeRun = run
    try {
      return await askClaude(claudePrompt(request), CLAUDE_SYSTEM, CLAUDE_SCHEMA, run.signal)
    } finally {
      if (claudeRun === run) claudeRun = undefined
    }
  })

  // Gli appunti dal processo principale: dal renderer servirebbero un permesso e la finestra in primo piano.
  ipcMain.on(CHANNELS.copyText, (event, value: unknown) => {
    // Un limite largo: i suggerimenti di Claude sono pochi KB.
    if (trusted(event) && typeof value === 'string' && value.length <= 1_000_000) clipboard.writeText(value)
  })

  ipcMain.on(CHANNELS.cancelClaude, event => {
    if (!trusted(event)) return
    // Il processo annullato si chiude da solo; intanto una richiesta nuova può già partire.
    claudeRun?.abort()
    claudeRun = undefined
  })

  ipcMain.handle(CHANNELS.save, async (event, text: unknown, expectedHash: unknown): Promise<SaveResult> => {
    if (!trusted(event)) return { kind: 'failed', message: 'Richiesta non autorizzata.' }
    if (typeof text !== 'string' || (typeof expectedHash !== 'string' && expectedHash !== null)) {
      return { kind: 'failed', message: 'Richiesta non valida.' }
    }
    // Il file di questo salvataggio: se nel frattempo se ne apre un altro, il suo watcher non va toccato.
    const target = current
    if (!target) return { kind: 'failed', message: 'Nessun blueprint aperto.' }
    const result = await saveBlueprint(target.path, text, expectedHash)
    if (result.kind === 'saved') target.watcher.markKnown(result.hash)
    return result
  })

  ipcMain.handle(CHANNELS.confirmDiscard, async event => {
    if (!trusted(event) || !win) return false
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['Scarta le modifiche', 'Annulla'],
      defaultId: 1,
      cancelId: 1,
      title: 'Blueprint Plan',
      message: 'Ci sono modifiche non salvate.',
      detail: 'Se continui, le modifiche al blueprint vanno perse.',
    })
    return response === 0
  })

  ipcMain.on(CHANNELS.setDirty, (event, value: unknown) => {
    if (trusted(event) && typeof value === 'boolean') dirty = value
  })
}

// Una sola istanza: due finestre sullo stesso file si contenderebbero il salvataggio.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Un secondo avvio (per esempio un doppio clic su un altro blueprint) passa il file a questa finestra.
  app.on('second-instance', (_event, argv) => {
    if (!win) return
    if (win.isMinimized()) win.restore()
    win.focus()
    const path = pathFromArgs(argv)
    if (path === undefined || (current !== undefined && samePath(path, current.path))) return
    pendingPath = path
    win.webContents.send(CHANNELS.openRequest)
  })

  void app.whenReady().then(() => {
    // Nessun permesso del browser (fotocamera, notifiche, posizione…): l'app non ne usa.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false))
    registerIpc()
    win = createWindow()
    app.on('activate', () => {
      if (!win) win = createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
