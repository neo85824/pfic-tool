import type { Page } from '@playwright/test'
import { CINDY } from './data.ts'
import { expect, test } from './test.ts'

/** A failed request says what happened; nothing goes white. */
const cors = { 'access-control-allow-origin': '*' }
const html = { status: 200, headers: cors, contentType: 'text/html', body: '<!doctype html><h1>Starting…</h1>' }
const SILENT = /The server did not answer/

test.describe('failed requests', () => {
  let holding: string

  test.beforeEach(async ({ app, api }) => {
    holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', CINDY)
    await app.openHolding(holding)
    await app.taxYear.fill('2022')
  })

  test('a delete that fails is reported and the row stays', async ({ app, page }) => {
    await app.goToStep(2)
    await page.route('**/transactions/*', (route) => route.abort())
    await app.deleteTransaction('2025-12-31', 'yes')
    await expect(app.text(SILENT)).toBeVisible()
    await app.expectTransactionCount(CINDY.txns.length)
  })

  test('a list that cannot be re-read after adding is not reported as a failed add', async ({ app, api, page }) => {
    await app.goToStep(2)
    await page.route('**/transactions/', (route) => (route.request().method() === 'GET' ? route.abort() : route.continue()))
    await app.addTransaction({ date: '2021-06-30', type: 'distribution', amount: 5 })
    await expect(app.retryButton).toBeVisible()
    await expect(app.text('Failed to add transaction')).toBeHidden()
    expect(await api.transactions(holding)).toHaveLength(CINDY.txns.length + 1)
  })

  test('a validation error is shown as a sentence', async ({ app }) => {
    await app.goToStep(2)
    await app.addTransaction({ date: '2021-06-30', type: 'distribution', amount: 1e15 })
    await expect(app.text(/^Amount: /)).toBeVisible()
    await app.expectTransactionCount(CINDY.txns.length)
  })

  for (const [name, path] of [['calculation', '**/calculate']] as const) {
    test(`a ${name} answered with a web page or not at all says so`, async ({ app, page }) => {
      await app.goToStep(3)
      await page.route(path, (route) => route.fulfill(html))
      await app.runButton.click()
      await expect(app.text(/could not be read/)).toBeVisible()
      await app.expectStep(3)

      await page.unroute(path)
      await page.route(path, (route) => route.abort())
      await app.runButton.click()
      await expect(app.text(SILENT)).toBeVisible()
      await expect(app.runButton).toBeEnabled()
    })
  }

  test('an export answered with a web page or not at all says so', async ({ app, page }) => {
    await app.goToStep(3)
    await app.calculate()
    await app.goToStep(5)
    await page.route('**/export/pdf', (route) => route.fulfill(html))
    await app.exportButton('pdf').click()
    await expect(app.text(/web page instead of the file/)).toBeVisible()

    await page.unroute('**/export/pdf')
    await page.route('**/export/pdf', (route) => route.abort())
    await app.exportButton('pdf').click()
    await expect(app.text(SILENT)).toBeVisible()
  })

  test('an import answered with a web page does not claim success', async ({ app, page }) => {
    await app.goToStep(2)
    await page.route('**/csv-import', (route) => route.fulfill(html))
    expect(await app.importTransactions('date,type,units,amount_usd\n2020-01-15,purchase,1,1\n')).toMatch(/^Import failed/)
  })
})

test('a screen that cannot be drawn offers a way back instead of going white', async ({ page }) => {
  await page.route('**/clients/', (route) => route.fulfill({ headers: cors, json: [null] }))
  await page.goto('/')
  await expect(page.getByText('Something went wrong on this page.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reload' })).toBeVisible()
  await page.unroute('**/clients/')
  await page.getByRole('link', { name: 'Back to clients' }).click()
  await expect(page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
})

