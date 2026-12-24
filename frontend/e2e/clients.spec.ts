import { expect, test } from './test.ts'

test.describe('clients', () => {
  test('creates a client with and without a first tax year', async ({ app, api }) => {
    await app.openDashboard()
    await expect(app.noClientsMessage).toBeVisible()

    await app.createClient('SMITH-2024', 2020)
    await expect(app.record('SMITH-2024')).toBeVisible()
    await expect(app.newForm).toBeHidden()
    await expect(app.text('First year: 2020')).toBeVisible()

    await app.createClient('王小明 & Co.')
    await expect(app.record('王小明 & Co.')).toBeVisible()

    expect((await api.clients()).map((c) => [c.client_code, c.tax_year_start])).toEqual([
      ['SMITH-2024', 2020],
      ['王小明 & Co.', null],
    ])
  })

  test('refuses a code that is empty or already used', async ({ app, api }) => {
    await api.addClient('SMITH')
    await app.openDashboard()

    await app.openNewClientForm()
    await app.submitNew()
    await expect(app.newForm).toBeVisible()

    await app.fillClient('SMITH')
    await app.submitNew()
    await expect(app.text('Client code already exists')).toBeVisible()
    await expect(app.newForm).toBeVisible()
    expect(await api.clients()).toHaveLength(1)
  })

  test('cancelling the form creates nothing', async ({ app, api }) => {
    await app.openDashboard()
    await app.openNewClientForm()
    await app.fillClient('NOBODY')
    await app.cancelNew()
    await expect(app.newForm).toBeHidden()
    expect(await api.clients()).toEqual([])
  })

  test('renames a client from the dashboard', async ({ app, api }) => {
    await api.addClient('OLD')
    await app.openDashboard()

    await app.abandonRename('OLD', 'TYPO')
    await expect(app.record('OLD')).toBeVisible()

    await app.renameRecord('OLD', '  NEW  ')
    await expect(app.record('NEW')).toBeVisible()
    await expect(app.record('OLD')).toBeHidden()

    await app.renameRecordByLeavingTheField('NEW', 'NEWER')
    await expect(app.record('NEWER')).toBeVisible()

    expect((await api.clients()).map((c) => c.client_code)).toEqual(['NEWER'])
  })

  test('explains why a rename to a used code fails', async ({ app, api }) => {
    await api.addClient('ONE')
    await api.addClient('TWO')
    await app.openDashboard()
    expect(await app.renameRecordExpectingError('TWO', 'ONE')).toContain('Client code already exists')
    await expect(app.record('TWO')).toBeVisible()
    expect((await api.clients()).map((c) => c.client_code)).toEqual(['ONE', 'TWO'])
  })

  test('renames a client from its own page', async ({ app, api }) => {
    const id = await api.addClient('OLD', 2019)
    await app.openClient(id)
    await app.expectClientPage('OLD')
    await expect(app.text('First year: 2019')).toBeVisible()
    await app.renameThisClient('OLD', 'NEW')
    await app.expectClientPage('NEW')
    await app.backToDashboard()
    await app.expectDashboard()
    await expect(app.record('NEW')).toBeVisible()
  })

  test('deletes one client, only after confirmation', async ({ app, api }) => {
    await api.addClient('KEEP')
    await api.addClient('DROP')
    await app.openDashboard()

    const question = await app.deleteRecord('DROP', 'no')
    expect(question).toContain('DROP')
    expect(question).toMatch(/holdings and transactions/)
    await expect(app.record('DROP')).toBeVisible()
    expect(await api.clients()).toHaveLength(2)

    await app.deleteRecord('DROP', 'yes')
    await expect(app.record('DROP')).toBeHidden()
    await expect(app.record('KEEP')).toBeVisible()
    expect((await api.clients()).map((c) => c.client_code)).toEqual(['KEEP'])
  })

  test('deletes several clients at once, with everything they hold', async ({ app, api }) => {
    for (const code of ['A', 'B', 'C']) {
      await api.addHolding(await api.addClient(code), `${code} fund`, {
        txns: [{ date: '2020-01-15', type: 'purchase', units: 1, amount: 1 }],
      })
    }
    await app.openDashboard()

    await app.startSelecting()
    await expect(app.deleteSelectedButton).toBeDisabled()
    await app.toggleRecord('A')
    await app.toggleRecord('B')
    expect(await app.selectedCount()).toBe(2)
    await app.toggleRecord('A')
    expect(await app.selectedCount()).toBe(1)
    await app.toggleRecord('A')

    const question = await app.deleteSelected('no')
    expect(question).toContain('2')
    expect(question).toContain('A')
    expect(question).toContain('B')
    expect(await api.clients()).toHaveLength(3)

    await app.deleteSelected('yes')
    await expect(app.record('A')).toBeHidden()
    await expect(app.record('B')).toBeHidden()
    await expect(app.record('C')).toBeVisible()
    expect((await api.clients()).map((c) => c.client_code)).toEqual(['C'])
  })

  test('selects all, clears all, and leaves selection without deleting', async ({ app, api }) => {
    for (const code of ['A', 'B', 'C']) await api.addClient(code)
    await app.openDashboard()

    await app.startSelecting()
    await app.toggleAll()
    expect(await app.selectedCount()).toBe(3)
    await app.toggleAll()
    expect(await app.selectedCount()).toBe(0)
    await app.toggleAll()
    await app.stopSelecting()
    await expect(app.deleteSelectedButton).toBeHidden()

    await app.startSelecting()
    expect(await app.selectedCount()).toBe(0)
    await app.toggleAll()
    await app.deleteSelected('yes')
    await expect(app.noClientsMessage).toBeVisible()
    expect(await api.clients()).toEqual([])
  })
})
