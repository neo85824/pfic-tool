import { useRef } from 'react'
import { parseDate } from '../../lib/dates'
import { amount, roundDecimal } from '../../lib/format'
import { parseNumber } from '../../lib/numbers'
import { TXN_TYPES, typeName } from '../../lib/txnTypes'
import Button from '../../ui/Button'
import { TextField } from '../../ui/Field'
import Icon from '../../ui/Icon'
import MoneyInput from '../../ui/MoneyInput'
import Select from '../../ui/Select'
import type { EntryForm, Workspace } from './useWorkspace'

/**
 * One transaction typed across a line: Tab moves on, Enter adds it and returns to the date.
 * A block copied from a spreadsheet and pasted into any box is looked over as rows of its own.
 */
export default function EntryRow({ ws, onAdded }: { ws: Workspace; onAdded: (date: string) => void }) {
  const { txns, txnForm, typeEntry, entryProblem, adding, addTxn, csv } = ws
  const date = useRef<HTMLInputElement>(null)

  const invalid = (field: keyof EntryForm) =>
    entryProblem?.field === field ? { 'aria-invalid': true, 'aria-describedby': 'entry-problem' } as const : {}
  const read = parseDate(txnForm.txn_date)
  const fix = entryProblem?.field === 'txn_date' && 'error' in read ? read.fix : undefined
  const sum = parseNumber(txnForm.total_value_usd)
  const twin = 'iso' in read && 'value' in sum && txns.find((t) => t.txn_date === read.iso
    && t.txn_type === txnForm.txn_type && roundDecimal(t.total_value_usd, 2) === roundDecimal(sum.value, 2))
  const counted = txnForm.txn_type === 'purchase' || txnForm.txn_type === 'sale'

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const typed = 'iso' in read ? read.iso : ''
    if (await addTxn()) {
      onAdded(typed)
      date.current?.focus()
    } else {
      // To the box that needs attention, if the reason has one.
      requestAnimationFrame(() => {
        const at = date.current?.form?.querySelector<HTMLElement>('[aria-invalid="true"]')
        at?.focus()
      })
    }
  }

  return (
    <form
      className="entry" aria-label="Add a transaction" noValidate onSubmit={submit}
      onPaste={(e) => {
        const text = e.clipboardData.getData('text/plain')
        if (!text.trim().includes('\t')) return // one column: an ordinary paste
        e.preventDefault()
        csv.openPaste(text)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return
        if (e.nativeEvent.isComposing) e.preventDefault() // Enter that only picks a character
        else if (e.target instanceof HTMLSelectElement) {
          e.preventDefault()
          e.currentTarget.requestSubmit()
        }
      }}
    >
      <TextField ref={date} label="Date" value={txnForm.txn_date} placeholder="06/30/2023" autoComplete="off"
        {...invalid('txn_date')}
        onChange={(e) => typeEntry('txn_date', e.target.value)}
        onBlur={() => {
          const parsed = parseDate(txnForm.txn_date)
          if (txnForm.txn_date.trim() && 'error' in parsed && !entryProblem) ws.showEntryProblem({ field: 'txn_date', message: parsed.error })
        }} />
      <Select label="Type" value={txnForm.txn_type} onChange={(e) => typeEntry('txn_type', e.target.value)}>
        {TXN_TYPES.map((t) => <option key={t} value={t}>{typeName(t)}</option>)}
      </Select>
      <TextField label={counted ? 'Units' : 'Units, optional'} value={txnForm.units} inputMode="decimal"
        autoComplete="off" className="num" placeholder="e.g. 100" {...invalid('units')}
        onChange={(e) => typeEntry('units', e.target.value)} />
      <MoneyInput label="Amount USD" value={txnForm.total_value_usd} placeholder="5000.00" {...invalid('total_value_usd')}
        onChange={(e) => typeEntry('total_value_usd', e.target.value)} />
      <TextField label="Notes" value={txnForm.notes} fieldClass="wide" autoComplete="off" {...invalid('notes')}
        onChange={(e) => typeEntry('notes', e.target.value)} />
      <Button type="submit" variant="primary" disabled={adding}>Add</Button>
      <div className="under" aria-live="polite">
        {entryProblem ? (
          <>
            <p className="msg e" id="entry-problem"><Icon name="err" /><span>{entryProblem.message}</span></p>
            {fix && <Button small onClick={() => typeEntry('txn_date', fix)}>Use {fix}</Button>}
          </>
        ) : twin ? (
          <p className="msg w">
            <Icon name="warn" />
            <span>Already entered: {twin.txn_date}, {amount(twin.total_value_usd)}. Adding it again counts it twice.</span>
          </p>
        ) : (
          <p className="sub">Enter adds the row. Rows copied from Excel can be pasted into any of these boxes.</p>
        )}
      </div>
    </form>
  )
}
