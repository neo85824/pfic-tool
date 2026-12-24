import { longDate } from '../../lib/format'
import { saveInterestEnd } from '../../lib/holdingPrefs'
import Button from '../../ui/Button'
import Notice from '../../ui/Notice'
import type { Workspace } from './useWorkspace'

export default function ParametersStep({ ws }: { ws: Workspace }) {
  const { holdingId, taxYearText, txns, interestEnd, setInterestEndDate, setEndTyped, endsEarly, isInterim, ratesThrough, runCalc, calculating, validYear } = ws
  return (
    <div className="step">
      <div className="step-head">
        <div>
          <h2 className="h1">Parameters</h2>
          <p className="sub">Only the interest date can be changed here.</p>
        </div>
      </div>
      <dl className="ruled">
        <div><dt>Tax year</dt><dd>{taxYearText || '—'}</dd></div>
        <div><dt>Method</dt><dd>§1291 Excess Distribution</dd></div>
        <div><dt>Tax rate</dt><dd>Historical max rate per year (IRC §1291(c)(2))</dd></div>
        <div><dt>Transactions loaded</dt><dd>{txns.length}</dd></div>
        <div><dt>Interest</dt><dd>§6622 daily compounding</dd></div>
        <div>
          <dt><label htmlFor="interest-end">Interest accrual through</label></dt>
          <dd>
            <input id="interest-end" type="date" className="in" value={interestEnd}
              onChange={(e) => {
                setInterestEndDate(e.target.value)
                setEndTyped(true)
                if (holdingId) saveInterestEnd(holdingId, e.target.value)
              }} />
          </dd>
        </div>
        <div><dt>Lot matching</dt><dd>FIFO (required by IRS)</dd></div>
      </dl>
      {endsEarly && (
        <Notice kind="warning">
          <p>
            {isInterim
              ? `Interim: IRS rates are published through ${longDate(ratesThrough)}. Recalculate when the next rate is out.`
              : `Interest is calculated only through ${longDate(interestEnd)}, before the April 15 due date.`}
          </p>
        </Notice>
      )}
      <Notice kind="warning" title="Before running">
        <p>
          Ensure all transactions for tax year {taxYearText || '—'} and prior years are loaded. Missing prior-year
          distributions will affect the 125% test.
        </p>
      </Notice>
      <div className="acts">
        <Button variant="primary" onClick={runCalc} busy={calculating} disabled={txns.length === 0 || !validYear}>
          {calculating ? 'Calculating…' : 'Run Calculation'}
        </Button>
      </div>
      {txns.length === 0 && <p className="msg e">Add transactions in Step 2 first.</p>}
      {!validYear && <p className="msg e">Enter a tax year from 1987 to 2099.</p>}
    </div>
  )
}
