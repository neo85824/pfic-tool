import { expect, test } from './test.ts'

test.describe('navigation', () => {
  for (const path of ['/nope', '/clients', '/holdings/', '/manual/extra/deep', '/login']) {
    test(`unknown address ${path} leads to the dashboard`, async ({ app, page }) => {
      await page.goto(path)
      await app.expectDashboard()
    })
  }

  test('back from the workspace returns to the client, then the dashboard', async ({ app, api }) => {
    await api.addHolding(await api.addClient('SMITH'), 'Fund')
    await app.openDashboard()
    await app.openRecord('SMITH')
    await app.openRecord('Fund')
    await app.expectWorkspace('SMITH', 'Fund')
    await app.backFromWorkspace()
    await app.expectClientPage('SMITH')
    await app.backToDashboard()
    await app.expectDashboard()
  })

  test('the methodology panel opens, explains every step, and closes', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('SMITH'), 'Fund'))
    await app.goToStep(3)
    await app.openMethodology()
    for (const topic of [
      'Determining Whether a Distribution Is "Excess"',
      'Allocating the Excess Across Purchase Lots',
      'Spreading the Excess Ratably Over the Holding Period',
      'Applying the Historical Maximum Tax Rate',
      'Computing the Interest Charge',
      'FIFO Required',
      'Where These Amounts Appear on Form 8621',
    ]) {
      await expect(app.methodology).toContainText(topic)
    }
    // The rate table and the special deadlines a reviewer looks up.
    await expect(app.methodology).toContainText(/2018 – present\s*37\.0%/)
    await expect(app.methodology).toContainText('2020-07-15')
    await expect(app.methodology).toContainText('2021-05-17')
    await app.closeMethodology()
    await expect(app.methodology).toBeHidden()

    await app.openMethodology()
    await app.closeMethodologyByClickingOutside()
    await expect(app.methodology).toBeHidden()
    await app.expectStep(3)
  })
})

test.describe('manual', () => {
  const english = [
    '1. Overview',
    '2. Step 1 — Add a Client & PFIC Holding',
    '3. Step 2 — Upload Transactions',
    '4. Step 3 — Run the Calculation',
    '5. Step 4 — Read the Results',
    '6. Step 5 — Export',
    '7. Key Tax Concepts',
    '8. FAQ',
  ]
  const chinese = [
    '1. 概述',
    '2. 第一步 — 新增客戶與 PFIC 持有',
    '3. 第二步 — 上傳交易記錄',
    '4. 第三步 — 執行計算',
    '5. 第四步 — 解讀結果',
    '6. 第五步 — 匯出文件',
    '7. 重要稅務概念',
    '8. 常見問題',
  ]

  test('reads in English and in Chinese', async ({ app }) => {
    await app.openDashboard()
    await app.openManual()
    for (const heading of english) await expect(app.manualHeading(heading)).toBeVisible()
    await expect(app.text(/^Q: What if I have no distributions/)).toBeVisible()
    await expect(app.text(/does not constitute tax advice/)).toBeVisible()

    await app.switchManualTo('繁體中文')
    for (const heading of chinese) await expect(app.manualHeading(heading)).toBeVisible()
    await expect(app.manualHeading(english[0])).toBeHidden()
    await expect(app.text(/^Q: 如果前三年中有/)).toBeVisible()
    await expect(app.text(/不構成稅務建議/)).toBeVisible()

    await app.switchManualTo('English')
    await expect(app.manualHeading(english[0])).toBeVisible()
    await app.backFromManual()
    await app.expectDashboard()
  })

  test('its contents list jumps to a section', async ({ app, page }) => {
    await page.goto('/manual')
    await expect(app.manualHeading(english[0])).toBeInViewport()
    await expect(app.manualHeading(english[6])).not.toBeInViewport()
    await app.followManualContents(english[6])
    await expect(app.manualHeading(english[6])).toBeInViewport()
  })

  test('opens from a client and from a workspace, and goes back there', async ({ app, api }) => {
    const client = await api.addClient('SMITH')
    const holding = await api.addHolding(client, 'Fund')
    await app.openClient(client)
    await app.openManual()
    await app.backFromManual()
    await app.expectClientPage('SMITH')
    await app.openHolding(holding)
    await app.openManual()
    await app.backFromManual()
    await app.expectWorkspace('SMITH', 'Fund')
  })
})
