import type { Page } from '@playwright/test'
import { CINDY } from './data.ts'
import { expect, test } from './test.ts'

/** A transaction is changed where it stands, without deleting and typing it again. */
let holding: string

test.beforeEach(async ({ app, api }) => {
  holding = await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY)
  await app.openHolding(holding)
  await app.taxYear.fill('2022')
  await app.goToStep(2)
  await app.expectTransactionCount(8)
})

/** The PATCH bodies the page sends. */
function patches(page: Page) {
  const sent: unknown[] = []
  page.on('request', (r) => { if (r.method() === 'PATCH') sent.push(r.postDataJSON()) })
  return sent
}

const stored = (rows: { txn_date: string; txn_type: string; units: number | null; total_value_usd: number; notes: string | null }[]) =>
  rows.map((t) => [t.txn_date, t.txn_type, t.units, t.total_value_usd, t.notes])

test('a new amount shows in the list and marks the result', async ({ app, page }) => {
  await app.goToStep(3)
  await app.calculate()
  await app.goToStep(2)
  const sent = patches(page)
  await app.editTransaction('2022-12-31')
  await expect(app.editField('date')).toHaveValue('2022-12-31')
  await expect(app.editField('type')).toHaveValue('distribution')
  await expect(app.editField('units')).toHaveValue('')
  await expect(app.editField('amount')).toHaveValue('18013.71')
  await app.editField('amount').fill('19000.5')
  await app.saveEditButton.click()

  await expect(app.rowEditor).toBeHidden()
  expect((await app.transactions()).find((t) => t.date === '2022-12-31')!.amount).toBe(19000.5)
  expect(sent).toEqual([{ total_value_usd: 19000.5 }]) // only what was changed
  await app.goToStep(4)
  await expect(app.staleNote).toBeVisible()
  await app.recalculateButton.click()
  await expect(app.staleNote).toBeHidden()
})

test('every field can be changed, and Enter saves', async ({ app, api }) => {
  await app.editTransaction('2019-12-31')
  await app.editField('date').fill('2016-03-01')
  await app.editField('type').selectOption('reinvestment')
  await app.editField('units').fill('12.5')
  await app.editField('amount').fill('100')
  await app.editField('notes').fill('年度配息')
  await app.editField('notes').press('Enter')

  await expect(app.rowEditor).toBeHidden()
  await app.expectTransactionCount(8)
  expect((await app.transactions())[1]).toEqual({ date: '2016-03-01', type: 'reinvestment', units: 12.5, amount: 100, notes: '年度配息' })
  expect(stored(await api.transactions(holding))[1]).toEqual(['2016-03-01', 'reinvestment', 12.5, 100, '年度配息'])

  // Units can be cleared again.
  await app.editTransaction('2016-03-01')
  await app.editField('units').fill('')
  await app.saveEditButton.click()
  await expect(app.rowEditor).toBeHidden()
  expect(stored(await api.transactions(holding))[1][2]).toBeNull()
})

test('Escape and Cancel change nothing', async ({ app, api, page }) => {
  const sent = patches(page)
  const before = await api.transactions(holding)
  const shown = await app.transactions()
  for (const leave of [() => app.editField('amount').press('Escape'), () => app.cancelEditButton.click()]) {
    await app.editTransaction('2022-12-31')
    await app.editField('amount').fill('1')
    await leave()
    await expect(app.rowEditor).toBeHidden()
    expect(await app.transactions()).toEqual(shown)
  }
  // Saving what was not touched sends nothing.
  await app.editTransaction('2022-12-31')
  await app.saveEditButton.click()
  await expect(app.rowEditor).toBeHidden()
  expect(sent).toEqual([])
  expect(await api.transactions(holding)).toEqual(before)
})

test('Enter that only picks a Chinese character does not save', async ({ app, page }) => {
  const sent = patches(page)
  await app.editTransaction('2022-12-31')
  await app.editField('notes').fill('配')
  await app.editField('notes').dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await app.editField('notes').dispatchEvent('keydown', { key: 'Escape', isComposing: true })
  await page.waitForTimeout(300)
  await expect(app.editField('notes')).toHaveValue('配')
  expect(sent).toEqual([])
})

