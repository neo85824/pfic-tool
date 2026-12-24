export const TXN_TYPES = ['purchase', 'sale', 'distribution', 'reinvestment', 'return_of_capital'] as const

export const TYPE_NAMES: Record<string, string> = {
  purchase: 'Purchase',
  sale: 'Sale',
  distribution: 'Distribution',
  reinvestment: 'Reinvestment',
  return_of_capital: 'Return of capital',
}

export const typeName = (type: string) => TYPE_NAMES[type] ?? type
