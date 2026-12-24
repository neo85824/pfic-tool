/** The results line by line: where each figure comes from, and what older results lack. */
import type { CalculationDetail } from './api.ts'
import { money } from './app.ts'
import { CINDY, MULTI_LOT, PRE_1987 } from './data.ts'
import { expect, test } from './test.ts'

const cents = (v: string | number) =>
  Number(Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false }))

/** The parts of the answer these tests read, beyond what the shared type lists. */
interface Full extends Omit<CalculationDetail['full_result'], 'deferred_tax_results'> {
  non_excess_ordinary: string
  deferred_tax_results: {
    ordinary_income: string
    year_results: Record<string, {
      interest_detail?: { interest_rate_periods: { from: string; to: string; annual_rate: string; days: number }[] }
    }>
  }[]
}

const CASES = [
  ['one lot', CINDY, 2022, '2023-04-18'],
  ['one lot, interest to a later date', CINDY, 2022, '2026-10-14'],
  ['several lots after a FIFO sale', MULTI_LOT, 2022, '2023-04-18'],
  ['days before 1987', PRE_1987, 1998, '1999-04-15'],
  ['no excess distribution', CINDY, 2023, '2024-04-15'],
] as const

test.describe('results, line by line', () => {
  for (const [name, data, taxYear, interestDate] of CASES) {
    test(`headline, parts and quarterly rates are the API’s: ${name}`, async ({ app, api, page }) => {
      await app.openHolding(await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', data))
      await app.taxYear.fill(String(taxYear))
      await app.goToStep(3)
      await app.interestDate.fill(interestDate)
      const answer = await app.calculate()
      const full = answer.full_result as unknown as Full

      const headline = page.getByRole('heading', { name: /added to the \d{4} tax$/ })
      await expect(headline).toContainText(` added to the ${taxYear} tax`)
      expect(money((await headline.innerText()).split(' ')[0])).toBe(cents(answer.grand_total))
      await expect(page.getByText(/^Calculated .+ at .+\.$/)).toBeVisible()

      await app.openAllLines()
      const amounts = async (key: string) =>
        (await app.formLine(key).locator('.tape dd').allInnerTexts()).filter((t) => t.startsWith('$')).map(money)
      expect(await amounts('ordinary')).toEqual([
        cents(full.non_excess_ordinary),
        ...full.deferred_tax_results.map((lot) => cents(lot.ordinary_income)),
        cents(answer.ordinary_income),
      ])
      expect(await amounts('total')).toEqual([answer.additional_tax, answer.total_interest, answer.grand_total].map(cents))

      const taxed = Object.entries(full.year_buckets).filter(([, b]) => b.classification === 'prior_pfic')
      const interest = app.formLine('interest')
      for (const [year] of full.deferred_tax_results.length ? taxed : []) {
        await interest.getByLabel('Rates by quarter, for the tax of').selectOption(year)
        const periods = full.deferred_tax_results.find((l) => l.year_results[year])!.year_results[year]
          .interest_detail!.interest_rate_periods
        const rows = await interest.getByRole('table', { name: `§6621 rates for ${year}` }).locator('tbody tr')
          .evaluateAll((trs) => trs.map((tr) => [...(tr as HTMLTableRowElement).cells].map((c) => c.innerText.trim())))
        expect(rows.map(([from, to, rate, days]) => [from, to, parseFloat(rate), Number(days.replace(/,/g, ''))]))
          .toEqual(periods.map((p) => [p.from, p.to, Math.round(Number(p.annual_rate) * 1000) / 10, p.days]))
      }
    })
  }

  test.describe('from a figure', () => {
    let holding: string

    test.beforeEach(async ({ app, api }) => {
      holding = await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY)
      await app.openHolding(holding)
      await app.taxYear.fill('2022')
      await app.goToStep(3)
      await app.calculate()
    })

    test('to the transaction behind it', async ({ app, page }) => {
      await app.openLine('current')
      await app.formLine('current').getByRole('button', { name: /^2022-12-31/ }).click()
      await app.expectStep(2)
      const row = page.getByRole('table', { name: 'Transactions' }).locator('tr.marked')
      await expect(row).toContainText('2022-12-31')
      await expect(row.getByRole('button', { name: /^Edit/ })).toBeFocused()
    })

    test('to the purchase a lot came from', async ({ app, page }) => {
      await page.getByRole('table', { name: 'Excess distribution by lot' }).getByRole('button', { name: /^2015-09-15/ }).click()
      await app.expectStep(2)
      await expect(page.locator('tr.marked')).toContainText('2015-09-15')
    })

    test('to the lines it is made of', async ({ app, page }) => {
      await app.openLine('excess')
      await app.formLine('excess').getByRole('button', { name: /^Go to line 15d, Benchmark/ }).click()
      await expect(page.locator('#line-benchmark')).toBeFocused()
      await expect(app.formLine('benchmark').locator('.tape')).toContainText('125%')
    })

    test('a line chosen beside the page opens', async ({ app }) => {
      await expect(app.formLine('tax').locator('.lp')).toHaveCount(0)
      await app.railLine('Increase in tax before credits').click()
      await expect(app.formLine('tax').locator('.lp')).toBeVisible()
      await expect(app.markedLine).toContainText('Increase in tax before credits')
    })

    test('lines open and close from the keyboard', async ({ app, page }) => {
      await page.locator('#line-tax').focus()
      await page.keyboard.press('Enter')
      await expect(page.locator('#line-tax')).toHaveAttribute('aria-expanded', 'true')
      await expect(app.formLine('tax').getByRole('table')).toBeVisible()
      await page.keyboard.press('Enter')
      await expect(page.locator('#line-tax')).toHaveAttribute('aria-expanded', 'false')
    })

    test('a figure with no line number is shown by its name alone', async ({ app }) => {
      // Line numbers of Form 8621 (Rev. December 2025). Ordinary income combines amounts, so it has none.
      await expect(app.formLine('ordinary').locator('.lh .no')).toBeHidden()
      await expect(app.formLine('ordinary').locator('.lh .lt')).toHaveText('Ordinary income')
      await expect(app.formLine('current').locator('.lh .no')).toHaveText('15a')
      await expect(app.formLine('tax').locator('.lh .no')).toHaveText('16c')
    })

    test('the client named in the header leads to its page', async ({ app, page }) => {
      await page.getByRole('banner').getByRole('link', { name: 'CINDY' }).click()
      await app.expectClientPage('CINDY')
    })

    test('a result saved by an earlier version still opens', async ({ app, page }) => {
      await page.route('**/calculations/2022', async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        const full = body.full_result
        for (const key of ['notices', 'non_excess_ordinary', 'interest_end_date', 'inputs_hash']) delete full[key]
        for (const lot of full.deferred_tax_results) {
          delete lot.ordinary_income
          for (const year of Object.values<Record<string, unknown>>(lot.year_results)) delete year.interest_detail
        }
        delete body.calculated_at
        body.stale = null
        await route.fulfill({ response, json: body })
      })
      await page.reload()
      await app.expectStep(4)
      // 2020 Q2 at 5% (Rev. Rul. 2020-07): was 280.84.
      expect((await app.results()).summary.grandTotal).toBe(281.65)
      await expect(app.formLine('ordinary')).toContainText('saved without the parts of this figure')
      await expect(app.formLine('interest')).toContainText('saved without the quarterly rates')
      await expect(page.getByText(/^Calculated /)).toBeHidden()
    })
  })
})
