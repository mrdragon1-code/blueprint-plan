// Logica della mod senza hook: impostazioni, build del Markdown, testi per il modello e per l'utente.
import type { EngineInterface, PluginOptions } from 'claude-code'

import { HASH_MARKER, compile, renderArchitecture, walk, type Blueprint, type Diagnostic, type Lang } from './vendor/core.js'

export interface Settings {
  source: string
  output: string
  lang: Lang
  autoInject: boolean
  maxChars: number
  /** Cosa fare quando il piano presentato con ExitPlanMode non cita tutti i Must. */
  planCheck: PlanCheck
  /** Dove scrivere architecture.md, accanto al Markdown dei requisiti; `undefined` se spento. */
  architecture?: string
  /** Opzioni non valide sostituite dal valore predefinito, da mostrare all'utente. */
  warnings: string[]
}

export const PLAN_CHECKS = ['block', 'warn', 'off'] as const
export type PlanCheck = (typeof PLAN_CHECKS)[number]

export const DEFAULTS = {
  source: 'blueprint.yaml',
  output: '.blueprint/requirements.md',
  lang: 'it',
  autoInject: true,
  maxChars: 40000,
  planCheck: 'block',
} as const

export const MIN_CHARS = 1000

const ABSOLUTE = /^([A-Za-z]:|[\\/])/

const normalize = (path: string) =>
  path.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/^\.\//, '').toLowerCase()

/**
 * La mod scrive solo dentro il progetto: un `output` assoluto, con `..` o uguale al sorgente
 * (che verrebbe sovrascritto) non è accettato.
 */
export function isSafeOutput(output: string, source: string): boolean {
  const climbs = output.split(/[\\/]/).includes('..')
  return !ABSOLUTE.test(output) && !climbs && normalize(output) !== normalize(source)
}

