/** What the export step says about a result before its files are downloaded. */
import { CINDY } from './data.ts'
import { expect, test } from './test.ts'

test.describe('before a download', () => {
  let holding: string

  test.beforeEach(async ({ app, api }) => {
    holding = await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY)
    await app.openHolding(holding)
    await app.taxYear.fill('2022')
  })

  test('the year, the date of the calculation, the total and whether it still holds', async ({ app, api, page }) => {
    const facts = page.getByRole('main').locator('dl[aria-label="What will be downloaded"]')
    await app.goToStep(5)
    await expect(facts).toBeHidden()

    await app.goToStep(3)
    await app.interestDate.fill('2023-04-18')
    await app.calculate()
    await app.goToStep(5)
    await expect(facts).toContainText('Tax year2022')
    await expect(facts).toContainText(/Calculated[A-Z][a-z]+ \d{1,2}, \d{4} at \d{1,2}:\d{2}/)
    // 2020 Q2 at 5% (Rev. Rul. 2020-07): was $281.01.
    await expect(facts).toContainText('Grand total$281.81')
    await expect(facts).toContainText('Up to date')

    await api.addTransaction(holding, { date: '2022-06-30', type: 'distribution', units: null, amount: 500 })
    await page.reload()
    await expect(facts).toContainText('Out of date')
    await expect(app.staleNote).toBeVisible()
  })

  test('the notices of the result', async ({ app, api, page }) => {
    await api.addTransaction(holding, { date: '2026-06-30', type: 'distribution', units: null, amount: 90000 })
    await page.reload()
    await app.taxYear.fill('2026')
    await app.goToStep(3)
    await app.calculate()
    await app.goToStep(5)
    await expect(app.notice('Interim interest')).toBeVisible()
    for (const type of ['pdf', 'line16a', 'excel'] as const) await expect(app.exportButton(type)).toBeEnabled()
    await expect(page.getByRole('button', { name: 'Download Line 16a Attachment' })).toBeVisible()
  })
})
