/** How far a fund has got, worked out from what the server holds for it. */
import type { CalculationSummary } from '../../api'

export interface FundState {
  /** The result of the latest calculated tax year, or null when nothing was calculated. */
  result: CalculationSummary | null
  /** Asked only when there is no result. */
  hasTransactions: boolean
}

/** Not there yet: still being asked for. 'failed': it could not be read. */
export type FundLoad = FundState | 'failed' | undefined

export type FundStage = 'transactions' | 'parameters' | 'results'

export const STAGES: { key: FundStage; label: string; note: string }[] = [
  { key: 'transactions', label: 'Transactions', note: 'Rows still to enter' },
  { key: 'parameters', label: 'Parameters', note: 'Ready to run' },
  { key: 'results', label: 'Results', note: 'Calculated' },
]

export interface Progress {
  stage: FundStage
  next: string
  /** The part of the address that opens the fund there. */
  query: string
  tone?: 'stale'
}

export function progress({ result, hasTransactions }: FundState): Progress {
  if (result) {
    return result.stale === true
      ? { stage: 'results', next: 'Transactions changed: run again', query: `?step=parameters&year=${result.tax_year}`, tone: 'stale' }
      : { stage: 'results', next: 'Review results', query: `?step=results&year=${result.tax_year}` }
  }
  return hasTransactions
    ? { stage: 'parameters', next: 'Run the calculation', query: '?step=parameters' }
    : { stage: 'transactions', next: 'Enter transactions', query: '?step=transactions' }
}

/** What needs work first. */
export function urgency(load: FundLoad): number {
  if (load === undefined || load === 'failed') return 9
  const { stage, tone } = progress(load)
  return tone === 'stale' ? 0 : { transactions: 1, parameters: 2, results: 3 }[stage]
}
