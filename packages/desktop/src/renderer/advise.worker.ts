// Calcola le proposte dell'assistente fuori dal thread dell'interfaccia: su blueprint grandi
// le simulazioni durano più di un secondo e la digitazione non deve fermarsi.
// Controlla qui anche la risposta di Claude, che passa dalle stesse simulazioni.

import { advise, checkClaudeAnswer } from '@blueprint-plan/core'

import type { AdviceRequest, AdviceResponse } from './useAdvice'

// Il worker ha il suo ambito globale; i tipi del DOM descrivono quello della finestra.
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<AdviceRequest>) => void) | null
  postMessage(message: AdviceResponse): void
}

scope.onmessage = event => {
  const { id, text, claude } = event.data
  scope.postMessage({
    id,
    text,
    result: advise(text),
    ...(claude !== undefined ? { claude: checkClaudeAnswer(claude.output, text) } : {}),
  })
}
