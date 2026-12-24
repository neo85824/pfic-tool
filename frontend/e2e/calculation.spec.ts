import type { Locator } from '@playwright/test'
import { CINDY, MULTI_LOT, PRE_1987, TEMPLATE_WITHOUT_SALE, type Txn } from './data.ts'
import { expectedResults } from './expected.ts'
import { expect, test } from './test.ts'

test.describe('parameters', () => {
  test('start from last year, with interest to April 15 of the next', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund'))
    const lastYear = new Date().getFullYear() - 1
    await expect(app.taxYear).toHaveValue(String(lastYear))
    await app.goToStep(3)
    await expect(app.confirmedTaxYear).toHaveText(String(lastYear))
    await expect(app.interestDate).toHaveValue(`${lastYear + 1}-04-15`)
  })

  test('are remembered per holding, under the same localStorage keys', async ({ app, api, page }) => {
    const client = await api.addClient('SMITH')
    const one = await api.addHolding(client, 'Fund One')
    const two = await api.addHolding(client, 'Fund Two')
    const stored = (id: string) =>
      page.evaluate((h) => [localStorage.getItem(`pfic_taxYear_${h}`), localStorage.getItem(`pfic_interestEnd_${h}`)], id)

    await app.openHolding(one)
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await expect(app.interestDate).toHaveValue('2023-04-15')
    expect(await stored(one)).toEqual(['2022', '2023-04-15'])
    await app.interestDate.fill('2026-10-14')
    expect(await stored(one)).toEqual(['2022', '2026-10-14'])

    await page.reload()
    await expect(app.taxYear).toHaveValue('2022')
    await app.goToStep(3)
    await expect(app.interestDate).toHaveValue('2026-10-14')

    await app.openHolding(two)
    await expect(app.taxYear).not.toHaveValue('2022')
    expect(await stored(two)).toEqual([null, null])

    // A new tax year moves the interest date back to that year's default.
    await app.openHolding(one)
    await app.taxYear.fill('2021')
    await app.goToStep(3)
    await expect(app.interestDate).toHaveValue('2022-04-15')
    expect(await stored(one)).toEqual(['2021', '2022-04-15'])
  })

  test('saved by an earlier version are still read', async ({ app, api, page }) => {
    const id = await api.addHolding(await api.addClient('SMITH'), 'Fund')
    await app.openDashboard()
    await page.evaluate((h) => {
      localStorage.setItem(`pfic_taxYear_${h}`, '2020')
      localStorage.setItem(`pfic_interestEnd_${h}`, '2024-06-30')
    }, id)
    await app.openHolding(id)
    await expect(app.taxYear).toHaveValue('2020')
    await app.goToStep(3)
    await expect(app.interestDate).toHaveValue('2024-06-30')
  })
})

