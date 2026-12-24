import { useId } from 'react'
import type { Transaction } from '../../api'
import { LINE } from '../../lib/formLines'
import { DASH, integer, longDate, money } from '../../lib/format'
import { readResult, type YearRow } from '../../lib/result'
import { useMediaQuery } from '../../lib/useMediaQuery'
import type { Workspace } from './useWorkspace'

const kindOf = (type: string) =>
  type === 'purchase' || type === 'sale' || type === 'distribution' ? type : 'other'

const nameOf = (type: string) => {
  const words = type.replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Where in its year a date falls, from 0 to 1. */
function place(iso: string): number {
  const year = Number(iso.slice(0, 4))
  const from = Date.UTC(year, 0, 1)
  return (Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) - from) / (Date.UTC(year + 1, 0, 1) - from)
}

function Marks({ txns }: { txns: Transaction[] }) {
  return txns.map((t) => {
    const label = `${nameOf(t.txn_type)} ${longDate(t.txn_date)}, ${money(t.total_value_usd)}`
    return (
      <i key={t.id} className={`mk ${kindOf(t.txn_type)}`} role="img" aria-label={label} title={label}
        style={{ left: `calc(${(place(t.txn_date) * 100).toFixed(2)}% - ${(place(t.txn_date) * 4).toFixed(2)}px)` }} />
    )
  })
}

/** What the engine put on one year, one entry per column. */
function figuresOf(y: YearRow | undefined): [string, string, string] {
  if (!y) return [DASH, DASH, DASH]
  const ownIncome = y.classification !== 'prior_pfic'
  return [money(y.allocated), ownIncome ? 'ordinary income' : money(y.tax), ownIncome ? DASH : money(y.interest)]
}

/**
 * The holding over the years: when each transaction happened and, with `figures`, what the shown
 * result puts on each year. Years run across; on a phone they run down.
 */
export default function Timeline({ ws, figures }: { ws: Workspace; figures?: boolean }) {
  const { txns, calcResult, saved, taxYear, validYear } = ws
  const titleId = useId()
  const phone = useMediaQuery('(max-width: 760px)')
  const view = figures && calcResult ? readResult(calcResult) : null

  if (txns.length === 0) return null
  const dated = [...txns.map((t) => Number(t.txn_date.slice(0, 4))), ...(view?.years.map((y) => y.year) ?? [])]
  const first = Math.min(...dated)
  // With a result, the years after its tax year have no part in it.
  const last = view ? view.taxYear : Math.max(...dated)
  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i)
  const current = view ? view.taxYear : validYear ? taxYear : null

  const inYear = (year: number) => txns.filter((t) => Number(t.txn_date.slice(0, 4)) === year)
  const resultOf = (year: number) => view?.years.find((y) => y.year === year)
  const columns = [
    { key: 'allocated', no: LINE.statement.no, label: 'Allocated' },
    { key: 'tax', ...LINE.tax },
    { key: 'interest', ...LINE.interest },
  ]
  const fullName = (c: (typeof columns)[number]) => [c.no, c.label].filter(Boolean).join(' ')
  const totals = view && [money(view.excess), money(calcResult?.additional_tax), money(calcResult?.total_interest)]
  const stale = view && saved.outdated ? 'stale' : ''

  const across = (
    <div className={`tl ${stale}`} role="table" aria-labelledby={titleId}
      // The least width: below it the years scroll sideways inside their own box.
      style={{
        gridTemplateColumns: `148px repeat(${years.length}, minmax(0, 1fr))${view ? ' 96px' : ''}`,
        minWidth: 148 + years.length * 68 + (view ? 96 : 0),
      }}>
      <div className="tr1" role="row">
        <span className="th ty" role="columnheader">Year</span>
        {years.map((y) => <span key={y} className={`tc ty ${y === current ? 'cur' : ''}`} role="columnheader">{y}</span>)}
        {view && <span className="tc t ty" role="columnheader">Total</span>}
      </div>
      {[
        { key: 'held', label: 'Bought and sold', of: (t: Transaction) => t.txn_type !== 'distribution' },
        { key: 'paid', label: 'Distributions', of: (t: Transaction) => t.txn_type === 'distribution' },
      ].map((line) => (
        <div key={line.key} className="tr1" role="row">
          <span className="th" role="rowheader">{line.label}</span>
          {years.map((y) => (
            <span key={y} className="tc marks" role="cell"><Marks txns={inYear(y).filter(line.of)} /></span>
          ))}
          {view && <span className="tc t" role="cell" />}
        </div>
      ))}
      {view && columns.map((column, i) => (
        <div key={column.key} className="tr1" role="row">
          <span className="th" role="rowheader"><span className="no">{column.no}</span> {column.label}</span>
          {years.map((y) => {
            const result = resultOf(y)
            return (
              <span key={y} className="tc num" role="cell">
                {figuresOf(result)[i] === 'ordinary income' ? <small>ordinary income</small> : figuresOf(result)[i]}
                {i === 0 && result && <small>{integer(result.days)} days</small>}
              </span>
            )
          })}
          <span className="tc t num" role="cell">
            {totals?.[i]}
            {i === 0 && <small>{integer(view.totalDays)} days</small>}
          </span>
        </div>
      ))}
    </div>
  )

  const down = (
    <div className={`tl down ${stale}`} role="table" aria-labelledby={titleId}
      style={{ gridTemplateColumns: view ? '48px minmax(40px, 1fr) repeat(3, auto)' : '52px minmax(0, 1fr)' }}>
      <div className="tr1" role="row">
        <span className="th ty" role="columnheader">Year</span>
        <span className="th ty" role="columnheader">Transactions</span>
        {view && columns.map((c) => (
          <span key={c.key} className="tc ty" role="columnheader" aria-label={fullName(c)}>
            {c.no ?? c.label}
          </span>
        ))}
      </div>
      {years.map((y) => (
        <div key={y} className="tr1" role="row">
          <span className={`th ty ${y === current ? 'cur' : ''}`} role="rowheader">{y}</span>
          <span className="tc marks" role="cell"><Marks txns={inYear(y)} /></span>
          {view && figuresOf(resultOf(y)).map((value, i) => (
            <span key={columns[i].key} className="tc num" role="cell">
              {value === 'ordinary income' ? <small>ordinary</small> : value}
            </span>
          ))}
        </div>
      ))}
      {totals && (
        <div className="tr1" role="row">
          <span className="th t" role="rowheader">Total</span>
          <span className="tc t" role="cell" />
          {totals.map((value, i) => <span key={columns[i].key} className="tc t num" role="cell">{value}</span>)}
        </div>
      )}
    </div>
  )

  return (
    <section className="tl-block" aria-labelledby={titleId}>
      <div className="tl-head">
        <h2 id={titleId} className="h2">Holding period</h2>
        <ul className="tl-legend lab" aria-label="Marks">
          <li><i className="mk purchase" aria-hidden="true" />Purchase</li>
          <li><i className="mk sale" aria-hidden="true" />Sale</li>
          <li><i className="mk distribution" aria-hidden="true" />Distribution</li>
          {txns.some((t) => kindOf(t.txn_type) === 'other') && <li><i className="mk other" aria-hidden="true" />Other</li>}
        </ul>
      </div>
      {stale && <p className="msg w">These figures are out of date.</p>}
      {/* Focusable, so that the keyboard can scroll it. */}
      <div className="tl-scroll" tabIndex={phone ? undefined : 0}>{phone ? down : across}</div>
    </section>
  )
}
