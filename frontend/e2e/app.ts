import { readFile } from 'node:fs/promises'
import { expect, type Dialog, type Locator, type Page, type Request, type Response } from '@playwright/test'
import type { Api, CalculationDetail } from './api.ts'
import type { Txn } from './data.ts'

/**
 * The only file that knows what the screens look like.
 *
 * Tests speak in user terms ("rename this client", "what does the lot table
 * say") and get names, numbers and file contents back. After a redesign, port
 * this file and leave the specs alone: if a spec has to change, behaviour changed.
 */

export type Step = 1 | 2 | 3 | 4 | 5
export type Answer = 'yes' | 'no'
export type ExportType = 'pdf' | 'line16a' | 'excel'

export interface Saved {
  name: string
  bytes: Buffer
  text: string
}

/** Everything the results step shows, as numbers. Lot units are rounded to two decimals. */
export interface Results {
  distributionTest: { current: number; priorAverage: number; benchmark: number; excess: number }
  lots: { acquired: string; units: number; excess: number; tax: number; interest: number; total: number }[]
  lotTotals: { excess: number; tax: number; interest: number; total: number } | null
  holdingPeriod: { from: number; to: number; days: number; dailyRate: string }
  years: { year: number; days: number; allocated: number; rate: string | null; tax: number | 'ordinary income' }[]
  yearTotals: { days: number; allocated: number; tax: number }
  interest: { year: number; tax: number; deadline: string; covid: boolean; interest: number }[]
  interestTotal: number | null
  interestThrough: string | null
  summary: { ordinaryIncome: number; excess: number; additionalTax: number; interest: number; grandTotal: number }
}

/** Reads "$1,234.50". Throws unless the text is one amount shown to the cent. */
export function money(text: string): number {
  const t = text.trim()
  if (!/^-?\$?-?\d{1,3}(,\d{3})*\.\d{2}$/.test(t)) throw new Error(`not an amount to the cent: "${text}"`)
  return Number(t.replace(/[$,]/g, ''))
}

const count = (text: string) => {
  const n = Number(text.replace(/[^\d.]/g, ''))
  if (!/\d/.test(text) || Number.isNaN(n)) throw new Error(`not a number: "${text}"`)
  return n
}

const blankIfDash = (text: string) => (text.trim() === '—' ? '' : text.trim())

export class App {
  readonly page: Page

  constructor(page: Page) {
    this.page = page
  }

  // ── Shared ────────────────────────────────────────────────────────────────

  /** A form control found by its visible label, associated with it or just above it. */
  private field(label: RegExp): Locator {
    return this.page
      .getByLabel(label)
      .or(
        this.page
          .locator('label')
          .filter({ hasText: label })
          .locator('xpath=following-sibling::*[self::input or self::select or self::textarea][1]'),
      )
  }

  private button(name: string | RegExp) {
    return this.page.getByRole('button', { name, exact: typeof name === 'string' })
  }

  /** Runs an action that asks for confirmation, answers, and returns the question. */
  private async answering(answer: Answer, action: () => Promise<void>): Promise<string> {
    const question = this.page.waitForEvent('dialog').then(async (dialog) => {
      const message = dialog.message()
      await (answer === 'yes' ? dialog.accept() : dialog.dismiss())
      return message
    })
    await action()
    return question
  }

  /** As above, for a question the page asks in a dialog of its own. */
  private async confirming(answer: Answer, action: () => Promise<void>): Promise<string> {
    await action()
    const dialog = this.page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const question = await dialog.innerText()
    await dialog.getByRole('button', { name: answer === 'yes' ? /^Delete/ : /^Keep/ }).click()
    await expect(dialog).toBeHidden()
    return question
  }

  private async saving(action: () => Promise<void>): Promise<Saved> {
    const download = this.page.waitForEvent('download')
    await action()
    const file = await download
    const bytes = await readFile(await file.path())
    return { name: file.suggestedFilename(), bytes, text: bytes.toString('utf8') }
  }

  /** Sends a POST from the page. Null if the browser got no readable answer. */
  private async posting(path: string, action: () => Promise<void>): Promise<Response | null> {
    const isIt = (r: Request) => r.method() === 'POST' && r.url().endsWith(path)
    const answer = Promise.race([
      this.page.waitForResponse((r) => isIt(r.request())),
      this.page.waitForEvent('requestfailed', isIt).then(() => null),
    ])
    await action()
    return answer
  }

