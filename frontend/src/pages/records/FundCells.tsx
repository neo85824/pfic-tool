import { Link } from 'react-router-dom'
import { LINE } from '../../lib/formLines'
import { money } from '../../lib/format'
import { progress, STAGES, type FundLoad } from './fund'

/** The column heads that go with FundCells, after the two for the name. */
export function FundHeads() {
  return (
    <>
      <th>Stage reached</th>
      <th className="num">Tax year</th>
      <th className="num h"><span className="no">{LINE.excess.no}</span>Excess</th>
      <th className="num h"><span className="no">{LINE.tax.no}</span>Tax</th>
      <th className="num h"><span className="no">{LINE.interest.no}</span>Interest</th>
      <th className="num">Total</th>
      <th>Next step</th>
    </>
  )
}

/** Progress in five boxes, one for each step of the workspace. */
export function Steps({ load }: { load: FundLoad }) {
  const at = typeof load === 'object' ? { transactions: 2, parameters: 3, results: 4 }[progress(load).stage] : 0
  return (
    <span className="steps" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i < at ? 'y' : i === at ? 'n' : ''} />)}
    </span>
  )
}

interface Props {
  id: string
  name: string
  load: FundLoad
  onRetry: () => void
}

/** Stage, figures of the latest calculated year as the server summed them, and what to do next. */
export default function FundCells({ id, name, load, onRetry }: Props) {
  if (load === undefined || load === 'failed') {
    return (
      <>
        {/* One cell for each column: some are hidden on narrower screens. */}
        <td className="c-stage">
          {load === undefined && <span className="sk" role="img" aria-label={`Reading ${name}`} />}
        </td>
        <td className="c-year" /><td className="h" /><td className="h" /><td className="h" /><td className="c-tot" />
        <td className="c-next">
          {load === 'failed' && (
            <p className="msg e">
              <span>
                Could not be read.{' '}
                <button type="button" className="lk" onClick={(e) => { e.stopPropagation(); onRetry() }} aria-label={`Retry ${name}`}>Retry</button>
              </span>
            </p>
          )}
        </td>
      </>
    )
  }
  const { stage, next, query, tone } = progress(load)
  const { result } = load
  const figure = (value: number | undefined) => (result ? money(value) : <span className="sub">–</span>)
  return (
    <>
      <td className="c-stage">{STAGES.find((s) => s.key === stage)!.label}</td>
      <td className="num c-year">{result ? result.tax_year : <span className="sub">–</span>}</td>
      <td className="num h">{figure(result?.total_excess_dist)}</td>
      <td className="num h">{figure(result?.additional_tax)}</td>
      <td className="num h">{figure(result?.total_interest)}</td>
      <td className="num c-tot">{figure(result?.grand_total)}</td>
      <td className="c-next">
        <Link to={`/holdings/${id}${query}`} className={`lk next ${tone ?? ''}`} onClick={(e) => e.stopPropagation()}>
          {next}<span className="sr-only">, {name}</span>
        </Link>
      </td>
    </>
  )
}
