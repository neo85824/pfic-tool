import type { CalculationDetail } from '../api'

/**
 * Reads the engine's full_result into the shape the Results page shows.
 * Nothing is recalculated except the sums the page has always derived:
 * the 125% benchmark, lot-days, the daily rate and the per-year merge of lots.
 */
export type Classification = 'pre_pfic' | 'prior_pfic' | 'current_year'

export interface RatePeriod { from: string; to: string; annual_rate: string; days: number }

interface RawYear {
  classification: Classification
  tax: string | null
  interest: string | null
  interest_start?: string
  interest_end?: string
  interest_detail?: { interest_rate_periods?: RatePeriod[] } | null
}

interface RawLot {
  acquisition_date: string
  units: string
  lot_excess: string
  total_deferred_tax: string
  total_interest: string
  grand_total: string
  ordinary_income?: string
  year_results?: Record<string, RawYear>
}

export interface Notice {
  code: string
  severity: 'error' | 'warning' | 'info'
  title: string
  text: string
  authority?: string
}

interface RawResult {
  tax_year: number
  interest_end_date?: string
  current_year_distribution?: string
  prior_3yr_average?: string
  non_excess_ordinary?: string
  excess_distribution?: string
  year_buckets?: Record<string, { days: number; amount: string; classification: Classification }>
  deferred_tax_results?: RawLot[]
  notices?: Notice[]
}

export interface YearRow {
  year: number
  days: number
  allocated: string
  classification: Classification
  /** Fraction, or null where no §1291 rate applies. */
  rate: number | null
  tax: number | null
  interest: number | null
  interestStart: string | null
  extendedDeadline: boolean
  periods: RatePeriod[]
}

export interface LotRow {
  label: string
  acquired: string
  units: string
  excess: string
  tax: string
  interest: string
  total: string
  /** The part of this lot's excess that is ordinary income; null if the result does not say. */
  ordinaryIncome: string | null
}

export interface ResultView {
  taxYear: number
  interestEnd: string | null
  // Null where a result saved by an earlier version does not say.
  distribution: string | null
  priorAverage: string | null
  benchmark: number | null
  nonExcess: string | null
  excess: string | null
  hasExcess: boolean
  years: YearRow[]
  taxedYears: YearRow[]
  lots: LotRow[]
  firstYear: number | null
  totalDays: number
  dailyRate: number
  notices: Notice[]
  warnings: string[]
}

const num = (s: string | null | undefined) => parseFloat(s || '0')

export function readResult(calc: CalculationDetail): ResultView {
  const fr = calc.full_result as unknown as RawResult
  const lots = fr.deferred_tax_results ?? []
  const buckets = fr.year_buckets ?? {}

  const merged = new Map<string, { tax: number; interest: number; first: RawYear }>()
  for (const lot of lots) {
    for (const [year, data] of Object.entries(lot.year_results ?? {})) {
      const seen = merged.get(year)
      if (seen) {
        seen.tax += num(data.tax)
        seen.interest += num(data.interest)
      } else {
        merged.set(year, { tax: num(data.tax), interest: num(data.interest), first: data })
      }
    }
  }

  const years: YearRow[] = Object.entries(buckets)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([year, bucket]) => {
      const m = merged.get(year)
      const taxed = bucket.classification === 'prior_pfic' && !!m
      const allocated = num(bucket.amount)
      const start = taxed ? m.first.interest_start?.slice(0, 10) ?? null : null
      return {
        year: Number(year),
        days: bucket.days,
        allocated: bucket.amount,
        classification: bucket.classification,
        rate: taxed && allocated > 0 ? m.tax / allocated : null,
        tax: taxed ? m.tax : null,
        interest: taxed ? m.interest : null,
        interestStart: start,
        // Only the 2019 and 2020 returns had deadlines moved out of April.
        extendedDeadline: !!start && start.slice(5, 7) !== '04',
        periods: (taxed && m.first.interest_detail?.interest_rate_periods) || [],
      }
    })

  const totalDays = years.reduce((s, y) => s + y.days, 0)
  const excess = num(fr.excess_distribution)
  const taxedYears = years.filter((y) => y.classification === 'prior_pfic')

  return {
    taxYear: fr.tax_year ?? calc.tax_year,
    interestEnd: fr.interest_end_date?.slice(0, 10)
      ?? merged.get(String(taxedYears[0]?.year))?.first.interest_end?.slice(0, 10) ?? null,
    distribution: fr.current_year_distribution ?? null,
    priorAverage: fr.prior_3yr_average ?? null,
    benchmark: fr.prior_3yr_average == null ? null : num(fr.prior_3yr_average) * 1.25,
    nonExcess: fr.non_excess_ordinary ?? null,
    excess: fr.excess_distribution ?? null,
    hasExcess: excess > 0,
    years,
    taxedYears,
    lots: lots.map((l, i) => ({
      label: `L${i + 1}`,
      acquired: l.acquisition_date,
      units: l.units,
      excess: l.lot_excess,
      tax: l.total_deferred_tax,
      interest: l.total_interest,
      total: l.grand_total,
      ordinaryIncome: l.ordinary_income ?? null,
    })),
    firstYear: years[0]?.year ?? null,
    totalDays,
    dailyRate: totalDays > 0 ? excess / totalDays : 0,
    notices: fr.notices ?? [],
    warnings: calc.warnings ?? [],
  }
}
