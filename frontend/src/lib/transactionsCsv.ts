import type { Transaction } from '../api'

export const CSV_HEADER = 'date,type,units,amount_usd,notes'

export const TEMPLATE_CSV = [
  CSV_HEADER,
  '2020-01-15,purchase,100,10000.00,Initial purchase',
  '2021-06-30,distribution,,500.00,Annual distribution',
  '2022-06-30,distribution,,800.00,Annual distribution',
  '2023-06-30,distribution,,2500.00,Current year distribution',
  '2024-12-31,sale,100,18000.00,Full exit',
].join('\n')

export function csvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v)
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** The exported file can be imported again without losing anything. */
export function transactionsToCsv(txns: Transaction[]): string {
  const rows = txns.map((t) => [t.txn_date, t.txn_type, t.units, t.total_value_usd, t.notes].map(csvCell).join(','))
  const csv = [CSV_HEADER, ...rows].join('\n')
  // Excel reads a file with Chinese notes as UTF-8 only when it starts with a BOM.
  // eslint-disable-next-line no-control-regex
  return /[^\x00-\x7f]/.test(csv) ? `\ufeff${csv}` : csv
}
