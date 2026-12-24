import { useRef, useState } from 'react'
import Button from '../../ui/Button'
import EntryRow from './EntryRow'
import ReviewRows from './ReviewRows'
import Timeline from './Timeline'
import TransactionList from './TransactionList'
import type { Workspace } from './useWorkspace'

export default function TransactionsStep({ ws }: { ws: Workspace }) {
  const { txns, csv, downloadTemplate, exportTxnsCsv, setStep } = ws
  const file = useRef<HTMLInputElement>(null)
  const [year, setYear] = useState('') // shown in the list; '' for every year
  return (
    <div className="tx">
      <div className="tx-top">
        <div>
          <h2 className="h1">Transactions ({txns.length})</h2>
          <p className="sub">Every purchase, sale and distribution of this fund belongs here, not only those of the tax year.</p>
        </div>
        <div className="acts">
          <Button onClick={() => file.current?.click()} disabled={csv.importing}>Upload CSV</Button>
          {txns.length > 0 && <Button onClick={exportTxnsCsv}>Export CSV</Button>}
          <Button variant="quiet" onClick={downloadTemplate}>Download Template</Button>
          <input ref={file} type="file" accept=".csv" className="hidden"
            onChange={(e) => {
              const chosen = e.target.files?.[0]
              e.target.value = '' // the same file can be chosen again
              if (chosen) csv.openFile(chosen)
            }} />
        </div>
      </div>
      {!csv.review && (
        <p className="sub tx-help">
          CSV columns: <code>date, type, units, amount_usd, notes</code>. Types: purchase, sale, distribution,
          reinvestment, return_of_capital. An import can replace these transactions or add to them.
        </p>
      )}
      {csv.csvStatus && <p role="status" className="tx-status">{csv.csvStatus}</p>}
      {csv.csvNotes.map((n) => <p key={n} className="sub">{n}</p>)}

      {csv.review ? <ReviewRows key={csv.review.name} ws={ws} /> : (
        <>
          <Timeline ws={ws} />
          <EntryRow ws={ws} onAdded={(date) => { if (year && !date.startsWith(year)) setYear('') }} />
          <TransactionList ws={ws} year={year} onYear={setYear} />
          <div className="tx-next">
            <Button variant="primary" onClick={() => setStep(3)}>Next: Parameters →</Button>
          </div>
        </>
      )}
    </div>
  )
}
