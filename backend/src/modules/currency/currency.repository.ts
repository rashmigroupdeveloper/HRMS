import { getRate as readRate, type FxRate } from '#core/currency/rates'

// data access: a market exchange rate is not a person's record
export function getRate(from: string, to: string): Promise<FxRate> {
  return readRate(from, to)
}
