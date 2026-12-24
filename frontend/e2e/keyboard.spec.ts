/** A new client to a downloaded file with the keyboard alone: everything is reached by Tab. */
import type { Locator, Page } from '@playwright/test'
import { expect, test } from './test.ts'

/** Presses Tab until the focus is on the target, and checks that the focus can be seen there. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible()
  for (let i = 0; i < 80; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) {
      const seen = await target.evaluate((el) => {
        const s = getComputedStyle(el)
        return s.outlineStyle !== 'none' || s.boxShadow !== 'none'
      })
      expect(seen, 'the focused control shows it').toBe(true)
      return
    }
    await page.keyboard.press('Tab')
  }
  throw new Error(`Tab never reached ${target}`)
}

test('the whole work can be done from the keyboard', async ({ app, page }) => {
  const button = (name: string | RegExp) => page.getByRole('button', { name })
  const press = async (name: string | RegExp) => {
    await tabTo(page, button(name))
    await page.keyboard.press('Enter')
  }
  const type = async (label: RegExp, text: string) => {
    await tabTo(page, page.getByLabel(label))
    await page.keyboard.type(text)
  }

  await app.openDashboard()
  await press(/New Client/)
  await type(/^Client Code/, 'KEYS')
  await page.keyboard.press('Enter')
  await tabTo(page, page.getByRole('link', { name: 'KEYS', exact: true }))
  await page.keyboard.press('Enter')

  await press(/New PFIC/)
  await type(/^PFIC Name/, 'Key Fund')
  await page.keyboard.press('Enter')
  await tabTo(page, page.getByRole('link', { name: 'Key Fund', exact: true }))
  await page.keyboard.press('Enter')

  await press(/^2\. /)
  await expect(app.noTransactionsMessage).toBeVisible()
  for (const [date, kind, units, amount, count] of [
    ['2015-09-15', 'Purchase', '1000', '9400', 1],
    ['2022-12-31', 'Distribution', '', '18013.71', 2],
  ] as const) {
    const box = app.entryBox('Date')
    await tabTo(page, box)
    await box.pressSequentially(date)
    await page.keyboard.press('Tab')
    await tabTo(page, app.entryBox('Type'))
    await page.keyboard.type(kind)
    await tabTo(page, app.entryBox('Units'))
    await page.keyboard.type(units)
    await tabTo(page, app.entryBox('Amount USD'))
    await page.keyboard.type(amount)
    await page.keyboard.press('Enter')
    await app.expectTransactionCount(count)
    await expect(app.entryBox('Date')).toBeFocused()
  }

  const year = page.getByLabel('Tax year', { exact: true })
  await tabTo(page, year)
  await year.press('ControlOrMeta+a')
  await page.keyboard.type('2022')
  await press(/^3\. /)
  await press('Run Calculation')
  await expect(app.resultHeading).toBeVisible()

  await press('Open all lines')
  await expect(button('Close all lines')).toBeFocused()

  await press(/^5\. /)
  await tabTo(page, app.exportButton('line16a'))
  const download = page.waitForEvent('download')
  await page.keyboard.press('Enter')
  expect((await download).suggestedFilename()).toBe('Form8621_line16a_2022.pdf')
})
