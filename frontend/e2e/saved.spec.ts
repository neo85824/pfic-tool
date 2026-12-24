import type { Page, Route } from '@playwright/test'
import type { Api } from './api.ts'
import type { App } from './app.ts'
import { CINDY } from './data.ts'
import { expect, test } from './test.ts'

/** A stored result comes back, and says when the transactions have changed since. */
const cors = { 'access-control-allow-origin': '*' }
const SAVED = (year: number) => `**/calculations/${year}`
const EXTRA = { date: '2021-03-01', type: 'distribution', units: null, amount: 7 } as const

/** Holds matching requests until release() is called. `waiting` resolves when the first one arrives. */
async function hold(page: Page, url: string, pass: (route: Route) => Promise<void> = (route) => route.continue()) {
  let release!: () => void
  let arrived!: () => void
  const released = new Promise<void>((r) => { release = r })
  const waiting = new Promise<void>((r) => { arrived = r })
  await page.route(url, async (route) => {
    arrived()
    await released
    await pass(route)
  })
  return { waiting, release }
}

/** The server does the work at once; the page gets the answer only after release(). */
async function holdAnswer(page: Page, url: string) {
  let release!: () => void
  let done!: () => void
  const released = new Promise<void>((r) => { release = r })
  const served = new Promise<void>((r) => { done = r })
  await page.route(url, async (route) => {
    const response = await route.fetch()
    done()
    await released
    await route.fulfill({ response })
  })
  return { served, release }
}

let holding: string

test.beforeEach(async ({ app, api }) => {
  holding = await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY)
  await app.openHolding(holding)
  await app.taxYear.fill('2022')
})

async function calculated(app: App) {
  await app.goToStep(3)
  return app.calculate()
}

async function exportsEnabled(app: App, enabled: boolean) {
  for (const type of ['pdf', 'line16a', 'excel'] as const) {
    await expect(app.exportButton(type)).toBeEnabled({ enabled })
  }
}

test('a saved result comes back after a reload, ready to export', async ({ app, page }) => {
  await calculated(app)
  const before = await app.results()

  await page.reload()
  await app.goToStep(5)
  await exportsEnabled(app, true)
  await expect(app.staleNote).toBeHidden()
  await app.goToStep(4)
  expect(await app.results()).toEqual(before)
  await expect(app.staleNote).toBeHidden()
})

test('each tax year shows its own saved result, or names the year of the one shown', async ({ app, api, page }) => {
  await api.calculate(holding, 2022)
  await api.calculate(holding, 2023)
  await app.goToStep(4)
  await expect(app.resultPeriod).toHaveText(/→ 2022$/)
  await expect(app.otherYearNote).toBeHidden()

  for (const [year, shown, note] of [
    ['2023', 2023, null],
    ['2021', 2023, 'This is the result for tax year 2023. There is none for 2021 yet.'],
    ['2022', 2022, null],
  ] as const) {
    await app.goToStep(1)
    await app.taxYear.fill(year)
    await app.goToStep(4)
    await expect(app.resultPeriod).toHaveText(new RegExp(`→ ${shown}$`))
    if (note) await expect(app.otherYearNote).toHaveText(note)
    else await expect(app.otherYearNote).toBeHidden()
  }

  // After a reload there is nothing to carry over.
  await app.goToStep(1)
  await app.taxYear.fill('2021')
  await page.reload()
  await app.goToStep(4)
  await expect(app.noResultsMessage).toBeVisible()
})

test('an empty tax year keeps the result, under its own year', async ({ app, api, page }) => {
  await calculated(app)
  await app.goToStep(1)
  await app.taxYear.fill('')
  await app.goToStep(4)
  await expect(app.otherYearNote).toHaveText('This is the result for tax year 2022.')

  // With nothing calculated, it asks for a year.
  await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund', CINDY))
  await app.taxYear.fill('')
  await app.openStepTab(4)
  await expect(page.getByRole('main').getByText('Enter a tax year from 1987 to 2099.')).toBeVisible()
  await expect(app.resultHeading).toBeHidden()
  await app.openStepTab(5)
  await exportsEnabled(app, false)
})

test('another year’s result that is out of date says how to recalculate it', async ({ app }) => {
  await calculated(app)
  await app.goToStep(2)
  await app.addTransaction(EXTRA)
  await app.expectTransactionCount(9)
  await app.goToStep(1)
  await app.taxYear.fill('2021')
  await app.goToStep(4)
  await expect(app.staleNote).toContainText('Select 2022 in step 1 to recalculate it.')
  await expect(app.recalculateButton).toBeHidden()
})

