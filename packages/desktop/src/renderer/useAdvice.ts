// Le proposte dell'assistente per il testo attuale, calcolate in un worker: quelle delle regole locali
// e, se c'è, la risposta di Claude controllata sullo stesso testo.

import { useEffect, useRef, useState } from 'react'

import type { AdviceResult, ClaudeAnswer } from '@blueprint-plan/core'

import AdviseWorker from './advise.worker?worker'

/** La risposta grezza di Claude, da controllare sul testo; un oggetto nuovo per ogni risposta. */
export interface ClaudeOutput {
  output: unknown
}

export interface AdviceRequest {
  id: number
  text: string
  claude?: ClaudeOutput
}

export interface AdviceResponse {
  id: number
  text: string
  result: AdviceResult
  claude?: ClaudeAnswer
}

export interface AdviceState {
  /** Le ultime proposte calcolate, e il testo su cui sono state calcolate. */
  result: AdviceResult
  text: string
  /** La risposta di Claude controllata sullo stesso testo, se c'era. */
  claude: ClaudeAnswer | undefined
  /** Le proposte stanno per essere ricalcolate (testo o risposta di Claude più nuovi). */
  updating: boolean
}

interface Job {
  text: string
  claude: ClaudeOutput | undefined
}

/**
 * Manda al worker il lavoro più recente. Mentre il worker lavora le richieste nuove non si accodano:
 * alla fine parte solo l'ultima, così su un file grande non si accumula ritardo.
 * Cambiando `file` le proposte del file di prima spariscono, anche quelle ancora in calcolo.
 */
export function useAdvice(file: string | undefined, text: string, claude: ClaudeOutput | undefined): AdviceState | undefined {
  const [state, setState] = useState<AdviceState>()
  const send = useRef<(job: Job) => void>(() => undefined)
  /** Le risposte a richieste con ID più basso appartengono a un file chiuso. */
  const firstValid = useRef(0)
  const nextId = useRef(0)

  useEffect(() => {
    const worker = new AdviseWorker()
    let running: Job | undefined
    let waiting: Job | undefined
    const post = (job: Job) => {
      running = job
      const request: AdviceRequest = { id: ++nextId.current, text: job.text, ...(job.claude ? { claude: job.claude } : {}) }
      worker.postMessage(request)
    }
    worker.onmessage = (event: MessageEvent<AdviceResponse>) => {
      const { id, text: done, result, claude: answer } = event.data
      const next = waiting
      waiting = undefined
      const finished = running
      running = undefined
      const stale = next !== undefined && (next.text !== finished?.text || next.claude !== finished?.claude)
      if (id >= firstValid.current) setState({ result, text: done, claude: answer, updating: stale })
      if (stale) post(next)
    }
    send.current = job => {
      if (running) waiting = job
      else post(job)
    }
    return () => {
      worker.terminate()
      send.current = () => undefined
    }
  }, [])

  useEffect(() => {
    firstValid.current = nextId.current + 1
    setState(undefined)
  }, [file])

  useEffect(() => {
    if (file === undefined) return
    setState(s => (s ? { ...s, updating: true } : s))
    send.current({ text, claude })
  }, [file, text, claude])

  return state
}
