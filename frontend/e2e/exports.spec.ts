import { CINDY, MULTI_LOT } from './data.ts'
import { readPdf, readWorkbook } from './files.ts'
import { expect, test } from './test.ts'

test.describe('documents', () => {
  test('the three downloads hold the calculated figures', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('CINDY'), 'BOT Fund', CINDY))
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await app.interestDate.fill('2023-04-18')
    await app.calculate()
    await app.goToStep(5)

    const workpaper = await app.download('pdf')
    expect(workpaper.name).toBe('Form8621_pdf_2022.pdf')
    expect(workpaper.bytes.subarray(0, 5).toString()).toBe('%PDF-')
    const workpaperText = readPdf(workpaper.bytes)
    // Interest and total with 2020 Q2 at 5% (Rev. Rul. 2020-07): were $42.26 and $281.01.
    for (const fact of ['CINDY', 'BOT Fund', '2022', '$728.69', '$238.74', '$43.06', '$281.81']) {
      expect(workpaperText).toContain(fact)
    }

    const statement = await app.download('line16a')
    expect(statement.name).toBe('Form8621_line16a_2022.pdf')
    expect(statement.bytes.subarray(0, 5).toString()).toBe('%PDF-')
    const statementText = readPdf(statement.bytes)
    for (const fact of ['Line 16a', 'CINDY', 'BOT Fund', '$728.69', '$238.74', '$43.06']) {
      expect(statementText).toContain(fact)
    }

    const excel = await app.download('excel')
    expect(excel.name).toBe('Form8621_excel_2022.xlsx')
    expect(excel.bytes.subarray(0, 4)).toEqual(Buffer.from('PK\x03\x04'))
    const workbook = readWorkbook(excel.bytes)
    expect(Object.keys(workbook)).toEqual(
      expect.arrayContaining(['Summary', 'Lot Summary', 'Year Allocation', 'Interest Detail', 'Daily Allocation']),
    )
    const summary = workbook.Summary.flat()
    expect(summary.some((c) => String(c).includes('CINDY') && String(c).includes('BOT Fund'))).toBe(true)
    const amounts = summary.filter((c) => typeof c === 'number').map((c) => Math.round(c * 100) / 100)
    expect(amounts).toEqual(expect.arrayContaining([18013.71, 728.69, 238.74, 43.06, 281.81]))
  })

  test('are for the year that was calculated, even if the tax year is changed afterwards', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('ACME'), 'Multi Fund', MULTI_LOT))
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await app.calculate()
    await app.goToStep(1)
    await app.taxYear.fill('2019')
    await app.goToStep(5)
    const statement = await app.download('line16a')
    expect(statement.name).toBe('Form8621_line16a_2022.pdf')
    expect(readPdf(statement.bytes)).toContain('Tax Year: 2022')
  })

  test('work for names that are not Latin', async ({ app, api }) => {
    await app.openHolding(await api.addHolding(await api.addClient('王小明'), '元大台灣50 & <Fund>', CINDY))
    await app.taxYear.fill('2022')
    await app.goToStep(3)
    await app.calculate()
    await app.goToStep(5)
    for (const type of ['pdf', 'line16a'] as const) {
      expect((await app.download(type)).bytes.subarray(0, 5).toString()).toBe('%PDF-')
    }
    const workbook = readWorkbook((await app.download('excel')).bytes)
    expect(JSON.stringify(workbook.Summary)).toContain('元大台灣50 & <Fund>')
  })
})
