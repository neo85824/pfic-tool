/**
 * Amounts and units as a person types or pastes them. The same forms as the CSV import reads,
 * and nothing that could be read two ways.
 */
import { roundDecimal } from './format'

export type ParsedNumber = { value: string } | { error: string }

const PLAIN = /^(\d+(\.\d*)?|\.\d+)$/
const GROUPED = /^\d{1,3}(,\d{3})+(\.\d*)?$/
const EXPONENT = /^\d+(\.\d+)?[eE][+-]?\d{1,2}$/

export function parseNumber(text: string): ParsedNumber {
  let s = text.trim().replace(/\u00a0/g, '').replace(/\u2212/g, '-')
  s = s.replace(/^(-?)\s*(?:us\$|usd|\$)\s*/i, '$1').replace(/\s*usd$/i, '')
  let negative = false
  const bracketed = /^\((.*)\)$/.exec(s)
  if (bracketed) {
    negative = true
    s = bracketed[1].trim().replace(/^(?:us\$|\$)\s*/i, '')
  }
  if (/^[+-]/.test(s)) {
    negative = negative !== s.startsWith('-')
    s = s.slice(1).trim().replace(/^\$\s*/, '')
  }
  if (GROUPED.test(s)) s = s.replace(/,/g, '')
  else if (!PLAIN.test(s) && !EXPONENT.test(s)) {
    return { error: /\d,\d{1,2}$/.test(s) ? 'Write the decimals with a point, like 1234.56.' : `“${text.trim()}” is not a number. Write it like 1234.56.` }
  }
  s = s.replace(/\.$/, '').replace(/^\./, '0.')
  return { value: negative ? `-${s}` : s }
}

/** Adds stored figures exactly, to the six decimals they are kept with. */
export function sumDecimals(values: (number | string)[]): string {
  const total = values.reduce<bigint>((sum, v) => sum + BigInt((roundDecimal(v, 6) ?? '0').replace('.', '')), 0n)
  const digits = (total < 0n ? -total : total).toString().padStart(7, '0')
  return `${total < 0n ? '-' : ''}${digits.slice(0, -6)}.${digits.slice(-6)}`
}