export function readSettings(options: PluginOptions): Settings {
  const lang: Lang = options.lang === 'en' ? 'en' : 'it'
  const s = strings(lang)
  const warnings: string[] = []
  if (options.lang !== undefined && options.lang !== 'it' && options.lang !== 'en') {
    warnings.push(s.badOption('lang', String(options.lang), DEFAULTS.lang))
  }

  const text = (key: string, fallback: string): string => {
    const value = options[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
    if (value !== undefined) warnings.push(s.badOption(key, String(value), fallback))
    return fallback
  }
  const source = text('source', DEFAULTS.source)

  let output = text('output', DEFAULTS.output)
  if (!isSafeOutput(output, source)) {
    // Il predefinito stesso coincide con il sorgente solo se l'utente ha scelto quel nome per il sorgente.
    const fallback = isSafeOutput(DEFAULTS.output, source) ? DEFAULTS.output : '.blueprint/requirements.generated.md'
    warnings.push(s.badOutput(output, fallback))
    output = fallback
  }

  const max = options.maxChars
  let maxChars: number = DEFAULTS.maxChars
  if (typeof max === 'number' && Number.isFinite(max) && max >= MIN_CHARS) maxChars = Math.floor(max)
  else if (max !== undefined) warnings.push(s.badOption('maxChars', String(max), String(DEFAULTS.maxChars)))

  // Claude Code convalida già i valori fuori dall'elenco (`options` nel manifest) e i booleani: qui basta leggerli.
  const planCheck: PlanCheck = (PLAN_CHECKS as readonly unknown[]).includes(options.planCheck)
    ? (options.planCheck as PlanCheck)
    : DEFAULTS.planCheck

  return {
    source,
    output,
    lang,
    autoInject: options.autoInject !== false,
    maxChars,
    planCheck,
    ...(options.architecture === true ? { architecture: architecturePath(output, source) } : {}),
    warnings,
  }
}

/** architecture.md nella stessa cartella dei requisiti, senza mai coincidere con il sorgente o con i requisiti. */
export function architecturePath(output: string, source: string): string {
  const dir = output.replace(/[^\\/]*$/, '')
  const path = `${dir}architecture.md`
  return normalize(path) === normalize(output) || normalize(path) === normalize(source) ? `${dir}architecture.blueprint.md` : path
}

/** Un percorso assoluto resta com'è; uno relativo parte dalla radice del progetto, mai dalla cartella corrente. */
export function resolvePath(root: string, path: string): string {
  if (ABSOLUTE.test(path)) return path
  // Stesso separatore della radice, così i percorsi mostrati all'utente restano coerenti (Windows usa `\`).
  const sep = root.includes('\\') && !root.includes('/') ? '\\' : '/'
  const relative = path.replace(/^\.[\\/]/, '').replace(/[\\/]+/g, sep)
  return `${root.replace(/[\\/]+$/, '')}${sep}${relative}`
}

export interface Counts {
  must: number
  should: number
  could: number
  wont: number
  errors: number
  warnings: number
}

export type BuildOutcome =
  | { kind: 'missing'; sourcePath: string }
  | {
      kind: 'compiled'
      ok: boolean
      sourcePath: string
      outputPath: string
      /** Hash del sorgente, per riconoscere un blueprint già dato al modello. */
      sourceHash: string
      /** L'albero letto dal file; manca se il file ha errori di struttura. */
      blueprint?: Blueprint
      markdown?: string
      diagnostics: Diagnostic[]
      counts: Counts
      /** Vero se il Markdown su disco è stato riscritto in questa build. */
      wrote: boolean
      /** Presenti se l'opzione architecture è attiva. */
      architecturePath?: string
      wroteArchitecture?: boolean
      /** Il file c'era già e non è generato da Blueprint Plan: non è stato sovrascritto. */
      architectureIsForeign?: boolean
      /** Lo scheletro generato è su disco, quindi il modello può leggerlo. */
      hasArchitecture?: boolean
    }

function count(blueprint: Blueprint | undefined, diagnostics: Diagnostic[]): Counts {
  const counts: Counts = { must: 0, should: 0, could: 0, wont: 0, errors: 0, warnings: 0 }
  if (blueprint) walk(blueprint.nodes, node => void (counts[node.priority] += 1))
  for (const d of diagnostics) {
    if (d.severity === 'error') counts.errors += 1
    else counts.warnings += 1
  }
  return counts
}

/** Il sorgente come file regolare, o `undefined` se manca, sparisce nel frattempo o è una cartella. */
async function statSource($: EngineInterface, path: string) {
  try {
    if (!(await $.fs.exists(path))) return undefined
    const stat = await $.fs.stat(path)
    return stat.kind === 'file' ? stat : undefined
  } catch {
    return undefined
  }
}

/** Firma del file sorgente (dimensione e data di modifica), per accorgersi quando cambia. */
export async function sourceStamp($: EngineInterface, settings: Settings): Promise<string> {
  const stat = await statSource($, resolvePath(await $.session.root(), settings.source))
  return stat ? `${stat.size}:${stat.mtimeMs}` : 'missing'
}

/**
 * Legge il blueprint, lo compila e, se è valido, riscrive il Markdown solo quando cambia.
 * Con `write: false` controlla soltanto.
 */
export async function build($: EngineInterface, settings: Settings, { write = true } = {}): Promise<BuildOutcome> {
  const root = await $.session.root()
  const sourcePath = resolvePath(root, settings.source)
  if (!(await statSource($, sourcePath))) return { kind: 'missing', sourcePath }

  const source = await $.fs.read(sourcePath)
  const result = compile(source, { lang: settings.lang, sourcePath: settings.source })
  const outputPath = resolvePath(root, settings.output)
  const architecturePath = settings.architecture !== undefined ? resolvePath(root, settings.architecture) : undefined
  let wrote = false
  let wroteArchitecture = false
  // Un architecture.md scritto dall'utente (senza il marcatore dei file generati) non si tocca.
  const existingArchitecture =
    architecturePath !== undefined && (await $.fs.exists(architecturePath)) ? await $.fs.read(architecturePath) : undefined
  const architectureIsForeign = existingArchitecture !== undefined && !existingArchitecture.includes(HASH_MARKER)
  if (write && result.ok && result.markdown !== undefined) {
    wrote = await writeIfChanged($, outputPath, result.markdown)
    if (architecturePath !== undefined && result.blueprint !== undefined && !architectureIsForeign) {
      const architecture = renderArchitecture(result.blueprint, {
        lang: settings.lang,
        sourcePath: settings.source,
        sourceHash: result.sourceHash,
        requirementsPath: settings.output,
      })
      wroteArchitecture = await writeIfChanged($, architecturePath, architecture)
    }
  }
  // Lo scheletro generato c'è su disco: scritto ora o da una build precedente.
  const hasArchitecture = wroteArchitecture || (existingArchitecture !== undefined && !architectureIsForeign)
  return {
    kind: 'compiled',
    ok: result.ok,
    sourcePath,
    outputPath,
    sourceHash: result.sourceHash,
    ...(result.blueprint !== undefined ? { blueprint: result.blueprint } : {}),
    ...(result.markdown !== undefined ? { markdown: result.markdown } : {}),
    diagnostics: result.diagnostics,
    counts: count(result.blueprint, result.diagnostics),
    wrote,
    ...(architecturePath !== undefined ? { architecturePath, wroteArchitecture, architectureIsForeign, hasArchitecture } : {}),
  }
}

/** Scrive solo se il contenuto cambia; vero se ha scritto. */
async function writeIfChanged($: EngineInterface, path: string, text: string): Promise<boolean> {
  const current = (await $.fs.exists(path)) ? await $.fs.read(path) : undefined
  if (current === text) return false
  await $.fs.write(path, text)
  return true
}

const STRINGS = {
  it: {
    status: (c: Counts) => `Blueprint: ${c.must} Must · ${c.should} Should · ${c.errors} errori · ${c.warnings} avvisi`,
    missing: (path: string) => `Nessun blueprint trovato in ${path}. Crea un modello da compilare con /blueprint init.`,
    initCreated: (path: string) => `Creato ${path}: compila progetto e nodi, poi /blueprint open per modificarlo dal pannello.`,
    initExists: (path: string) => `${path} esiste già: non lo sovrascrivo.`,
    header: (source: string) =>
      `## Blueprint del progetto (da ${source})\n\nQuesto è il documento dei requisiti dell'utente, generato da Blueprint Plan. Il piano deve rispettarlo: copri tutti i requisiti Must, cita gli ID dei requisiti nei passi del piano e segui le direttive di pianificazione in fondo al documento.`,
    truncated: (path: string, size: number) =>
      `\n\n[Documento troncato: è lungo ${size} caratteri. Prima di scrivere il piano leggi il file completo ${path}, comprese le direttive di pianificazione in fondo.]`,
    sparse: (path: string) =>
      `Blueprint Plan: il piano deve rispettare il blueprint del progetto (${path}), coprire tutti i Must e citarne gli ID.`,
    broken: (source: string, list: string) =>
      `## Blueprint del progetto (da ${source})\n\nIl blueprint contiene errori e non è stato compilato. Prima di pianificare, segnala all'utente questi errori e chiedigli di correggerli:\n${list}`,
    built: (wrote: boolean, path: string) => (wrote ? `Markdown aggiornato: ${path}` : `Markdown già aggiornato: ${path}`),
    foreignArchitecture: (path: string) =>
      `${path} esiste già e non è generato da Blueprint Plan: non lo sovrascrivo. Rinominalo o spegni l'opzione architecture.`,
    architecturePointer: (path: string) =>
      `Lo scheletro dell'architettura da completare nel piano è in ${path}: usalo per componenti, ordine di costruzione e ADR.`,
    injected: 'Blueprint aggiunto al contesto della conversazione. Per pianificare con il blueprint entra in Plan Mode (Shift+Tab).',
    notInjected: 'Blueprint non iniettato: correggi prima gli errori.',
    usage:
      "Uso: /blueprint build | inject | check | open | coverage | init\n  build     compila il blueprint e aggiorna il Markdown\n  inject    compila e aggiunge il blueprint al contesto della conversazione\n  check     controlla il blueprint senza scrivere file\n  open      apre il pannello per modificare il blueprint\n  coverage  [piano] mostra quali Must cita il piano (senza percorso: l'ultimo della Plan Mode)\n  init      crea un blueprint.yaml da compilare",
    noIssues: 'Nessun errore né avviso.',
    failed: (reason: string) => `Blueprint Plan non è riuscito a leggere o scrivere i file: ${reason}`,
    busy: "Un'altra build o modifica del blueprint è in corso: riprova tra un attimo.",
    unexpected: "Il comando /blueprint si è interrotto per un errore inatteso: riprova.",
    badOption: (key: string, value: string, fallback: string) =>
      `Opzione ${key} non valida (${value}): uso ${fallback}.`,
    badOutput: (value: string, fallback: string) =>
      `Opzione output non valida (${value}): deve essere un percorso dentro il progetto e diverso dal sorgente. Uso ${fallback}.`,
    error: 'errore',
    warning: 'avviso',
  },
  en: {
    status: (c: Counts) => `Blueprint: ${c.must} Must · ${c.should} Should · ${c.errors} errors · ${c.warnings} warnings`,
    missing: (path: string) => `No blueprint found at ${path}. Create a template to fill in with /blueprint init.`,
    initCreated: (path: string) => `Created ${path}: fill in the project and nodes, then /blueprint open to edit it from the panel.`,
    initExists: (path: string) => `${path} already exists: not overwriting it.`,
    header: (source: string) =>
      `## Project blueprint (from ${source})\n\nThis is the user's requirements document, generated by Blueprint Plan. The plan must follow it: cover every Must requirement, cite requirement IDs in the plan steps and follow the planning directives at the end of the document.`,
    truncated: (path: string, size: number) =>
      `\n\n[Document truncated: it is ${size} characters long. Before writing the plan, read the full file ${path}, including the planning directives at the end.]`,
    sparse: (path: string) =>
      `Blueprint Plan: the plan must follow the project blueprint (${path}), cover every Must and cite their IDs.`,
    broken: (source: string, list: string) =>
      `## Project blueprint (from ${source})\n\nThe blueprint has errors and was not compiled. Before planning, tell the user about these errors and ask them to fix them:\n${list}`,
    built: (wrote: boolean, path: string) => (wrote ? `Markdown updated: ${path}` : `Markdown already up to date: ${path}`),
    foreignArchitecture: (path: string) =>
      `${path} already exists and was not generated by Blueprint Plan: not overwriting it. Rename it or turn off the architecture option.`,
    architecturePointer: (path: string) =>
      `The architecture skeleton to complete in the plan is in ${path}: use it for components, build order and ADRs.`,
    injected: 'Blueprint added to the conversation context. To plan with it, enter Plan Mode (Shift+Tab).',
    notInjected: 'Blueprint not injected: fix the errors first.',
    usage:
      'Usage: /blueprint build | inject | check | open | coverage | init\n  build     compile the blueprint and update the Markdown\n  inject    compile and add the blueprint to the conversation context\n  check     check the blueprint without writing files\n  open      open the panel to edit the blueprint\n  coverage  [plan] show which Must the plan cites (no path: the last Plan Mode plan)\n  init      create a blueprint.yaml to fill in',
    noIssues: 'No errors or warnings.',
    failed: (reason: string) => `Blueprint Plan could not read or write its files: ${reason}`,
    busy: 'Another blueprint build or change is in progress: try again in a moment.',
    unexpected: 'The /blueprint command stopped because of an unexpected error: try again.',
    badOption: (key: string, value: string, fallback: string) => `Invalid ${key} option (${value}): using ${fallback}.`,
    badOutput: (value: string, fallback: string) =>
      `Invalid output option (${value}): it must be a path inside the project, other than the source. Using ${fallback}.`,
    error: 'error',
    warning: 'warning',
  },
} as const

export function strings(lang: Lang) {
  return STRINGS[lang]
}

export function statusLine(outcome: BuildOutcome, lang: Lang): string | undefined {
  // `undefined` toglie la riga: senza blueprint la mod non mostra nulla.
  return outcome.kind === 'missing' ? undefined : strings(lang).status(outcome.counts)
}

export function formatDiagnostics(diagnostics: Diagnostic[], source: string, lang: Lang): string {
  const s = strings(lang)
  return diagnostics
    .map(d => {
      const where = d.line !== undefined ? `${source}:${d.line}${d.column !== undefined ? `:${d.column}` : ''}` : source
      return `- ${where} ${d.severity === 'error' ? s.error : s.warning}: ${d.message} [${d.code}]`
    })
    .join('\n')
}

/** Taglia a fine riga entro `max` caratteri, così non spezza né una riga né un carattere. */
export function truncateAtLine(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.lastIndexOf('\n', max)
  if (cut > 0) return text.slice(0, cut)
  // Una sola riga lunghissima: evita di lasciare a metà una coppia surrogata.
  const code = text.charCodeAt(max - 1)
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max)
}

