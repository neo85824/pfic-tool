import type { Page } from '@playwright/test'
import { money, type App } from './app.ts'
import { CINDY } from './data.ts'
import { expect, test } from './test.ts'

/** The step and the tax year are in the address: Back, Forward, reload and links work with them. */
const SAVED = (year: number) => `**/calculations/${year}`
let holding: string

test.beforeEach(async ({ app, api }) => {
  holding = await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY)
  await app.openHolding(holding)
  await app.taxYear.fill('2022')
})

/** Holds matching requests until release() is called. `waiting` resolves when the first one arrives. */
async function hold(page: Page, url: string) {
  let release!: () => void
  let arrived!: () => void
  const released = new Promise<void>((r) => { release = r })
  const waiting = new Promise<void>((r) => { arrived = r })
  await page.route(url, async (route) => {
    const response = await route.fetch()
    arrived()
    await released
    await route.fulfill({ response })
  })
  return { waiting, release }
}

/** Arrives the way a user does, so that there are pages to go back to. */
async function fromTheDashboard(app: App) {
  await app.openDashboard()
  await app.openRecord('CINDY')
  await app.openRecord('BOT Fund')
  await app.expectWorkspace('CINDY', 'BOT Fund')
}

test('each step is an entry in the history, and a reload stays on it', async ({ app, page }) => {
  await app.goToStep(3)
  expect(app.addressQuery()).toBe('?step=parameters&year=2022')
  await app.goToStep(2)
  await page.goBack()
  await app.expectStep(3)
  await page.goBack()
  await app.expectStep(1)
  expect(app.addressQuery()).toBe('?year=2022')
  await page.goForward()
  await app.expectStep(3)
  await page.reload()
  await app.expectStep(3)
  await expect(app.taxYear).toHaveValue('2022')
})

for (const query of ['', '?step=nine&year=1800', '?step=&year=22', '?year=2022.5']) {
  test(`"${query}" opens the first step with the remembered year`, async ({ app, page }) => {
    await page.goto(`/holdings/${holding}${query}`)
    await app.expectStep(1)
    await expect(app.taxYear).toHaveValue('2022')
  })
}

test('a year in the address is chosen: it is remembered, with its own interest date', async ({ app, page }) => {
  await app.goToStep(3)
  await app.interestDate.fill('2023-04-18')

  // The remembered year keeps the date chosen for it.
  await page.goto(`/holdings/${holding}?step=parameters&year=2022`)
  await expect(app.interestDate).toHaveValue('2023-04-18')

  await page.goto(`/holdings/${holding}?step=parameters&year=2021`)
  await expect(app.taxYear).toHaveValue('2021')
  await expect(app.interestDate).toHaveValue('2022-04-15')
  await page.goto(`/holdings/${holding}`)
  await expect(app.taxYear).toHaveValue('2021')
})

test('typing a year adds no history, and Back leaves the holding', async ({ app, page }) => {
  await fromTheDashboard(app)
  await app.taxYear.fill('2019')
  await app.taxYear.fill('2021')
  await page.goBack()
  await app.expectClientPage('CINDY')
})

test('the Back button returns to the page before, however many steps were visited', async ({ app }) => {
  await fromTheDashboard(app)
  await app.goToStep(2)
  await app.goToStep(3)
  await app.goToStep(4)
  await app.openManual()
  await app.backFromManual()
  await app.expectStep(4)
  await app.backFromWorkspace()
  await app.expectClientPage('CINDY')
})

test('Back to another year’s entry shows that year, and a late answer for the year left is dropped', async ({ app, api, page }) => {
  await api.calculate(holding, 2022)
  await api.calculate(holding, 2023)
  await app.taxYear.fill('2023')
  await app.goToStep(2)
  await app.taxYear.fill('2022')
  await app.goToStep(4)
  await expect(app.resultPeriod).toHaveText(/→ 2022$/)

  const slow = await hold(page, SAVED(2023))
  await page.goBack()
  await app.expectStep(2)
  await page.goBack()
  await app.expectStep(1)
  await expect(app.taxYear).toHaveValue('2023')
  await slow.waiting
  await page.goForward()
  await page.goForward()
  await expect(app.taxYear).toHaveValue('2022')
  const late = page.waitForResponse(SAVED(2023))
  slow.release()
  await (await late).finished()
  await page.waitForTimeout(300)
  await expect(app.resultPeriod).toHaveText(/→ 2022$/)
  await expect(app.otherYearNote).toBeHidden()
})

