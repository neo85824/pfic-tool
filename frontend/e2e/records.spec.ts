import type { Page } from '@playwright/test'
import { money } from '../src/lib/format.ts'
import { CINDY } from './data.ts'
import { expect, test } from './test.ts'

/** The lists of clients and funds: where each fund stands, finding one, and acting on the right one. */
let alpha: string
let bravo: string
let calculated: string

test.beforeEach(async ({ api }) => {
  bravo = await api.addClient('BRAVO', 2015)
  alpha = await api.addClient('ALPHA')
  calculated = await api.addHolding(bravo, 'Ocean Fund', CINDY)
  await api.addHolding(bravo, 'Bond Trust')
  await api.addHolding(alpha, 'Ready Fund', CINDY)
})

const row = (page: Page, name: string) =>
  page.getByRole('main').getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) })
const names = (page: Page) => page.getByRole('main').getByRole('row').locator('.rname').allInnerTexts()
const filter = (page: Page) => page.getByRole('complementary', { name: 'Filter by stage' })
const find = (page: Page) => page.getByRole('searchbox', { name: 'Find a client or fund' })

async function calculate(page: Page) {
  const api = process.env.PFIC_E2E_API
  const response = await page.request.post(`${api}/holdings/${calculated}/calculate`, {
    data: { tax_year: 2022, interest_end_date: '2023-04-18' },
  })
  expect(response.ok()).toBe(true)
  return (await response.json()) as { total_excess_dist: number; grand_total: number }
}

test('each fund shows its stage, the server’s figures and where to go next', async ({ app, page }) => {
  const result = await calculate(page)
  await app.openDashboard()
  await expect(row(page, 'Ocean Fund')).toContainText('Results')
  await expect(row(page, 'Ocean Fund')).toContainText('2022')
  await expect(row(page, 'Ocean Fund')).toContainText(money(result.total_excess_dist))
  await expect(row(page, 'Ocean Fund')).toContainText(money(result.grand_total))
  await expect(row(page, 'Bond Trust')).toContainText('Enter transactions')
  await expect(row(page, 'Ready Fund')).toContainText('Run the calculation')

  await row(page, 'Ocean Fund').getByRole('link', { name: /^Review results/ }).click()
  await app.expectStep(4)
  expect(app.addressQuery()).toBe('?step=results&year=2022')
  await page.goBack()
  await app.expectDashboard()
})

test('a fund changed since its calculation says so and leads to running it again', async ({ app, api, page }) => {
  await calculate(page)
  await api.addTransaction(calculated, { date: '2021-06-30', type: 'distribution', units: null, amount: 10 })
  await app.openDashboard()
  await expect(page.getByRole('main')).toContainText('1 fund needs running again')
  await row(page, 'Ocean Fund').getByRole('link', { name: /run again/ }).click()
  await app.expectStep(3)
  await expect(app.taxYear).toHaveValue('2022')
})

test('search, stage and order narrow and arrange the list', async ({ app, page }) => {
  await calculate(page)
  await app.openDashboard()
  await expect(filter(page).getByRole('button', { name: /^Everything/ })).toContainText('3')
  expect(await names(page)).toEqual(['BRAVO', 'Ocean Fund', 'Bond Trust', 'ALPHA', 'Ready Fund'])

  await page.getByLabel('Order').selectOption('name')
  expect(await names(page)).toEqual(['ALPHA', 'Ready Fund', 'BRAVO', 'Bond Trust', 'Ocean Fund'])
  await page.getByLabel('Order').selectOption('work')
  expect(await names(page)).toEqual(['BRAVO', 'Bond Trust', 'Ocean Fund', 'ALPHA', 'Ready Fund'])

  await find(page).fill('ocean')
  expect(await names(page)).toEqual(['BRAVO', 'Ocean Fund'])
  await find(page).fill('alpha') // a client's name shows all of its funds
  expect(await names(page)).toEqual(['ALPHA', 'Ready Fund'])
  await find(page).fill('nothing like this')
  await expect(app.text('No client or fund matches.')).toBeVisible()
  await page.getByRole('button', { name: 'Show all' }).click()
  expect(await names(page)).toHaveLength(5)

  await filter(page).getByRole('button', { name: /^Parameters/ }).click()
  expect(await names(page)).toEqual(['ALPHA', 'Ready Fund'])
})

