import { test as base } from '@playwright/test'
import { Api } from './api.ts'
import { App } from './app.ts'

export { expect } from '@playwright/test'

/**
 * `app` drives the screens, `api` prepares and checks data. Every test starts
 * from an empty database and a new browser profile. A test fails if the page throws.
 */
export const test = base.extend<{ api: Api; app: App; allowPageErrors: boolean }>({
  allowPageErrors: [false, { option: true }],

  api: async ({ playwright }, provide) => {
    const http = await playwright.request.newContext({ baseURL: process.env.PFIC_E2E_API })
    const api = new Api(http)
    await api.deleteEverything()
    await provide(api)
    await http.dispose()
  },

  // Depends on `api` so that the database is emptied even when the test does not use it.
  app: async ({ page, api, allowPageErrors }, provide) => {
    void api
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await provide(new App(page))
    if (!allowPageErrors) base.expect(errors, 'errors thrown in the page').toEqual([])
  },
})
