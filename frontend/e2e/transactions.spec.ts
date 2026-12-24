import type { Route } from '@playwright/test'
import { CINDY, TEMPLATE_CSV, toCsv, type Txn } from './data.ts'
import { expect, test } from './test.ts'

const EVERY_TYPE: Txn[] = [
  { date: '2017-04-03', type: 'purchase', units: 200.12345678, amount: 2000, notes: 'first buy' },
  { date: '2018-12-31', type: 'reinvestment', units: 5, amount: 55.5 },
  { date: '2020-06-01', type: 'return_of_capital', units: null, amount: 80 },
  { date: '2021-12-31', type: 'distribution', units: null, amount: 1710.07, notes: '年度配息' },
  { date: '2022-03-01', type: 'sale', units: 100, amount: 12500 },
]
const stored = (t: Txn) => ({
  txn_date: t.date,
  txn_type: t.type,
  units: t.units,
  total_value_usd: t.amount,
  notes: t.notes ?? null,
})

test.describe('transactions', () => {
  let holding: string

  test.beforeEach(async ({ app, api }) => {
    holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', { firstYear: 2017 })
    await app.openHolding(holding)
    await app.goToStep(2)
  })

  test('adds each type by hand and lists them by date', async ({ app, api }) => {
    await expect(app.noTransactionsMessage).toBeVisible()
    await expect(app.exportTransactionsButton).toBeHidden()

    // Entered newest first: the list must still be in date order.
    for (const [i, txn] of [...EVERY_TYPE].reverse().entries()) {
      await app.addTransaction(txn)
      await app.expectTransactionCount(i + 1)
    }

    expect(await app.transactions()).toEqual(EVERY_TYPE.map((t) => ({ ...t, notes: t.notes ?? '' })))
    expect((await api.transactions(holding)).map(({ txn_date, txn_type, units, total_value_usd, notes }) => ({
      txn_date, txn_type, units, total_value_usd, notes,
    }))).toEqual(EVERY_TYPE.map(stored))
  })

  test('needs a date and an amount', async ({ app, api }) => {
    await app.addTransaction({ date: '', type: 'distribution', amount: 10 })
    await app.expectTransactionCount(0)
    expect(await api.transactions(holding)).toEqual([])
  })

  test('deletes a transaction, which can be taken back', async ({ app, api }) => {
    await app.importTransactions(toCsv(EVERY_TYPE))
    await app.expectTransactionCount(5)

    expect(await app.deleteTransaction('2020-06-01', 'no')).toContain('Deleted return of capital of 2020-06-01, 80.00')
    await app.expectTransactionCount(5)
    expect(await api.transactions(holding)).toHaveLength(5)

    await app.deleteTransaction('2020-06-01', 'yes')
    await app.expectTransactionCount(4)
    await expect.poll(async () => (await api.transactions(holding)).map((t) => t.txn_date)).not.toContain('2020-06-01')
  })

  test('downloads a template that imports as it is', async ({ app }) => {
    const template = await app.downloadTemplate()
    expect(template.name).toBe('pfic_transactions_template.csv')
    expect(template.text.trim()).toBe(TEMPLATE_CSV)

    expect(await app.importTransactions(template.bytes, template.name)).toMatch(/Imported 5 rows/)
    await app.expectTransactionCount(5)
    expect(await app.transactions()).toEqual([
      { date: '2020-01-15', type: 'purchase', units: 100, amount: 10000, notes: 'Initial purchase' },
      { date: '2021-06-30', type: 'distribution', units: null, amount: 500, notes: 'Annual distribution' },
      { date: '2022-06-30', type: 'distribution', units: null, amount: 800, notes: 'Annual distribution' },
      { date: '2023-06-30', type: 'distribution', units: null, amount: 2500, notes: 'Current year distribution' },
      { date: '2024-12-31', type: 'sale', units: 100, amount: 18000, notes: 'Full exit' },
    ])
  })

  test('an import replaces what was there', async ({ app }) => {
    await app.importTransactions(TEMPLATE_CSV)
    await app.expectTransactionCount(5)
    await app.importTransactions(toCsv(EVERY_TYPE.slice(0, 2)))
    await app.expectTransactionCount(2)
    expect((await app.transactions()).map((t) => t.date)).toEqual(['2017-04-03', '2018-12-31'])
  })

  test('imports good rows and reports the rows it skipped', async ({ app }) => {
    const message = await app.importTransactions(
      ['Date,Type,Shares,Amount', '2020-01-15,Purchase,10,100', '2021-01-15,gift,1,1', 'soon,distribution,,5'].join('\n'),
    )
    expect(message).toMatch(/Imported 1 row/)
    expect(message).toMatch(/2 skipped/)
    expect(message).toMatch(/Row 3.*gift/)
    await app.expectTransactionCount(1)
  })

  test('says so when the file is empty, and keeps the list', async ({ app, api }) => {
    await app.importTransactions(TEMPLATE_CSV)
    await app.expectTransactionCount(5)
    expect(await app.importTransactions('')).toMatch(/failed.*empty/)
    expect(await api.transactions(holding)).toHaveLength(5)
  })

  test('exports the list as CSV, and the export imports again unchanged', async ({ app, api }) => {
    await app.importTransactions(toCsv(CINDY.txns))
    await app.expectTransactionCount(8)
    const before = (await api.transactions(holding)).map((t) => ({ ...t, id: '', notes: t.notes || null }))

    const file = await app.exportTransactions()
    expect(file.name).toMatch(/^transactions_.+\.csv$/)
    expect(file.name).toContain(holding)
    const lines = file.text.trim().split(/\r?\n/)
    expect(lines).toHaveLength(9)
    expect(lines[0]).toBe('date,type,units,amount_usd,notes')
    expect(lines[1]).toBe('2015-09-15,purchase,996.819,9400,')
    expect(lines[5]).toBe('2022-12-31,distribution,,18013.71,')

    await app.importTransactions(file.bytes, file.name)
    await app.expectTransactionCount(8)
    const after = (await api.transactions(holding)).map((t) => ({ ...t, id: '', notes: t.notes || null }))
    expect(after).toEqual(before)
  })
})

