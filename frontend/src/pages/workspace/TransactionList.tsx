import { useEffect, useState } from 'react'
import { amount, units } from '../../lib/format'
import { sumDecimals } from '../../lib/numbers'
import { TXN_TYPES, typeName } from '../../lib/txnTypes'
import { IconButton } from '../../ui/Button'
import Select from '../../ui/Select'
import Table from '../../ui/Table'
import EditTransactionRow from './EditTransactionRow'
import type { Workspace } from './useWorkspace'

/** The transactions by date, for every year or one, with a total for each type. */
export default function TransactionList({ ws, year, onYear }: {
  ws: Workspace
  year: string
  onYear: (year: string) => void
}) {
  const { holdingId, txns, editingId, edit, stopEditing, afterEdit, editedElsewhere, deleteTxn, saved, load, calculating, csv } = ws
  const [announced, setAnnounced] = useState('')
  // Followed from a result: the row is marked and takes the focus.
  const { shownTxn, forgetShownTxn } = ws
  const [marked] = useState(shownTxn)
  useEffect(() => {
    const row = marked && document.querySelector<HTMLElement>(`[data-txn="${marked}"]`)
    if (!row) return
    row.scrollIntoView({ block: 'center' })
    row.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    forgetShownTxn()
  }, [marked, forgetShownTxn])
  const years = [...new Set(txns.map((t) => t.txn_date.slice(0, 4)))].sort().reverse()
  const filter = years.includes(year) ? year : ''
  const shown = filter ? txns.filter((t) => t.txn_date.startsWith(filter)) : txns
  const totals = TXN_TYPES.map((type) => ({ type, rows: shown.filter((t) => t.txn_type === type) })).filter((t) => t.rows.length)
  const held = calculating || csv.importing // the list is being read elsewhere

  if (txns.length === 0) return <p className="sub tx-none">No transactions yet.</p>

  return (
    <section className="tx-list">
      <div className="tx-filter">
        <Select label="Year" value={filter} onChange={(e) => onYear(e.target.value)}>
          <option value="">All years</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </Select>
        {filter && <p className="sub">{shown.length} of {txns.length} rows.</p>}
      </div>
      <Table className="txt" aria-label="Transactions">
        <thead>
          <tr>
            <th>Date</th>
            <th>Type</th>
            <th className="num">Units</th>
            <th className="num">Amount USD</th>
            <th>Notes</th>
            <th><span className="sr-only">Change</span></th>
          </tr>
        </thead>
        <tbody>
          {shown.map((t) => t.id === editingId ? (
            <EditTransactionRow
              key={t.id}
              holdingId={holdingId!}
              txn={t}
              onSaved={(inputsChanged, from) => afterEdit(t.id, inputsChanged, from)}
              onCancel={() => stopEditing(t.id)}
              onGone={() => editedElsewhere(t.id)}
              onUncertain={(from) => { saved.transactionsChanged(from); load() }}
            />
          ) : (
            <tr key={t.id} data-txn={t.id} className={t.id === marked ? 'marked' : undefined}>
              <td className="c-date">{t.txn_date}</td>
              <td className="c-type">{typeName(t.txn_type)}</td>
              <td className="num c-units">{t.units == null ? '' : units(t.units)}</td>
              <td className="num c-amt">{amount(t.total_value_usd)}</td>
              <td className="c-note">{t.notes}</td>
              <td className="act">
                <button type="button" className="lk" disabled={held} onClick={() => edit(t.id)}>
                  Edit<span className="sr-only"> {typeName(t.txn_type)} of {t.txn_date}</span>
                </button>
                <IconButton icon="x" danger disabled={held} data-delete={t.id}
                  label={`Delete ${typeName(t.txn_type)} of ${t.txn_date}, ${amount(t.total_value_usd)}`}
                  onClick={(e) => {
                    deleteTxn(t)
                    setAnnounced(`Deleted ${typeName(t.txn_type)} of ${t.txn_date}.`)
                    // From the keyboard the next thing wanted may be to take it back.
                    if (e.detail === 0) requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-undo="${t.id}"]`)?.focus())
                  }} />
              </td>
            </tr>
          ))}
        </tbody>
      </Table>
      <dl className="tx-totals" aria-label={filter ? `Totals for ${filter}` : 'Totals for all years'}>
        {totals.map(({ type, rows }) => (
          <div key={type}>
            <dt>{typeName(type)}<span className="sub"> ({rows.length})</span></dt>
            <dd className="num">{amount(sumDecimals(rows.map((r) => r.total_value_usd)))}</dd>
          </div>
        ))}
      </dl>
      <p className="sr-only" aria-live="polite">{announced}</p>
    </section>
  )
}
