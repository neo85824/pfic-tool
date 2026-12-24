import { expect, type APIRequestContext } from '@playwright/test'
import type { Txn } from './data.ts'

export interface YearResult {
  classification: 'current_year' | 'prior_pfic' | 'pre_pfic'
  tax: string | null
  interest: string | null
  interest_start?: string
}

export interface FullResult {
  tax_year: number
  interest_end_date: string
  current_year_distribution: string
  prior_3yr_average: string
  excess_distribution: string
  year_buckets: Record<string, { days: number; amount: string; classification: YearResult['classification'] }>
  deferred_tax_results: {
    acquisition_date: string
    units: string
    lot_excess: string
    total_deferred_tax: string
    total_interest: string
    grand_total: string
    year_results: Record<string, YearResult>
  }[]
}

export interface CalculationDetail {
  tax_year: number
  total_excess_dist: number
  additional_tax: number
  total_interest: number
  ordinary_income: number
  grand_total: number
  warnings: string[]
  full_result: FullResult
}

/** Direct access to the test API: to set up a situation, or to check what was stored. */
export class Api {
  private readonly http: APIRequestContext

  constructor(http: APIRequestContext) {
    this.http = http
  }

  private async send<T>(method: string, path: string, data?: unknown): Promise<T> {
    const response = await this.http.fetch(path, { method, data })
    expect(response.ok(), `${method} ${path}: ${response.status()} ${await response.text()}`).toBe(true)
    return (response.status() === 204 ? undefined : await response.json()) as T
  }

  clients() {
    return this.send<{ id: string; client_code: string; tax_year_start: number | null }[]>('GET', '/clients/')
  }

  /** Only ever called on the temporary database this run created. */
  async deleteEverything() {
    for (const client of await this.clients()) await this.send('DELETE', `/clients/${client.id}`)
  }

  async addClient(code: string, firstTaxYear?: number) {
    return (await this.send<{ id: string }>('POST', '/clients/', { client_code: code, tax_year_start: firstTaxYear })).id
  }

  holdings(clientId: string) {
    return this.send<{ id: string; pfic_name: string; first_pfic_year: number | null; reference_id: string | null }[]>(
      'GET',
      `/clients/${clientId}/holdings/`,
    )
  }

  async addHolding(clientId: string, name: string, { firstYear, txns = [] }: { firstYear?: number; txns?: Txn[] } = {}) {
    const { id } = await this.send<{ id: string }>('POST', `/clients/${clientId}/holdings/`, {
      pfic_name: name,
      first_pfic_year: firstYear,
    })
    for (const t of txns) await this.addTransaction(id, t)
    return id
  }

  async addTransaction(holdingId: string, t: Txn) {
    await this.send('POST', `/holdings/${holdingId}/transactions/`, {
      txn_date: t.date,
      txn_type: t.type,
      units: t.units,
      total_value_usd: t.amount,
      notes: t.notes,
    })
  }

  transactions(holdingId: string) {
    return this.send<{ id: string; txn_date: string; txn_type: string; units: number | null; total_value_usd: number; notes: string | null }[]>(
      'GET',
      `/holdings/${holdingId}/transactions/`,
    )
  }

  deleteTransaction(holdingId: string, id: string) {
    return this.send<void>('DELETE', `/holdings/${holdingId}/transactions/${id}`)
  }

  calculate(holdingId: string, taxYear: number) {
    return this.send<CalculationDetail>('POST', `/holdings/${holdingId}/calculate`, { tax_year: taxYear })
  }

  calculation(holdingId: string, taxYear: number) {
    return this.send<CalculationDetail>('GET', `/holdings/${holdingId}/calculations/${taxYear}`)
  }
}
