import { useRef, useState } from 'react'
import { txnsApi, type Transaction, type TransactionChange } from '../../api'
import { earliestDate } from '../../lib/changeDates'
import { parseDate } from '../../lib/dates'
import { errorMessage, expectData, isNotFound, noAnswer, NO_ANSWER_SAVE } from '../../lib/errors'
import { parseNumber } from '../../lib/numbers'
import { TXN_TYPES, typeName } from '../../lib/txnTypes'
import Button from '../../ui/Button'

interface Props {
  holdingId: string
  txn: Transaction
  /**
   * `inputsChanged`: something a calculation reads was changed, not only the note.
   * `from`: the earlier of the row's old and new date.
   */
  onSaved: (inputsChanged: boolean, from: string) => Promise<void>
  onCancel: () => void
  /** The transaction is not there any more. */
  onGone: () => void
  /** No answer came back: it may or may not have been saved. */
  onUncertain: (from: string) => void
}

const number = (text: string) => {
  const parsed = parseNumber(text)
  return 'value' in parsed ? Number(parsed.value) : null
}

/** A table row as a form. Enter saves, Escape cancels. */
export default function EditTransactionRow({ holdingId, txn, onSaved, onCancel, onGone, onUncertain }: Props) {
  const [initial] = useState(() => ({
    txn_date: txn.txn_date,
    txn_type: txn.txn_type,
    units: txn.units == null ? '' : String(txn.units),
    total_value_usd: String(txn.total_value_usd),
    notes: txn.notes ?? '',
  }))
  const [form, setForm] = useState(initial)
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setForm({ ...form, [field]: e.target.value })

  /** Only what was changed: the rest keeps the value it has on the server. Or why it cannot be saved. */
  const changes = (): TransactionChange | string => {
    const date = parseDate(form.txn_date)
    if ('error' in date) return date.error
    const units = form.units.trim()
    if (units && number(units) === null) return 'Units must be a number.'
    if (!form.total_value_usd.trim()) return 'Enter an amount.'
    const amount = number(form.total_value_usd)
    if (amount === null) return 'The amount must be a number.'
    const change: TransactionChange = {}
    if (date.iso !== initial.txn_date) change.txn_date = date.iso
    if (form.txn_type !== initial.txn_type) change.txn_type = form.txn_type
    if (form.units !== initial.units) change.units = units ? number(units) : null
    if (form.total_value_usd !== initial.total_value_usd) change.total_value_usd = amount
    if (form.notes !== initial.notes) change.notes = form.notes || null
    return change
  }

  const save = async () => {
    if (busy.current) return
    const change = changes()
    setMessage(typeof change === 'string' ? change : '')
    if (typeof change === 'string') return
    if (Object.keys(change).length === 0) return onCancel()

    busy.current = true
    setSaving(true)
    const from = earliestDate([initial.txn_date, change.txn_date ?? initial.txn_date])
    try {
      const res = await txnsApi.update(holdingId, txn.id, change)
      expectData(typeof res.data?.id === 'string')
      await onSaved(Object.keys(change).some((field) => field !== 'notes'), from)
    } catch (err) {
      if (isNotFound(err)) return onGone()
      setMessage(noAnswer(err) ? NO_ANSWER_SAVE : errorMessage(err, 'Failed to save the change'))
      if (noAnswer(err)) onUncertain(from)
    } finally {
      busy.current = false
      setSaving(false)
    }
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    // While Chinese or Japanese text is being composed, these keys belong to the input method.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Escape') {
      e.preventDefault()
      if (!busy.current) onCancel()
    } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault()
      save()
    }
  }

  return (
    <tr className="editing" onKeyDown={onKeyDown}>
      <td className="c-date">
        <input className="in" aria-label="Edit date" placeholder="Date" autoFocus autoComplete="off" value={form.txn_date} onChange={set('txn_date')} />
      </td>
      <td className="c-type">
        <select className="in" aria-label="Edit type" value={form.txn_type} onChange={set('txn_type')}>
          {TXN_TYPES.map((t) => <option key={t} value={t}>{typeName(t)}</option>)}
        </select>
      </td>
      <td className="num c-units">
        <input className="in num" inputMode="decimal" aria-label="Edit units" placeholder="Units" autoComplete="off" value={form.units} onChange={set('units')} />
      </td>
      <td className="num c-amt">
        <input className="in num" inputMode="decimal" aria-label="Edit amount" placeholder="Amount USD" autoComplete="off" value={form.total_value_usd}
          onChange={set('total_value_usd')} />
      </td>
      <td className="c-note">
        <input className="in" aria-label="Edit notes" placeholder="Notes" autoComplete="off" value={form.notes} onChange={set('notes')} />
      </td>
      <td className="act">
        <div className="acts">
          <Button small variant="primary" onClick={save} disabled={saving}>Save</Button>
          <Button small onClick={onCancel} disabled={saving}>Cancel</Button>
        </div>
        {message && <p role="alert" className="msg e">{message}</p>}
      </td>
    </tr>
  )
}