test('a late answer for a year that is no longer selected is ignored', async ({ app, api, page }) => {
  await api.calculate(holding, 2022)
  await api.calculate(holding, 2023)
  await app.taxYear.fill('2021')
  const slow = await hold(page, SAVED(2022))
  await app.taxYear.fill('2022')
  await slow.waiting
  await app.taxYear.fill('2023')
  await app.goToStep(4)
  await expect(app.resultPeriod).toHaveText(/→ 2023$/)

  const late = page.waitForResponse(SAVED(2022))
  slow.release()
  await (await late).finished()
  await page.waitForTimeout(300)
  await expect(app.resultPeriod).toHaveText(/→ 2023$/)
})

test('a calculation that answers after the year changed does not take over the page', async ({ app, page }) => {
  await app.goToStep(3)
  const slow = await holdAnswer(page, '**/calculate')
  await app.runButton.click()
  await slow.served
  await app.goToStep(1)
  await app.taxYear.fill('2023')

  const late = page.waitForResponse('**/calculate')
  slow.release()
  await (await late).finished()
  await page.waitForTimeout(300)
  await app.expectStep(1)
  await app.goToStep(4)
  await expect(app.noResultsMessage).toBeVisible()

  await app.goToStep(1)
  await app.taxYear.fill('2022')
  await app.goToStep(4)
  await expect(app.resultPeriod).toHaveText(/→ 2022$/)
})

test('a result that was still being calculated at a reload appears when asked for again', async ({ app, api, page }) => {
  await app.goToStep(3)
  const slow = await hold(page, '**/calculate', (route) => route.abort())
  await app.runButton.click()
  await slow.waiting
  await page.reload()
  slow.release()
  await app.goToStep(4)
  await expect(app.noResultsMessage).toBeVisible()

  await api.calculate(holding, 2022) // the server finishes the first request
  await app.goToStep(3)
  await app.goToStep(4)
  await expect(app.resultPeriod).toHaveText(/→ 2022$/)
})

const CHANGES: [string, (app: App) => Promise<unknown>, number][] = [
  ['adding', (app) => app.addTransaction(EXTRA), 9],
  ['deleting', (app) => app.deleteTransaction('2019-12-31', 'yes'), 7],
  ['importing', (app) => app.importTransactions('date,type,units,amount_usd,notes\n2015-09-15,purchase,10,100,\n2022-12-31,distribution,,500,'), 2],
]

for (const [name, change, count] of CHANGES) {
  test(`${name} a transaction marks the result at once, and Recalculate clears the mark`, async ({ app, page }) => {
    await calculated(app)
    const before = await app.results()
    await app.goToStep(2)
    // The server is not asked again until later: the mark is the page's own.
    const slow = await hold(page, SAVED(2022))
    await change(app)
    await app.expectTransactionCount(count)
    await app.goToStep(4)
    await expect(app.staleNote).toBeVisible()
    await app.goToStep(5)
    await expect(app.staleNote).toBeVisible()
    await exportsEnabled(app, true)

    slow.release()
    await app.goToStep(4)
    await expect(app.staleNote).toBeVisible()
    const answer = page.waitForResponse('**/calculate')
    await app.recalculateButton.click()
    expect((await answer).status()).toBe(200)
    await expect(app.staleNote).toBeHidden()
    expect(await app.results()).not.toEqual(before)
  })
}

async function changedElsewhere(api: Api) {
  await api.addTransaction(holding, EXTRA)
}

test('a change made elsewhere is noticed when the results are opened, and after a reload', async ({ app, api, page }) => {
  await calculated(app)
  await app.goToStep(2)
  await changedElsewhere(api)
  await app.goToStep(4)
  await expect(app.staleNote).toBeVisible()

  await page.reload()
  await app.goToStep(5)
  await expect(app.staleNote).toBeVisible()
})

test('a change made elsewhere while this page calculates is noticed at the next look', async ({ app, api, page }) => {
  await app.goToStep(3)
  const slow = await holdAnswer(page, '**/calculate')
  await app.runButton.click()
  await slow.served
  await changedElsewhere(api)
  slow.release()
  await expect(app.resultHeading).toBeVisible()
  await app.goToStep(3)
  await app.goToStep(4)
  await expect(app.staleNote).toBeVisible()
})

test('a change made here while the calculation is under way marks its answer', async ({ app, page }) => {
  await app.goToStep(3)
  const slow = await holdAnswer(page, '**/calculate')
  await app.runButton.click()
  await slow.served
  await app.goToStep(2)
  await app.addTransaction(EXTRA)
  await app.expectTransactionCount(9)

  slow.release()
  await expect(app.resultHeading).toBeVisible()
  await expect(app.staleNote).toBeVisible()
})

