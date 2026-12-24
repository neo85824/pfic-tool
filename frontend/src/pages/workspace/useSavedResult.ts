import { useEffect, useRef, useState } from 'react'
import { calcApi, type CalculationDetail } from '../../api'
import { reaches } from '../../lib/changeDates'
import { errorMessage, expectData, isNotFound, UNREADABLE } from '../../lib/errors'

/** `changes`: how many had been made on this page when the server was asked. */
type ReadResult = { year: number; changes: number; status: 'ok'; result: CalculationDetail }

/** What the server holds for one tax year. */
type SavedResult =
  | ReadResult
  | { year: number; changes: number; status: 'none' }
  | { year: number; changes: number; status: 'error'; message: string }

/**
 * The stored result of the selected tax year. It is asked for when the year changes,
 * after a change to the transactions, and when askAgain is called.
 *
 * A change made on this page marks the result of a tax year only when it touches a transaction
 * dated within or before that year.
 */
export function useSavedResult(holdingId: string | undefined, taxYear: number, validYear: boolean) {
  const [saved, setSaved] = useState<SavedResult | null>(null)
  const [lastRead, setLastRead] = useState<ReadResult | null>(null)
  // The changes to the transactions made on this page: the earliest date each one touched.
  const [changed, setChanged] = useState<string[]>([])
  const changes = changed.length
  const changesNow = useRef(0)
  const [again, setAgain] = useState(0)
  const latest = useRef(0) // only the answer to the last question counts

  useEffect(() => {
    if (!holdingId || !validYear) return
    const mine = ++latest.current
    const asked = { year: taxYear, changes: changesNow.current }
    calcApi.get(holdingId, taxYear)
      .then(({ data }) => {
        expectData(data?.tax_year === taxYear && typeof data.full_result === 'object')
        if (mine !== latest.current) return
        setSaved({ ...asked, status: 'ok', result: data })
        setLastRead({ ...asked, status: 'ok', result: data })
      })
      .catch((err) => {
        if (mine !== latest.current) return
        if (isNotFound(err)) setSaved({ ...asked, status: 'none' })
        // A result already read for this year stays on screen, with its mark.
        else setSaved((was) => was?.year === asked.year && was.status === 'ok'
          ? was
          : { ...asked, status: 'error', message: errorMessage(err, UNREADABLE) })
      })
  }, [holdingId, taxYear, validYear, changes, again])

  const current = validYear && saved?.year === taxYear ? saved : null // null: not answered yet
  // A year without a result leaves the one read last on screen, under its own year.
  const shown = current?.status === 'ok' ? current : !validYear || current?.status === 'none' ? lastRead : null
  const result = shown?.result ?? null
  // The server compares the transactions itself. The page knows sooner about its own changes,
  // and it is the only one to know about them for a result too old to be compared.
  const counts = (dates: string[]) => !!shown && dates.some((date) => reaches(date, shown.year))
  const outdated = !!shown
    && (shown.result.stale === true || counts(changed.slice(shown.changes))
      || (shown.result.stale == null && counts(changed)))

  return {
    current,
    result,
    otherYear: !!shown && shown.year !== taxYear,
    outdated,
    changesNow,
    askAgain: () => setAgain((n) => n + 1),
    retry: () => { setSaved(null); setAgain((n) => n + 1) },
    /** `from`: the earliest date the change touched, '' when it cannot be told. */
    transactionsChanged: (from = '') => {
      changesNow.current += 1
      setChanged((was) => [...was, from])
    },
    /** The answer to a calculation. `changesBefore`: the count when it was started. */
    show: (result: CalculationDetail, year: number, changesBefore: number) => {
      latest.current += 1 // a question still on its way was asked before this answer
      const entry: ReadResult = { year, changes: changesBefore, status: 'ok', result }
      setSaved(entry)
      setLastRead(entry)
    },
  }
}