  /** Any visible text, for messages. */
  text(text: string | RegExp) {
    return this.page.getByText(text).first()
  }

  // ── Records: clients on the dashboard, holdings on a client page ──────────

  /** The entry for a record, by its exact name. */
  record(name: string): Locator {
    return this.page.getByRole('main').getByText(name, { exact: true })
  }

  /** The names listed, in screen order. */
  recordNames(): Promise<string[]> {
    return this.page.locator('main [data-record]').allInnerTexts()
  }

  private recordRow(name: string) {
    return this.page.locator('main [data-row]').filter({ has: this.page.getByText(name, { exact: true }) })
  }

  async openRecord(name: string) {
    await this.record(name).click()
  }

  private async startRename(name: string) {
    await this.recordRow(name).hover()
    await this.recordRow(name)
      .getByTitle(/^Rename/)
      .click()
    return this.page.getByRole('main').getByRole('textbox')
  }

  async renameRecord(name: string, newName: string) {
    const input = await this.startRename(name)
    await input.fill(newName)
    await input.press('Enter')
  }

  /** Types a new name, then clicks elsewhere instead of pressing Enter. */
  async renameRecordByLeavingTheField(name: string, newName: string) {
    const input = await this.startRename(name)
    await input.fill(newName)
    await this.page.getByRole('heading').first().click()
  }

  async abandonRename(name: string, typed: string) {
    const input = await this.startRename(name)
    await input.fill(typed)
    await input.press('Escape')
  }

  /** Renames and returns the error the user is shown. */
  renameRecordExpectingError(name: string, newName: string): Promise<string> {
    return this.answering('yes', () => this.renameRecord(name, newName))
  }

  /** Deletes one record. Returns the confirmation question. */
  deleteRecord(name: string, answer: Answer): Promise<string> {
    return this.confirming(answer, () =>
      this.recordRow(name)
        .getByTitle(/^Delete/)
        .click(),
    )
  }

  async startSelecting() {
    await this.button('Edit').click()
  }

  async toggleRecord(name: string) {
    await this.recordRow(name).getByRole('checkbox').click()
  }

  async toggleAll() {
    await this.page.getByRole('checkbox', { name: 'Select all' }).click()
  }

  /** How many records the delete button says it will delete. */
  async selectedCount(): Promise<number> {
    const label = await this.deleteSelectedButton.innerText()
    return Number(/\((\d+)\)/.exec(label)?.[1] ?? 0)
  }

  get deleteSelectedButton() {
    return this.button(/^Delete( \(\d+\))?$/)
  }

  deleteSelected(answer: Answer): Promise<string> {
    return this.confirming(answer, () => this.deleteSelectedButton.click())
  }

  async stopSelecting() {
    await this.button('Cancel').click()
  }

  // ── Dashboard ─────────────────────────────────────────────────────────────

  async openDashboard() {
    await this.page.goto('/')
    await this.expectDashboard()
  }

  async expectDashboard() {
    await expect(this.page).toHaveURL(/^https?:\/\/[^/]+\/$/)
    await expect(this.page.getByRole('heading', { name: 'Clients', exact: true })).toBeVisible()
    await expect(this.page.getByText('Loading…')).toBeHidden()
  }

  get noClientsMessage() {
    return this.page.getByText('No clients yet.')
  }

  async openNewClientForm() {
    await this.button(/New Client/).click()
  }

  async fillClient(code: string, firstTaxYear?: number) {
    await this.field(/^Client Code/).fill(code)
    if (firstTaxYear) await this.field(/^First Tax Year/).fill(String(firstTaxYear))
  }

  async submitNew({ twice = false } = {}) {
    await this.button('Create').click({ clickCount: twice ? 2 : 1 })
  }

  async cancelNew() {
    await this.button('Cancel').click()
  }

  async createClient(code: string, firstTaxYear?: number) {
    await this.openNewClientForm()
    await this.fillClient(code, firstTaxYear)
    await this.submitNew()
  }

  /** The form for a new client or holding is open. */
  get newForm() {
    return this.page.getByRole('heading', { name: /^New (Client|PFIC Holding)$/ })
  }

