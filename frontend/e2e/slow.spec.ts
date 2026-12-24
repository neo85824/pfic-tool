/** A request with no answer for five seconds is explained, and the words go with the answer. */
import { expect, test } from './test.ts'

test('a slow server is named after five seconds', async ({ page }) => {
  let release!: () => void
  const released = new Promise<void>((r) => { release = r })
  await page.route('**/clients/', async (route) => {
    await released
    await route.continue()
  })
  await page.clock.install()
  await page.goto('/')
  const status = page.getByRole('status', { name: 'Server' })
  await page.clock.runFor(4000)
  await expect(status).toBeEmpty()
  await page.clock.runFor(1500)
  await expect(status).toHaveText('The server has not answered yet. After a quiet period it can take up to a minute to start.')
  release()
  await expect(status).toBeEmpty()
})
