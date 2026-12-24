import { CINDY, TEMPLATE_CSV } from './data.ts'
import { expect, test } from './test.ts'

/**
 * What the app should do and, in the version these tests were recorded from
 * (commit 0a8aca7), does not. `test.fail` turns red once the behaviour is
 * right: then delete that line.
 */
test.describe('known issues', () => {
  test('a tax year left empty is refused, not a blank page', async ({ app, api, page }) => {
    await app.openHolding(await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY))
    await app.taxYear.fill('')
    await app.goToStep(3)
    if (await app.runButton.isEnabled()) await app.runButton.click()
    await page.waitForTimeout(500)
    await expect(app.runButton).toBeVisible({ timeout: 1000 })
  })

  test('saved results are there again after a reload', async ({ app, api, page }) => {
    test.fail(true, 'The manual promises it, but the workspace never loads a stored calculation.')
    await app.openHolding(await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY))
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await app.calculate()
    await page.reload()
    await app.goToStep(4)
    await expect(app.noResultsMessage).toBeHidden({ timeout: 2000 })
  })

  test('a note with a comma survives export and import', async ({ app, api }) => {
    const note = 'Reinvested, per "broker" letter'
    const holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', {
      txns: [{ date: '2020-01-15', type: 'purchase', units: 1, amount: 1, notes: note }],
    })
    await app.openHolding(holding)
    await app.goToStep(2)
    await app.expectTransactionCount(1)
    await app.importTransactions((await app.exportTransactions()).bytes)
    expect((await api.transactions(holding)).map((t) => t.notes)).toEqual([note])
  })

  test('a file with no usable rows does not wipe the list', async ({ app, api }) => {
    const holding = await api.addHolding(await api.addClient('SMITH'), 'Fund')
    await app.openHolding(holding)
    await app.goToStep(2)
    await app.importTransactions(TEMPLATE_CSV)
    await app.importTransactions('name,phone\nAnn,555\nBob,556')
    expect(await api.transactions(holding)).toHaveLength(5)
  })

  test('a file that is not UTF-8 gets an explanation', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund'))
    await app.goToStep(2)
    // "配息" in Big5, as Excel saves CSV on a Traditional Chinese system.
    const big5 = Buffer.concat([
      Buffer.from('date,type,units,amount_usd,notes\n2021-06-30,distribution,,500,'),
      Buffer.from([0xb0, 0x74, 0xae, 0xa7]),
    ])
    expect(await app.importTransactions(big5)).not.toMatch(/Network Error/)
  })

  test('a double click on Add records one transaction', async ({ app, api }) => {
    const holding = await api.addHolding(await api.addClient('SMITH'), 'Fund')
    await app.openHolding(holding)
    await app.goToStep(2)
    await app.addTransaction({ date: '2021-06-30', type: 'distribution', amount: 500 }, { twice: true })
    await expect(app.noTransactionsMessage).toBeHidden()
    await app.page.waitForTimeout(500)
    expect(await api.transactions(holding)).toHaveLength(1)
  })

  test('a double click on Create makes one holding', async ({ app, api }) => {
    const client = await api.addClient('SMITH')
    await app.openClient(client)
    await app.openNewHoldingForm()
    await app.fillHolding('Fund')
    await app.submitNew({ twice: true })
    await expect(app.newForm).toBeHidden()
    await app.page.waitForTimeout(500)
    expect(await api.holdings(client)).toHaveLength(1)
  })

  test('selling more than is held is explained', async ({ app, api }) => {
    const holding = await api.addHolding(await api.addClient('SMITH'), 'Fund', {
      txns: [
        { date: '2019-06-15', type: 'purchase', units: 10, amount: 100 },
        { date: '2022-12-31', type: 'distribution', units: null, amount: 500 },
        { date: '2022-12-31', type: 'sale', units: 11, amount: 500 },
      ],
    })
    await app.openHolding(holding)
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await app.run()
    await expect(app.text(/more than|exceed|insufficient|not enough|only 10/i)).toBeVisible({ timeout: 2000 })
  })

  test('a purchase without units is explained', async ({ app, api }) => {
    const holding = await api.addHolding(await api.addClient('SMITH'), 'Fund')
    await app.openHolding(holding)
    await app.taxYear.fill('2022')
    await app.goToStep(2)
    await app.addTransaction({ date: '2019-06-15', type: 'purchase', amount: 100 })
    if (!(await app.noTransactionsMessage.isVisible())) {
      await app.goToStep(3)
      await app.run()
    }
    await expect(app.text(/units.*(required|need|must|missing)|(enter|need|missing).*units/i)).toBeVisible({ timeout: 2000 })
  })

  test('the address of a deleted client says so', async ({ app }) => {
    await app.openClient('00000000-0000-0000-0000-000000000000')
    await expect(app.text(/not found|no longer|does not exist/i)).toBeVisible({ timeout: 2000 })
  })

  test('the dashboard says so when the server cannot be reached', async ({ app, page }) => {
    await page.route('**/clients/', (route) => route.abort())
    await page.goto('/')
    await expect(app.text(/could not|couldn’t|can’t|cannot|failed|unavailable|try again/i)).toBeVisible({ timeout: 2000 })
  })

  test('no screen is wider than a phone', async ({ app, api, page }) => {
    test.fail(true, 'The workspace scrolls sideways by 60px at 390px.')
    await page.setViewportSize({ width: 390, height: 844 })
    const client = await api.addClient('CINDY')
    const holding = await api.addHolding(client, 'BOT Fund', CINDY)
    const wide: string[] = []
    const check = async (screen: string) => {
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      if (extra > 0) wide.push(`${screen}: ${extra}px`)
    }
    await app.openDashboard()
    await check('dashboard')
    await app.openClient(client)
    await app.expectClientPage('CINDY')
    await check('client')
    await app.openHolding(holding)
    await app.expectWorkspace('CINDY', 'BOT Fund')
    await app.taxYear.fill('2022')
    for (const step of [1, 2, 3] as const) {
      await app.goToStep(step)
      await check(`step ${step}`)
    }
    await app.calculate()
    await check('step 4')
    await app.goToStep(5)
    await check('step 5')
    await page.goto('/manual')
    await expect(app.manualHeading('1. Overview')).toBeVisible()
    await check('manual')
    expect(wide).toEqual([])
  })
})
