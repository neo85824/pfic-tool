import { CINDY } from './data.ts'
import { expectedResults } from './expected.ts'
import { expect, test } from './test.ts'

/** The whole job, only through the screens. Also run at phone size. */
test('from an empty dashboard to the filed documents', async ({ app, api }) => {
  test.setTimeout(60_000)

  await app.openDashboard()
  await expect(app.noClientsMessage).toBeVisible()
  await app.createClient('CINDY', 2015)
  await app.openRecord('CINDY')
  await app.expectClientPage('CINDY')

  await expect(app.noHoldingsMessage).toBeVisible()
  await app.createHolding('BOT Fund', 2015, 'REF-77')
  await app.openRecord('BOT Fund')
  await app.expectWorkspace('CINDY', 'BOT Fund')

  await app.expectStep(1)
  await app.taxYear.fill('2022')
  await app.next()

  await app.expectStep(2)
  await app.expectTransactionCount(0)
  for (const [i, txn] of CINDY.txns.entries()) {
    await app.addTransaction(txn)
    await app.expectTransactionCount(i + 1)
  }
  await app.next()

  await app.expectStep(3)
  await expect(app.confirmedTaxYear).toHaveText('2022')
  await app.interestDate.fill('2023-04-18')
  const answer = await app.calculate()

  await app.expectStep(4)
  const shown = await app.results()
  expect(shown).toEqual(expectedResults(answer))
  // 2020 Q2 at 5% (Rev. Rul. 2020-07): was 281.01.
  expect(shown.summary.grandTotal).toBe(281.81)
  expect((await api.calculation(app.holdingId(), 2022)).grand_total).toBe(281.81)
  await app.next()

  await app.expectStep(5)
  for (const type of ['pdf', 'line16a', 'excel'] as const) {
    expect((await app.download(type)).bytes.length).toBeGreaterThan(1000)
  }
})
