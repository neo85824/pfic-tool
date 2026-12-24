import { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import type { LineKey } from '../lib/formLines'
import { dismissFailure } from '../lib/deletions'
import { DASH, longDate, money } from '../lib/format'
import { typeName } from '../lib/txnTypes'
import { useMediaQuery } from '../lib/useMediaQuery'
import Button, { IconButton } from '../ui/Button'
import Dialog from '../ui/Dialog'
import Notice from '../ui/Notice'
import StageBar, { type Stage } from '../ui/StageBar'
import DeletionToasts from './workspace/DeletionToasts'
import ExportStep from './workspace/ExportStep'
import HeaderLinks from './workspace/HeaderLinks'
import InfoStep from './workspace/InfoStep'
import Methodology from './workspace/Methodology'
import ParametersStep from './workspace/ParametersStep'
import Rail from './workspace/Rail'
import ResultsStep from './workspace/ResultsStep'
import TransactionsStep from './workspace/TransactionsStep'
import { useWorkspace, type Step, type Workspace } from './workspace/useWorkspace'
import WorkspaceHeader from './workspace/WorkspaceHeader'

type StageKey = '1' | '2' | '3' | '4' | '5'

/** The five stages, each with where it stands. */
function stagesOf(ws: Workspace): Stage<StageKey>[] {
  const { ready, txns, validYear, interestEnd, calcResult, saved } = ws
  const current = !!calcResult && !saved.outdated && !saved.otherYear
  const results = () => {
    if (!calcResult) return validYear && !saved.current ? '…' : 'Not calculated'
    if (saved.outdated) return 'Out of date'
    return saved.otherYear ? `Shows ${calcResult.tax_year}` : money(calcResult.grand_total)
  }
  return [
    { key: '1', label: 'PFIC Info', detail: '§1291, USD', done: ready },
    { key: '2', label: 'Transactions', detail: !ready ? '' : txns.length ? `${txns.length} entered` : 'None yet', done: ready && txns.length > 0 },
    { key: '3', label: 'Parameters', detail: !validYear ? 'Enter a tax year' : `Interest to ${longDate(interestEnd)}`, done: current },
    { key: '4', label: 'Results', detail: !ready ? '' : results(), done: current },
    { key: '5', label: 'Export', detail: !ready ? '' : calcResult ? 'PDF and Excel' : 'Needs a result' },
  ]
}

/** One workspace per holding: nothing is carried from one to another. */
export default function PFICWorkspace() {
  const { holdingId } = useParams<{ holdingId: string }>()
  return <Workspace key={holdingId} holdingId={holdingId} />
}

function Workspace({ holdingId }: { holdingId: string | undefined }) {
  const ws = useWorkspace(holdingId)
  const { step, setStep, saved, calcResult, error, loading, loadError, ready, retry, showMethodology, setShowMethodology } = ws
  const rail = useMediaQuery('(min-width: 1081px)') // beside the page; below that, in a sheet
  const links = useMediaQuery('(min-width: 901px)') // in the header; below that, at the foot
  const [sheet, setSheet] = useState(false)
  // A line chosen in the rail. A new object each time, so that choosing it again finds it again.
  const [chosen, setChosen] = useState<{ key: LineKey } | null>(null)
  const hasResult = !!calcResult

  useEffect(() => {
    const target = chosen && document.querySelector<HTMLElement>(`main [data-line="${chosen.key}"]`)
    if (!target) return
    target.classList.add('marked')
    target.scrollIntoView({ block: 'center' })
    return () => target.classList.remove('marked')
  }, [chosen, step, hasResult])

  const open = (next: Step) => {
    if (next >= 4 && step < 4) saved.askAgain() // another tab may have changed something
    setStep(next)
  }
  const openStage = (key: StageKey) => {
    setChosen(null)
    open(Number(key) as Step)
  }
  const openLine = (key: LineKey) => {
    setSheet(false)
    setChosen({ key })
    open(key === 'statement' ? 5 : 4)
  }
  const runAgain = () => {
    setSheet(false)
    openStage('3')
  }
  const lines = <Rail ws={ws} selected={step >= 4 ? chosen?.key ?? null : null} onSelect={openLine} onRunAgain={runAgain} />

  return (
    <div className="ws">
      <WorkspaceHeader ws={ws} links={links} onMethodology={() => setShowMethodology(true)} />
      <StageBar stages={stagesOf(ws)} current={String(step) as StageKey} onSelect={openStage} />

      {showMethodology && <Methodology onClose={() => setShowMethodology(false)} />}

      <div className="ws-body">
        {rail && (ready ? lines : <div />)}
        <main className="ws-main">
          {error && <div className="mb-4"><Notice kind="error" title={error} /></div>}
          {/* The line that was typed is not on screen when the holding did not load. */}
          {!ready && ws.entryProblem && <div className="mb-4"><Notice kind="error" title={ws.entryProblem.message} /></div>}
          {ws.deletions.failed.map(({ txn, message }) => (
            <div key={txn.id} className="mb-4">
              <Notice kind="error" role="alert" title={`Could not delete the ${typeName(txn.txn_type).toLowerCase()} of ${txn.txn_date}`}
                actions={<button type="button" className="lk" onClick={() => dismissFailure(txn.id)}>Dismiss</button>}>
                <p>{message} The row is back in the list.</p>
              </Notice>
            </div>
          ))}

          {/* A holding that did not load must not look empty: no step content, so no add, import, delete or Run. */}
          {loading && <p className="sub">Loading…</p>}
          {!loading && loadError && (
            <div className="empty">
              {loadError.gone ? (
                <>
                  <p>This holding no longer exists.</p>
                  <Link to="/" className="lk mt-4">← Back to clients</Link>
                </>
              ) : (
                <>
                  <p role="alert">Could not load this holding. {loadError.message}</p>
                  <Button variant="primary" className="mt-4" onClick={retry}>Retry</Button>
                </>
              )}
            </div>
          )}

          {ready && step === 1 && <InfoStep ws={ws} />}
          {ready && step === 2 && <TransactionsStep ws={ws} />}
          {ready && step === 3 && <ParametersStep ws={ws} />}
          {ready && step === 4 && <ResultsStep ws={ws} chosen={chosen} />}
          {ready && step === 5 && <ExportStep ws={ws} />}

          {!links && (
            <footer className="foot-links">
              <HeaderLinks onMethodology={() => setShowMethodology(true)} />
            </footer>
          )}
        </main>
      </div>

      <DeletionToasts ws={ws} />

      {!rail && ready && (
        <button type="button" className="mbar" aria-haspopup="dialog" onClick={() => setSheet(true)}>
          <span>Form lines</span>
          <span className="num">
            {!calcResult ? DASH : saved.outdated ? 'Out of date' : money(calcResult.grand_total)}
          </span>
        </button>
      )}
      {!rail && sheet && (
        <Dialog label="Form lines" light className="dlg sheet" onClose={() => setSheet(false)}>
          <div className="sheet-head">
            <span className="h2">Form lines</span>
            <IconButton icon="x" label="Close" data-autofocus onClick={() => setSheet(false)} />
          </div>
          {lines}
        </Dialog>
      )}
    </div>
  )
}