test.describe('forms sent twice', () => {
  /** Holds every POST until released, and counts them. */
  async function holdPosts(page: Page, path: string) {
    let posts = 0
    let release = () => {}
    const held = new Promise<void>((done) => { release = done })
    await page.route(path, async (route) => {
      if (route.request().method() === 'POST') {
        posts += 1
        await held
      }
      await route.continue()
    })
    return { release: () => release(), posts: () => posts }
  }

  test('Enter twice creates one client', async ({ app, api, page }) => {
    await app.openDashboard()
    const api_ = await holdPosts(page, '**/clients/')
    await app.openNewClientForm()
    await app.fillClient('ONCE')
    await app.pressEnterTwice(/^Client Code/)
    await page.waitForTimeout(300)
    api_.release()
    await expect(app.record('ONCE')).toBeVisible()
    expect(api_.posts()).toBe(1)
    expect(await api.clients()).toHaveLength(1)
  })

  test('Enter twice creates one holding', async ({ app, api, page }) => {
    const client = await api.addClient('SMITH')
    await app.openClient(client)
    await app.expectClientPage('SMITH')
    const api_ = await holdPosts(page, '**/holdings/')
    await app.openNewHoldingForm()
    await app.fillHolding('Fund')
    await app.pressEnterTwice(/^PFIC Name/)
    await page.waitForTimeout(300)
    api_.release()
    await expect(app.record('Fund')).toBeVisible()
    expect(api_.posts()).toBe(1)
    expect(await api.holdings(client)).toHaveLength(1)
  })

  test('Enter twice adds one transaction', async ({ app, api, page }) => {
    const holding = await api.addHolding(await api.addClient('SMITH'), 'Fund')
    await app.openHolding(holding)
    await app.goToStep(2)
    const api_ = await holdPosts(page, '**/transactions/')
    await app.fillTransaction({ date: '2021-06-30', type: 'distribution', amount: 500 })
    await app.pressEnterTwice(/^Amount USD/)
    await page.waitForTimeout(300)
    api_.release()
    await app.expectTransactionCount(1)
    expect(api_.posts()).toBe(1)
    expect(await api.transactions(holding)).toHaveLength(1)
  })
})

test.describe('lists that cannot be read or changed', () => {
  const pages = [
    ['dashboard', '**/clients/', '/'],
    ['client page', '**/holdings/', '/clients/ID'],
  ] as const

  for (const [name, path, address] of pages) {
    test(`the ${name} answered with a web page offers Retry`, async ({ app, api, page }) => {
      const client = await api.addClient('SMITH')
      await api.addHolding(client, 'Fund')
      await page.route(path, (route) => route.fulfill(html))
      await page.goto(address.replace('ID', client))
      await expect(app.text(/could not be read/)).toBeVisible()
      await expect(app.loadingMessage).toBeHidden()
      await expect(app.noClientsMessage).toBeHidden()
      await expect(app.noHoldingsMessage).toBeHidden()

      await page.unroute(path)
      await app.retryButton.click()
      await expect(app.record(name === 'dashboard' ? 'SMITH' : 'Fund')).toBeVisible()
    })
  }

  test('a new client answered with a web page keeps the form and says so', async ({ app, page }) => {
    await app.openDashboard()
    await page.route('**/clients/', (route) => (route.request().method() === 'POST' ? route.fulfill(html) : route.continue()))
    await app.createClient('LOST')
    await expect(app.text('Failed to create client')).toBeVisible()
    await expect(app.newForm).toBeVisible()
  })

  test('a partly failed delete of clients keeps the failed one selected', async ({ app, api, page }) => {
    const ids = [] as string[]
    for (const code of ['A', 'B', 'C']) ids.push(await api.addClient(code))
    await page.route(`**/clients/${ids[1]}`, (route) =>
      route.request().method() === 'DELETE' ? route.fulfill({ status: 500, headers: cors, json: { detail: 'Internal server error' } }) : route.continue())
    await app.openDashboard()
    await app.startSelecting()
    await app.toggleAll()
    await app.deleteSelected('yes')
    await expect(app.text('2 deleted, 1 could not be deleted.')).toBeVisible()
    expect(await app.recordNames()).toEqual(['B'])
    expect(await app.selectedCount()).toBe(1)
    expect((await api.clients()).map((c) => c.client_code)).toEqual(['B'])
  })

  test('a partly failed delete of holdings keeps the failed one selected', async ({ app, api, page }) => {
    const client = await api.addClient('SMITH')
    const ids = [] as string[]
    for (const name of ['A', 'B', 'C']) ids.push(await api.addHolding(client, name))
    await page.route(`**/holdings/${ids[1]}`, (route) =>
      route.request().method() === 'DELETE' ? route.abort() : route.continue())
    await app.openClient(client)
    await app.startSelecting()
    await app.toggleAll()
    await app.deleteSelected('yes')
    await expect(app.text('2 deleted, 1 could not be deleted.')).toBeVisible()
    expect(await app.recordNames()).toEqual(['B'])
    expect(await app.selectedCount()).toBe(1)
    expect((await api.holdings(client)).map((h) => h.pfic_name)).toEqual(['B'])
  })

  test('a delete whose answer is lost is not reported as failed', async ({ app, api, page }) => {
    for (const code of ['A', 'B']) await api.addClient(code)
    await page.route('**/clients/*', async (route) => {
      if (route.request().method() !== 'DELETE') return route.continue()
      await route.fetch() // the server does delete
      await route.abort() // and the page never hears of it
    })
    await app.openDashboard()
    await app.startSelecting()
    await app.toggleAll()
    await app.deleteSelected('yes')
    await expect(app.noClientsMessage).toBeVisible()
    await expect(app.text(/could not be deleted|did not answer/)).toBeHidden()
  })

  test('deleting one client or holding that fails is reported', async ({ app, api, page }) => {
    const client = await api.addClient('SMITH')
    await api.addHolding(client, 'Fund')
    await page.route(/\/(clients|holdings)\/[^/]+$/, (route) =>
      route.request().method() === 'DELETE' ? route.fulfill({ status: 500, headers: cors, json: { detail: 'Disk is full' } }) : route.continue())
    await app.openDashboard()
    await app.deleteRecord('SMITH', 'yes')
    await expect(app.text('Disk is full')).toBeVisible()
    await expect(app.record('SMITH')).toBeVisible()

    await app.openRecord('SMITH')
    await app.deleteRecord('Fund', 'yes')
    await expect(app.text('Disk is full')).toBeVisible()
    await expect(app.record('Fund')).toBeVisible()
  })

  test('a failed rename is reported once', async ({ app, api, page }) => {
    await api.addClient('ONE')
    await api.addClient('TWO')
    await app.openDashboard()
    const alerts: string[] = []
    page.on('dialog', (dialog) => { alerts.push(dialog.message()); dialog.accept() })
    await app.renameRecord('TWO', 'ONE')
    await expect.poll(() => alerts.length).toBeGreaterThan(0)
    await page.waitForTimeout(500)
    expect(alerts).toEqual(['Client code already exists'])
  })
})

