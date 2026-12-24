/**
 * Dates typed by a person. Two forms are read: 2023-06-30 and 6/30/2023
 * (month first, as on the form). Anything that would need a guess is refused.
 */
export type ParsedDate = { iso: string } | { error: string; fix?: string }

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const FORMS = 'Write the date as 06/30/2023 or 2023-06-30.'
const FIRST_YEAR = 1900

const two = (n: number) => String(n).padStart(2, '0')

export function parseDate(text: string): ParsedDate {
  const t = text.trim()
  if (!t) return { error: 'Enter a date.' }

  let year: string, month: string, day: string
  let match: RegExpExecArray | null
  const dashed = (match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)) !== null
  if (match) [, year, month, day] = match
  else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t))) [, month, day, year] = match
  else if (/^\d{1,2}\/\d{1,2}$/.test(t)) return { error: `Add the year. ${FORMS}` }
  else if (/^\d{1,2}\/\d{1,2}\/\d{2}$/.test(t)) return { error: `Write the year with four digits. ${FORMS}` }
  else return { error: FORMS }

  const y = Number(year)
  const m = Number(month)
  const d = Number(day)
  if (y < FIRST_YEAR) return { error: `The year ${y} is too early. Check the date.` }
  if (m < 1 || m > 12) return { error: `There is no month ${m}. ${FORMS}` }
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  if (d < 1 || d > last) {
    const fixed = dashed ? `${y}-${two(m)}-${two(last)}` : `${two(m)}/${two(last)}/${y}`
    return { error: `${MONTHS[m - 1]} ${y} has ${last} days.`, fix: d > last ? fixed : undefined }
  }
  return { iso: `${y}-${two(m)}-${two(d)}` }
}
