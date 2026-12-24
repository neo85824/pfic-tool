/** A link to a section of the manual lands on it, under nothing. */
import { expect, test } from './test.ts'

for (const width of [1440, 390]) {
  test(`a link to a manual section opens there at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/manual#step4')
    const heading = page.getByRole('heading', { name: '5. Step 4 — Read the Results' })
    await expect(heading).toBeInViewport()
    const under = (await page.getByRole('banner').boundingBox())!
    expect((await heading.boundingBox())!.y).toBeGreaterThanOrEqual(under.y + under.height)
  })
}
