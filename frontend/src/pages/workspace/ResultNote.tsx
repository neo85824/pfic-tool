import { longDate } from '../../lib/format'
import Button from '../../ui/Button'
import Notice from '../../ui/Notice'
import type { Workspace } from './useWorkspace'

/** What to know before using the shown result: whose year it is, and whether it is out of date. */
export default function ResultNote({ ws }: { ws: Workspace }) {
  const { calcResult, saved, interestEnd, validYear, taxYear, runCalc, calculating, txns, hasResultNote } = ws
  if (!hasResultNote) return null
  const resultYear = calcResult?.tax_year
  // The interest date belongs to step 3, and can differ from the one the shown result used.
  const otherEnd = !!interestEnd && calcResult?.full_result?.interest_end_date !== interestEnd
  const otherYear = `This is the result for tax year ${resultYear}.${validYear ? ` There is none for ${taxYear} yet.` : ''}`
  if (!saved.outdated) return <Notice kind="warning" title={otherYear} />
  const more = [
    saved.otherYear && `Select ${resultYear} in step 1 to recalculate it.`,
    !saved.otherYear && otherEnd && `Recalculating uses interest through ${longDate(interestEnd)}.`,
  ].filter(Boolean).join(' ')
  return (
    <>
      {saved.otherYear && <Notice kind="warning" title={otherYear} />}
      <Notice kind="warning" title="Transactions changed after this calculation. Recalculate before use."
        actions={!saved.otherYear && (
          <Button onClick={runCalc} disabled={calculating || txns.length === 0}>
            {calculating ? 'Calculating…' : 'Recalculate'}
          </Button>
        )}>
        {more && <p>{more}</p>}
      </Notice>
    </>
  )
}