  // ── Client page ───────────────────────────────────────────────────────────

  async openClient(id: string) {
    await this.page.goto(`/clients/${id}`)
  }

  async expectClientPage(code: string) {
    await expect(this.page).toHaveURL(/\/clients\/[^/]+$/)
    await expect(this.page.getByRole('heading', { name: code, exact: true })).toBeVisible()
  }

  get noHoldingsMessage() {
    return this.page.getByText('No PFIC holdings yet for this client.')
  }

  async openNewHoldingForm() {
    await this.button(/New PFIC/).click()
  }

  async fillHolding(name: string, firstPficYear?: number, referenceId?: string) {
    await this.field(/^PFIC Name/).fill(name)
    if (firstPficYear) await this.field(/^First PFIC Year/).fill(String(firstPficYear))
    if (referenceId) await this.field(/^IRS Reference ID/).fill(referenceId)
  }

  async createHolding(name: string, firstPficYear?: number, referenceId?: string) {
    await this.openNewHoldingForm()
    await this.fillHolding(name, firstPficYear, referenceId)
    await this.submitNew()
  }

  /** Renames the client from its own page. */
  async renameThisClient(code: string, newCode: string) {
    const header = this.page.getByRole('banner')
    await header.getByRole('heading', { name: code, exact: true }).hover()
    await header.getByTitle('Rename client').click()
    await header.getByRole('textbox').fill(newCode)
    await header.getByRole('textbox').press('Enter')
  }

  async backToDashboard() {
    await this.page.getByRole('banner').getByRole('link', { name: 'Clients' }).click()
  }

  // ── Workspace ─────────────────────────────────────────────────────────────

  async openHolding(id: string) {
    await this.page.goto(`/holdings/${id}`)
  }

  async expectWorkspace(client: string, holding: string) {
    await expect(this.page).toHaveURL(/\/holdings\/[^/]+$/)
    await expect(this.page.getByRole('heading', { name: holding, exact: true })).toBeVisible()
    await expect(this.page.getByRole('banner').getByText(client, { exact: true })).toBeVisible()
  }

