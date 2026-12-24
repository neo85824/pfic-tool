import { LINE } from '../../lib/formLines'
import { dateTime, money } from '../../lib/format'
import Button from '../../ui/Button'
import Icon, { type IconName } from '../../ui/Icon'
import Notice from '../../ui/Notice'
import NoResult from './NoResult'
import Notices from './Notices'
import ResultNote from './ResultNote'
import type { Workspace } from './useWorkspace'

const FILES: { type: 'pdf' | 'line16a' | 'excel'; title: string; desc: string; icon: IconName; required?: boolean }[] = [
  {
    type: 'pdf',
    title: 'Form 8621 Workpaper',
    desc: 'Part V summary with computed values.',
    icon: 'doc',
  },
  {
    type: 'line16a',
    title: LINE.statement.label,
    desc: 'Required daily allocation statement (§6501(c)(8)).',
    icon: 'clip',
    required: true,
  },
  {
    type: 'excel',
    title: 'Excel Workpapers',
    desc: '5-sheet workbook: summary, lots, year allocation, interest, daily allocation.',
    icon: 'sheet',
  },
]

export default function ExportStep({ ws }: { ws: Workspace }) {
  const { calcResult, saved, exportError, hasResultNote, notices, downloadExport } = ws
  // Whether the transactions still are the ones calculated with. Old results cannot say.
  const standing = saved.outdated ? 'Out of date' : calcResult?.stale === false ? 'Up to date' : 'Cannot be told'
  return (
    <div className="step">
      <div className="step-head">
        <div>
          <h2 className="h1">Export</h2>
          <p className="sub">Download all documents needed for filing and audit.</p>
        </div>
      </div>

      {!calcResult && (
        <NoResult ws={ws}>
          <Notice kind="warning" title="No calculation results yet. Complete Step 3 first." />
        </NoResult>
      )}
      {exportError && <Notice kind="error" role="alert" title={exportError} />}
      {hasResultNote && <ResultNote ws={ws} />}
      <Notices notices={notices} />

      {calcResult && (
        <dl className="facts" aria-label="What will be downloaded">
          <div><dt>Tax year</dt><dd>{calcResult.tax_year}</dd></div>
          {calcResult.calculated_at && <div><dt>Calculated</dt><dd>{dateTime(calcResult.calculated_at)}</dd></div>}
          <div><dt>Grand total</dt><dd>{money(calcResult.grand_total)}</dd></div>
          <div><dt>Against the transactions</dt><dd className={saved.outdated ? 'out' : undefined}>{standing}</dd></div>
        </dl>
      )}

      <div className="files">
        {FILES.map((file) => (
          <div key={file.type} className="file" data-line={file.type === 'line16a' ? 'statement' : undefined}>
            <span className="kind"><Icon name={file.icon} size={22} /></span>
            <h3>{file.title}{file.required && <span className="req">Required</span>}</h3>
            <p className="sub">{file.desc}</p>
            <Button variant={file.required ? 'primary' : 'default'} disabled={!calcResult}
              onClick={() => downloadExport(file.type)}>
              Download<span className="sr-only"> {file.title}</span>
            </Button>
          </div>
        ))}
      </div>
    </div>
  )
}