test.describe('results', () => {
  test('every step is usable before there is any data', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund'))
    await app.expectStep(1)
    await app.goToStep(2)
    await expect(app.noTransactionsMessage).toBeVisible()
    await app.goToStep(3)
    await expect(app.runButton).toBeDisabled()
    await app.goToStep(4)
    await expect(app.noResultsMessage).toBeVisible()
    await app.goToStep(5)
    for (const type of ['pdf', 'line16a', 'excel'] as const) await expect(app.exportButton(type)).toBeDisabled()
    await app.goToStep(1)
  })

  // name, data, tax year, interest date (null: leave the default), grand total on screen
  const cases = [
    // Totals with the published rates: 2020 Q2 at 5% (Rev. Rul. 2020-07), and for the lot held since 1984
    // also the 1987 top rate and the 1987-1989 due dates (Form 8621 and Form 1040 instructions).
    ['one lot (CINDY)', CINDY, 2022, '2023-04-18', 281.81],
    ['one lot, interest to a later date', CINDY, 2022, '2026-10-14', 363.5],
    ['several lots after a FIFO sale', MULTI_LOT, 2022, '2023-04-18', 3451.3],
    ['days before 1987', PRE_1987, 1998, '1999-04-15', 3193.26],
    ['no excess distribution', CINDY, 2023, '2024-04-15', 0],
  ] as const

  for (const [name, data, taxYear, interestDate, grandTotal] of cases) {
    test(`show what the API calculated: ${name}`, async ({ app, api }) => {
      const id = await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', data)
      await app.openHolding(id)
      await app.taxYear.fill(String(taxYear))
      await app.goToStep(3)
      await app.interestDate.fill(interestDate)
      const answer = await app.calculate()

      const shown = await app.results()
      const expected = expectedResults(answer)
      // Pre-PFIC years carry no tax. Showing them as "$0.00" or as ordinary income are both true.
      const prePfic = Object.entries(answer.full_result.year_buckets)
        .filter(([, b]) => b.classification === 'pre_pfic')
        .map(([y]) => Number(y))
      for (const row of shown.years.filter((y) => prePfic.includes(y.year))) {
        expect([0, 'ordinary income']).toContain(row.tax)
        Object.assign(row, { rate: null, tax: 0 })
        Object.assign(expected.years.find((y) => y.year === row.year)!, { rate: null, tax: 0 })
      }
      expect(shown).toEqual(expected)
      expect(shown.summary.grandTotal).toBe(grandTotal)
      expect(shown.lots.length).toBe(answer.full_result.deferred_tax_results.length)

      expect(await app.rawAnswer()).toEqual(answer.full_result)
      await expect(app.attachmentReminder).toBeVisible()
      expect(await api.calculation(id, taxYear)).toEqual(answer)
    })
  }

  test('the interest date left at its default gives April 15', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY))
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    const answer = await app.calculate()
    expect(answer.full_result.interest_end_date).toBe('2023-04-15')
    const shown = await app.results()
    expect(shown.interestThrough).toBe('2023-04-15')
    expect(shown).toEqual(expectedResults(answer))
  })

  test('warnings from the engine are shown', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund', TEMPLATE_WITHOUT_SALE))
    await app.taxYear.fill('2023')
    await app.goToStep(3)
    await app.interestDate.fill('2020-01-01')
    const answer = await app.calculate()
    expect(answer.warnings.length).toBeGreaterThan(0)
    for (const warning of answer.warnings) await expect(app.text(warning)).toBeVisible()
    expect((await app.results()).summary.grandTotal).toBe(467.2)
  })

  test('a failed calculation says why, and a corrected one succeeds', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY))
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await app.interestDate.fill('2035-01-15')

    const response = (await app.run())!
    expect(response.status()).toBe(400)
    const { detail } = await response.json()
    expect(detail).toMatch(/^Calculation failed: No IRS interest rate is loaded for 2027 Q2 /)
    await expect(app.text(detail)).toBeVisible()
    await app.expectStep(3)
    await expect(app.runButton).toBeEnabled()
    await app.goToStep(4)
    await expect(app.noResultsMessage).toBeVisible()

    await app.goToStep(3)
    await app.interestDate.fill('2023-04-18')
    await app.calculate()
    await expect(app.text(detail)).toBeHidden()
    expect((await app.results()).summary.grandTotal).toBe(281.81) // 2020 Q2 rate corrected: was 281.01
  })

  test('a second run replaces the first', async ({ app, api }) => {
    const id = await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY)
    await app.openHolding(id)
    for (const [year, end, total] of [['2022', '2023-04-18', 281.81], ['2021', '2022-04-18', 1062.34], ['2022', '2026-10-14', 363.5]] as const) {
      await app.goToStep(1)
      await app.taxYear.fill(year)
      await app.goToStep(3)
      await app.interestDate.fill(end)
      await app.calculate()
      expect((await app.results()).summary.grandTotal).toBe(total)
    }
    expect((await api.calculation(id, 2022)).grand_total).toBe(363.5)
    expect((await api.calculation(id, 2021)).grand_total).toBe(1062.34)
  })
})

test('the API answers the page across origins', async ({ app, api, page }) => {
  await app.openHolding(await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY))
  await app.goToStep(3)
  const response = (await app.run())!
  const origin = new URL(page.url()).origin
  expect(new URL(response.url()).origin).not.toBe(origin)
  expect(response.headers()['access-control-allow-origin']).toBe(origin)
})

