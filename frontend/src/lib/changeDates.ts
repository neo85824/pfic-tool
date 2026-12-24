/**
 * A tax year is calculated from the transactions dated up to its December 31, so a change dated
 * after that leaves its result as it was. A change is remembered as the earliest date it touched,
 * old or new; '' when that cannot be told, which every year must then take as its own.
 */
import type { CsvRow, Transaction } from '../api'

/** Nothing was touched: after every tax year. */
const NONE = '9999-12-31'

export function earliestDate(dates: (string | null | undefined)[]): string {
  if (!dates.every(Boolean)) return ''
  return (dates as string[]).reduce((first, date) => (date < first ? date : first), NONE)
}

export const reaches = (date: string, taxYear: number) => date <= `${taxYear}-12-31`

/** What two rows must share to be the same input of a calculation. */
const inputs = (date: string | null, type: string | null, units: number | string | null, amount: number | string | null) =>
  `${date}|${type}|${units == null ? '' : Number(units)}|${Number(amount)}`

/** The earliest date of what differs between the list and the rows that replace it. */
export function replacedFrom(before: Transaction[], rows: CsvRow[]): string {
  const left = new Map<string, string[]>() // the old rows not found again, by their inputs
  for (const t of before) {
    const key = inputs(t.txn_date, t.txn_type, t.units ?? null, t.total_value_usd)
    left.set(key, [...(left.get(key) ?? []), t.txn_date])
  }
  const added = rows.filter((r) => !left.get(inputs(r.txn_date, r.txn_type, r.units, r.total_value_usd))?.pop())
  return earliestDate([...added.map((r) => r.txn_date), ...[...left.values()].flat()])
}
