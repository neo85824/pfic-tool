import { useState } from 'react'
import { parseDate } from '../../lib/dates'
import { pasteProblems, type CellName, type CellProblem, type DraftRow } from '../../lib/draftRows'
import { amount, plural, units } from '../../lib/format'
import { typeName } from '../../lib/txnTypes'
import Button from '../../ui/Button'
import Icon from '../../ui/Icon'
import Notice from '../../ui/Notice'
import Table from '../../ui/Table'
import type { CsvRow } from '../../api'
import { alreadyThere, type Review } from './useImport'
import type { Workspace } from './useWorkspace'

const SERVER_FIELDS: Record<string, CellName | 'row'> = {
  txn_date: 'date', txn_type: 'type', units: 'units', total_value_usd: 'amount', notes: 'notes', row: 'row',
}
/** How many good rows are drawn. Rows that need attention are always drawn. */
const SHOWN = 200

/** What stands in the way of a row: what the page refuses first, then what the server says. */
function problemsOf(row: DraftRow, read: CsvRow | undefined, refused: CellProblem[]): CellProblem[] {
  if (row.broken) return [{ field: 'row', message: row.broken }]
  const taken = new Set(refused.map((p) => p.field))
  const server = (read?.errors ?? [])
    .map((e) => ({ field: SERVER_FIELDS[e.field] ?? 'row', message: e.message }))
    .filter((e) => !taken.has(e.field))
  return [...refused, ...server]
}

function buttonLabel(review: Review, valid: number, adding: number): string {
  if (review.mode === 'append') return `Add ${plural(adding, 'row')}`
  return review.checked.existing_rows > 0 ? 'Replace all' : `Import ${plural(valid, 'row')}`
}

