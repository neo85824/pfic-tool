/** Inputs shared by the tests. They mirror backend/tests/golden_cases.py. */

export type TxnType = 'purchase' | 'sale' | 'distribution' | 'reinvestment' | 'return_of_capital'

export interface Txn {
  date: string
  type: TxnType
  units: number | null
  amount: number
  notes?: string
}

const txn = (date: string, type: TxnType, units: number | null, amount: number): Txn => ({ date, type, units, amount })

/** golden_cases "cindy_bot": one lot, distributions every year from 2019. */
export const CINDY = {
  firstYear: 2015,
  txns: [
    txn('2015-09-15', 'purchase', 996.819, 9400),
    txn('2019-12-31', 'distribution', null, 9203.35),
    txn('2020-12-31', 'distribution', null, 14533.19),
    txn('2021-12-31', 'distribution', null, 17747.52),
    txn('2022-12-31', 'distribution', null, 18013.71),
    txn('2023-12-31', 'distribution', null, 18599.68),
    txn('2024-12-31', 'distribution', null, 20977.73),
    txn('2025-12-31', 'distribution', null, 22486.62),
  ],
}

/** golden_cases "multi_lot_fifo": three purchases, a FIFO sale, a later purchase in the tax year. */
export const MULTI_LOT = {
  firstYear: 2010,
  txns: [
    txn('2010-03-01', 'purchase', 100, 1000),
    txn('2012-07-15', 'purchase', 50.5, 700),
    txn('2016-02-29', 'purchase', 33.33333333, 512.34),
    txn('2017-05-05', 'sale', 120, 2400),
    txn('2019-06-30', 'distribution', null, 100),
    txn('2020-06-30', 'distribution', null, 150),
    txn('2021-06-30', 'distribution', null, 125.55),
    txn('2022-06-30', 'distribution', null, 9999.99),
    txn('2022-08-01', 'purchase', 10, 200),
  ],
}

/** golden_cases "pre_1987_lot": days before 1987 are ordinary income. */
export const PRE_1987 = {
  firstYear: undefined,
  txns: [
    txn('1984-05-20', 'purchase', 1000, 5000),
    txn('1995-12-15', 'distribution', null, 250.25),
    txn('1996-12-15', 'distribution', null, 300),
    txn('1997-12-15', 'distribution', null, 310),
    txn('1998-12-15', 'distribution', null, 7500),
  ],
}

/** golden_cases "template_without_sale": 2023 with an early interest date gives a zero-interest warning. */
export const TEMPLATE_WITHOUT_SALE = {
  firstYear: 2018,
  txns: [
    txn('2020-01-15', 'purchase', 100, 10000),
    txn('2021-06-30', 'distribution', null, 500),
    txn('2022-06-30', 'distribution', null, 800),
    txn('2023-06-30', 'distribution', null, 2500),
  ],
}

/** What the "Download Template" file contains. */
export const TEMPLATE_CSV = [
  'date,type,units,amount_usd,notes',
  '2020-01-15,purchase,100,10000.00,Initial purchase',
  '2021-06-30,distribution,,500.00,Annual distribution',
  '2022-06-30,distribution,,800.00,Annual distribution',
  '2023-06-30,distribution,,2500.00,Current year distribution',
  '2024-12-31,sale,100,18000.00,Full exit',
].join('\n')

export const toCsv = (txns: Txn[]) =>
  ['date,type,units,amount_usd,notes', ...txns.map((t) => [t.date, t.type, t.units ?? '', t.amount, t.notes ?? ''].join(','))].join('\n')
