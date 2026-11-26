// Le proposte dell'assistente per il testo attuale, calcolate in un worker.

import { useEffect, useRef, useState } from 'react'

import type { AdviceResult } from '@blueprint-plan/core'

import AdviseWorker from './advise.worker?worker'

export interface AdviceRequest {
  id: number
  text: string
}

export interface AdviceResponse extends AdviceRequest {
  result: AdviceResult
}

export interface AdviceState {
  /** Le ultime proposte calcolate, e il testo su cui sono state calcolate. */
  result: AdviceResult
  text: string
  /** Vero mentre il worker lavora su un testo più nuovo. */
  updating: boolean
}

/**
 * Manda al worker il testo più recente. Mentre il worker lavora le richieste nuove non si accodano:
 * alla fine parte solo l'ultima, così su un file grande non si accumula ritardo.
 * Cambiando `file` le proposte del file di prima spariscono, anche quelle ancora in calcolo.
 */
export function useAdvice(file: string | undefined, text: string): AdviceState | undefined {
  const [state, setState] = useState<AdviceState>()
  const send = useRef<(text: string) => void>(() => undefined)
  /** Le risposte a richieste con ID più basso appartengono a un file chiuso. */
  const firstValid = useRef(0)
  const nextId = useRef(0)

  useEffect(() => {
    const worker = new AdviseWorker()
    let busy = false
    let waiting: string | undefined
    const post = (next: string) => {
      busy = true
      worker.postMessage({ id: ++nextId.current, text: next } satisfies AdviceRequest)
    }
    worker.onmessage = (event: MessageEvent<AdviceResponse>) => {
      const { id, text: done, result } = event.data
      busy = false
      const next = waiting
      waiting = undefined
      const stale = next !== undefined && next !== done
      if (id >= firstValid.current) setState({ result, text: done, updating: stale })
      if (stale) post(next)
    }
    send.current = next => {
      if (busy) waiting = next
      else post(next)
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
    setState(s => (s && s.text !== text ? { ...s, updating: true } : s))
    send.current(text)
  }, [file, text])

  return state
}
