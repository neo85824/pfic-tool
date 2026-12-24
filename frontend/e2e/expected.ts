import type { CalculationDetail } from './api.ts'
import type { Results } from './app.ts'

/** Rounds to the cent the way the screen does. */
const cents = (value: string | number) =>
  Number(Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }))

/**
 * What the results step must show for an API answer, worked out here from the
 * raw answer rather than with the app's own code.
 */
export function expectedResults(api: CalculationDetail): Results {
  const full = api.full_result
  const lots = full.deferred_tax_results
  const years = Object.keys(full.year_buckets).map(Number).sort((a, b) => a - b)
  const excess = Number(full.excess_distribution)
  const days = years.reduce((sum, y) => sum + full.year_buckets[y].days, 0)

  const acrossLots = (year: number, key: 'tax' | 'interest') =>
    lots.reduce((sum, lot) => sum + Number(lot.year_results[year]?.[key] ?? 0), 0)
  const deadline = (year: number) => lots.map((l) => l.year_results[year]?.interest_start).find(Boolean)!.slice(0, 10)

  const priorYears = years.filter((y) => full.year_buckets[y].classification === 'prior_pfic')

  return {
    distributionTest: {
      current: cents(full.current_year_distribution),
      priorAverage: cents(full.prior_3yr_average),
      benchmark: cents(Number(full.prior_3yr_average) * 1.25),
      excess: cents(excess),
    },
    lots: lots.map((lot) => ({
      acquired: lot.acquisition_date,
      units: cents(lot.units),
      excess: cents(lot.lot_excess),
      tax: cents(lot.total_deferred_tax),
      interest: cents(lot.total_interest),
      total: cents(lot.grand_total),
    })),
    lotTotals: lots.length
      ? {
          excess: cents(excess),
          tax: cents(api.additional_tax),
          interest: cents(api.total_interest),
          total: cents(api.grand_total),
        }
      : null,
    holdingPeriod: {
      from: years[0] ?? 0,
      to: full.tax_year,
      days,
      dailyRate: (days ? excess / days : 0).toFixed(5),
    },
    years: years.map((year) => {
      const bucket = full.year_buckets[year]
      const tax = acrossLots(year, 'tax')
      return {
        year,
        days: bucket.days,
        allocated: cents(bucket.amount),
        ...(bucket.classification === 'current_year'
          ? { rate: null, tax: 'ordinary income' as const }
          : { rate: `${((tax / Number(bucket.amount)) * 100).toFixed(1)}%`, tax: cents(tax) }),
      }
    }),
    yearTotals: { days, allocated: cents(excess), tax: cents(api.additional_tax) },
    interest: priorYears.map((year) => ({
      year,
      tax: cents(acrossLots(year, 'tax')),
      deadline: deadline(year),
      covid: deadline(year).slice(5, 7) !== '04',
      interest: cents(acrossLots(year, 'interest')),
    })),
    interestTotal: priorYears.length ? cents(api.total_interest) : null,
    interestThrough: priorYears.length ? full.interest_end_date : null,
    summary: {
      ordinaryIncome: cents(api.ordinary_income),
      excess: cents(api.total_excess_dist),
      additionalTax: cents(api.additional_tax),
      interest: cents(api.total_interest),
      grandTotal: cents(api.grand_total),
    },
  }
}