test('selecting all takes only the clients on screen', async ({ app, api, page }) => {
  await app.openDashboard()
  await find(page).fill('alpha')
  await app.startSelecting()
  await app.toggleAll()
  await expect(app.deleteSelectedButton).toHaveText('Delete (1)')
  const question = await app.deleteSelected('yes')
  expect(question).toContain('ALPHA')
  expect(question).not.toContain('BRAVO')
  expect((await api.clients()).map((c) => c.client_code)).toEqual(['BRAVO'])
})

test('a client chosen and then searched away is not deleted', async ({ app, page }) => {
  await app.openDashboard()
  await app.startSelecting()
  await app.toggleRecord('BRAVO')
  await find(page).fill('alpha')
  await expect(app.deleteSelectedButton).toBeDisabled()
})

test('keeping a record closes the question and returns to its button', async ({ app, api, page }) => {
  await app.openDashboard()
  const bin = page.getByRole('button', { name: 'Delete BRAVO' })
  for (const leave of [() => page.getByRole('button', { name: 'Keep it' }).click(), () => page.keyboard.press('Escape')]) {
    await bin.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toContainText('Delete client "BRAVO"?')
    await expect(page.getByRole('button', { name: 'Keep it' })).toBeFocused()
    await leave()
    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(bin).toBeFocused()
  }
  expect(await api.clients()).toHaveLength(2)
})

test('renaming from the keyboard ends where it began', async ({ app, page }) => {
  await app.openClient(bravo)
  const pencil = page.getByRole('button', { name: 'Rename Ocean Fund' })
  await pencil.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: 'New name for Ocean Fund' }).fill('Sea Fund')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Rename Sea Fund' })).toBeFocused()

  const own = page.getByRole('button', { name: 'Rename BRAVO' })
  await own.click()
  await page.getByRole('textbox', { name: 'New name for BRAVO' }).press('Escape')
  await expect(own).toBeFocused()
})

test('a fund that cannot be read says so without hiding the others, and can be read again', async ({ app, page }) => {
  const path = `**/holdings/${calculated}/calculations`
  await page.route(path, (route) => route.abort())
  await app.openDashboard()
  await expect(row(page, 'Ocean Fund')).toContainText('Could not be read.')
  await expect(row(page, 'Ready Fund')).toContainText('Run the calculation')
  await page.unroute(path)
  await page.getByRole('button', { name: 'Retry Ocean Fund' }).click()
  await expect(row(page, 'Ocean Fund')).toContainText('Run the calculation')
})

test('a client whose funds cannot be read stays in the list', async ({ app, page }) => {
  const path = `**/clients/${alpha}/holdings/`
  await page.route(path, (route) => route.abort())
  await app.openDashboard()
  await expect(app.text('Its funds could not be read.')).toBeVisible()
  await expect(row(page, 'Ocean Fund')).toBeVisible()
  await page.unroute(path)
  await page.getByRole('button', { name: 'Retry the funds of ALPHA' }).click()
  await expect(row(page, 'Ready Fund')).toBeVisible()
})

test('"Add a fund" opens the client with the form ready', async ({ app, page }) => {
  await app.openDashboard()
  await page.getByRole('link', { name: 'Add a fund for ALPHA' }).click()
  await app.expectClientPage('ALPHA')
  await expect(page.getByLabel(/^PFIC Name/)).toBeFocused()
  await app.openRecord('Ready Fund')
  await app.expectStep(1)
  await page.goBack()
  await app.expectClientPage('ALPHA')
  await expect(page.getByLabel(/^PFIC Name/)).toBeHidden()
})

test('on a phone both lists fit the width and can be filtered', async ({ app, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  await calculate(page)
  await app.openDashboard()
  await expect(row(page, 'Ocean Fund')).toContainText('Review results')
  expect(await fits()).toBe(true)
  await page.getByLabel('Stage reached').selectOption('transactions')
  expect(await names(page)).toEqual(['BRAVO', 'Bond Trust'])
  await app.openClient(bravo)
  await expect(row(page, 'Ocean Fund')).toContainText('Review results')
  expect(await fits()).toBe(true)
})