test.describe('before a CSV file replaces the list', () => {
  const PREVIEW = '**/holdings/*/transactions/csv-preview'
  const IMPORT = '**/holdings/*/transactions/csv-import'
  const cors = { 'access-control-allow-origin': '*' }
  const HEAD = 'date,type,units,amount_usd,notes'
  const ONE_GOOD_FOUR_BAD = [
    HEAD,
    '2020-01-15,purchase,10,100,',
    '2021-01-15,gift,1,1,',
    'soon,distribution,,5,',
    '2021-02-01,distribution,,,',
    '2021-03-01,distribution,,x,',
  ].join('\n')
  let holding: string

  test.beforeEach(async ({ app, api }) => {
    holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', { txns: EVERY_TYPE })
    await app.openHolding(holding)
    await app.goToStep(2)
    await app.expectTransactionCount(5)
  })

  test('asks with the true numbers, and "no" keeps the old rows', async ({ app, api }) => {
    const before = await api.transactions(holding)
    const question = await app.importAnswering(ONE_GOOD_FOUR_BAD, 'no', 'new.csv')
    const [first, second, ...more] = question.split('\n')
    expect(first).toBe('Replace the 5 transactions of this holding with 1 row from new.csv?')
    expect(second).toMatch(/^4 rows will be left out: Row 3: .*gift/)
    expect(question).toMatch(/Row 4: .*soon/)
    expect(question).toMatch(/Row 5: .*amount is empty/)
    expect(question).not.toContain('Row 6')
    expect(more.length).toBe(2)

    await expect(app.importOutcome).toBeHidden()
    await expect(app.csvInput).toHaveValue('') // so that the same file can be chosen again
    await app.expectTransactionCount(5)
    expect(await api.transactions(holding)).toEqual(before)

    await app.importAnswering(ONE_GOOD_FOUR_BAD, 'yes', 'new.csv')
    await expect(app.importOutcome).toHaveText(/Imported 1 rows, 4 skipped/)
    await app.expectTransactionCount(1)
  })

  test('asks again when the list changed while the question was open', async ({ app, api, page }) => {
    const questions: string[] = []
    page.on('dialog', async (dialog) => {
      questions.push(dialog.message())
      if (questions.length > 1) return dialog.dismiss()
      await api.addTransaction(holding, { date: '2022-05-05', type: 'distribution', units: null, amount: 7 })
      await dialog.accept()
    })
    await app.chooseCsv(toCsv(EVERY_TYPE.slice(0, 2)))
    await expect.poll(() => questions.length).toBe(2)
    expect(questions[0]).toContain('Replace the 5 transactions')
    expect(questions[1]).toContain('Replace the 6 transactions')
    await app.expectTransactionCount(6)
    expect(await api.transactions(holding)).toHaveLength(6)
  })

  test('a web page instead of the preview stops the import', async ({ app, api, page }) => {
    let imports = 0
    page.on('request', (r) => { if (r.url().endsWith('/csv-import')) imports += 1 })
    await page.route(PREVIEW, (route) => route.fulfill({ status: 200, headers: cors, contentType: 'text/html', body: '<h1>Starting</h1>' }))
    await app.chooseCsv(toCsv(EVERY_TYPE.slice(0, 2)))
    await expect(app.importOutcome).toHaveText(/Import failed: .*could not be read/)
    expect(imports).toBe(0)
    await app.expectTransactionCount(5)
    expect(await api.transactions(holding)).toHaveLength(5)
  })

  test('an import that fails after the preview loses nothing', async ({ app, api, page }) => {
    await page.route(IMPORT, (route) => route.fulfill({ status: 500, headers: cors, json: { detail: 'Internal server error' } }))
    const before = await api.transactions(holding)
    expect(await app.importTransactions(toCsv(EVERY_TYPE.slice(0, 2)))).toMatch(/Import failed: Internal server error/)
    await app.expectTransactionCount(5)
    expect(await api.transactions(holding)).toEqual(before)
  })

  test('a second file cannot be started while one is being imported', async ({ app, page }) => {
    let release = () => {}
    const held = new Promise<void>((done) => { release = done })
    await page.route(IMPORT, async (route) => { await held; await route.continue() })
    await app.importAnswering(toCsv(EVERY_TYPE.slice(0, 2)), 'yes')
    await expect(app.uploadButton).toBeDisabled()
    release()
    await expect(app.importOutcome).toHaveText(/Imported 2 rows/)
    await expect(app.uploadButton).toBeEnabled()
  })

  test('a note with quotes and a line break survives export and import', async ({ app, api }) => {
    const note = '"A" class shares\nsecond line'
    await api.addTransaction(holding, { date: '2023-01-01', type: 'distribution', units: null, amount: 1, notes: note })
    await app.openHolding(holding)
    await app.goToStep(2)
    await app.expectTransactionCount(6)
    expect(await app.importTransactions((await app.exportTransactions()).bytes)).toMatch(/Imported 6 rows/)
    expect((await api.transactions(holding)).map((t) => t.notes)).toContain(note)
  })
})

