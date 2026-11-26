import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'

import { claudeArgs, interpretOutput, runProcess, type RunResult } from '../src/main/claude'

const run = (over: Partial<RunResult>): RunResult => ({ code: 0, stdout: '', stderr: '', timedOut: false, aborted: false, tooLong: false, ...over })

describe('claudeArgs', () => {
  it('niente strumenti, niente sessione, niente impostazioni del progetto, schema come JSON', () => {
    const args = claudeArgs('regole', { type: 'object' })
    expect(args.slice(0, 3)).toEqual(['-p', '--output-format', 'json'])
    expect(args[args.indexOf('--tools') + 1]).toBe('')
    expect(args[args.indexOf('--setting-sources') + 1]).toBe('')
    expect(args[args.indexOf('--json-schema') + 1]).toBe('{"type":"object"}')
    expect(args[args.indexOf('--append-system-prompt') + 1]).toBe('regole')
    expect(args).toContain('--no-session-persistence')
    expect(args).toContain('--safe-mode')
    expect(args).not.toContain('--bare')
  })
})

describe('interpretOutput', () => {
  it('restituisce structured_output, costo e durata', () => {
    const stdout = JSON.stringify({ type: 'result', is_error: false, structured_output: { proposals: [], notes: [] }, total_cost_usd: 0.04, duration_ms: 5120 })
    expect(interpretOutput(run({ stdout }))).toEqual({ kind: 'ok', output: { proposals: [], notes: [] }, costUsd: 0.04, seconds: 5.1 })
  })

  it('riconosce annullamento, tempo scaduto, errori di Claude e risposte senza schema', () => {
    expect(interpretOutput(run({ aborted: true }))).toEqual({ kind: 'cancelled' })
    expect(interpretOutput(run({ timedOut: true })).kind).toBe('error')
    expect(interpretOutput(run({ tooLong: true, stdout: '{"trunc' }))).toMatchObject({ kind: 'error', message: expect.stringContaining('troppo lunga') })
    expect(interpretOutput(run({ stdout: JSON.stringify({ is_error: true, result: 'Not logged in' }) }))).toEqual({
      kind: 'error',
      message: 'Claude ha risposto con un errore: Not logged in',
    })
    expect(interpretOutput(run({ stdout: JSON.stringify({ is_error: false, result: 'testo' }) }))).toMatchObject({
      kind: 'error',
      message: expect.stringContaining('formato richiesto'),
    })
  })

  it("con un'uscita che non è JSON riporta le ultime righe di stderr", () => {
    const result = interpretOutput(run({ code: 1, stdout: 'boh', stderr: 'riga 1\nriga 2\nInvalid API key\n' }))
    expect(result).toMatchObject({ kind: 'error', message: expect.stringContaining('Invalid API key') })
  })
})

describe('runProcess', () => {
  const node = process.execPath
  const options = (signal = new AbortController().signal, timeoutMs = 10_000) => ({ signal, timeoutMs, cwd: tmpdir() })

  it('passa il prompt su stdin e gli argomenti senza shell, anche vuoti o con virgolette', async () => {
    const script = "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>console.log(JSON.stringify({s,a:process.argv.slice(1)})))"
    const result = await runProcess(node, ['-e', script, '', '{"a":"b c"}'], 'ciao «mondo»', options())
    expect(result.code).toBe(0)
    expect(JSON.parse(result.stdout)).toEqual({ s: 'ciao «mondo»', a: ['', '{"a":"b c"}'] })
  })

  it('si interrompe con annulla e con il tempo scaduto', async () => {
    const forever = 'setInterval(() => {}, 1000)'
    const controller = new AbortController()
    const pending = runProcess(node, ['-e', forever], '', options(controller.signal))
    setTimeout(() => controller.abort(), 200)
    expect((await pending).aborted).toBe(true)
    expect((await runProcess(node, ['-e', forever], '', options(undefined, 300))).timedOut).toBe(true)
  })

  it("di stderr tiene la coda, dove c'è il motivo dell'errore", async () => {
    const script = "process.stderr.write('x'.repeat(200000) + '\\nMOTIVO FINALE\\n')"
    const result = await runProcess(node, ['-e', script], '', options())
    expect(result.stderr.endsWith('MOTIVO FINALE\n')).toBe(true)
    expect(result.stderr.length).toBeLessThan(200000)
  })

  it('un eseguibile che non esiste è un errore', async () => {
    await expect(runProcess('non-esiste-davvero-xyz', [], '', options())).rejects.toThrow()
  })
})
