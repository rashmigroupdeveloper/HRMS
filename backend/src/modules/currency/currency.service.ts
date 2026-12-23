import { RateUnavailableError } from '#core/currency/rates'
import { ORPCError } from '@orpc/server'
import * as currencyRepository from './currency.repository.js'
import type { z } from 'zod'
import type { rateInput } from './currency.schema.js'

// The live rate for display on the salary screens (the user, 2026-12-22). Never written onto a salary, never used to
// pay or to add amounts of different currencies.
export async function getRate(input: z.infer<typeof rateInput>) {
  try {
    return await currencyRepository.getRate(input.from, input.to)
  } catch (error) {
    if (error instanceof RateUnavailableError) {
      throw new ORPCError('SERVICE_UNAVAILABLE', { message: error.message, cause: error })
    }
    throw error
  }
}
