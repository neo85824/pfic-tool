import Button from '../../ui/Button'
import type { Workspace } from './useWorkspace'

export default function InfoStep({ ws }: { ws: Workspace }) {
  const { holdingId, taxYearText, validYear, setStep } = ws
  return (
    <div className="step">
      <div className="step-head">
        <h2 className="h1">PFIC Info</h2>
        <Button variant="primary" onClick={() => setStep(2)}>Next: Transactions →</Button>
      </div>
      <dl className="ruled">
        <div><dt>Holding ID</dt><dd className="id">{holdingId}</dd></div>
        <div><dt>Method</dt><dd>§1291 Excess Distribution</dd></div>
        <div><dt>Currency</dt><dd>USD (MVP)</dd></div>
        {/* The year is chosen at the top of the page, on every step. */}
        <div>
          <dt>Tax year to calculate</dt>
          <dd>
            <span className="num">{validYear ? taxYearText : '—'}</span>
            <Button small onClick={() => document.querySelector<HTMLInputElement>('#tax-year')?.select()}>Change</Button>
          </dd>
        </div>
      </dl>
      {!validYear && <p className="msg e">Enter a tax year from 1987 to 2099.</p>}
    </div>
  )
}