test('a saved result that cannot be loaded is not shown as missing', async ({ app, page }) => {
  await calculated(app)
  await page.route(SAVED(2022), (route) => route.fulfill({ status: 500, headers: cors, json: { detail: 'Internal server error' } }))
  await page.reload()
  await app.openStepTab(4)
  await expect(app.savedResultError).toHaveText(/Internal server error/)
  await expect(app.noResultsMessage).toBeHidden()
  await app.openStepTab(5)
  await expect(app.savedResultError).toBeVisible()
  await expect(page.getByText(/No calculation results yet/)).toBeHidden()
  await exportsEnabled(app, false)

  // A page instead of an answer is a failure too.
  await page.unroute(SAVED(2022))
  await page.route(SAVED(2022), (route) => route.fulfill({ status: 200, headers: cors, contentType: 'text/html', body: '<h1>Starting</h1>' }))
  await app.retryButton.click()
  await expect(app.savedResultError).toHaveText(/could not be read/)

  await page.unroute(SAVED(2022))
  await app.retryButton.click()
  await exportsEnabled(app, true)
  await app.goToStep(4)
  await expect(app.resultPeriod).toHaveText(/→ 2022$/)
})

test('a result saved by an earlier version is marked only after a change made here', async ({ app, page }) => {
  await calculated(app)
  await page.route(SAVED(2022), async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), stale: null } })
  })
  await page.reload()
  await app.goToStep(4)
  await expect(app.resultHeading).toBeVisible()
  await expect(app.staleNote).toBeHidden()

  await app.goToStep(2)
  await app.addTransaction(EXTRA)
  await app.expectTransactionCount(9)
  await app.goToStep(4)
  await expect(app.staleNote).toBeVisible()
})

/** A transaction counts from the year it happens: the 2022 result does not read later rows. */
const LATER = { date: '2024-03-01', type: 'distribution', units: null, amount: 7 } as const
const rowsAsCsv = (extra: string) => ['date,type,units,amount_usd,notes',
  ...CINDY.txns.map((t) => `${t.date},${t.type},${t.units ?? ''},${t.amount},`), extra].join('\n')

for (const [who, stale] of [['the server can compare', undefined], ['saved by an earlier version', null]] as const) {
  test(`changes dated after the tax year leave a result ${who} current`, async ({ app, api, page }) => {
    await calculated(app)
    if (stale === null) {
      await page.route(SAVED(2022), async (route) => {
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...(await response.json()), stale } })
      })
      await page.reload()
    }
    await app.goToStep(4)
    await expect(app.resultHeading).toBeVisible()
    const current = async () => {
      await app.goToStep(4)
      await expect(app.staleNote).toBeHidden()
      await app.goToStep(2)
    }
    await app.goToStep(2)

    // The page decides before the server has been asked again.
    const slow = await hold(page, SAVED(2022))
    await app.addTransaction(LATER)
    await app.expectTransactionCount(9)
    await current()
    await app.editTransaction('2024-03-01')
    await app.editField('date').fill('2023-01-01')
    await app.saveEditButton.click()
    await expect(app.rowEditor).toHaveCount(0)
    await current()
    await app.deleteTransaction('2025-12-31', 'no') // while it can still be undone
    await app.deleteTransaction('2025-12-31', 'yes')
    await expect.poll(async () => (await api.transactions(holding)).length).toBe(8)
    await current()
    slow.release()
    await current()

    await app.importTransactions(rowsAsCsv('2024-03-01,distribution,,7,\n2023-01-01,distribution,,7,\n2026-02-02,distribution,,9,'))
    await app.expectTransactionCount(11)
    await current()

    // Into the tax year from after it: now the result has not read this row.
    await app.editTransaction('2023-01-01')
    await app.editField('date').fill('2022-12-31')
    await app.saveEditButton.click()
    await expect(app.rowEditor).toHaveCount(0)
    await app.goToStep(4)
    await expect(app.staleNote).toBeVisible()
  })
}

test('a row moved out of the tax year marks the result of an earlier version', async ({ app, page }) => {
  await calculated(app)
  await page.route(SAVED(2022), async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), stale: null } })
  })
  await page.reload()
  await app.goToStep(2)
  await app.editTransaction('2021-12-31')
  await app.editField('date').fill('2023-06-30')
  await app.saveEditButton.click()
  await expect(app.rowEditor).toHaveCount(0)
  await app.goToStep(4)
  await expect(app.staleNote).toBeVisible()
})

test('on a phone the warning and its button fit the screen', async ({ app, api, page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await calculated(app)
  await changedElsewhere(api)
  await page.reload()
  for (const step of [4, 5] as const) {
    await app.goToStep(step)
    for (const part of [app.staleNote, app.recalculateButton]) {
      await expect(part).toBeVisible()
      const box = (await part.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(390)
    }
  }
})

test('Recalculate says so when it would use another interest date', async ({ app, api }) => {
  await app.goToStep(3)
  await app.interestDate.fill('2026-10-14')
  await app.calculate()
  await app.goToStep(1)
  await app.taxYear.fill('2021')
  await app.taxYear.fill('2022') // the interest date is back at April 15
  await changedElsewhere(api)
  await app.goToStep(4)
  await expect(app.staleNote).toContainText('Recalculating uses interest through April 15, 2023.')
})
