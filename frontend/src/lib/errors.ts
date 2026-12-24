import { isAxiosError } from 'axios'

const FIELD_NAMES: Record<string, string> = {
  txn_date: 'Date', txn_type: 'Type', units: 'Units', total_value_usd: 'Amount', notes: 'Notes',
  client_code: 'Client code', tax_year_start: 'First tax year', pfic_name: 'PFIC name',
  first_pfic_year: 'First PFIC year', reference_id: 'IRS reference ID', tax_year: 'Tax year',
  interest_end_date: 'Interest accrues through',
}

function fromDetail(detail: unknown): string | null {
  if (typeof detail === 'string' && detail) return detail
  // FastAPI sends validation problems as a list of objects.
  if (Array.isArray(detail)) {
    const lines = detail.flatMap((d) => {
      if (!d || typeof d.msg !== 'string') return []
      const field = Array.isArray(d.loc) ? String(d.loc[d.loc.length - 1]) : ''
      const msg = d.msg.replace(/^Value error, /, '')
      return [FIELD_NAMES[field] && !msg.startsWith(FIELD_NAMES[field]) ? `${FIELD_NAMES[field]}: ${msg}` : msg]
    })
    return lines.length ? lines.join(' ') : null
  }
  return null
}

const WAKING = 'After a quiet period it can take up to a minute to start.'

export const SERVER_SILENT = `The server did not answer. ${WAKING} Try again shortly.`

/** While a request is still out. */
export const SERVER_SLOW = `The server has not answered yet. ${WAKING}`

/** For a change that was sent and not answered: nobody knows whether it was carried out. */
export const NO_ANSWER_SAVE = 'No answer from the server. It may still have been saved: check the list before trying again.'

/** Nothing came back from the app itself: no response, or only a gateway's. */
export function noAnswer(err: unknown): boolean {
  return isAxiosError(err) && (!err.response || [502, 503, 504].includes(err.response.status))
}

/** A server that is starting up, or a wrong address, can answer 200 with a web page. */
export const UNREADABLE = 'The server sent an answer that could not be read. Try again shortly.'

/** Throws when a successful answer is not what was asked for. */
export function expectData(isData: boolean): asserts isData {
  if (!isData) throw new Error('unreadable')
}

/** One sentence a person can act on, whatever failed. */
export function errorMessage(err: unknown, fallback: string): string {
  if (!isAxiosError(err)) return fallback
  if (!err.response) return SERVER_SILENT
  return fromDetail(err.response.data?.detail) ?? `${fallback} (error ${err.response.status})`
}

/** Downloads ask for a blob, so their error body arrives as a blob too. */
export async function blobErrorMessage(err: unknown, fallback: string): Promise<string> {
  if (isAxiosError(err) && err.response?.data instanceof Blob) {
    try {
      const detail = fromDetail(JSON.parse(await err.response.data.text()).detail)
      if (detail) return detail
    } catch { /* not JSON: fall through */ }
    return `${fallback} (error ${err.response.status})`
  }
  return errorMessage(err, fallback)
}

export function isNotFound(err: unknown): boolean {
  return isAxiosError(err) && err.response?.status === 404
}