  holdingId() {
    return /\/holdings\/([^/?#]+)/.exec(this.page.url())![1]
  }

  async backFromWorkspace() {
    await this.page.getByRole('banner').getByRole('button', { name: 'Back' }).click()
  }

  async goToStep(step: Step) {
    await this.button(new RegExp(`^${step}\\. `)).click()
    await this.expectStep(step)
  }

  /** Opens a step without expecting its content, for when the holding did not load. */
  async openStepTab(step: Step) {
    await this.button(new RegExp(`^${step}\\. `)).click()
  }

  get retryButton() {
    return this.button('Retry')
  }

  get uploadButton() {
    return this.button('Upload CSV')
  }

  /** The button that moves on from steps 1, 2 and 4. */
  async next() {
    await this.button(/^(Next: .*|Step 5: Export) →$/).click()
  }

  async expectStep(step: Step) {
    const landmark = {
      1: this.page.getByRole('heading', { name: 'PFIC Info', exact: true }),
      2: this.page.getByRole('heading', { name: /^Transactions \(\d+\)$/ }),
      3: this.page.getByRole('heading', { name: 'Parameters', exact: true }),
      4: this.resultHeading.or(this.noResultsMessage),
      5: this.page.getByRole('heading', { name: 'Export', exact: true }),
    }[step]
    await expect(landmark).toBeVisible()
  }

  /** At the top of the page, on every step. */
  get taxYear() {
    return this.page.getByRole('banner').getByLabel('Tax year')
  }

  /** The tax year as the parameters step (3) states it. */
  get confirmedTaxYear() {
    return this.parameter('Tax year')
  }

  private parameter(label: string) {
    return this.page.getByRole('main').getByText(label, { exact: true }).locator('xpath=following-sibling::*[1]')
  }

  // Step 2

  async addTransaction(txn: Omit<Txn, 'units'> & { units?: number | null }, { twice = false } = {}) {
    await this.fillTransaction(txn)
    await this.button('Add').click({ clickCount: twice ? 2 : 1 })
  }

  async fillTransaction(txn: Omit<Txn, 'units'> & { units?: number | null }) {
    await this.field(/^Date/).fill(txn.date)
    await this.field(/^Type/).selectOption(txn.type)
    await this.field(/^Units/).fill(txn.units == null ? '' : String(txn.units))
    await this.field(/^Amount USD/).fill(String(txn.amount))
    await this.field(/^Notes/).fill(txn.notes ?? '')
  }

  /** Submits the form of that field from the keyboard, twice in a row. */
  async pressEnterTwice(label: RegExp) {
    await this.field(label).press('Enter')
    await this.field(label).press('Enter')
  }

  /** A box of the line a new transaction is typed on. */
  entryBox(name: 'Date' | 'Type' | 'Units' | 'Amount USD' | 'Notes'): Locator {
    return this.field(new RegExp(`^${name}`))
  }

  /** Why the typed row was not added, or a remark about it. */
  get entryMessage() {
    return this.page.getByRole('form', { name: 'Add a transaction' }).locator('.under')
  }

  get addButton() {
    return this.button('Add')
  }

  /** What pasting cells copied from a spreadsheet into a box does. */
  async pasteIntoEntry(text: string) {
    await this.entryBox('Date').evaluate((box, pasted) => {
      const data = new DataTransfer()
      data.setData('text/plain', pasted)
      box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    }, text)
  }

  get loadingMessage() {
    return this.page.getByText('Loading…')
  }

  get noTransactionsMessage() {
    return this.page.getByText('No transactions yet.')
  }

  private get transactionRows() {
    return this.page.getByRole('table', { name: 'Transactions' }).locator('tbody tr')
  }

  /** The transaction list as shown. */
  async transactions(): Promise<Required<Txn>[]> {
    const rows = await this.transactionRows
      .evaluateAll((trs) => trs.map((tr) => [...(tr as HTMLTableRowElement).cells].map((td) => td.innerText)))
    return rows.map(([date, type, units, amount, notes]) => ({
      date: date.trim(),
      type: type.trim().toLowerCase().replaceAll(' ', '_') as Txn['type'],
      units: blankIfDash(units) ? count(units) : null,
      amount: money(amount),
      notes: blankIfDash(notes),
    }))
  }

  /** Waits until the list shows this many transactions, and says so. */
  async expectTransactionCount(n: number) {
    await expect(this.page.getByRole('heading', { name: `Transactions (${n})` })).toBeVisible()
    if (n) await expect(this.transactionRows).toHaveCount(n)
    else await expect(this.noTransactionsMessage).toBeVisible()
  }

  /** Rows saved while the list is out of sight behind a review: asked of the server. */
  async expectTransactionCountBehindReview(api: Api, holding: string, n: number) {
    await expect.poll(async () => (await api.transactions(holding)).length).toBe(n)
  }

  /**
   * Deletes the transaction of that date. The row goes at once and can be taken back for a while:
   * 'no' takes it back, 'yes' does not wait and has it sent now. Returns what the page said.
   */
  async deleteTransaction(date: string, answer: Answer): Promise<string> {
    await this.transactionRows.filter({ hasText: date }).getByRole('button', { name: /^Delete/ }).click()
    const toast = this.deletedRows.filter({ hasText: date })
    const said = await toast.innerText()
    if (answer === 'no') await toast.getByRole('button', { name: 'Undo' }).click()
    else await this.sendDeletionsNow()
    return said
  }

  /** The messages about rows just deleted, each with its Undo. */
  get deletedRows() {
    return this.page.getByRole('status', { name: 'Deleted rows' }).locator('.toast')
  }

  /** What leaving the page does to the deletions that are waiting. */
  async sendDeletionsNow() {
    await this.page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  }

  // Editing a row in place

  async editTransaction(date: string) {
    await this.transactionRows.filter({ hasText: date }).getByRole('button', { name: /^Edit/ }).click()
  }

  /** The row being edited, if any. */
  get rowEditor() {
    return this.page.locator('tbody tr').filter({ has: this.page.getByRole('button', { name: 'Save', exact: true }) })
  }

  editField(name: 'date' | 'type' | 'units' | 'amount' | 'notes') {
    return this.rowEditor.getByLabel(`Edit ${name}`)
  }

  get saveEditButton() {
    return this.button('Save')
  }

  get cancelEditButton() {
    return this.rowEditor.getByRole('button', { name: 'Cancel' })
  }

  /** The reason a change was not saved. */
  get editError() {
    return this.rowEditor.getByRole('alert')
  }

  downloadTemplate(): Promise<Saved> {
    return this.saving(() => this.button('Download Template').click())
  }

  exportTransactions(): Promise<Saved> {
    return this.saving(() => this.exportTransactionsButton.click())
  }

  get exportTransactionsButton() {
    return this.button('Export CSV')
  }

  /** Presses Upload CSV and picks a file. */
  private async pickCsv(csv: string | Buffer, name: string) {
    const chooser = this.page.waitForEvent('filechooser')
    await this.button('Upload CSV').click()
    await (await chooser).setFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(csv) })
  }

