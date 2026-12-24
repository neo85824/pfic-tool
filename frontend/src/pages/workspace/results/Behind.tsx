import type { Transaction } from '../../../api'
import { amount, units } from '../../../lib/format'
import { typeName } from '../../../lib/txnTypes'
import Table from '../../../ui/Table'
import type { Workspace } from '../useWorkspace'

/** The transactions a figure comes from, each a way to it in the list. */
export default function Behind({ ws, rows, name }: { ws: Workspace; rows: Transaction[]; name: string }) {
  return (
    <div className="behind">
      <h4>{ws.saved.outdated ? `${name} entered now. They have changed since this calculation.` : `${name} behind this figure`}</h4>
      {rows.length === 0 ? <p className="sub">None entered.</p> : (
        <Table className="compact" aria-label={name}>
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th className="num">Units</th>
              <th className="num">Amount USD</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td>
                  <button type="button" className="lk" aria-label={`${t.txn_date}, show in Transactions`}
                    onClick={() => ws.showTxn(t.id)}>
                    {t.txn_date}
                  </button>
                </td>
                <td>{typeName(t.txn_type)}</td>
                <td className="num">{t.units == null ? '' : units(t.units)}</td>
                <td className="num">{amount(t.total_value_usd)}</td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  )
}