export default function ReviewRows({ ws }: { ws: Workspace }) {
  const { csv, exportTxnsCsv } = ws
  const review = csv.review!
  const { checked, rows, source, mode, duplicates } = review
  const [onlyBad, setOnlyBad] = useState(false)
  // Cells that were wrong stay boxes while their row is being put right.
  const [opened, setOpened] = useState<Set<string>>(new Set())

  const read = new Map((checked.rows ?? []).map((r) => [r.row, r]))
  const refused = source === 'paste' ? pasteProblems(rows) : new Map<number, CellProblem[]>()
  const problems = new Map(rows.map((r) => [r.line, r.skipped ? [] : problemsOf(r, read.get(r.line), refused.get(r.line) ?? [])]))
  const bad = rows.filter((r) => problems.get(r.line)!.length > 0).length
  const there = alreadyThere(checked)
  const valid = checked.valid_rows
  const adding = valid - (mode === 'append' && duplicates === 'skip' ? there : 0)
  const label = buttonLabel(review, valid, adding)
  const blocked = csv.importing || valid === 0 || (mode === 'append' && ((there > 0 && !duplicates) || adding === 0))
  const columns = source === 'file' ? Object.entries(checked.detected_columns ?? {}) : []

  const good = new Set(onlyBad ? [] : rows.filter((r) => !problems.get(r.line)!.length).slice(0, SHOWN))
  const drawn = rows.filter((r) => problems.get(r.line)!.length > 0 || good.has(r))
  const hidden = onlyBad ? 0 : rows.length - drawn.length

  const cell = (row: DraftRow, name: CellName, shown: string) => {
    const key = `${row.line}:${name}`
    const wrong = !row.skipped && problems.get(row.line)!.some((p) => p.field === name || (p.field === 'row' && name !== 'notes'))
    if (row.skipped || (!wrong && !opened.has(key))) return shown
    return (
      <input className="in" aria-label={`Row ${row.line}, ${name}`} aria-invalid={wrong || undefined}
        aria-describedby={wrong ? `row-${row.line}` : undefined} autoComplete="off" value={row.cells[name]}
        onChange={(e) => {
          setOpened((o) => new Set(o).add(key))
          csv.edit(row.line, name, e.target.value)
        }}
        onBlur={() => { if (opened.has(key)) csv.recheck() }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) csv.recheck()
        }} />
    )
  }

  return (
    <section className="review" aria-label={source === 'file' ? 'Review import' : 'Review pasted rows'}>
      <div className="tx-top">
        <div>
          <h3 className="h2">{source === 'file' ? 'Review import' : 'Review pasted rows'}</h3>
          <p className="sub">{review.name}, {plural(rows.length, 'row')}. Nothing is saved until you choose {label}.</p>
        </div>
        <div className="acts">
          <Button onClick={csv.cancel} disabled={csv.importing}>Cancel</Button>
          <Button variant="primary" onClick={csv.commit} disabled={blocked}>{label}</Button>
        </div>
      </div>

      <div className="review-notes">
        {bad > 0 && (
          <Notice kind="error" title={`${plural(bad, 'row')} cannot be read`}
            actions={(
              <button type="button" className="lk" onClick={() => setOnlyBad((v) => !v)}>
                {onlyBad ? 'Show all rows' : `Show only ${bad === 1 ? 'this row' : `these ${bad}`}`}
              </button>
            )}>
            <p>Put them right here or skip them. A row left as it is will not be saved.</p>
          </Notice>
        )}
        {mode === 'replace' && checked.existing_rows > 0 && (
          <Notice kind="warning" title={`This replaces the ${plural(checked.existing_rows, 'transaction')} now there`}
            actions={<button type="button" className="lk" onClick={exportTxnsCsv}>Export the current rows first</button>}>
            <p>The current rows are removed and these take their place.</p>
          </Notice>
        )}
        {csv.problem && <Notice kind="warning" title={csv.problem} role="alert" />}
      </div>

      {source === 'file' && checked.existing_rows > 0 && (
        <fieldset className="choice">
          <legend>How to import</legend>
          <label className="checkbox">
            <input type="radio" name="mode" checked={mode === 'replace'} onChange={() => csv.setMode('replace')} />
            Replace all ({checked.existing_rows} there now)
          </label>
          <label className="checkbox">
            <input type="radio" name="mode" checked={mode === 'append'} onChange={() => csv.setMode('append')} />
            Add to existing
          </label>
        </fieldset>
      )}
      {mode === 'append' && there > 0 && (
        <fieldset className="choice">
          <legend>{plural(there, 'row is', 'rows are')} already entered: same date, type, units and amount</legend>
          <label className="checkbox">
            <input type="radio" name="duplicates" checked={duplicates === 'skip'} onChange={() => csv.setDuplicates('skip')} />
            Leave {there === 1 ? 'it' : 'them'} out
          </label>
          <label className="checkbox">
            <input type="radio" name="duplicates" checked={duplicates === 'add'} onChange={() => csv.setDuplicates('add')} />
            Enter {there === 1 ? 'it' : 'them'} again
          </label>
        </fieldset>
      )}
      {columns.length > 0 && (
        <p className="sub">Columns matched: {columns.map(([from, to]) => `${from} to ${SERVER_FIELDS[to] ?? to}`).join(', ')}.</p>
      )}
      {review.fileNotes.map((n) => <p key={n} className="sub">{n}</p>)}

      <Table className="rvt" aria-label="Rows to import">
        <thead>
          <tr>
            <th className="g">Row</th>
            <th>Date</th>
            <th>Type</th>
            <th className="num">Units</th>
            <th className="num">Amount USD</th>
            <th>Notes</th>
            <th>Check</th>
          </tr>
        </thead>
        <tbody>
          {drawn.map((row) => {
            const r = read.get(row.line)
            const found = problems.get(row.line)!
            const fixed = found.some((p) => p.field === 'date') ? parseDate(row.cells.date) : null
            const fix = fixed && 'error' in fixed ? fixed.fix : undefined
            return (
              <tr key={row.line} className={row.skipped ? 'skipped' : found.length ? 'bad' : ''}>
                <td className="g num">{row.line}</td>
                <td className="c-date">{cell(row, 'date', r?.txn_date ?? row.cells.date)}</td>
                <td className="c-type">{cell(row, 'type', r?.txn_type ? typeName(r.txn_type) : row.cells.type)}</td>
                <td className="num c-units">{cell(row, 'units', r?.units != null ? units(r.units) : row.cells.units)}</td>
                <td className="num c-amt">{cell(row, 'amount', r?.total_value_usd != null ? amount(r.total_value_usd) : row.cells.amount)}</td>
                <td className="c-note">{cell(row, 'notes', row.cells.notes)}</td>
                <td className="c-check">
                  {row.skipped ? (
                    <span className="sub">
                      Skipped{' '}
                      <button type="button" className="lk" onClick={() => csv.skip(row.line, false)}>
                        Undo<span className="sr-only"> skipping row {row.line}</span>
                      </button>
                    </span>
                  ) : (
                    <>
                      <div id={`row-${row.line}`}>
                        {found.map((p) => (
                          <p key={p.field + p.message} className="msg e"><Icon name="err" /><span>{p.message}</span></p>
                        ))}
                        {found.length === 0 && mode === 'append' && r?.exists && (
                          <p className="msg w"><Icon name="warn" /><span>Already entered.</span></p>
                        )}
                        {found.length === 0 && r?.warnings.map((w) => (
                          <p key={w.message} className="msg w"><Icon name="warn" /><span>{w.message}</span></p>
                        ))}
                      </div>
                      {found.length > 0 && (
                        <div className="acts">
                          {fix && (
                            <Button small onClick={() => { csv.edit(row.line, 'date', fix); setOpened((o) => new Set(o).add(`${row.line}:date`)) }}>
                              Use {fix}
                            </Button>
                          )}
                          <Button small variant="quiet" onClick={() => csv.skip(row.line, true)}>
                            Skip row<span className="sr-only"> {row.line}</span>
                          </Button>
                        </div>
                      )}
                    </>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </Table>
      {hidden > 0 && <p className="sub">And {plural(hidden, 'more row')} without problems.</p>}
    </section>
  )
}