test.describe('no answer to an add or an import', () => {
  const UNSURE = 'No answer from the server. It may still have been saved: check the list before trying again.'
  const ROW = { date: '2021-06-30', type: 'distribution', amount: 500 } as const
  const CSV = 'date,type,units,amount_usd\n2020-01-15,purchase,1,1\n'
  let holding: string

  test.beforeEach(async ({ app, api }) => {
    holding = await api.addHolding(await api.addClient('SMITH'), 'Fund')
    await app.openHolding(holding)
    await app.goToStep(2)
    await expect(app.noTransactionsMessage).toBeVisible()
  })

  /** The server does the work; the page never hears of it. */
  const loseTheAnswer = (page: Page, path: string) =>
    page.route(path, async (route) => {
      if (route.request().method() !== 'POST') return route.continue()
      await route.fetch()
      await route.abort()
    })

  test('an add whose answer is lost says so and shows the list again', async ({ app, api, page }) => {
    await loseTheAnswer(page, '**/transactions/')
    await app.addTransaction(ROW)
    await expect(app.text(UNSURE)).toBeVisible()
    await app.expectTransactionCount(1)
    await expect(app.text(/Nothing you entered has been lost/)).toBeHidden()
    expect(await api.transactions(holding)).toHaveLength(1)
  })

  test('an import whose answer is lost says so and shows the list again', async ({ app, api, page }) => {
    await loseTheAnswer(page, '**/csv-import')
    await app.chooseCsv(CSV)
    await expect(app.text(UNSURE)).toBeVisible()
    await app.expectTransactionCount(1)
    await expect(app.importOutcome).toBeHidden()
    expect(await api.transactions(holding)).toHaveLength(1)
  })

  test('a gateway error counts as no answer', async ({ app, page }) => {
    await page.route('**/transactions/', (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 502, headers: cors, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })
        : route.continue())
    await app.addTransaction(ROW)
    await expect(app.text(UNSURE)).toBeVisible()
  })

  test('when the list cannot be read either, nothing claims that nothing was lost', async ({ app, page }) => {
    await page.route('**/transactions/', (route) => route.abort())
    await app.addTransaction(ROW)
    await expect(app.text(UNSURE)).toBeVisible()
    await expect(app.retryButton).toBeVisible()
    await expect(app.text(/Nothing you entered has been lost/)).toBeHidden()
  })
})

