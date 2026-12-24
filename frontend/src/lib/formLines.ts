/**
 * The figures of Form 8621 the app shows: their line numbers and wording, in one place.
 * Line numbers are those of Form 8621 (Rev. December 2025); the exports, which the server writes,
 * use the same. A figure that combines lines, or has no line, has `no: null` and is shown by its
 * name alone.
 */
export type LineKey =
  'current' | 'average' | 'benchmark' | 'ordinary' | 'excess' | 'statement' | 'tax' | 'interest' | 'total'

export interface FormLine {
  no: string | null
  label: string
}

export const LINE: Record<LineKey, FormLine> = {
  current: { no: '15a', label: 'Current Distribution' },
  average: { no: '15c', label: 'Prior 3-Year Average' },
  benchmark: { no: '15d', label: 'Benchmark (×125%)' },
  ordinary: { no: null, label: 'Ordinary income' },
  excess: { no: '15e(2)', label: 'Excess distribution' },
  statement: { no: '16a', label: 'Line 16a Attachment' },
  tax: { no: '16c', label: 'Increase in tax before credits' },
  interest: { no: '16f', label: '§6621 interest' },
  total: { no: null, label: 'Grand total additional liability' },
}

/** The order they are listed in; the first three are the 125% test. */
export const LINE_KEYS = Object.keys(LINE) as LineKey[]
