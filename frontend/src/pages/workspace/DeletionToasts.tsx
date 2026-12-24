import { undoDelete } from '../../lib/deletions'
import { amount } from '../../lib/format'
import { typeName } from '../../lib/txnTypes'
import type { Workspace } from './useWorkspace'

/** The rows just deleted, each with ten seconds to take it back. Shown on every step. */
export default function DeletionToasts({ ws }: { ws: Workspace }) {
  const waiting = ws.deletions.pending.filter((p) => !p.sent)
  return (
    <div className="toasts" role="status" aria-label="Deleted rows">
      {waiting.map(({ txn }) => (
        <div key={txn.id} className="toast">
          <span>Deleted {typeName(txn.txn_type).toLowerCase()} of {txn.txn_date}, {amount(txn.total_value_usd)}</span>
          <button type="button" data-undo={txn.id}
            onClick={() => {
              undoDelete(txn.id)
              requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-delete="${txn.id}"]`)?.focus())
            }}>
            Undo
          </button>
        </div>
      ))}
    </div>
  )
}