test.describe('interim interest', () => {
  /** Bought 2019, paid out every June since, so that 2023, 2025 and 2026 all have an excess to spread. */
  const PAYER = {
    firstYear: 2019,
    txns: [
      { date: '2019-01-15', type: 'purchase', units: 100, amount: 1000 },
      { date: '2023-06-30', type: 'distribution', units: null, amount: 100 },
      { date: '2025-06-30', type: 'distribution', units: null, amount: 600 },
      { date: '2026-06-30', type: 'distribution', units: null, amount: 1500 },
    ] as Txn[],
  }
  const NOTE = 'Interim: IRS rates are published through March 31, 2027. Recalculate when the next rate is out.'
  const YEARS = [
    { taxYear: 2023, until: '2024-04-15', interim: false },
    { taxYear: 2025, until: '2026-04-15', interim: false },
    { taxYear: 2026, until: '2027-03-31', interim: true },
  ]

  test('tax year 2026 calculates with an interim note', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund', PAYER))
    await app.taxYear.fill('2026')
    await app.goToStep(3)
    await expect(app.interestDate).toHaveValue('2027-03-31')
    await expect(app.interimNote).toHaveText(NOTE)
    const answer = await app.calculate()
    expect(answer.full_result.interest_end_date).toBe('2027-03-31')
    expect((await app.results()).interestThrough).toBe('2027-03-31')
    await app.goToStep(3)
    await expect(app.interimNote).toBeVisible()
  })

  for (const { today, lastYear } of [
    { today: '2026-12-15T12:00:00', lastYear: 2025 },
    { today: '2027-01-15T12:00:00', lastYear: 2026 },
  ]) {
    test(`on ${today.slice(0, 10)}: opens on ${lastYear}; only 2026 is interim`, async ({ app, api, page }) => {
      await page.clock.setFixedTime(new Date(today))
      await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund', PAYER))
      await expect(app.taxYear).toHaveValue(String(lastYear))
      await app.goToStep(3)
      await expect(app.interestDate).toHaveValue(YEARS.find((y) => y.taxYear === lastYear)!.until)

      for (const { taxYear, until, interim } of YEARS) {
        await app.goToStep(1)
        await app.taxYear.fill(String(taxYear))
        await app.goToStep(3)
        await expect(app.interestDate).toHaveValue(until)
        await expect(app.interimNote).toBeVisible({ visible: interim })
        const answer = await app.calculate()
        expect(answer.full_result.interest_end_date).toBe(until)
      }
    })
  }

  test('the interim date is never written to browser storage', async ({ app, api, page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { written: string[] }
      w.written = []
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (key: string, value: string) {
        w.written.push(String(value))
        set.call(this, key, value)
      }
    })
    const written = () => page.evaluate(() => (window as unknown as { written: string[] }).written)
    const stored = () => page.evaluate(() => Object.values({ ...localStorage }))
    await page.clock.setFixedTime(new Date('2027-01-15T12:00:00'))
    const id = await api.addHolding(await api.addClient('SMITH'), 'Fund', PAYER)

    await app.openHolding(id)
    await app.goToStep(3)
    await expect(app.interestDate).toHaveValue('2027-03-31')
    await app.calculate()
    for (const year of ['2025', '2026']) {
      await app.goToStep(1)
      await app.taxYear.fill(year)
    }
    await app.goToStep(3)
    await expect(app.interestDate).toHaveValue('2027-03-31')
    await app.calculate()
    expect(await written()).not.toContain('2027-03-31')
    expect(await stored()).not.toContain('2027-03-31')

    await page.reload()
    await app.goToStep(3)
    await expect(app.interestDate).toHaveValue('2027-03-31')
    expect(await written()).not.toContain('2027-03-31')
    expect((await stored()).sort()).toEqual(['2026', '2027-04-15'])
  })

  test('a date the user typed is kept, even the default', async ({ app, api, page }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund', PAYER))
    await app.taxYear.fill('2026')
    await app.goToStep(3)
    await app.interestDate.fill('2027-04-15')
    await expect(app.interestDate).toHaveValue('2027-04-15')
    await expect(app.interimNote).toBeHidden()
    const response = (await app.run())!
    expect(response.request().postDataJSON().interest_end_date).toBe('2027-04-15')
    expect(response.status()).toBe(400)
    await expect(app.text(/No IRS interest rate is loaded for 2027 Q2/)).toBeVisible()

    await app.interestDate.fill('2027-01-31')
    await page.reload()
    await app.goToStep(3)
    await expect(app.interestDate).toHaveValue('2027-01-31')
  })

  test('a tax year that is not valid is neither sent nor stored', async ({ app, api, page }) => {
    const id = await api.addHolding(await api.addClient('SMITH'), 'Fund', PAYER)
    await app.openHolding(id)
    await app.taxYear.fill('2023')
    await app.taxYear.fill('20')
    await expect(app.taxYear).toHaveValue('20')
    await expect(app.text('Enter a tax year from 1987 to 2099.')).toBeVisible()
    await app.goToStep(3)
    await expect(app.runButton).toBeDisabled()
    await expect(app.text('Enter a tax year from 1987 to 2099.')).toBeVisible()
    expect(await page.evaluate((h) => localStorage.getItem(`pfic_taxYear_${h}`), id)).toBe('2023')
  })
})

