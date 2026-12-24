/**
 * The lines of the form, each opening to where its figure comes from. Every figure is one the
 * API sent; a sum or difference is laid out only where the result holds all of its parts.
 */
import { useState } from 'react'
import type { CalculationDetail, Transaction } from '../../../api'
import { LINE, LINE_KEYS, type LineKey } from '../../../lib/formLines'
import { integer, longDate, money, plural } from '../../../lib/format'
import type { ResultView } from '../../../lib/result'
import Button from '../../../ui/Button'
import Icon from '../../../ui/Icon'
import { lineFigures } from '../lineFigures'
import type { Workspace } from '../useWorkspace'
import Behind from './Behind'
import { InterestTables, YearTable } from './Tables'

const CITE: Partial<Record<LineKey, string>> = {
  current: 'IRC §1291(b)(2)(A)',
  average: 'IRC §1291(b)(2)(A)',
  benchmark: 'IRC §1291(b)(2)(A)',
  excess: '§1291(b)(2)(A)',
  statement: '§1291(a)(1)(A)',
  tax: '§1291(c)(2)',
  interest: '§6621 rates, §6622 daily compounding',
}

/** Sum or difference, set out as on an adding machine; the last row is the result. */
function Tape({ rows }: { rows: [op: string, label: string, value: string][] }) {
  return (
    <dl className="tape">
      {rows.map(([op, label, value], i) => (
        <div key={i}>
          <dt><span className="op">{op}</span>{label}</dt>
          <dd className="num">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

const GROUPS: [name: string, keys: LineKey[]][] = [
  ['125% Test', LINE_KEYS.slice(0, 3)],
  ['Form 8621 lines', LINE_KEYS.slice(3)],
]

const PAYS = ['distribution', 'reinvestment']
const yearOf = (t: Transaction) => Number(t.txn_date.slice(0, 4))

export default function FormLines({ ws, view, calc, chosen }: {
  ws: Workspace
  view: ResultView
  calc: CalculationDetail
  /** The line picked beside the page: it opens. A new object each time it is picked. */
  chosen: { key: LineKey } | null
}) {
  const [open, setOpen] = useState<ReadonlySet<LineKey>>(() => new Set(chosen ? [chosen.key] : []))
  const [seen, setSeen] = useState(chosen)
  if (chosen !== seen) {
    setSeen(chosen)
    if (chosen) setOpen(new Set(open).add(chosen.key))
  }

  const figures = lineFigures(calc, view)
  const { distribution, priorAverage, benchmark, nonExcess, hasExcess } = view
  const paidNow = ws.txns.filter((t) => PAYS.includes(t.txn_type) && yearOf(t) === view.taxYear)
  const paidBefore = ws.txns.filter((t) => PAYS.includes(t.txn_type) && yearOf(t) < view.taxYear)
  const held = ws.txns.filter((t) => (t.txn_type === 'purchase' || t.txn_type === 'sale') && yearOf(t) <= view.taxYear)
  const parts = nonExcess !== null && view.lots.every((l) => l.ordinaryIncome !== null)
  const difference = hasExcess && distribution !== null && benchmark !== null

  const how: Record<LineKey, string> = {
    current: ws.saved.outdated ? `Distributions dated in ${view.taxYear}`
      : `${plural(paidNow.length, 'distribution')} dated in ${view.taxYear}`,
    average: 'Distributions of earlier years',
    benchmark: priorAverage !== null ? `${money(priorAverage)} × 125%` : '',
    ordinary: 'Not excess, plus the excess that is ordinary income',
    excess: difference && priorAverage !== null ? `${money(distribution)} − 125% of ${money(priorAverage)}`
      : view.excess !== null && !hasExcess ? 'No excess distribution' : '',
    statement: hasExcess && view.totalDays ? `${money(view.excess)} over ${integer(view.totalDays)} lot-days` : '',
    tax: 'Each earlier year’s share at that year’s top rate',
    interest: view.interestEnd ? `Compounded daily to ${longDate(view.interestEnd)}` : 'Compounded daily',
    total: 'Additional tax plus interest',
  }

  const goTo = (key: LineKey) => {
    setOpen((o) => new Set(o).add(key))
    requestAnimationFrame(() => document.getElementById(`line-${key}`)?.focus())
  }
  const go = (key: LineKey) => (
    <button type="button" className="lk" onClick={() => goTo(key)}>
      Go to {[LINE[key].no && `line ${LINE[key].no},`, LINE[key].label].filter(Boolean).join(' ')}
    </button>
  )

  const panel = (key: LineKey) => {
    switch (key) {
      case 'current':
        return <Behind ws={ws} rows={paidNow} name="Distributions of the year" />
      case 'average':
        return (
          <>
            <p className="sub">The average of what was distributed in earlier years, over no more than three years.</p>
            <Behind ws={ws} rows={paidBefore} name="Earlier distributions" />
          </>
        )
      case 'benchmark':
        return priorAverage === null ? <p className="sub">This result was saved without the average.</p> : (
          <>
            <Tape rows={[['', LINE.average.label, money(priorAverage)], ['×', '125%', '1.25'], ['', LINE.benchmark.label, figures.benchmark]]} />
            {go('average')}
          </>
        )
      case 'ordinary':
        return !parts ? <p className="sub">This result was saved without the parts of this figure.</p> : (
          <>
            <Tape rows={[
              ['', 'Distribution that is not excess', money(nonExcess)],
              ...view.lots.map((l): [string, string, string] => ['+', `Excess that is ordinary income, lot ${l.label}`, money(l.ordinaryIncome)]),
              ['', LINE.ordinary.label, figures.ordinary],
            ]} />
            <p className="sub">
              The excess allocated to the tax year, and to days before the fund was a PFIC, is ordinary income: that is
              line 16b. The distribution that is not excess has no line in Part V.
            </p>
          </>
        )
      case 'excess':
        return (
          <>
            {difference ? (
              <>
                <Tape rows={[['', LINE.current.label, money(distribution)], ['−', '125% of the prior average', money(benchmark)], ['', LINE.excess.label, figures.excess]]} />
                <p className="sub">Each amount is rounded by itself, so the last row can differ from the others by a cent.</p>
              </>
            ) : <p className="sub">There is no excess distribution in this result.</p>}
            <p className="gos">{go('current')}{go('benchmark')}</p>
          </>
        )
      case 'statement':
        return (
          <>
            <p className="sub">The excess is spread evenly over the days each lot was held. The lots are listed below.</p>
            <p className="gos">
              {go('tax')}
              <button type="button" className="lk" onClick={() => ws.setStep(5)}>Get the statement</button>
            </p>
            <Behind ws={ws} rows={held} name="Purchases and sales" />
          </>
        )
      case 'tax':
        return <YearTable view={view} calc={calc} />
      case 'interest':
        return <InterestTables view={view} calc={calc} />
      case 'total':
        return (
          <>
            <Tape rows={[['', LINE.tax.label, figures.tax], ['+', LINE.interest.label, figures.interest], ['', LINE.total.label, figures.total]]} />
            <p className="sub">The total is rounded once, so it can differ from the two rows by a cent.</p>
          </>
        )
    }
  }

  const line = (key: LineKey) => {
    const isOpen = open.has(key)
    return (
      <li key={key} data-line={key} className={`ln ${isOpen ? 'op' : ''} ${key === 'total' ? 'sum' : ''}`}>
        <h4>
          <button type="button" id={`line-${key}`} className="lh" aria-expanded={isOpen}
            aria-controls={isOpen ? `panel-${key}` : undefined}
            onClick={() => setOpen((o) => {
              const next = new Set(o)
              if (!next.delete(key)) next.add(key)
              return next
            })}>
            <span className="no">{LINE[key].no}</span>
            <span className="lt">{LINE[key].label}</span>
            <span className="how">{how[key]}</span>
            <span className="num">{figures[key]}</span>
            <Icon name="chev" />
          </button>
        </h4>
        {isOpen && (
          <div className="lp" id={`panel-${key}`}>
            {panel(key)}
            {CITE[key] && <p className="cite">{CITE[key]}</p>}
          </div>
        )}
      </li>
    )
  }

  const all = open.size === LINE_KEYS.length
  return (
    <section className="block">
      <div className="block-head">
        <h2 className="h2">Part V, line by line</h2>
        <Button small onClick={() => setOpen(new Set(all ? [] : LINE_KEYS))}>{all ? 'Close all lines' : 'Open all lines'}</Button>
      </div>
      <div className={`lines ${ws.saved.outdated ? 'stale' : ''}`}>
        {GROUPS.map(([name, keys]) => (
          <div key={name}>
            <h3 className="group">{name}</h3>
            <ul>{keys.map(line)}</ul>
          </div>
        ))}
      </div>
    </section>
  )
}
