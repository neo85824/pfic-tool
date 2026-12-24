/** Looking a CSV file over before it is saved. */
import { toCsv, type Txn } from './data.ts'
import { expect, test } from './test.ts'

const FILE = [
  'date,type,units,amount_usd,notes',
  '2020-01-15,purchase,100,10000,first', // line 2
  '2021-13-01,distribution,,500,bad date', // line 3
  '2021-06-30,gift,,50,bad type', // line 4
  '2021-12-31,distribution,,600,last', // line 5
].join('\n')
const HAD: Txn = { date: '2020-01-15', type: 'purchase', units: 100, amount: 10000 }
const NEW: Txn = { date: '2022-12-31', type: 'distribution', units: null, amount: 700 }

test.describe('import review', () => {
  let holding: string

  test.beforeEach(async ({ app, api }) => {
    holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', { firstYear: 2020 })
    await app.openHolding(holding)
    await app.goToStep(2)
  })

  const withOneRow = async (app: import('./app.ts').App, api: import('./api.ts').Api) => {
    await api.addTransaction(holding, HAD)
    await app.openHolding(holding)
    await app.goToStep(2)
    await app.expectTransactionCount(1)
  }

  test('shows the bad rows with their line and reason, to be put right or skipped', async ({ app, api }) => {
    await app.reviewCsv(FILE)
    await expect(app.review).toContainText('2 rows cannot be read')
    await expect(app.reviewRow(3).locator('.msg')).not.toBeEmpty()
    await expect(app.reviewRow(4)).toContainText('gift')
    await expect(app.saveRowsButton).toHaveText('Import 2 rows')
    expect(await api.transactions(holding)).toEqual([])

    await app.reviewCell(3, 'date').fill('2021-12-01')
    await app.reviewCell(3, 'date').press('Enter')
    await app.reviewRow(4).getByRole('button', { name: /^Skip row/ }).click()
    await expect(app.saveRowsButton).toHaveText('Import 3 rows')
    await app.saveRowsButton.click()

    await expect(app.importOutcome).toContainText('Imported 3 rows, 1 skipped')
    await app.expectTransactionCount(3)
    expect((await api.transactions(holding)).map((t) => t.txn_date)).toEqual(['2020-01-15', '2021-12-01', '2021-12-31'])
  })

  test('adds to the list when asked, leaving out what is there', async ({ app, api }) => {
    await withOneRow(app, api)
    await app.reviewCsv(toCsv([HAD, NEW]))
    await expect(app.reviewChoice(/^Replace all/)).toBeChecked()
    // Replacing removes what is there, so no row is remarked on for being there.
    await expect(app.review.getByText('Already entered.')).toHaveCount(0)
    await app.reviewChoice('Add to existing').check()
    await expect(app.review.getByText('Already entered.')).toHaveCount(1)

    await expect(app.review).toContainText('1 row is already entered')
    await expect(app.saveRowsButton).toBeDisabled()
    await app.reviewChoice('Leave it out').check()
    await expect(app.saveRowsButton).toHaveText('Add 1 row')
    await app.saveRowsButton.click()

    await expect(app.importOutcome).toContainText('Imported 1 rows, 1 already entered and left out')
    await app.expectTransactionCount(2)
  })

  test('enters a row a second time only when told to', async ({ app, api }) => {
    await withOneRow(app, api)
    await app.reviewCsv(toCsv([HAD, NEW]))
    await app.reviewChoice('Add to existing').check()
    await app.reviewChoice('Enter it again').check()
    await app.saveRowsButton.click()
    await expect(app.importOutcome).toContainText('Imported 2 rows, 1 of them entered a second time')
    await app.expectTransactionCount(3)
  })

  test('looks at the list again before adding', async ({ app, api }) => {
    await withOneRow(app, api)
    await app.reviewCsv(toCsv([NEW]))
    await app.reviewChoice('Add to existing').check()
    await api.addTransaction(holding, NEW) // another tab

    await app.saveRowsButton.click()
    await expect(app.review).toContainText('The list changed while you were looking')
    await expect(app.review).toContainText('1 row is already entered')
    expect(await api.transactions(holding)).toHaveLength(2)
  })

  test('saves nothing when cancelled', async ({ app, api }) => {
    await withOneRow(app, api)
    await app.reviewCsv(toCsv([NEW]))
    await app.review.getByRole('button', { name: 'Cancel' }).click()
    await expect(app.review).toBeHidden()
    expect(await api.transactions(holding)).toHaveLength(1)
  })
})
