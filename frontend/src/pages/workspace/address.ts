/** The step and tax year of a workspace, as its address says them: ?step=results&year=2024 */
import { isTaxYear } from '../../lib/holdingPrefs'

export type Step = 1 | 2 | 3 | 4 | 5

export const STEP_NAMES = ['info', 'transactions', 'parameters', 'results', 'export'] as const

/** Anything that is not a step is the first one; anything that is not a tax year is none. */
export function readAddress(search: string): { step: Step; year: number | null } {
  const params = new URLSearchParams(search)
  const at = (STEP_NAMES as readonly string[]).indexOf(params.get('step') ?? '')
  const text = params.get('year') ?? ''
  const year = /^\d{4}$/.test(text) && isTaxYear(Number(text)) ? Number(text) : null
  return { step: (at < 0 ? 1 : at + 1) as Step, year }
}

/** The first step is left out, so that a holding's plain address stays what it was. */
export function writeAddress(step: Step, year: number | null): string {
  const params = new URLSearchParams()
  if (step > 1) params.set('step', STEP_NAMES[step - 1])
  if (year !== null) params.set('year', String(year))
  const text = params.toString()
  return text ? `?${text}` : ''
}

/** How many steps back the page before this workspace is. Kept in the history entry. */
export const stepsInHistory = (): number => Number(window.history.state?.usr?.steps) || 0