  /** Rows looked over before they are saved. */
  get review() {
    return this.page.getByRole('region', { name: /^Review (import|pasted rows)$/ })
  }

  /** The button of the review that saves the rows. */
  get saveRowsButton() {
    return this.review.getByRole('button', { name: /^(Replace all|Import \d+ rows?|Add \d+ rows?)$/ })
  }

  /** Picks a file and leaves it on screen for review. */
  async reviewCsv(csv: string, name = 'transactions.csv') {
    await this.pickCsv(csv, name)
    await expect(this.review.getByText(`${name},`)).toBeVisible()
  }

  /** The row of the review that came from that line of the file. */
  reviewRow(line: number) {
    return this.review.locator('tbody tr').filter({ has: this.page.locator('td.g', { hasText: new RegExp(`^${line}$`) }) })
  }

  /** A cell of the review that can be typed into. */
  reviewCell(line: number, name: 'date' | 'type' | 'units' | 'amount' | 'notes') {
    return this.review.getByLabel(`Row ${line}, ${name}`)
  }

  reviewChoice(name: string | RegExp) {
    return this.review.getByRole('radio', { name })
  }

  /** Picks a file and, once it is shown for review, asks for it to be saved. */
  async chooseCsv(csv: string | Buffer, name = 'transactions.csv') {
    await this.pickCsv(csv, name)
    const shown = this.review.getByText(`${name},`)
    await expect(shown.or(this.importOutcome).first()).toBeVisible()
    if ((await shown.isVisible()) && (await this.saveRowsButton.isEnabled())) await this.saveRowsButton.click()
  }

  get importOutcome() {
    return this.page.getByText(/Imported \d+ rows|Import failed/)
  }

  /** The field the chosen file goes into. */
  get csvInput() {
    return this.page.locator('input[type=file]')
  }

  /** Chooses a CSV file, agrees to whatever is asked, and returns the outcome message. */
  async importTransactions(csv: string | Buffer, name = 'transactions.csv'): Promise<string> {
    const accept = (dialog: Dialog) => dialog.accept()
    this.page.on('dialog', accept)
    try {
      // Wait for this file's preview, so that the message is not the previous one.
      await this.posting('/csv-preview', () => this.chooseCsv(csv, name))
      await expect(this.importOutcome).toBeVisible()
      return await this.importOutcome.innerText()
    } finally {
      this.page.off('dialog', accept)
    }
  }

  /** Chooses a CSV file and answers the question it raises. Returns the question. */
  importAnswering(csv: string, answer: Answer, name = 'transactions.csv'): Promise<string> {
    return this.answering(answer, () => this.chooseCsv(csv, name))
  }

  // Step 3

  get interestDate() {
    return this.field(/^Interest accrual through/).or(this.parameter('Interest accrual through'))
  }

  /** The warning that interest stops at the last published rate. */
  get interimNote() {
    return this.page.getByText(/^Interim: IRS rates are published through/)
  }

  get runButton() {
    return this.button(/Run Calculation|Calculating/)
  }

  /** Presses Run and returns the API's answer. The caller decides what the screen must say. */
  run(): Promise<Response | null> {
    return this.posting('/calculate', () => this.runButton.click())
  }

  /** Runs a calculation that must succeed. Ends on the results step. */
  async calculate(): Promise<CalculationDetail> {
    const response = (await this.run())!
    expect(response.status()).toBe(200)
    await expect(this.resultHeading).toBeVisible()
    return response.json()
  }

  // Step 4

  get noResultsMessage() {
    return this.page.getByText(/No results yet/)
  }

