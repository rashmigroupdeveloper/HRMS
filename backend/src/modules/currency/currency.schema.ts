import { z } from 'zod'

const currencies = new Set(Intl.supportedValuesOf('currency'))
const currencyCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code, e.g. USD')
  .refine((code) => currencies.has(code), 'Use a supported currency code, e.g. USD')

// A live rate for display (the user, 2026-12-22). `to` defaults to INR - the salary screens show the contract amount
// and its INR equivalent beside it.
export const rateInput = z.object({
  from: currencyCode,
  to: currencyCode.default('INR'),
})