test.describe('notices about a result', () => {
  const PAYER: { firstYear: number; txns: Txn[] } = {
    firstYear: 2019,
    txns: [
      { date: '2019-01-15', type: 'purchase', units: 100, amount: 1000 },
      { date: '2023-06-30', type: 'distribution', units: null, amount: 100 },
      { date: '2026-06-30', type: 'distribution', units: null, amount: 1500 },
    ],
  }
  const SOLD_OUT: { txns: Txn[] } = {
    txns: [
      { date: '2019-01-15', type: 'purchase', units: 100, amount: 1000 },
      { date: '2020-01-01', type: 'sale', units: 100, amount: 5 },
      { date: '2022-06-30', type: 'distribution', units: null, amount: 900 },
    ],
  }
  const TITLES = ['Interim interest', 'Excess distribution not allocated']

  test('interim interest is said on the results, above the numbers, and on the export page', async ({ app, api, page }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund', PAYER))
    await app.taxYear.fill('2026')
    await app.goToStep(3)
    await app.calculate()

    const text = /Interest is calculated only through March 31, 2027\. .*Recalculate before filing\./
    await expect(app.noticeBox('Interim interest')).toHaveText(text)
    const top = async (l: Locator) => (await l.boundingBox())!.y
    expect(await top(app.notice('Interim interest'))).toBeLessThan(await top(page.getByRole('heading', { name: /^125% Test/ })))

    await app.goToStep(5)
    await expect(app.noticeBox('Interim interest')).toHaveText(text)
    expect(await top(app.notice('Interim interest'))).toBeLessThan(await top(app.exportButton('pdf')))
  })

  test('a final result has no notice', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund', PAYER))
    await app.taxYear.fill('2023')
    await app.goToStep(3)
    await expect(app.text(/only through|published through/)).toBeHidden()
    await app.calculate()
    for (const step of [4, 5] as const) {
      await app.goToStep(step)
      for (const title of TITLES) await expect(app.notice(title)).toBeHidden()
    }
  })

  test('an excess that could not be allocated is said', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund', SOLD_OUT))
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await app.calculate()
    await expect(app.noticeBox('Excess distribution not allocated')).toHaveText(/no units are held/)
    await app.goToStep(5)
    await expect(app.notice('Excess distribution not allocated')).toBeVisible()
  })

  test('a sale that the calculation does not figure is named on the results and before export', async ({ app, api }) => {
    const sold = { firstYear: CINDY.firstYear, txns: [...CINDY.txns, { date: '2022-06-30', type: 'sale' as const, units: 1, amount: 50 }] }
    await app.openHolding(await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', sold))
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await app.calculate()
    await expect(app.noticeBox('Sale gain not calculated')).toHaveText(/Sold on June 30, 2022\. No gain or loss is figured/)
    await app.goToStep(5)
    await expect(app.notice('Sale gain not calculated')).toBeVisible()
  })

  test('a typed date before the due date is explained where it is typed', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund', TEMPLATE_WITHOUT_SALE))
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await app.interestDate.fill('2020-01-01')
    await expect(app.text('Interest is calculated only through January 1, 2020, before the April 15 due date.')).toBeVisible()
    await expect(app.interimNote).toBeHidden()
    await app.interestDate.fill('2023-04-15')
    await expect(app.text(/only through/)).toBeHidden()
  })

  const odd: [string, unknown, string[]][] = [
    ['no notices at all', undefined, []],
    ['something that is not a list', 'oops', []],
    ['plain strings and broken entries', ['A plain sentence.', null, 7, {}, { title: 'No text' }, { text: 'Text only.' }], ['A plain sentence.', 'Text only.']],
  ]
  for (const [name, notices, shown] of odd) {
    test(`an older result with ${name} is still shown`, async ({ app, api, page }) => {
      await app.openHolding(await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY))
      await app.taxYear.fill('2022')
      await app.goToStep(3)
      await page.route('**/calculate', async (route) => {
        const response = await route.fetch()
        const body = await response.json()
        body.full_result.notices = notices
        await route.fulfill({ response, json: body })
      })
      await app.runButton.click()
      await app.expectStep(4)
      for (const text of shown) await expect(app.text(text)).toBeVisible()
      expect((await app.results()).summary.grandTotal).toBeGreaterThan(0)
      await app.goToStep(5)
    })
  }
})

