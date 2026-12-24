import { LINE, type LineKey } from '../../lib/formLines'
import { dateTime, money } from '../../lib/format'
import { readResult } from '../../lib/result'
import Button from '../../ui/Button'
import Notice from '../../ui/Notice'
import NoResult from './NoResult'
import Notices from './Notices'
import ResultNote from './ResultNote'
import FormLines from './results/FormLines'
import { Lots } from './results/Tables'
import Timeline from './Timeline'
import type { Workspace } from './useWorkspace'

export default function ResultsStep({ ws, chosen }: { ws: Workspace; chosen: { key: LineKey } | null }) {
  const { calcResult, notices, showRawJson, setShowRawJson, setStep, saved, txns, showTxn } = ws

  if (!calcResult) {
    return (
      <div className="empty">
        <NoResult ws={ws}>
          <p>No results yet. Go to Step 3 to run the calculation.</p>
          <button type="button" className="lk" onClick={() => setStep(3)}>← Step 3</button>
        </NoResult>
      </div>
    )
  }

  const view = readResult(calcResult)
  const stale = saved.outdated ? 'stale' : ''
  // To the purchase a lot came from; without it, to the list.
  const showLot = (acquired: string) => {
    const bought = txns.find((t) => t.txn_type === 'purchase' && t.txn_date === acquired)
    if (bought) showTxn(bought.id)
    else setStep(2)
  }

  return (
    <div className="res">
      <ResultNote ws={ws} />

      <div className={`res-head ${stale}`}>
        <div>
          <h2 className="h1"><span className="num">{money(calcResult.grand_total)}</span> added to the {view.taxYear} tax</h2>
          <p className="sub">
            {money(calcResult.additional_tax)} of additional tax and {money(calcResult.total_interest)} of §6621 interest
            on an excess distribution of {money(calcResult.total_excess_dist)}.
          </p>
          {calcResult.calculated_at && <p className="sub">Calculated {dateTime(calcResult.calculated_at)}.</p>}
        </div>
        <Button variant="primary" onClick={() => setStep(5)}>Step 5: Export →</Button>
      </div>

      <div className="res-notes">
        <Notices notices={notices} />
        {calcResult.warnings?.length > 0 && (
          <Notice kind="warning" title="Warnings">
            {calcResult.warnings.map((w, i) => <p key={i}>{w}</p>)}
          </Notice>
        )}
        <Notice kind="info" title={`${LINE.statement.label}: file it with the return`}
          actions={<button type="button" className="lk" onClick={() => setStep(5)}>Get the statement</button>}>
          <p>
            §6501(c)(8): Download it in Step 5 and attach it to the filed return. Without this attachment, the IRS
            statute of limitations does not begin to run.
          </p>
        </Notice>
      </div>

      <Timeline ws={ws} figures />
      <FormLines ws={ws} view={view} calc={calcResult} chosen={chosen} />
      <Lots view={view} calc={calcResult} onShow={showLot} />

      <section className="block raw">
        <button type="button" className="lk" aria-expanded={showRawJson} onClick={() => setShowRawJson((v) => !v)}>
          {showRawJson ? '▼' : '▶'} Raw API Response
        </button>
        {showRawJson && <pre tabIndex={0}>{JSON.stringify(calcResult.full_result, null, 2)}</pre>}
        <p className="sub">Engine: {calcResult.engine_version || 'dev'} · {calcResult.status}</p>
      </section>
    </div>
  )
}
