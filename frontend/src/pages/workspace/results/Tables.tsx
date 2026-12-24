import { useState } from 'react'
import type { CalculationDetail } from '../../../api'
import { integer, money, percent, units } from '../../../lib/format'
import type { ResultView } from '../../../lib/result'
import Select from '../../../ui/Select'
import Table from '../../../ui/Table'

/** Each year of the holding: its days, its share of the excess and the tax on it. */
export function YearTable({ view, calc }: { view: ResultView; calc: CalculationDetail }) {
  return (
    <div className="scr" tabIndex={0} role="group" aria-label="Year by year table">
      <Table className="compact stack" aria-label="Year by year allocation and tax">
        <thead>
          <tr>
            <th>Year</th>
            <th className="num">Days</th>
            <th className="num">Allocated</th>
            <th className="num">Rate</th>
            <th className="num">Deferred Tax</th>
          </tr>
        </thead>
        <tbody>
          {view.years.map((y) => (
            <tr key={y.year}>
              <td data-label="Year">{y.year}</td>
              <td data-label="Days" className="num">{integer(y.days)}</td>
              <td data-label="Allocated" className="num">{money(y.allocated)}</td>
              <td data-label="Rate" className="num">{percent(y.rate)}</td>
              <td data-label="Deferred Tax" className="num">
                {y.classification === 'prior_pfic' ? money(y.tax) : 'ordinary income'}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td data-label="">Total</td>
            <td data-label="Days" className="num">{integer(view.totalDays)}</td>
            <td data-label="Allocated" className="num">{money(view.excess)}</td>
            <td></td>
            <td data-label="Deferred Tax" className="num">{money(calc.additional_tax)}</td>
          </tr>
        </tfoot>
      </Table>
    </div>
  )
}

/** Interest on each earlier year's tax, and the published rates it ran through, quarter by quarter. */
export function InterestTables({ view, calc }: { view: ResultView; calc: CalculationDetail }) {
  const [chosen, setChosen] = useState<number | null>(null)
  if (view.taxedYears.length === 0) return <p className="sub">No earlier PFIC year has tax, so there is no interest.</p>
  const year = view.taxedYears.find((y) => y.year === chosen) ?? view.taxedYears[0]
  return (
    <>
      <p className="sub">Accrues from each year’s filing deadline → {view.interestEnd}</p>
      <div className="scr" tabIndex={0} role="group" aria-label="Interest by year table">
        <Table className="compact stack" aria-label="§6621 interest by year">
          <thead>
            <tr>
              <th>Year</th>
              <th className="num">Tax</th>
              <th>Filing Deadline</th>
              <th className="num">Interest</th>
            </tr>
          </thead>
          <tbody>
            {view.taxedYears.map((y) => (
              <tr key={y.year}>
                <td data-label="Year">{y.year}</td>
                <td data-label="Tax" className="num">{money(y.tax)}</td>
                <td data-label="Filing Deadline">
                  {y.interestStart}
                  {y.extendedDeadline && <span className="tag">COVID extension</span>}
                </td>
                <td data-label="Interest" className="num">{money(y.interest)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td data-label="" colSpan={3}>Total Interest</td>
              <td data-label="Interest" className="num">{money(calc.total_interest)}</td>
            </tr>
          </tfoot>
        </Table>
      </div>

      <div className="quarters">
        <Select label="Rates by quarter, for the tax of" value={String(year.year)} onChange={(e) => setChosen(Number(e.target.value))}>
          {view.taxedYears.map((y) => <option key={y.year} value={y.year}>{y.year}</option>)}
        </Select>
        {year.periods.length === 0 ? <p className="sub">This result was saved without the quarterly rates.</p> : (
          <Table className="compact" aria-label={`§6621 rates for ${year.year}`}>
            <thead>
              <tr>
                <th>From</th>
                <th>To</th>
                <th className="num">Rate</th>
                <th className="num">Days</th>
              </tr>
            </thead>
            <tbody>
              {year.periods.map((p) => (
                <tr key={p.from}>
                  <td>{p.from}</td>
                  <td>{p.to}</td>
                  <td className="num">{percent(p.annual_rate)}</td>
                  <td className="num">{integer(p.days)}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </div>
    </>
  )
}

/** The excess shared between the lots held, and the holding period it was spread over. */
export function Lots({ view, calc, onShow }: { view: ResultView; calc: CalculationDetail; onShow: (acquired: string) => void }) {
  return (
    <>
      {view.lots.length > 0 && (
        <section className="block">
          <h2 className="h2">Excess Distribution by Lot <span className="cite">§1291(a)(1) proportional allocation</span></h2>
          <div className="scr" tabIndex={0} role="group" aria-label="Lot table">
            <Table className="compact stack" aria-label="Excess distribution by lot">
              <thead>
                <tr>
                  <th>Lot</th>
                  <th>Acquired</th>
                  <th className="num">Units</th>
                  <th className="num">Excess Share</th>
                  <th className="num">Deferred Tax</th>
                  <th className="num">Interest</th>
                  <th className="num">Grand Total</th>
                </tr>
              </thead>
              <tbody>
                {view.lots.map((l) => (
                  <tr key={l.label}>
                    <td data-label="Lot">{l.label}</td>
                    <td data-label="Acquired">
                      <button type="button" className="lk" aria-label={`${l.acquired}, show the purchase in Transactions`}
                        onClick={() => onShow(l.acquired)}>
                        {l.acquired}
                      </button>
                    </td>
                    <td data-label="Units" className="num">{units(l.units)}</td>
                    <td data-label="Excess Share" className="num">{money(l.excess)}</td>
                    <td data-label="Deferred Tax" className="num">{money(l.tax)}</td>
                    <td data-label="Interest" className="num">{money(l.interest)}</td>
                    <td data-label="Grand Total" className="num">{money(l.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td data-label="" colSpan={3}>Total</td>
                  <td data-label="Excess Share" className="num">{money(view.excess)}</td>
                  <td data-label="Deferred Tax" className="num">{money(calc.additional_tax)}</td>
                  <td data-label="Interest" className="num">{money(calc.total_interest)}</td>
                  <td data-label="Grand Total" className="num">{money(calc.grand_total)}</td>
                </tr>
              </tfoot>
            </Table>
          </div>
        </section>
      )}

      <section className="block">
        <h2 className="h2">Holding Period &amp; Daily Rate <span className="cite">§1291(a)(1)(A)</span></h2>
        <dl className="facts">
          <div><dt>Period</dt><dd>{view.firstYear} → {view.taxYear}</dd></div>
          <div><dt>Total Lot-Days</dt><dd>{integer(view.totalDays)} days</dd></div>
          <div><dt>Daily Rate</dt><dd>${view.dailyRate.toFixed(5)}/day</dd></div>
        </dl>
      </section>
    </>
  )
}