test.describe('when the transactions cannot be loaded', () => {
  const LIST = '**/holdings/*/transactions/'
  const cors = { 'access-control-allow-origin': '*' }
  const page502 = '<!doctype html><title>502</title><h1>Bad gateway</h1>'

  const failures: [string, (route: Route) => Promise<void>, RegExp][] = [
    ['the request fails', (route) => route.abort(), /The server did not answer/],
    ['the server reports an error', (route) => route.fulfill({ status: 500, headers: cors, json: { detail: 'Internal server error' } }), /Internal server error/],
    ['the server sends a gateway page', (route) => route.fulfill({ status: 502, headers: cors, contentType: 'text/html', body: page502 }), /\(error 502\)/],
    ['a web page comes instead of data', (route) => route.fulfill({ status: 200, headers: cors, contentType: 'text/html', body: page502 }), /could not be read/],
  ]

  for (const [name, answer, message] of failures) {
    test(`${name}: Retry is offered and the holding does not look empty`, async ({ app, api, page }) => {
      const holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', { txns: EVERY_TYPE })
      await page.route(LIST, answer)
      await app.openHolding(holding)
      await app.openStepTab(2)
      await expect(app.retryButton).toBeVisible()
      await expect(app.text(message)).toBeVisible()
      await expect(app.uploadButton).toBeHidden()
      await expect(app.noTransactionsMessage).toBeHidden()
      await app.openStepTab(3)
      await expect(app.runButton).toBeHidden()

      await page.unroute(LIST)
      await app.retryButton.click()
      await app.goToStep(2)
      await app.expectTransactionCount(EVERY_TYPE.length)
    })
  }

  test('no answer yet: it says it is loading, not that there is nothing', async ({ app, api, page }) => {
    const holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', { txns: EVERY_TYPE })
    await page.route(LIST, () => {})
    await app.openHolding(holding)
    await app.openStepTab(2)
    await expect(app.loadingMessage).toBeVisible()
    await expect(app.uploadButton).toBeHidden()
    await expect(app.noTransactionsMessage).toBeHidden()
  })

  test('a holding that no longer exists says so', async ({ app }) => {
    await app.openHolding('00000000-0000-0000-0000-000000000000')
    await expect(app.text('This holding no longer exists.')).toBeVisible()
    await expect(app.retryButton).toBeHidden()
  })
})
