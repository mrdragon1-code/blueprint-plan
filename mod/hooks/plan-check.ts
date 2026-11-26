// Il controllo di copertura del piano: quali Must del blueprint il file del piano non cita.
import type { EngineInterface } from 'claude-code'

import { build, report, type Settings } from './blueprint'
import { coverage, type Coverage, type CoverageItem, type Lang } from './vendor/core.js'

/** Rifiuti consecutivi in modalità block, poi il piano passa all'utente con un avviso: niente cicli. */
export const MAX_REJECTIONS = 2

const TEXT = {
  it: {
    summary: (covered: number, total: number) => `Copertura dei Must: ${covered}/${total}.`,
    allCovered: 'Il piano cita tutti i requisiti Must del blueprint.',
    noMust: 'Il blueprint non ha requisiti Must da coprire.',
    missingHeader: 'Mancano:',
    noPlan: 'Nessun piano da controllare: entra in Plan Mode, oppure indica il file con /blueprint coverage <percorso>.',
    planUnreadable: (path: string) => `Non riesco a leggere il piano ${path}.`,
    deny: (list: string, path: string) =>
      `Blueprint Plan: il piano non copre questi requisiti Must del blueprint:\n${list}\nAggiorna il file del piano (${path}) perché ognuno sia trattato e citato per ID in un passo, oppure spiega nel piano perché resta fuori. Poi richiama ExitPlanMode.`,
    context: (list: string) =>
      `Blueprint Plan: il piano approvato non cita questi requisiti Must del blueprint:\n${list}\nTienine conto durante l'implementazione o segnala all'utente che restano fuori.`,
    toast: (ids: string) => `Il piano non cita i Must ${ids}.`,
    toastBlocked: (ids: string, attempt: number, max: number) =>
      `Blueprint Plan: il piano non cita i Must ${ids}; Claude lo sta correggendo (tentativo ${attempt} di ${max}).`,
  },
  en: {
    summary: (covered: number, total: number) => `Must coverage: ${covered}/${total}.`,
    allCovered: 'The plan cites every Must requirement of the blueprint.',
    noMust: 'The blueprint has no Must requirements to cover.',
    missingHeader: 'Missing:',
    noPlan: 'No plan to check: enter Plan Mode, or name the file with /blueprint coverage <path>.',
    planUnreadable: (path: string) => `Cannot read the plan ${path}.`,
    deny: (list: string, path: string) =>
      `Blueprint Plan: the plan does not cover these Must requirements of the blueprint:\n${list}\nUpdate the plan file (${path}) so each one is addressed and cited by ID in a step, or explain in the plan why it stays out. Then call ExitPlanMode again.`,
    context: (list: string) =>
      `Blueprint Plan: the approved plan does not cite these Must requirements of the blueprint:\n${list}\nKeep them in mind during implementation or tell the user they stay out.`,
    toast: (ids: string) => `The plan does not cite the Must ${ids}.`,
    toastBlocked: (ids: string, attempt: number, max: number) =>
      `Blueprint Plan: the plan does not cite the Must ${ids}; Claude is fixing it (attempt ${attempt} of ${max}).`,
  },
} as const

export function planText(lang: Lang) {
  return TEXT[lang]
}

export const missingList = (items: readonly CoverageItem[]): string => items.map(i => `- ${i.id} — ${i.title}`).join('\n')
export const missingIds = (items: readonly CoverageItem[]): string => items.map(i => i.id).join(', ')

/** Il resoconto di `/blueprint coverage` per l'utente. */
export function coverageReport(result: Coverage, lang: Lang): string {
  const t = TEXT[lang]
  if (result.required.length === 0) return t.noMust
  const lines = [t.summary(result.covered.length, result.required.length)]
  if (result.missing.length === 0) lines.push(t.allCovered)
  else lines.push(t.missingHeader, missingList(result.missing))
  return lines.join('\n')
}

export type PlanCoverage =
  | { kind: 'ok'; coverage: Coverage }
  /** Il blueprint manca o ha errori: `text` è il resoconto della build. */
  | { kind: 'no-blueprint'; text: string }
  | { kind: 'no-plan' }
  | { kind: 'unreadable'; path: string }

/** Compila il blueprint senza scrivere e misura la copertura del file del piano. */
export async function planCoverage($: EngineInterface, settings: Settings, planPath: string | undefined): Promise<PlanCoverage> {
  const outcome = await build($, settings, { write: false })
  if (outcome.kind === 'missing' || outcome.blueprint === undefined || !outcome.ok) {
    return { kind: 'no-blueprint', text: report(outcome, settings, { built: false }) }
  }
  if (planPath === undefined) return { kind: 'no-plan' }
  let plan: string
  try {
    plan = await $.fs.read(planPath)
  } catch {
    return { kind: 'unreadable', path: planPath }
  }
  return { kind: 'ok', coverage: coverage(outcome.blueprint, plan) }
}