  private card(heading: RegExp) {
    return this.page
      .locator('main div')
      .filter({ has: this.page.getByRole('heading', { name: heading }) })
      .last()
  }

  private async table(name: string) {
    const table = this.page.getByRole('table', { name })
    if (!(await table.count())) return null
    const read = (part: 'tbody' | 'tfoot') =>
      table
        .locator(`${part} tr`)
        .evaluateAll((trs) => trs.map((tr) => [...(tr as HTMLTableRowElement).cells].map((td) => td.innerText.trim())))
    return { rows: await read('tbody'), total: (await read('tfoot'))[0] }
  }

  /** A line of the form on the results step, by what it stands for. */
  formLine(key: string) {
    return this.page.locator(`main li[data-line="${key}"]`)
  }

  /** The figure a line reads. */
  lineFigure(key: string) {
    return this.formLine(key).locator('.lh .num')
  }

  async openLine(key: string) {
    const head = this.formLine(key).locator('.lh')
    if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click()
  }

  async openAllLines() {
    const all = this.button('Open all lines')
    if (await all.count()) await all.click()
    await expect(this.button('Close all lines')).toBeVisible()
  }

  async results(): Promise<Results> {
    await this.openAllLines()
    const figure = async (key: string) => money(await this.lineFigure(key).innerText())
    const fact = async (label: string) =>
      this.page.getByRole('main').getByText(label, { exact: true }).locator('xpath=following-sibling::*[1]').innerText()

    const lots = await this.table('Excess distribution by lot')
    const [from, to] = (await fact('Period')).split('→')
    const years = (await this.table('Year by year allocation and tax'))!
    const interest = await this.table('§6621 interest by year')

    return {
      distributionTest: {
        current: await figure('current'),
        priorAverage: await figure('average'),
        benchmark: await figure('benchmark'),
        excess: await figure('excess'),
      },
      lots: (lots?.rows ?? []).map((r) => ({
        acquired: r[1],
        units: Math.round(count(r[2]) * 100) / 100,
        excess: money(r[3]),
        tax: money(r[4]),
        interest: money(r[5]),
        total: money(r[6]),
      })),
      lotTotals: lots && {
        excess: money(lots.total[1]),
        tax: money(lots.total[2]),
        interest: money(lots.total[3]),
        total: money(lots.total[4]),
      },
      holdingPeriod: {
        from: Number(from),
        to: Number(to),
        days: count(await fact('Total Lot-Days')),
        dailyRate: /[\d.]+/.exec(await fact('Daily Rate'))![0],
      },
      years: years.rows.map((r) => ({
        year: Number(r[0]),
        days: count(r[1]),
        allocated: money(r[2]),
        rate: blankIfDash(r[3]) || null,
        tax: r[4] === 'ordinary income' ? r[4] : money(r[4]),
      })),
      yearTotals: { days: count(years.total[1]), allocated: money(years.total[2]), tax: money(years.total[4]) },
      interest: (interest?.rows ?? []).map((r) => ({
        year: Number(r[0]),
        tax: money(r[1]),
        deadline: r[2].slice(0, 10),
        covid: /COVID/.test(r[2]),
        interest: money(r[3]),
      })),
      interestTotal: interest && money(interest.total[1]),
      interestThrough:
        interest && (/→ (\S+)/.exec(await this.formLine('interest').innerText())?.[1] ?? null),
      summary: {
        ordinaryIncome: await figure('ordinary'),
        excess: await figure('excess'),
        additionalTax: await figure('tax'),
        interest: await figure('interest'),
        grandTotal: await figure('total'),
      },
    }
  }

  /** The reminder to attach the Line 16a statement. */
  get attachmentReminder() {
    return this.page.getByText(/statute of limitations does not begin to run/)
  }

  /** Opens the raw answer panel and returns the JSON it shows. */
  async rawAnswer(): Promise<unknown> {
    await this.button(/Raw API Response/).click()
    const json = await this.page.locator('pre').innerText()
    await this.button(/Raw API Response/).click()
    await expect(this.page.locator('pre')).toBeHidden()
    return JSON.parse(json)
  }

  // Notices about the shown result, on steps 4 and 5

  /** A notice, by its title. */
  notice(title: string) {
    return this.page.getByRole('main').getByText(title, { exact: true })
  }

