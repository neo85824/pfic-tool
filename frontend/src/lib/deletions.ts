/**
 * Transactions that the user has deleted and the server may not know about yet.
 *
 * A row disappears at once and the request goes out ten seconds later, so that it can be undone.
 * It goes out at once when the page is left or closed, or before anything that reads the list.
 * Kept outside React: a deletion outlives the page it was made on.
 */
import { useMemo, useSyncExternalStore } from 'react'
import api, { type Transaction } from '../api'
import { errorMessage, isNotFound, noAnswer } from './errors'

export const UNDO_MS = 10_000

export interface PendingDelete {
  holdingId: string
  txn: Transaction
  /** Too late to undo. */
  sent: boolean
}

export interface FailedDelete {
  holdingId: string
  txn: Transaction
  message: string
}

/** 'unknown': no answer came, it may have been carried out. */
export type DeleteOutcome = 'deleted' | 'refused' | 'unknown'

interface State {
  pending: PendingDelete[]
  deleted: ReadonlySet<string> // never shown again, even if an older list still has them
  failed: FailedDelete[]
}

let state: State = { pending: [], deleted: new Set(), failed: [] }
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const requests = new Map<string, Promise<boolean>>()
const listeners = new Set<() => void>()
const outcomes = new Set<(holdingId: string, outcome: DeleteOutcome, date: string) => void>()

function change(next: Partial<State>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

const without = (id: string) => state.pending.filter((p) => p.txn.id !== id)

export function deleteSoon(holdingId: string, txn: Transaction) {
  change({
    pending: [...without(txn.id), { holdingId, txn, sent: false }],
    failed: state.failed.filter((f) => f.txn.id !== txn.id),
  })
  timers.set(txn.id, setTimeout(() => send(txn.id), UNDO_MS))
}

export function undoDelete(id: string) {
  if (requests.has(id)) return
  clearTimeout(timers.get(id))
  timers.delete(id)
  change({ pending: without(id) })
}

export function dismissFailure(id: string) {
  change({ failed: state.failed.filter((f) => f.txn.id !== id) })
}

/** Resolves to false when the row is still there. */
function send(id: string): Promise<boolean> {
  const already = requests.get(id)
  if (already) return already
  const entry = state.pending.find((p) => p.txn.id === id)
  if (!entry) return Promise.resolve(true)
  clearTimeout(timers.get(id))
  timers.delete(id)
  const { holdingId, txn } = entry
  const request = api
    // keepalive: the request is completed even when the tab is closed under it.
    .delete(`/holdings/${holdingId}/transactions/${id}`, { adapter: 'fetch', fetchOptions: { keepalive: true } })
    .then(() => null, (err: unknown) => (isNotFound(err) ? null : err)) // already gone is gone
    .then((err) => {
      requests.delete(id)
      const pending = without(id)
      if (err === null) change({ pending, deleted: new Set(state.deleted).add(id) })
      else {
        const message = errorMessage(err, 'Failed to delete transaction')
        change({ pending, failed: [...state.failed, { holdingId, txn, message }] })
      }
      outcomes.forEach((l) => l(holdingId, err === null ? 'deleted' : noAnswer(err) ? 'unknown' : 'refused', txn.txn_date))
      return err === null
    })
  requests.set(id, request)
  change({ pending: state.pending.map((p) => (p.txn.id === id ? { ...p, sent: true } : p)) })
  return request
}

/** Sends what is waiting for this holding and waits for it. False when a row is still there. */
export async function flushDeletes(holdingId: string): Promise<boolean> {
  const done = await Promise.all(state.pending.filter((p) => p.holdingId === holdingId).map((p) => send(p.txn.id)))
  return done.every(Boolean)
}

window.addEventListener('pagehide', () => state.pending.forEach((p) => send(p.txn.id)))

export function onDeleteOutcome(listener: (holdingId: string, outcome: DeleteOutcome, date: string) => void) {
  outcomes.add(listener)
  return () => { outcomes.delete(listener) }
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useDeletions(holdingId: string | undefined) {
  const now = useSyncExternalStore(subscribe, () => state)
  return useMemo(() => {
    const pending = now.pending.filter((p) => p.holdingId === holdingId)
    return {
      pending,
      failed: now.failed.filter((f) => f.holdingId === holdingId),
      hidden: new Set([...now.deleted, ...pending.map((p) => p.txn.id)]),
    }
  }, [now, holdingId])
}