/** Il testo che il modello legge: il Markdown intero, oppure l'inizio e il percorso del file completo. */
export function injectionText(outcome: BuildOutcome, settings: Settings): string | undefined {
  if (outcome.kind === 'missing') return undefined
  const s = strings(settings.lang)
  if (!outcome.ok || outcome.markdown === undefined) {
    const errors = outcome.diagnostics.filter(d => d.severity === 'error')
    return s.broken(settings.source, formatDiagnostics(errors, settings.source, settings.lang))
  }
  const md = outcome.markdown
  const body =
    md.length > settings.maxChars
      ? truncateAtLine(md, settings.maxChars) + s.truncated(settings.output, md.length)
      : md
  // Il rimando solo allo scheletro generato e già su disco: non a un file dell'utente con lo stesso nome.
  const pointer =
    settings.architecture !== undefined && outcome.hasArchitecture === true
      ? `\n\n${s.architecturePointer(settings.architecture)}`
      : ''
  return `${s.header(settings.source)}${pointer}\n\n${body}`
}

/** Il resoconto di un comando per l'utente. */
export function report(outcome: BuildOutcome, settings: Settings, { built }: { built: boolean }): string {
  const s = strings(settings.lang)
  const lines = [...settings.warnings]
  if (outcome.kind === 'missing') return [...lines, s.missing(outcome.sourcePath)].join('\n')
  lines.push(s.status(outcome.counts))
  lines.push(outcome.diagnostics.length > 0 ? formatDiagnostics(outcome.diagnostics, settings.source, settings.lang) : s.noIssues)
  if (built && outcome.ok) {
    lines.push(s.built(outcome.wrote, outcome.outputPath))
    if (outcome.architecturePath !== undefined) {
      lines.push(
        outcome.architectureIsForeign === true
          ? s.foreignArchitecture(outcome.architecturePath)
          : s.built(outcome.wroteArchitecture === true, outcome.architecturePath),
      )
    }
  }
  return lines.join('\n')
}
