import { LINE } from '../../lib/formLines'
import { IconButton } from '../../ui/Button'
import Dialog from '../../ui/Dialog'

/** How the figures are worked out: a panel over the page. */
export default function Methodology({ onClose }: { onClose: () => void }) {
  return (
    <Dialog labelledBy="methodology-title" light className="dlg side" onClose={onClose}>
      <div className="doc h-full overflow-y-auto">
        <div className="doc-head">
          <div>
            <h2 id="methodology-title" className="h2">§1291 Excess Distribution — Calculation Methodology</h2>
            <p className="sub">IRC §§1291–1298 · Form 8621 Part V</p>
          </div>
          <IconButton icon="x" label="Close" data-autofocus onClick={onClose} />
        </div>
        <div className="doc-body">

          {/* Overview */}
          <section>
            <h3>Background &amp; Purpose</h3>
            <p>
              A Passive Foreign Investment Company (PFIC) is any foreign corporation that meets either an income test (75% or more passive income) or an asset test (50% or more passive assets). U.S. persons who hold PFIC shares and receive distributions — or sell their shares at a gain — are subject to a punitive tax regime under IRC §1291.
            </p>
            <p>
              The purpose of §1291 is to eliminate the tax deferral benefit that an investor would otherwise obtain by holding a foreign fund that accumulates income without distributing it. The law accomplishes this by treating large distributions as if they had been received ratably over the entire holding period, then taxing each portion at the highest applicable rate <em>for that year</em>, plus an interest charge to recover the time-value of the deferred tax.
            </p>
            <div className="aside">
              <strong>Key point:</strong> The §1291 regime is the default method. It applies automatically unless the taxpayer has made a QEF election (§1295) or mark-to-market election (§1296) and maintained it consistently since the first year of PFIC ownership.
            </div>
          </section>

          {/* Step 1 */}
          <section>
            <div className="doc-step">
              <span className="step-no">STEP 1</span>
              <h3>Determining Whether a Distribution Is "Excess"</h3>
            </div>
            <p>
              Not every distribution triggers the §1291 regime. The law first applies the <strong>125% test</strong>: a distribution is an <em>excess distribution</em> only to the extent it exceeds 125% of the average annual distribution received during the three years immediately preceding the distribution year (or, if shorter, the portion of the holding period prior to the distribution year).
            </p>
            <div className="set-out">
              <div>
                <p className="set-name">Prior-Year Average</p>
                <p>This tool takes the last earlier years that had a distribution (up to three), adds them up and divides by the number of those years. A year without a distribution is left out, not counted as zero: whether that is right is an open question, so check such a case with your preparer. If no prior distributions were received, the average is zero — meaning the entire current-year distribution is treated as excess.</p>
              </div>
              <div>
                <p className="set-name">Threshold</p>
                <p>Multiply the prior-year average by 1.25. Any current-year distribution above this threshold is the <strong>excess distribution</strong> subject to §1291. The portion at or below the threshold is taxed as ordinary income in the current year.</p>
              </div>
            </div>
            <div className="aside warn">
              <strong>Practical note:</strong> Missing even one year of prior distribution data will produce an incorrect prior-year average and therefore an incorrect excess amount. Ensure all prior distributions are entered before running the calculation.
            </div>
          </section>

          {/* Step 2 */}
          <section>
            <div className="doc-step">
              <span className="step-no">STEP 2</span>
              <h3>Allocating the Excess Across Purchase Lots</h3>
            </div>
            <p>
              When the taxpayer acquired shares at different times (multiple purchase lots), the total excess distribution is allocated to each lot in proportion to the number of units each lot represents out of the total units held after the sales up to December 31 of the tax year. Each lot is then treated independently for the remainder of the calculation, because each lot has its own acquisition date and therefore its own holding period.
            </p>
            <p>
              Lots purchased in the same calendar year as the distribution are treated entirely as current-year ordinary income — their holding period does not extend into any prior PFIC year, so no deferred tax or interest arises from those lots.
            </p>
          </section>

          {/* Step 3 */}
          <section>
            <div className="doc-step">
              <span className="step-no">STEP 3</span>
              <h3>Spreading the Excess Ratably Over the Holding Period</h3>
            </div>
            <p>
              For each lot, the allocated excess is spread over the holding period on a <strong>daily ratable basis</strong>. In this tool the holding period runs from the acquisition date up to (but not including) December 31 of the tax year. The statute ends it on the date of the distribution, so check the difference with your preparer. The excess is divided by the total number of holding days to arrive at a daily amount, and each calendar year receives an amount equal to that daily rate multiplied by the number of days the lot was held during that year.
            </p>
            <p>
              The result is a set of year-by-year amounts that together equal the full excess allocated to the lot. Each year's amount is then classified as one of three types:
            </p>
            <div className="scr">
              <table className="t">
                <thead>
                  <tr>
                    <th>Classification</th>
                    <th>When it applies</th>
                    <th>Tax treatment</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="strong">Current Year</td>
                    <td>Days in the tax year the distribution was received</td>
                    <td>Ordinary income — included in gross income at current-year rates</td>
                  </tr>
                  <tr>
                    <td className="strong">Prior PFIC Year</td>
                    <td>Days in prior years when the fund was already a PFIC (1987 or later)</td>
                    <td>Subject to deferred tax at the historical maximum rate + §6621 interest</td>
                  </tr>
                  <tr>
                    <td className="strong">Pre-PFIC Year</td>
                    <td>Days before 1987 (before the PFIC rules took effect)</td>
                    <td>Ordinary income — taxed as current-year income with no interest charge</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Step 4 */}
          <section>
            <div className="doc-step">
              <span className="step-no">STEP 4</span>
              <h3>Applying the Historical Maximum Tax Rate</h3>
            </div>
            <p>
              For each prior PFIC year, the allocated amount is taxed at the <strong>highest applicable individual income tax rate in effect for that year</strong>, regardless of the taxpayer's actual marginal rate. This rule ensures that no benefit is gained from the deferral regardless of the taxpayer's individual circumstances.
            </p>
            <div className="scr">
              <table className="t">
                <thead>
                  <tr>
                    <th>Tax Years</th>
                    <th className="num">Maximum Rate</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ['1987', '38.5%'],
                    ['1988 – 1990', '28.0%'],
                    ['1991 – 1992', '31.0%'],
                    ['1993 – 2000', '39.6%'],
                    ['2001', '39.1%'],
                    ['2002', '38.6%'],
                    ['2003 – 2012', '35.0%'],
                    ['2013 – 2017', '39.6%'],
                    ['2018 – present', '37.0%'],
                  ].map(([yrs, rate]) => (
                    <tr key={yrs}>
                      <td>{yrs}</td>
                      <td className="num strong">{rate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="sub">
              The deferred tax for each prior year is computed independently. The sum of all prior-year deferred taxes is the increase in tax before credits, reported on Form 8621, Line {LINE.tax.no}.
            </p>
          </section>

          {/* Step 5 */}
          <section>
            <div className="doc-step">
              <span className="step-no">STEP 5</span>
              <h3>Computing the Interest Charge</h3>
            </div>
            <p>
              In addition to the deferred tax, the taxpayer owes interest on each prior-year tax amount. This interest is calculated under §6621, using the IRS underpayment rate, which changes quarterly. It runs from the <strong>original filing deadline of the allocation year</strong> (i.e., the year to which the income was allocated) to the date in <strong>Interest accrual through</strong>: April 15 after the tax year, unless you change it or the IRS has not yet published rates that far (the result is then marked as interim). Interest compounds daily under §6622.
            </p>
            <p>
              The start date is the filing deadline of the year to which the income is attributed — typically April 15 of the following year — not the date of the actual distribution. This is a commonly misunderstood point: the interest clock starts from when the tax <em>would have been due</em> had the income been recognized in that year.
            </p>
            <div className="set-out">
              <p className="set-name">Special Filing Deadlines</p>
              <div className="scr">
                <table className="t">
                  <thead>
                    <tr>
                      <th>Allocation Year</th>
                      <th>Normal Deadline</th>
                      <th>Actual Deadline</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>2019</td>
                      <td>2020-04-15</td>
                      <td className="strong">2020-07-15</td>
                      <td>COVID-19 extension (Notice 2020-23)</td>
                    </tr>
                    <tr>
                      <td>2020</td>
                      <td>2021-04-15</td>
                      <td className="strong">2021-05-17</td>
                      <td>COVID-19 extension (Notice 2021-21)</td>
                    </tr>
                    <tr>
                      <td>2021</td>
                      <td>2022-04-15</td>
                      <td className="strong">2022-04-18</td>
                      <td>April 15, 2022 was Emancipation Day in Washington, D.C. (a Friday); §7503 shifts to Monday</td>
                    </tr>
                    <tr>
                      <td>2022</td>
                      <td>2023-04-15</td>
                      <td className="strong">2023-04-18</td>
                      <td>April 15 fell on Saturday and Emancipation Day was Monday, April 17; §7503 shifts to Tuesday</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
            <p className="sub">
              The §6621 underpayment rate is set at the federal short-term rate plus 3 percentage points, adjusted each quarter. The system uses the official IRS Internal Revenue Bulletin rates for each quarter. The total interest for each prior year is reported on Form 8621, Line {LINE.interest.no}.
            </p>
          </section>

          {/* Step 6 */}
          <section>
            <div className="doc-step">
              <span className="step-no">STEP 6</span>
              <h3>Lot Matching for Sales — FIFO Required</h3>
            </div>
            <p>
              When a taxpayer disposes of PFIC shares, the IRS requires lots to be matched on a <strong>first-in, first-out (FIFO)</strong> basis. The oldest shares are deemed sold first. If only part of a lot is sold, the remaining units retain their original acquisition date — they are not treated as newly acquired. This matters significantly because the acquisition date determines how many calendar years fall within the holding period and therefore how much deferred tax and interest accumulates.
            </p>
            <p>
              Sold units take no part in the ratable allocation. A sale counts from the year it happens: every sale up to December 31 of the tax year is applied, also one dated after the distribution, and later sales, purchases and distributions have no effect on that year. The gain on a sale is not calculated.
            </p>
          </section>

          {/* Form 8621 */}
          <section>
            <h3>Where These Amounts Appear on Form 8621</h3>
            <p>Form 8621, Part V is used to report excess distributions under §1291. The following lines correspond to the amounts computed in this tool:</p>
            <div className="scr">
              <table className="t">
                <thead>
                  <tr>
                    <th>Line</th>
                    <th>What It Represents</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="strong">—</td>
                    <td>Ordinary income</td>
                    <td className="quiet">The non-excess portion of the distribution (no line in Part V) plus any current-year and pre-PFIC allocated amounts (line 16b). Included in gross income at the taxpayer's current rate.</td>
                  </tr>
                  <tr>
                    <td className="strong">{LINE.excess.no}</td>
                    <td>Total excess distribution</td>
                    <td className="quiet">The full amount that passed the 125% threshold test, across all lots.</td>
                  </tr>
                  <tr>
                    <td className="strong">{LINE.tax.no}</td>
                    <td>{LINE.tax.label}</td>
                    <td className="quiet">Sum of deferred taxes computed for each prior PFIC year at the historical maximum rate. This tool does not figure a foreign tax credit (line 16d): line 16e, the additional tax, is line 16c less that credit. It is added directly to the tax liability — it does not offset deductions.</td>
                  </tr>
                  <tr>
                    <td className="strong">{LINE.interest.no}</td>
                    <td>§6621 interest</td>
                    <td className="quiet">Daily-compounded underpayment interest on the deferred tax for each prior year. Also added directly to the tax liability.</td>
                  </tr>
                  <tr className="strong">
                    <td>—</td>
                    <td>Total additional liability</td>
                    <td className="quiet">The line {LINE.tax.no} and line {LINE.interest.no} figures added: the deferred tax and interest due with the current-year return, before any foreign tax credit. Shown as the grand total in the Results summary.</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p className="sub">
              Line numbers are those of Form 8621 (Rev. December 2025). The excess distribution is line 15e(1) on the form and, in U.S. dollars, line {LINE.excess.no}.
            </p>
            <div className="aside warn">
              <strong>§6501(c)(8) — Statute of Limitations:</strong> The IRS statute of limitations on assessment does not begin to run for the PFIC-related items unless the taxpayer attaches a complete and accurate disclosure statement (the {LINE.statement.label.replace('Attachment', 'attachment')}) to the timely filed return. Failure to attach this statement leaves the PFIC items open to IRS examination indefinitely.
            </div>
          </section>

          <section className="doc-end">
            <p className="sub">
              Legal authority: IRC §§1291–1298 · Treas. Reg. §1.1291-1 · Form 8621 and Instructions (Rev. December 2025) · Notice 2020-23 · Notice 2021-21 · IRS quarterly Revenue Rulings (§6621 rates)
            </p>
          </section>

        </div>
      </div>
    </Dialog>
  )
}
