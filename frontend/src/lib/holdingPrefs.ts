/** Tax year and interest date are remembered per holding. Keys date from the first release: keep them. */
const yearKey = (id: string) => `pfic_taxYear_${id}`
const endKey = (id: string) => `pfic_interestEnd_${id}`

function read(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function write(key: string, value: string): void {
  try { localStorage.setItem(key, value) } catch { /* private mode: the choice lasts for this page only */ }
}

export const FIRST_YEAR = 1987

export function isTaxYear(n: number): boolean {
  return Number.isInteger(n) && n >= FIRST_YEAR && n <= 2099
}

export const defaultTaxYear = () => new Date().getFullYear() - 1
export const defaultInterestEnd = (taxYear: number) => `${taxYear + 1}-04-15`

/** April 15 of the next year, or the last day with a published IRS rate if that comes first. */
export function effectiveInterestEnd(chosen: string, taxYear: number, ratesThrough?: string): string {
  return ratesThrough && chosen === defaultInterestEnd(taxYear) && ratesThrough < chosen ? ratesThrough : chosen
}

export function loadPrefs(holdingId: string): { taxYear: number; interestEnd: string } {
  const storedYear = parseInt(read(yearKey(holdingId)) ?? '', 10)
  const taxYear = isTaxYear(storedYear) ? storedYear : defaultTaxYear()
  const storedEnd = read(endKey(holdingId))
  return { taxYear, interestEnd: storedEnd && /^\d{4}-\d{2}-\d{2}$/.test(storedEnd) ? storedEnd : defaultInterestEnd(taxYear) }
}

export const saveTaxYear = (id: string, year: number) => write(yearKey(id), String(year))
export const saveInterestEnd = (id: string, iso: string) => write(endKey(id), iso)
