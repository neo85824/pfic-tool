import { Link, useNavigate } from 'react-router-dom'
import { FIRST_YEAR } from '../../lib/holdingPrefs'
import { IconButton } from '../../ui/Button'
import { stepsInHistory } from './address'
import HeaderLinks from './HeaderLinks'
import type { Workspace } from './useWorkspace'

interface Props {
  ws: Workspace
  /** Room for the two links; otherwise the page puts them at its foot. */
  links: boolean
  onMethodology: () => void
}

export default function WorkspaceHeader({ ws, links, onMethodology }: Props) {
  const nav = useNavigate()
  const { context, ready, taxYearText, updateTaxYear, validYear } = ws
  return (
    <header className="head">
      <Link to="/" className="brand"><b>Form 8621</b><span>PFIC §1291 calculator</span></Link>
      <div className="who">
        {/* To the page before this holding, however many of its steps were visited since. */}
        <IconButton icon="left" label="Back" className="back" onClick={() => nav(-(stepsInHistory() + 1))} />
        {context ? (
          <>
            {context.client_id
              ? <Link to={`/clients/${context.client_id}`} className="crumb">{context.client_code}</Link>
              : <span className="crumb">{context.client_code}</span>}
            <i aria-hidden="true" />
            <h1>{context.pfic_name}</h1>
          </>
        ) : (
          <h1>PFIC Workspace</h1>
        )}
      </div>
      <div className="util">
        {links && <HeaderLinks onMethodology={onMethodology} />}
        {ready && (
          <div className="year">
            <label htmlFor="tax-year" className="lab">Tax year</label>
            <input id="tax-year" type="number" min={FIRST_YEAR} max={2099} inputMode="numeric"
              value={taxYearText} onChange={(e) => updateTaxYear(e.target.value)}
              aria-invalid={!validYear || undefined} aria-describedby={validYear ? undefined : 'tax-year-error'} />
            {!validYear && <p id="tax-year-error" className="year-msg msg e">From {FIRST_YEAR} to 2099</p>}
          </div>
        )}
      </div>
    </header>
  )
}
