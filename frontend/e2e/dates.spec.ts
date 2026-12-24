import { expect, test } from '@playwright/test'
import { parseDate } from '../src/lib/dates.ts'

/** How a typed or pasted date is read. No page is needed for this. */
test.describe('dates typed by a person', () => {
  for (const [text, iso] of [
    ['2023-06-30', '2023-06-30'],
    ['2023-6-3', '2023-06-03'],
    ['6/30/2023', '2023-06-30'],
    ['06/03/2023', '2023-06-03'],
    ['  6/30/2023\t', '2023-06-30'],
    ['2/29/2024', '2024-02-29'],
  ]) {
    test(`reads ${JSON.stringify(text)} as ${iso}`, () => {
      expect(parseDate(text)).toEqual({ iso })
    })
  }

  for (const [text, reason, fix] of [
    ['', 'Enter a date.'],
    ['6/30', 'Add the year.'],
    ['6/30/23', 'Write the year with four digits.'],
    ['30/6/2023', 'There is no month 30.'],
    ['2023-13-01', 'There is no month 13.'],
    ['30.6.2023', 'Write the date as'],
    ['June 30, 2023', 'Write the date as'],
    ['20230630', 'Write the date as'],
    ['6/30/2023 7/1/2023', 'Write the date as'],
    ['1899-12-31', 'The year 1899 is too early.'],
    ['6/31/2023', 'June 2023 has 30 days.', '06/30/2023'],
    ['2023-02-29', 'February 2023 has 28 days.', '2023-02-28'],
    ['6/0/2023', 'June 2023 has 30 days.'],
  ]) {
    test(`refuses ${JSON.stringify(text)}`, () => {
      const parsed = parseDate(text!)
      expect(parsed).not.toHaveProperty('iso')
      expect((parsed as { error: string }).error).toContain(reason)
      expect((parsed as { fix?: string }).fix).toBe(fix)
    })
  }
})
