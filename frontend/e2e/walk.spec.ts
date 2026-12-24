/** The acceptance walk of the new look, from a new client to the second tax year. Also run at phone size. */
import { money } from './app.ts'
import type { Txn } from './data.ts'
import { readPdf, readWorkbook } from './files.ts'
import { expect, test } from './test.ts'

const txn = (date: string, type: Txn['type'], units: number | null, amount: number): Txn => ({ date, type, units, amount })

// Ten rows typed by hand: one purchase, one sale and eight distributions.
const TYPED = [
  txn('2015-09-15', 'purchase', 1000, 9400),
  txn('2016-12-30', 'distribution', null, 300),
  txn('2017-12-29', 'distribution', null, 350),
  txn('2018-12-31', 'distribution', null, 400),
  txn('2019-03-15', 'sale', 100, 1200),
  txn('2019-12-31', 'distribution', null, 450),
  txn('2020-12-31', 'distribution', null, 500),
  txn('2021-06-30', 'distribution', null, 250),
  txn('2021-12-31', 'distribution', null, 300),
  txn('2022-12-30', 'distribution', null, 2000),
]

const two = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const dollars = (v: unknown) => '$' + two(Number(v))

test('the acceptance walk', async ({ app, api, page }) => {
  test.setTimeout(90_000)
  const noSidewaysScroll = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  const headline = page.getByRole('heading', { name: /added to the 2022 tax$/ })

  // New client, then a holding.
  await app.openDashboard()
  await app.createClient('WALK', 2015)
  await app.openRecord('WALK')
  await app.createHolding('Walk Fund', 2015)
  await app.openRecord('Walk Fund')
  await app.taxYear.fill('2022')

  // Ten transactions by keyboard.
  await app.goToStep(2)
  await app.entryBox('Date').focus()
  for (const [i, t] of TYPED.entries()) {
    await expect(app.entryBox('Date')).toBeFocused()
    await page.keyboard.type(t.date)
    await page.keyboard.press('Tab')
    await page.keyboard.type(t.type.slice(0, 4), { delay: 20 })
    await page.keyboard.press('Tab')
    await page.keyboard.type(t.units == null ? '' : String(t.units))
    await page.keyboard.press('Tab')
    await page.keyboard.type(String(t.amount))
    await page.keyboard.press('Enter')
    await app.expectTransactionCount(i + 1)
  }

  // A file with two bad rows: one is put right, one is skipped.
  const file = [
    'date,type,units,amount_usd,notes',
    '2022-06-30,distribution,,100,half year', // line 2
    '2022-13-01,distribution,,200,bad date', // line 3
    '2022-09-30,gift,,50,bad type', // line 4
  ].join('\n')
  await app.reviewCsv(file)
  await app.reviewChoice('Add to existing').check()
  await expect(app.review).toContainText('2 rows cannot be read')
  await noSidewaysScroll()
  await app.reviewCell(3, 'date').fill('2022-09-01')
  await app.reviewCell(3, 'date').press('Enter')
  await app.reviewRow(4).getByRole('button', { name: /^Skip row/ }).click()
  await app.saveRowsButton.click()
  await app.expectTransactionCount(12)

  // Calculate, then follow the additional tax to what it is made of.
  await app.goToStep(3)
  await app.interestDate.fill('2023-04-18')
  const first = await app.calculate()
  await app.openLine('tax')
  const years = page.getByRole('table', { name: 'Year by year allocation and tax' })
  await expect(years.locator('tfoot')).toContainText(dollars(first.additional_tax))
  expect(money(await app.lineFigure('tax').innerText())).toBe(Number(Number(first.additional_tax).toFixed(2)))
  await page.getByRole('table', { name: 'Excess distribution by lot' }).getByRole('button', { name: /^2015-09-15/ }).click()
  await app.expectStep(2)
  await expect(page.locator('tr.marked')).toContainText('2015-09-15')

  // Change one transaction: the result is out of date until it is calculated again.
  await app.editTransaction('2022-12-30')
  await app.editField('amount').fill('2500')
  await app.saveEditButton.click()
  await expect(app.rowEditor).toBeHidden()
  await app.goToStep(4)
  await expect(app.staleNote).toBeVisible()
  const answered = page.waitForResponse('**/calculate')
  await app.recalculateButton.click()
  const second = await (await answered).json()
  await expect(app.staleNote).toBeHidden()
  expect(Number(second.grand_total)).toBeGreaterThan(Number(first.grand_total))
  await expect(headline).toContainText(dollars(second.grand_total))
  await noSidewaysScroll()

  // The documents carry the figures on the screen.
  const shown = [second.total_excess_dist, second.additional_tax, second.total_interest, second.grand_total]
  await app.openAllLines()
  await expect(app.lineFigure('excess')).toHaveText(dollars(second.total_excess_dist))
  await expect(app.lineFigure('interest')).toHaveText(dollars(second.total_interest))
  await app.goToStep(5)
  await noSidewaysScroll()
  const workpaper = readPdf((await app.download('pdf')).bytes)
  for (const figure of shown) expect(workpaper).toContain(dollars(figure))
  const statement = readPdf((await app.download('line16a')).bytes)
  for (const figure of shown.slice(0, 3)) expect(statement).toContain(dollars(figure))
  const summary = readWorkbook((await app.download('excel')).bytes).Summary.flat()
  const inBook = summary.filter((c) => typeof c === 'number').map((c) => two(c))
  expect(inBook).toEqual(expect.arrayContaining(shown.map((v) => two(Number(v)))))

  // After a reload the result is still there.
  await page.reload()
  await app.goToStep(4)
  await expect(headline).toContainText(dollars(second.grand_total))

  // A year whose rates are not all published yet says so.
  await api.addTransaction(app.holdingId(), txn('2026-06-30', 'distribution', null, 5000))
  await page.reload()
  await app.taxYear.fill('2026')
  await app.goToStep(3)
  await expect(app.interimNote).toBeVisible()
  await app.calculate()
  await expect(app.notice('Interim interest')).toBeVisible()
  await noSidewaysScroll()
})
