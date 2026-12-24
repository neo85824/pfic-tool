import { expect, test } from './test.ts'

test.describe('holdings', () => {
  test('creates holdings and keeps every field', async ({ app, api }) => {
    const client = await api.addClient('SMITH')
    await app.openDashboard()
    await app.openRecord('SMITH')
    await app.expectClientPage('SMITH')
    await expect(app.noHoldingsMessage).toBeVisible()

    await app.createHolding('Vanguard FTSE All-World', 2018, 'REF-1')
    await expect(app.record('Vanguard FTSE All-World')).toBeVisible()
    await expect(app.text(/First PFIC year: 2018/)).toBeVisible()

    await app.createHolding('元大台灣50')
    await expect(app.record('元大台灣50')).toBeVisible()
    await expect(app.text(/First PFIC year: not set/)).toBeVisible()

    expect((await api.holdings(client)).map((h) => [h.pfic_name, h.first_pfic_year, h.reference_id])).toEqual([
      ['Vanguard FTSE All-World', 2018, 'REF-1'],
      ['元大台灣50', null, null],
    ])
  })

  test('needs a name, and cancelling creates nothing', async ({ app, api }) => {
    const client = await api.addClient('SMITH')
    await app.openClient(client)
    await app.openNewHoldingForm()
    await app.submitNew()
    await expect(app.newForm).toBeVisible()
    await app.fillHolding('Never saved')
    await app.cancelNew()
    await expect(app.newForm).toBeHidden()
    expect(await api.holdings(client)).toEqual([])
  })

  test('renames a holding', async ({ app, api }) => {
    const client = await api.addClient('SMITH')
    await api.addHolding(client, 'Old Fund')
    await app.openClient(client)

    await app.abandonRename('Old Fund', 'Typo')
    await expect(app.record('Old Fund')).toBeVisible()

    await app.renameRecord('Old Fund', 'New Fund')
    await expect(app.record('New Fund')).toBeVisible()
    await app.openRecord('New Fund')
    await app.expectWorkspace('SMITH', 'New Fund')
  })

  test('deletes one holding, only after confirmation', async ({ app, api }) => {
    const client = await api.addClient('SMITH')
    await api.addHolding(client, 'Keep Fund')
    await api.addHolding(client, 'Drop Fund')
    await app.openClient(client)

    const question = await app.deleteRecord('Drop Fund', 'no')
    expect(question).toContain('Drop Fund')
    expect(question).toMatch(/transactions and calculations/)
    expect(await api.holdings(client)).toHaveLength(2)

    await app.deleteRecord('Drop Fund', 'yes')
    await expect(app.record('Drop Fund')).toBeHidden()
    expect((await api.holdings(client)).map((h) => h.pfic_name)).toEqual(['Keep Fund'])
  })

  test('deletes several holdings at once', async ({ app, api }) => {
    const client = await api.addClient('SMITH')
    for (const name of ['Fund A', 'Fund B', 'Fund C']) await api.addHolding(client, name)
    await app.openClient(client)

    await app.startSelecting()
    await expect(app.deleteSelectedButton).toBeDisabled()
    await app.toggleRecord('Fund A')
    await app.toggleRecord('Fund C')
    expect(await app.selectedCount()).toBe(2)
    const question = await app.deleteSelected('yes')
    expect(question).toContain('Fund A')
    expect(question).toContain('Fund C')
    await expect(app.record('Fund A')).toBeHidden()
    await expect(app.record('Fund B')).toBeVisible()
    expect((await api.holdings(client)).map((h) => h.pfic_name)).toEqual(['Fund B'])

    await app.startSelecting()
    await app.toggleAll()
    expect(await app.selectedCount()).toBe(1)
    await app.stopSelecting()
    expect(await api.holdings(client)).toHaveLength(1)
  })

  test('holdings of one client do not appear under another', async ({ app, api }) => {
    await api.addHolding(await api.addClient('ONE'), 'Fund One')
    await api.addHolding(await api.addClient('TWO'), 'Fund Two')
    await app.openDashboard()
    await app.openRecord('TWO')
    await expect(app.record('Fund Two')).toBeVisible()
    await expect(app.record('Fund One')).toBeHidden()
  })
})
