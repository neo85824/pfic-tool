/** What each line of the shown result reads, the same beside the page and on it. */
import type { CalculationDetail } from '../../api'
import type { LineKey } from '../../lib/formLines'
import { DASH, money } from '../../lib/format'
import { readResult, type ResultView } from '../../lib/result'

export function lineFigures(calc: CalculationDetail | null, view: ResultView | null = calc && readResult(calc)): Record<LineKey, string> {
  const figure = (value: Parameters<typeof money>[0]) => (calc ? money(value) : DASH)
  return {
    current: figure(view?.distribution),
    average: figure(view?.priorAverage),
    benchmark: figure(view?.benchmark),
    ordinary: figure(calc?.ordinary_income),
    excess: figure(calc?.total_excess_dist),
    statement: calc ? 'Attach' : DASH,
    tax: figure(calc?.additional_tax),
    interest: figure(calc?.total_interest),
    total: figure(calc?.grand_total),
  }
}