test('a calculation that answers after the holding was left does not bring it back', async ({ app, page }) => {
  await fromTheDashboard(app)
  await app.goToStep(3)
  const slow = await hold(page, '**/calculate')
  await app.runButton.click()
  await slow.waiting
  await app.backFromWorkspace()
  await app.expectClientPage('CINDY')

  const late = page.waitForResponse('**/calculate')
  slow.release()
  await (await late).finished()
  await page.waitForTimeout(300)
  await app.expectClientPage('CINDY')
})

test('the rail shows the API’s figures, finds each line, and says when they are out of date', async ({ app }) => {
  await app.goToStep(3)
  const answer = await app.calculate()
  for (const [label, value] of [
    ['Ordinary income', answer.ordinary_income],
    ['Excess distribution', answer.total_excess_dist],
    ['Increase in tax before credits', answer.additional_tax], // line 16c; 'Additional tax' is 16e
    ['§6621 interest', answer.total_interest],
    ['Grand total', answer.grand_total],
  ] as const) {
    const text = await app.railLine(label).innerText()
    expect(money(text.slice(text.lastIndexOf('$')))).toBeCloseTo(value, 2)
  }

  await app.goToStep(2)
  await app.railLine('Grand total').click()
  await app.expectStep(4)
  await expect(app.markedLine).toContainText('Grand total additional liability')
  await expect(app.markedLine).toBeInViewport()
  await app.railLine('Line 16a Attachment').click()
  await app.expectStep(5)
  await expect(app.markedLine).toContainText('Line 16a Attachment')

  await app.goToStep(2)
  await app.addTransaction({ date: '2021-03-01', type: 'distribution', amount: 7 })
  await expect(app.rail).toContainText('Out of date')
  await app.rail.getByRole('button', { name: 'Run again' }).click()
  await app.expectStep(3)
})

test('the holding period puts the engine’s figures on each year', async ({ app }) => {
  await app.goToStep(3)
  const answer = await app.calculate()
  const period = await app.holdingPeriod()
  const years = Object.keys(answer.full_result.year_buckets).sort()
  expect(period.Year).toEqual([...years, 'Total'])
  const allocated = period['16a Allocated'].slice(0, -1).map((cell) => money(cell.split(' ')[0]))
  years.forEach((year, i) => expect(allocated[i]).toBeCloseTo(Number(answer.full_result.year_buckets[year].amount), 2))
  expect(money(period['16c Increase in tax before credits'].at(-1)!)).toBeCloseTo(answer.additional_tax, 2)
})

test('below the rail’s width the form lines are in a sheet', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(app.rail).toBeHidden()
  await app.goToStep(3)
  const answer = await app.calculate()
  await expect(app.formLinesBar).toContainText(answer.grand_total.toFixed(2))

  await app.formLinesBar.click()
  await expect(app.formLinesSheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(app.formLinesSheet).toBeHidden()
  await expect(app.formLinesBar).toBeFocused()

  await app.goToStep(2)
  await app.formLinesBar.click()
  await app.railLine('Increase in tax before credits').click()
  await expect(app.formLinesSheet).toBeHidden()
  await app.expectStep(4)
  await expect(app.markedLine).toContainText('Increase in tax before credits')
})

test('closing the methodology gives focus back to its button', async ({ app, page }) => {
  await app.methodologyButton.focus()
  await page.keyboard.press('Enter')
  await expect(app.methodology).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(app.methodology).toBeHidden()
  await expect(app.methodologyButton).toBeFocused()
})

test('step 1 leads to the year box at the top', async ({ app }) => {
  await app.changeYearButton.click()
  await expect(app.taxYear).toBeFocused()
})
