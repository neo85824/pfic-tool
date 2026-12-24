import { LINE, LINE_KEYS, type LineKey } from '../../lib/formLines'
import { longDate } from '../../lib/format'
import { readResult } from '../../lib/result'
import Button from '../../ui/Button'
import { lineFigures } from './lineFigures'
import type { Workspace } from './useWorkspace'

/** What the figures below stand for, when that is not simply "the selected year's result". */
function status({ calcResult, saved, taxYear, validYear }: Workspace): string {
  if (calcResult) {
    if (saved.outdated) return 'Out of date. Run the calculation again.'
    if (saved.otherYear) {
      return validYear ? `Not the year selected: there is no result for ${taxYear}.` : 'No tax year is selected.'
    }
    return 'Select a line to find it.'
  }
  if (!validYear) return 'Enter a tax year.'
  if (!saved.current) return 'Looking for a saved result…'
  return saved.current.status === 'error' ? 'The saved result did not load.' : 'Not calculated yet.'
}

interface Props {
  ws: Workspace
  selected: LineKey | null
  onSelect: (key: LineKey) => void
  onRunAgain: () => void
}

/** The lines of the form with the figures of the shown result, all as the API gave them. */
export default function Rail({ ws, selected, onSelect, onRunAgain }: Props) {
  const { calcResult, saved, taxYear, validYear } = ws
  const view = calcResult && readResult(calcResult)
  const year = calcResult?.tax_year ?? (validYear ? taxYear : null)
  const figures = lineFigures(calcResult, view)

  const row = (key: LineKey, extra = '') => (
    <button type="button" className={`rl ${extra}`} aria-current={selected === key ? 'true' : undefined}
      onClick={() => onSelect(key)}>
      <span className="no">{LINE[key].no}</span>
      <span className="lt">{LINE[key].label}</span>
      <span className="num">{figures[key]}</span>
    </button>
  )

  return (
    <aside className={`rail ${calcResult && saved.outdated ? 'stale' : ''}`} aria-label="Form 8621 lines">
      <h2>Part V{year !== null && `, tax year ${year}`}</h2>
      <p className="lab">{status(ws)}</p>
      <h3>125% test</h3>
      <ul>{LINE_KEYS.slice(0, 3).map((key) => <li key={key}>{row(key)}</li>)}</ul>
      <h3>Form 8621 lines</h3>
      <ul>{LINE_KEYS.slice(3, -1).map((key) => <li key={key}>{row(key)}</li>)}</ul>
      {row('total', 'tot')}
      {calcResult && (
        <div className="foot lab">
          {saved.outdated
            ? <Button small onClick={onRunAgain}>Run again</Button>
            : view?.interestEnd && <>Interest through {longDate(view.interestEnd)}</>}
        </div>
      )}
    </aside>
  )
}
