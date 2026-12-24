/**
 * Figures arrive from the engine as decimal strings with up to 28 digits.
 * They are rounded here as text, half up, so the screen never shows a cent
 * that came from binary floating point.
 */
export type Figure = string | number | null | undefined

export const DASH = '—'

function toPlainDecimal(v: string | number): string | null {
  const s = String(v).trim()
  const m = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(s)
  if (!m || (!m[2] && !m[3])) return null
  const [, sign, int, frac = '', exp] = m
  const e = exp ? parseInt(exp, 10) : 0
  let digits = int + frac
  let point = int.length + e
  if (point < 0) { digits = '0'.repeat(-point) + digits; point = 0 }
  if (point > digits.length) digits = digits.padEnd(point, '0')
  const whole = digits.slice(0, point).replace(/^0+(?=\d)/, '') || '0'
  const rest = digits.slice(point)
  return (sign === '-' ? '-' : '') + whole + (rest ? `.${rest}` : '')
}

/** Round a decimal half away from zero to `places`, without floats. */
export function roundDecimal(v: string | number, places: number): string | null {
  const plain = toPlainDecimal(v)
  if (plain === null) return null
  const negative = plain.startsWith('-')
  const [whole, frac = ''] = (negative ? plain.slice(1) : plain).split('.')
  const kept = whole + frac.slice(0, places).padEnd(places, '0')
  const up = (frac.charCodeAt(places) || 48) >= 53
  const n = (BigInt(kept) + (up ? 1n : 0n)).toString().padStart(places + 1, '0')
  const out = places ? `${n.slice(0, -places)}.${n.slice(-places)}` : n
  return negative && /[1-9]/.test(out) ? `-${out}` : out
}

function group(decimal: string): string {
  const [whole, frac] = decimal.split('.')
  const g = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return frac === undefined ? g : `${g}.${frac}`
}

/** $1,234.50; negatives as -$1,234.50. */
export function money(v: Figure): string {
  if (v === null || v === undefined || v === '') return DASH
  const r = roundDecimal(v, 2)
  if (r === null) return DASH
  return r.startsWith('-') ? `-$${group(r.slice(1))}` : `$${group(r)}`
}

/** 1,234.50 without the currency sign, for columns headed USD. */
export function amount(v: Figure): string {
  return money(v).replace('$', '')
}

/** Units as entered, up to 8 decimals, never padded or cut. */
export function units(v: Figure): string {
  if (v === null || v === undefined || v === '') return DASH
  const r = roundDecimal(v, 8)
  return r === null ? DASH : group(r.replace(/\.?0+$/, ''))
}

export function percent(fraction: Figure, places = 1): string {
  if (fraction === null || fraction === undefined || fraction === '') return DASH
  const plain = toPlainDecimal(fraction)
  if (plain === null) return DASH
  return `${roundDecimal(`${plain}e2`, places)}%`
}

export function integer(v: number): string {
  return v.toLocaleString('en-US')
}

const LONG = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' })

const MOMENT = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeStyle: 'short' })

/** A moment from the server, in the reader's own time: "December 24, 2026 at 12:04 AM". */
export function dateTime(iso: string | null | undefined): string {
  const d = new Date(iso ?? '')
  return Number.isNaN(d.getTime()) ? DASH : MOMENT.format(d)
}

/** "2022-04-18" becomes "April 18, 2022". Anything else is returned as it came. */
export function longDate(iso: string | null | undefined): string {
  if (!iso) return DASH
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  return Number.isNaN(d.getTime()) ? iso : LONG.format(d)
}

/** Whole days from one ISO date to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from.slice(0, 10)}T00:00:00Z`)) / 86_400_000)
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${integer(n)} ${n === 1 ? one : many}`
}
