// Chiama Claude Code (`claude -p`) con il login dell'utente: nessuna chiave API da configurare.
// Claude non ha strumenti (`--tools ""`): legge solo ciò che gli si manda e risponde con il JSON dello schema.

import { execFile, spawn } from 'node:child_process'
import { access } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

import type { ClaudeResult } from '../shared/api'

/** Una richiesta a Claude dura di solito pochi secondi; oltre questo limite si interrompe. */
export const CLAUDE_TIMEOUT_MS = 180_000
const MAX_OUTPUT_BYTES = 10 * 1024 * 1024
const MAX_STDERR_BYTES = 64 * 1024

/**
 * Gli argomenti di `claude`: niente strumenti, niente sessione salvata, niente impostazioni del progetto,
 * e con `--safe-mode` niente memoria (CLAUDE.md), plugin, hook o server MCP che cambino le risposte.
 * Il login dell'utente resta quello di Claude Code.
 */
export function claudeArgs(system: string, schema: object): string[] {
  return [
    '-p',
    '--output-format',
    'json',
    '--json-schema',
    JSON.stringify(schema),
    '--append-system-prompt',
    system,
    '--tools',
    '',
    '--no-session-persistence',
    '--safe-mode',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--setting-sources',
    '',
  ]
}

/** Dove cercare `claude` se non è nel PATH (un'app avviata dal menu non sempre lo eredita). */
function candidates(): string[] {
  const home = homedir()
  return process.platform === 'win32'
    ? [join(home, '.local', 'bin', 'claude.exe')]
    : [join(home, '.local', 'bin', 'claude'), join(home, '.claude', 'local', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude']
}

/**
 * Il percorso dell'eseguibile di Claude Code. Su Windows serve il `.exe`: un `.cmd` richiederebbe
 * la shell, e con la shell gli argomenti (lo schema JSON, il prompt) andrebbero quotati a mano.
 */
export async function findClaude(): Promise<string | undefined> {
  const lookup = process.platform === 'win32' ? 'where.exe' : 'which'
  const found = await new Promise<string[]>(resolve =>
    execFile(lookup, ['claude'], { windowsHide: true, timeout: 10_000 }, (err, stdout) =>
      resolve(err ? [] : stdout.split(/\r?\n/).map(l => l.trim()).filter(l => l !== '')),
    ),
  )
  const usable = process.platform === 'win32' ? found.filter(p => p.toLowerCase().endsWith('.exe')) : found
  for (const path of [...usable, ...candidates()]) {
    if (await access(path).then(() => true, () => false)) return path
  }
  return undefined
}

export interface RunOptions {
  signal: AbortSignal
  timeoutMs: number
  cwd: string
}

export interface RunResult {
  code: number | null
  stdout: string
  stderr: string
  timedOut: boolean
  aborted: boolean
  /** L'uscita ha superato il limite e il processo è stato fermato. */
  tooLong: boolean
}

/** Avvia un processo senza shell, gli passa `input` su stdin e raccoglie l'uscita. */
export function runProcess(exe: string, args: string[], input: string, options: RunOptions): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { cwd: options.cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    const err: Buffer[] = []
    let size = 0
    let errSize = 0
    let timedOut = false
    let aborted = false
    let tooLong = false
    const stop = () => {
      if (child.exitCode === null) child.kill()
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, options.timeoutMs)
    const onAbort = () => {
      aborted = true
      stop()
    }
    if (options.signal.aborted) onAbort()
    options.signal.addEventListener('abort', onAbort, { once: true })

    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_OUTPUT_BYTES) {
        tooLong = true
        stop()
      } else {
        out.push(chunk)
      }
    })
    // Dell'errore servono le ultime righe: si tengono gli ultimi 64 KB circa.
    child.stderr.on('data', (chunk: Buffer) => {
      err.push(chunk)
      errSize += chunk.length
      while (errSize > MAX_STDERR_BYTES && err.length > 1) errSize -= err.shift()!.length
    })
    child.on('error', error => {
      clearTimeout(timer)
      options.signal.removeEventListener('abort', onAbort)
      reject(error)
    })
    child.on('close', code => {
      clearTimeout(timer)
      options.signal.removeEventListener('abort', onAbort)
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), timedOut, aborted, tooLong })
    })
    // Se il processo si chiude prima di leggere tutto, l'errore di scrittura non deve far cadere l'app.
    child.stdin.on('error', () => undefined)
    child.stdin.end(input, 'utf8')
  })
}

/** Interpreta l'uscita di `claude -p --output-format json`. */
export function interpretOutput(run: RunResult): ClaudeResult {
  if (run.aborted) return { kind: 'cancelled' }
  if (run.timedOut) return { kind: 'error', message: `Claude non ha risposto entro ${CLAUDE_TIMEOUT_MS / 1000} secondi. Riprova.` }
  if (run.tooLong) return { kind: 'error', message: 'La risposta di Claude era troppo lunga ed è stata interrotta. Riprova.' }
  let data: unknown
  try {
    data = JSON.parse(run.stdout)
  } catch {
    const detail = run.stderr.trim().split(/\r?\n/).slice(-3).join(' ') || `codice di uscita ${run.code ?? '?'}`
    return { kind: 'error', message: `Claude Code non ha risposto come previsto (${detail}).` }
  }
  if (typeof data !== 'object' || data === null) return { kind: 'error', message: 'Claude Code ha dato una risposta vuota.' }
  const result = data as Record<string, unknown>
  if (result['is_error'] === true) {
    const detail = typeof result['result'] === 'string' && result['result'] !== '' ? result['result'] : String(result['subtype'] ?? 'errore')
    return { kind: 'error', message: `Claude ha risposto con un errore: ${detail}` }
  }
  if (result['structured_output'] === undefined) {
    return { kind: 'error', message: 'Claude non ha dato una risposta nel formato richiesto. Riprova.' }
  }
  const cost = result['total_cost_usd']
  const ms = result['duration_ms']
  return {
    kind: 'ok',
    output: result['structured_output'],
    ...(typeof cost === 'number' ? { costUsd: cost } : {}),
    ...(typeof ms === 'number' ? { seconds: Math.round(ms / 100) / 10 } : {}),
  }
}

/** Una richiesta a Claude: trova l'eseguibile, lo avvia in una cartella temporanea, interpreta la risposta. */
export async function askClaude(prompt: string, system: string, schema: object, signal: AbortSignal): Promise<ClaudeResult> {
  const exe = await findClaude()
  if (exe === undefined) {
    return {
      kind: 'error',
      message: 'Claude Code non è installato o non si trova. Installalo da claude.com/claude-code, accedi con «claude», poi riprova.',
    }
  }
  try {
    // Una cartella neutra: Claude non deve leggere le istruzioni o le impostazioni di un progetto.
    const run = await runProcess(exe, claudeArgs(system, schema), prompt, { signal, timeoutMs: CLAUDE_TIMEOUT_MS, cwd: tmpdir() })
    return interpretOutput(run)
  } catch (err) {
    return { kind: 'error', message: `Claude Code non si avvia: ${err instanceof Error ? err.message : String(err)}` }
  }
}