  /** The box of a notice: its title and its sentence. */
  noticeBox(title: string) {
    return this.notice(title).locator('xpath=..')
  }

  // A saved result, on steps 4 and 5

  /** The warning that the transactions changed after the calculation shown. */
  get staleNote() {
    return this.notice('Transactions changed after this calculation. Recalculate before use.').locator('xpath=..')
  }

  /** Says that the result shown is another year's than the one selected. */
  get otherYearNote() {
    return this.page.getByRole('main').getByText(/^This is the result for tax year/)
  }

  get recalculateButton() {
    return this.button('Recalculate')
  }

  /** The saved result could not be asked for: not the same as there being none. */
  get savedResultError() {
    return this.page.getByRole('main').getByText(/^Could not load the saved result/)
  }

  /** The years the shown result covers, as "2019 → 2022". */
  get resultPeriod() {
    return this.page.getByText('Period', { exact: true }).locator('xpath=following-sibling::*[1]')
  }

  get resultHeading() {
    return this.page.getByRole('heading', { name: 'Part V, line by line' })
  }

  // Step 5

  exportButton(type: ExportType) {
    const title = { pdf: 'Form 8621 Workpaper', line16a: 'Line 16a Attachment', excel: 'Excel Workpapers' }[type]
    return this.card(new RegExp(`^${title}`)).getByRole('button', { name: 'Download' })
  }

  download(type: ExportType): Promise<Saved> {
    return this.saving(() => this.exportButton(type).click())
  }

  // ── Methodology panel ─────────────────────────────────────────────────────

  async openMethodology() {
    await this.button(/How we calculate/).click()
    await expect(this.methodology).toBeVisible()
  }

  get methodology() {
    return this.page
      .getByRole('heading', { name: /Calculation Methodology/ })
      .locator('xpath=ancestor::div[contains(@class, "overflow-y-auto")]')
  }

  async closeMethodology() {
    await this.methodology.getByRole('button', { name: 'Close' }).click()
  }

  async closeMethodologyByClickingOutside() {
    await this.page.mouse.click(5, 400)
  }

  // ── The frame of the workspace ────────────────────────────────────────────

  /** The part of the address that says step and year. */
  addressQuery() {
    return new URL(this.page.url()).search
  }

  /** The lines of the form with their figures, beside the page or in the sheet. */
  get rail() {
    return this.page.getByRole('complementary', { name: 'Form 8621 lines' })
  }

  railLine(label: string) {
    return this.rail.getByRole('button').filter({ hasText: label })
  }

  /** What the line chosen in the rail points at. */
  get markedLine() {
    return this.page.getByRole('main').locator('.marked')
  }

  /** On a narrow screen, the button that opens the sheet of form lines. */
  get formLinesBar() {
    return this.button(/^Form lines/)
  }

  get formLinesSheet() {
    return this.page.getByRole('dialog', { name: 'Form lines' })
  }

  /** Step 1's way to the year box. */
  get changeYearButton() {
    return this.button('Change')
  }

  get methodologyButton() {
    return this.button(/How we calculate/)
  }

  /** The holding period table: each row’s name, and its cells left to right. */
  async holdingPeriod(): Promise<Record<string, string[]>> {
    const table = this.page.getByRole('table', { name: 'Holding period' })
    await expect(table).toBeVisible()
    const rows = await table.getByRole('row').evaluateAll((all) =>
      all.map((row) => [...row.children].map((cell) => (cell as HTMLElement).innerText.replace(/\s+/g, ' ').trim())),
    )
    return Object.fromEntries(rows.map(([name, ...cells]) => [name, cells]))
  }

  // ── Manual ────────────────────────────────────────────────────────────────

  /** From any screen. */
  async openManual() {
    await this.page.getByRole('link', { name: 'User Manual' }).click()
    await expect(this.page).toHaveURL(/\/manual$/)
  }

  manualHeading(name: string | RegExp) {
    return this.page.getByRole('main').getByRole('heading', { name })
  }

  async switchManualTo(language: '繁體中文' | 'English') {
    await this.button(language).click()
  }

  async followManualContents(heading: string) {
    await this.page.getByRole('navigation').getByRole('link', { name: heading }).click()
  }

  async backFromManual() {
    await this.button(/^← /).click()
  }
}