test('a refused change shows the reason and keeps the row', async ({ app, api }) => {
  const before = await api.transactions(holding)
  await app.editTransaction('2022-12-31')
  await app.editField('date').fill('1899-01-01')
  await app.saveEditButton.click()
  await expect(app.editError).toHaveText('The year 1899 is too early. Check the date.')
  await expect(app.editField('date')).toHaveValue('1899-01-01')

  await app.editField('date').fill('')
  await app.saveEditButton.click()
  await expect(app.editError).toHaveText('Enter a date.')

  await app.editField('date').fill('2022-12-31')
  await app.editField('amount').fill('')
  await app.saveEditButton.click()
  await expect(app.editError).toHaveText('Enter an amount.')

  await app.editField('amount').fill('1')
  await app.editField('type').selectOption('sale')
  await app.saveEditButton.click()
  await expect(app.editError).toHaveText('A sale needs the number of units.')
  expect(await api.transactions(holding)).toEqual(before)

  await app.editField('units').fill('1')
  await app.saveEditButton.click()
  await expect(app.rowEditor).toBeHidden()
})

test('a transaction deleted elsewhere is reported and leaves the list', async ({ app, api }) => {
  await app.editTransaction('2022-12-31')
  await app.editField('amount').fill('1')
  const gone = (await api.transactions(holding)).find((t) => t.txn_date === '2022-12-31')!
  await api.deleteTransaction(holding, gone.id)
  await app.saveEditButton.click()

  await expect(app.text('That transaction no longer exists. It was deleted elsewhere.')).toBeVisible()
  await expect(app.rowEditor).toBeHidden()
  await app.expectTransactionCount(7)
  expect(await api.transactions(holding)).toHaveLength(7)
})

test('a save that gets no answer keeps what was typed', async ({ app, page }) => {
  await page.route('**/transactions/*', (route) => (route.request().method() === 'PATCH' ? route.abort() : route.continue()))
  await app.editTransaction('2022-12-31')
  await app.editField('amount').fill('1')
  await app.saveEditButton.click()
  await expect(app.editError).toHaveText(/No answer from the server\. It may still have been saved/)
  await expect(app.editField('amount')).toHaveValue('1')
  await expect(app.saveEditButton).toBeEnabled()
})

test('Enter twice sends one change', async ({ app, page }) => {
  const sent = patches(page)
  let release!: () => void
  const released = new Promise<void>((r) => { release = r })
  await page.route('**/transactions/*', async (route) => {
    await released
    await route.continue()
  })
  await app.editTransaction('2022-12-31')
  await app.editField('amount').fill('1')
  await app.editField('amount').press('Enter')
  await app.editField('amount').press('Enter')
  await app.editField('amount').press('Escape') // too late to take it back
  await expect(app.saveEditButton).toBeDisabled()
  release()
  await expect(app.rowEditor).toBeHidden()
  expect(sent).toHaveLength(1)
})

test('a new note alone leaves the result as it is', async ({ app }) => {
  await app.goToStep(3)
  await app.calculate()
  await app.goToStep(2)
  await app.editTransaction('2022-12-31')
  await app.editField('notes').fill('checked')
  await app.saveEditButton.click()
  await expect(app.rowEditor).toBeHidden()
  await app.goToStep(4)
  await expect(app.resultHeading).toBeVisible()
  await expect(app.staleNote).toBeHidden()
})

test('a row can be edited on a phone without widening the page', async ({ app, api, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const width = () => page.evaluate(() => document.documentElement.scrollWidth)
  const before = await width()
  await app.editTransaction('2022-12-31')
  expect(await width()).toBe(before)
  await app.editField('amount').fill('1')
  await app.saveEditButton.click()
  await expect(app.rowEditor).toBeHidden()
  expect(stored(await api.transactions(holding)).map((t) => t[3])).toContain(1)
})

test('the import message says how the file was read', async ({ app, page }) => {
  const note = page.getByText('Dates written like 3/4/2020 were read as month/day/year (March 4).')
  const encoding = page.getByText(/^The file is not UTF-8\. It was read as /)
  const big5 = Buffer.concat([
    Buffer.from('date,type,units,amount_usd,notes\n3/4/2021,distribution,,500,'),
    Buffer.from([0xb0, 0x74, 0xae, 0xa7]),
  ])
  await app.importTransactions(big5)
  await expect(note).toBeVisible()
  await expect(encoding).toBeVisible()

  // Nothing to say about the next file.
  await app.importTransactions('date,type,units,amount_usd,notes\n2021-03-04,distribution,,500,')
  await expect(note).toBeHidden()
  await expect(encoding).toBeHidden()
})
