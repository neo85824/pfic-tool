/** Deleting: the row goes at once, the request ten seconds later. */
import { CINDY } from './data.ts'
import { expect, test } from './test.ts'

test.describe('delete with undo', () => {
  let holding: string

  test.beforeEach(async ({ app, api }) => {
    holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', { firstYear: CINDY.firstYear })
    for (const txn of CINDY.txns) await api.addTransaction(holding, txn)
    await app.openHolding(holding)
    await app.goToStep(2)
    await app.expectTransactionCount(8)
  })

  const dates = async (api: { transactions: (id: string) => Promise<{ txn_date: string }[]> }, id: string) =>
    (await api.transactions(id)).map((t) => t.txn_date)

  const row = (page: import('@playwright/test').Page, date: string) =>
    page.getByRole('button', { name: new RegExp(`^Delete .* of ${date},`) })

  test('sends the request after ten seconds, not before', async ({ app, api, page }) => {
    await page.clock.install()
    await page.reload()
    await app.expectTransactionCount(8)

    await row(page, '2019-12-31').click()
    await app.expectTransactionCount(7)
    await page.clock.fastForward(9000)
    await expect(app.deletedRows).toHaveCount(1)
    expect(await dates(api, holding)).toContain('2019-12-31')

    await page.clock.fastForward(1500)
    await expect.poll(() => dates(api, holding)).not.toContain('2019-12-31')
    await expect(app.deletedRows).toHaveCount(0)
    await app.expectTransactionCount(7)
  })

  for (const [how, leave] of [
    ['the page is reloaded', async (page: import('@playwright/test').Page) => { await page.reload() }],
    ['the tab is closed', async (page: import('@playwright/test').Page) => { await page.close() }],
    ['the holding is left', async (page: import('@playwright/test').Page) => { await page.getByRole('link', { name: 'User Manual' }).click() }],
  ] as const) {
    test(`is still carried out when ${how}`, async ({ api, page }) => {
      await row(page, '2019-12-31').click()
      await row(page, '2020-12-31').click()
      await leave(page)
      await expect.poll(() => dates(api, holding)).toHaveLength(6)
    })
  }

  test('keeps several apart, each with its own Undo', async ({ app, api, page }) => {
    for (const date of ['2019-12-31', '2020-12-31', '2021-12-31']) await row(page, date).click()
    await app.expectTransactionCount(5)
    await app.deletedRows.filter({ hasText: '2020-12-31' }).getByRole('button', { name: 'Undo' }).click()
    await app.expectTransactionCount(6)
    await app.sendDeletionsNow()
    await expect.poll(() => dates(api, holding)).toHaveLength(6)
    expect(await dates(api, holding)).toContain('2020-12-31')
  })

  test('can be taken back from the keyboard, with focus following', async ({ app, api, page }) => {
    await row(page, '2019-12-31').focus()
    await page.keyboard.press('Enter')
    await expect(app.deletedRows.getByRole('button', { name: 'Undo' })).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(row(page, '2019-12-31')).toBeFocused()
    await app.sendDeletionsNow()
    expect(await dates(api, holding)).toHaveLength(8)
  })

  test('is carried out before a calculation', async ({ app, api, page }) => {
    const sent: string[] = []
    page.on('request', (r) => {
      if (r.method() === 'DELETE' || r.url().endsWith('/calculate')) sent.push(r.method())
    })
    await row(page, '2025-12-31').click()
    await app.goToStep(3)
    await app.calculate()
    expect(sent.filter((m) => m !== 'OPTIONS')).toEqual(['DELETE', 'POST'])
    expect(await dates(api, holding)).not.toContain('2025-12-31')
    await expect(app.staleNote).toBeHidden()
  })

  test('is carried out before rows are looked over, so it is not counted as entered', async ({ app, api, page }) => {
    await row(page, '2025-12-31').click()
    await app.pasteIntoEntry('2025-12-31\tdistribution\t\t22486.62\t\n')
    await expect(app.saveRowsButton).toHaveText('Add 1 row')
    await expect(app.review).not.toContainText('already entered')
    expect(await dates(api, holding)).toHaveLength(7)
  })

  test('marks a result as outdated while it is still waiting', async ({ app, page }) => {
    await app.goToStep(3)
    await app.calculate()
    await app.goToStep(2)
    await row(page, '2019-12-31').click()
    await app.goToStep(4)
    await expect(app.staleNote).toBeVisible()
    await app.deletedRows.getByRole('button', { name: 'Undo' }).click()
    await expect(app.staleNote).toBeHidden()
  })

  test('brings the row back when it fails, and calculates nothing then', async ({ app, api, page }) => {
    await page.route('**/transactions/*', (route) => (route.request().method() === 'DELETE' ? route.abort() : route.fallback()))
    let calculations = 0
    page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/calculate')) calculations += 1 })

    await row(page, '2019-12-31').click()
    await app.goToStep(3)
    await app.runButton.click()
    await expect(app.text(/A deletion did not go through/)).toBeVisible()
    await expect(app.text('Could not delete the distribution of 2019-12-31')).toBeVisible()
    expect(calculations).toBe(0)

    await app.goToStep(2)
    await app.expectTransactionCount(8)
    expect(await dates(api, holding)).toHaveLength(8)
  })

  test('counts a row another tab has removed already as done', async ({ app, api, page }) => {
    await row(page, '2019-12-31').click()
    const [first] = (await api.transactions(holding)).filter((t) => t.txn_date === '2019-12-31')
    await api.deleteTransaction(holding, first.id)
    await app.sendDeletionsNow()
    await expect(app.deletedRows).toHaveCount(0)
    await app.expectTransactionCount(7)
    await expect(app.text(/Could not delete/)).toBeHidden()
  })
})
