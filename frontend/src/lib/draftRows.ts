/**
 * Rows on their way into the list, from a CSV file or pasted from a spreadsheet, while they can
 * still be looked over. They reach the server as a CSV file, the same one it is asked to preview.
 */
import { parseDate } from './dates'
import { parseNumber } from './numbers'
import { CSV_HEADER, csvCell } from './transactionsCsv'

export const CELL_NAMES = ['date', 'type', 'units', 'amount', 'notes'] as const
export type CellName = (typeof CELL_NAMES)[number]
export type Cells = Record<CellName, string>

export interface DraftRow {
  /** The line of the file; pasted rows are numbered as if they were one, from 2. */
  line: number
  cells: Cells
  skipped: boolean
  /** The row as a whole cannot be trusted, until one of its cells is typed again. */
  broken?: string
}

export interface CellProblem {
  field: CellName | 'row'
  message: string
}

const COLUMN_NAMES: Record<string, CellName> = {
  date: 'date', txn_date: 'date', transaction_date: 'date', trade_date: 'date',
  type: 'type', txn_type: 'type', transaction_type: 'type',
  units: 'units', shares: 'units', quantity: 'units',
  amount: 'amount', amount_usd: 'amount', total_value_usd: 'amount', value: 'amount',
  notes: 'notes', note: 'notes', description: 'notes',
}

const column = (heading: string) =>
  COLUMN_NAMES[heading.trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/_?\(usd\)$/, '')]

/** Tab-separated text as spreadsheets copy it: a cell holding a tab, line break or quote is quoted. */
function splitTabs(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (c === '"' && cell === '') quoted = true
    else if (c === '\t') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += c
  }
  rows.push([...row, cell])
  return rows.filter((r) => r.some((v) => v.trim() !== ''))
}

/**
 * The rows of a pasted block. With a heading row the columns are found by name; without one they
 * are date, type, units, amount and note, and a row of another shape is not guessed at.
 */
export function parsePaste(text: string): DraftRow[] {
  let table = splitTabs(text)
  const headings = table[0]?.map(column) ?? []
  const headed = headings.includes('date') && headings.includes('type')
  const order: (CellName | undefined)[] = headed ? headings : [...CELL_NAMES]
  if (headed) table = table.slice(1)
  return table.map((values, i) => {
    const cells: Cells = { date: '', type: '', units: '', amount: '', notes: '' }
    values.forEach((v, j) => {
      const name = order[j]
      if (name) cells[name] = v.trim().replace(/[\r\n]+/g, ' ')
    })
    const extra = !headed && values.slice(CELL_NAMES.length).some((v) => v.trim() !== '')
    const broken = !headed && (values.length < 4 || extra)
      ? 'Copy the columns date, type, units, amount and note. Leave the units cell empty where there are none.'
      : undefined
    return { line: i + 2, cells, skipped: false, broken }
  })
}

const SLASHED = /^(\d{1,2})\/(\d{1,2})\/\d{4}$/

/**
 * What this page will not guess at in pasted cells, by line. Month comes first in a date written
 * with slashes, unless the same paste shows that its dates are written day first; the same goes
 * for a comma between thousands.
 */
export function pasteProblems(rows: DraftRow[]): Map<number, CellProblem[]> {
  const dayFirst = rows.some(({ cells }) => {
    const m = SLASHED.exec(cells.date)
    return !!m && Number(m[1]) > 12 && Number(m[2]) <= 12
  })
  const commaDecimals = rows.some(({ cells }) =>
    [cells.units, cells.amount].some((v) => /\d,\d{1,2}\)?$|\.\d{3},\d+\)?$/.test(v)))
  return new Map(rows.map(({ line, cells }) => {
    const found: CellProblem[] = []
    const date = parseDate(cells.date)
    const slashed = SLASHED.exec(cells.date)
    if (cells.date && 'error' in date) found.push({ field: 'date', message: date.error })
    else if (dayFirst && slashed && Number(slashed[1]) <= 12 && Number(slashed[2]) <= 12 && slashed[1] !== slashed[2]) {
      found.push({ field: 'date', message: `${cells.date} could be read two ways: other dates here are day first. Write it like 2023-06-30.` })
    }
    for (const field of ['units', 'amount'] as const) {
      const text = cells[field]
      if (!text || text === '-' || text === '—') continue
      const number = parseNumber(text)
      if ('error' in number) found.push({ field, message: number.error })
      else if (commaDecimals && /\d,\d{3}\)?$/.test(text)) {
        found.push({ field, message: `${text} could be read two ways: other numbers here have a decimal comma. Write it like 1234.56.` })
      }
    }
    return [line, found]
  }))
}

/**
 * The rows as a CSV file, each on the line it came from so that messages name the right one.
 * A cell the page refuses is sent as "?", which the server refuses too.
 */
export function draftFile(rows: DraftRow[], name: string, strict: boolean): File {
  const problems = strict ? pasteProblems(rows) : new Map<number, CellProblem[]>()
  const lines = [CSV_HEADER]
  let count = 1
  for (const row of rows) {
    if (row.skipped) continue
    const cells = { ...row.cells }
    if (row.broken) cells.amount = '?'
    for (const { field } of problems.get(row.line) ?? []) if (field !== 'row') cells[field] = '?'
    if (strict) {
      const date = parseDate(cells.date)
      if ('iso' in date) cells.date = date.iso
      for (const field of ['units', 'amount'] as const) {
        const number = parseNumber(cells[field])
        if ('value' in number) cells[field] = number.value
      }
    }
    const written = CELL_NAMES.map((c) => csvCell(cells[c])).join(',')
    const breaks = written.split('\n').length - 1 // a quoted note can span lines
    while (count < row.line - 1 - breaks) { lines.push(''); count += 1 }
    lines.push(written)
    count += 1 + breaks
  }
  return new File([lines.join('\n')], name, { type: 'text/csv' })
}
