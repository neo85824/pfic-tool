/** Typing transactions from the keyboard, and pasting them from a spreadsheet. */
import { toCsv, type Txn } from './data.ts'
import { expect, test } from './test.ts'

const BOUGHT: Txn = { date: '2018-05-02', type: 'purchase', units: 100, amount: 1000 }

test.describe('entry', () => {
  let holding: string

  test.beforeEach(async ({ app, api }) => {
    holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', { firstYear: 2018 })
    await app.openHolding(holding)
    await app.goToStep(2)
  })

  test('takes ten transactions by keyboard alone', async ({ app, api, page }) => {
    // Type is chosen by typing its first letters, and kept until another is chosen.
    const rows: [string, string, string, string][] = [
      ['03/01/2018', 'Purchase', '100', '1,000.00'],
      ['3/15/2018', '', '50', '$500'],
      ['2018-06-30', 'Dist', '', '25.5'],
      ['2019-06-30', '', '', '30'],
      ['2019-12-31', 'Rein', '2', '40'],
      ['2020-06-30', 'Dist', '', '45'],
      ['2020-12-31', 'Retu', '', '10'],
      ['2021-06-30', 'Dist', '', '55'],
      ['2022-03-01', 'Sale', '10', '300'],
      ['2023-06-30', 'Dist', '', '60'],
    ]
    await app.entryBox('Date').focus()
    for (const [i, [date, type, units, amount]] of rows.entries()) {
      await expect(app.entryBox('Date')).toBeFocused()
      await page.keyboard.type(date)
      await page.keyboard.press('Tab')
      await expect(app.entryBox('Type')).toBeFocused()
      if (type) await page.keyboard.type(type, { delay: 20 })
      await page.keyboard.press('Tab')
      await page.keyboard.type(units)
      await page.keyboard.press('Tab')
      await page.keyboard.type(amount)
      await page.keyboard.press('Enter')
      await app.expectTransactionCount(i + 1)
      await expect(app.entryBox('Date')).toHaveValue('')
    }
    const stored = await api.transactions(holding)
    expect(stored.map((t) => `${t.txn_date} ${t.txn_type} ${t.units ?? ''} ${t.total_value_usd}`)).toEqual([
      '2018-03-01 purchase 100 1000',
      '2018-03-15 purchase 50 500',
      '2018-06-30 distribution  25.5',
      '2019-06-30 distribution  30',
      '2019-12-31 reinvestment 2 40',
      '2020-06-30 distribution  45',
      '2020-12-31 return_of_capital  10',
      '2021-06-30 distribution  55',
      '2022-03-01 sale 10 300',
      '2023-06-30 distribution  60',
    ])
  })

  test('says in the row why it was not added, and offers the date it can read', async ({ app, api }) => {
    await app.addTransaction({ date: '6/30/23', type: 'purchase', units: 1, amount: 5 })
    await expect(app.entryMessage).toContainText('year')
    await expect(app.entryBox('Date')).toBeFocused()
    await app.entryBox('Date').fill('2023-06-30')

    for (const [typed, reason] of [
      ['1.234,56', 'decimals with a point'],
      ['12,50', 'decimals with a point'],
      ['about 5', 'not a number'],
      ['', 'Enter an amount.'],
    ]) {
      await app.entryBox('Amount USD').fill(typed)
      await app.addButton.click()
      await expect(app.entryMessage).toContainText(reason)
      await expect(app.entryBox('Amount USD')).toBeFocused()
      await expect(app.entryBox('Amount USD')).toHaveAttribute('aria-invalid', 'true')
    }
    // The server's own refusal lands in the same place, and what was typed stays.
    await app.entryBox('Amount USD').fill('5')
    await app.entryBox('Units').fill('')
    await app.addButton.click()
    await expect(app.entryMessage).toContainText('units')
    await expect(app.entryBox('Date')).toHaveValue('2023-06-30')
    expect(await api.transactions(holding)).toEqual([])
  })

  test('remarks on a row that is already there', async ({ app, api }) => {
    await api.addTransaction(holding, BOUGHT)
    await app.openHolding(holding)
    await app.goToStep(2)
    await app.fillTransaction(BOUGHT)
    await expect(app.entryMessage).toContainText('Already entered: 2018-05-02, 1,000.00')
    await app.addButton.click()
    await app.expectTransactionCount(2) // two alike on one day do happen
  })

  test('adds rows pasted from a spreadsheet to those already there', async ({ app, api }) => {
    await app.addTransaction(BOUGHT)
    await app.expectTransactionCount(1)
    await app.pasteIntoEntry('06/30/2021\tDividend\t\t1,234.50\t"fourth\nquarter"\r\n2021-07-01\tBuy\t10\t$100.00\t\r\n')

    await expect(app.review).toContainText('pasted rows, 2 rows')
    await expect(app.saveRowsButton).toHaveText('Add 2 rows')
    await expect(app.reviewRow(2)).toContainText('1,234.50')
    await app.saveRowsButton.click()

    await app.expectTransactionCount(3)
    await expect(app.review).toBeHidden()
    expect((await api.transactions(holding)).map((t) => [t.txn_date, t.txn_type, t.units, t.total_value_usd, t.notes])).toEqual([
      ['2018-05-02', 'purchase', 100, 1000, null],
      ['2021-06-30', 'distribution', null, 1234.5, 'fourth quarter'],
      ['2021-07-01', 'purchase', 10, 100, null],
    ])
  })

  test('finds the columns of a pasted block by their headings', async ({ app }) => {
    await app.pasteIntoEntry('Amount (USD)\tDate\tType\n99.5\t2020-02-01\tdistribution\n')
    await expect(app.reviewRow(2)).toContainText('99.50')
    await expect(app.saveRowsButton).toHaveText('Add 1 row')
  })

  test('refuses pasted dates and amounts it would have to guess', async ({ app, api }) => {
    await app.pasteIntoEntry([
      '13/04/2021\tdistribution\t\t1234,5\t', // day first, and a decimal comma
      '03/04/2021\tdistribution\t\t1,234\t', // which then make these two ambiguous
      '2021-05-01\tdistribution\t\t10.00\t',
      'only\ttwo',
    ].join('\n'))

    await expect(app.reviewRow(2)).toContainText('decimals with a point')
    await expect(app.reviewRow(3)).toContainText('could be read two ways: other dates here are day first')
    await expect(app.reviewRow(3)).toContainText('could be read two ways: other numbers here have a decimal comma')
    await expect(app.reviewRow(5)).toContainText('Copy the columns')
    await expect(app.saveRowsButton).toHaveText('Add 1 row')

    // The good row is added; the others stay here to be put right.
    await app.saveRowsButton.click()
    await app.expectTransactionCountBehindReview(api, holding, 1)
    await expect(app.review).toContainText('pasted rows, 3 rows')
    await expect(app.saveRowsButton).toBeDisabled()

    await app.reviewCell(3, 'date').fill('2021-04-03')
    await app.reviewCell(3, 'amount').fill('1234')
    await app.reviewCell(3, 'amount').press('Enter')
    await expect(app.saveRowsButton).toHaveText('Add 1 row')
    await app.saveRowsButton.click()
    await expect.poll(async () => (await api.transactions(holding)).map((t) => t.total_value_usd)).toEqual([1234, 10])
  })

  test('asks before pasting a row that is already there', async ({ app, api }) => {
    await api.addTransaction(holding, BOUGHT)
    await app.openHolding(holding)
    await app.goToStep(2)
    await app.pasteIntoEntry(toCsv([BOUGHT]).split('\n')[1].replaceAll(',', '\t'))

    await expect(app.review).toContainText('1 row is already entered')
    await expect(app.saveRowsButton).toBeDisabled()
    await expect(app.reviewChoice('Leave it out')).not.toBeChecked()
    await expect(app.reviewChoice('Enter it again')).not.toBeChecked()
    await app.reviewChoice('Enter it again').check()
    await app.saveRowsButton.click()
    await app.expectTransactionCount(2)
  })

  test('saves nothing when the review is cancelled', async ({ app, api }) => {
    await app.pasteIntoEntry('2020-02-01\tdistribution\t\t5\t\n')
    await app.review.getByRole('button', { name: 'Cancel' }).click()
    await expect(app.review).toBeHidden()
    expect(await api.transactions(holding)).toEqual([])
  })
})
