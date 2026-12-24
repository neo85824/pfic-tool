import { expect, test } from './test.ts'

/** The development page of components: what the later pages rely on. */
test.describe('components', () => {
  test.beforeEach(async ({ app, page }) => {
    void app // fails the test if the page throws
    await page.goto('/_components')
    await expect(page.getByRole('heading', { name: 'Parts of the interface' })).toBeVisible()
  })

  test('a date can be typed or pasted, and a wrong one is explained when the field is left', async ({ page }) => {
    const date = page.getByLabel('Date', { exact: true })
    const iso = page.getByTestId('iso')
    await date.fill('6/30/2023')
    await expect(iso).toHaveText('2023-06-30')
    await date.fill('6/31/2023')
    await expect(iso).toHaveText('No date yet')
    await date.blur()
    await expect(date).toHaveAttribute('aria-invalid', 'true')
    await expect(date).toHaveAccessibleDescription(/June 2023 has 30 days\./)
    await page.getByRole('button', { name: 'Use 06/30/2023' }).first().click()
    await expect(date).toHaveValue('06/30/2023')
    await expect(iso).toHaveText('2023-06-30')
    await expect(date).not.toHaveAttribute('aria-invalid', 'true')
  })

  test('a dialog closes on Escape and gives focus back', async ({ page }) => {
    const open = page.getByRole('button', { name: 'Open as a dialog' })
    await open.press('Enter')
    const dialog = page.getByRole('dialog', { name: 'Delete DEMO-1 and DEMO-2?' })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Keep them' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(open).toBeFocused()
  })
})
