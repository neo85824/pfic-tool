/// <reference types="node" />
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig, devices } from '@playwright/test'

/**
 * Browser tests. `npm run e2e` starts its own API and Vite servers on a fresh
 * temporary SQLite database, so it never sees the development database.
 *
 *   PFIC_PYTHON    Python with backend/requirements.txt installed (python3)
 *   PFIC_API_PORT  8130
 *   PFIC_WEB_PORT  5130
 *
 * The page and the API are on different hosts (localhost and 127.0.0.1), so
 * every request is cross-origin, as it is in production (Vercel to Render).
 */
const python = process.env.PFIC_PYTHON || 'python3'
const apiPort = process.env.PFIC_API_PORT || '8130'
const webPort = process.env.PFIC_WEB_PORT || '5130'
const apiURL = `http://127.0.0.1:${apiPort}`
const webURL = `http://localhost:${webPort}`

// Workers load this file again: they inherit the name chosen by the first load.
process.env.PFIC_E2E_DB ??= join(tmpdir(), `pfic-e2e-${process.pid}-${Date.now()}.db`)
process.env.PFIC_E2E_API = apiURL

export default defineConfig({
  testDir: './e2e',
  outputDir: './node_modules/.playwright/results',
  globalTeardown: './e2e/global-teardown.ts',
  // Every test starts from an empty database, and they all share one.
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 20_000,
  expect: { timeout: 5_000 },
  reporter: 'list',
  use: {
    baseURL: webURL,
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    {
      name: 'phone',
      testMatch: ['journey.spec.ts', 'walk.spec.ts'],
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true },
    },
  ],
  webServer: [
    {
      command: `"${python}" -m uvicorn api.main:app --host 127.0.0.1 --port ${apiPort}`,
      cwd: '../backend',
      url: `${apiURL}/health`,
      env: {
        DATABASE_URL: `sqlite:///${process.env.PFIC_E2E_DB}`,
        CORS_ORIGINS: webURL,
        PYTHONDONTWRITEBYTECODE: '1',
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npx vite --host localhost --port ${webPort} --strictPort`,
      url: webURL,
      env: { VITE_API_URL: apiURL },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
})
