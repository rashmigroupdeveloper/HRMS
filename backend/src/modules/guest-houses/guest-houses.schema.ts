import { idSchema } from '#shared/schemas/common.schema'
import { hasPaiseOnly } from '#shared/utils/money'
import { z } from 'zod'

const day = z.date().refine((date) => date.getTime() % 86_400_000 === 0, 'Use a calendar date')

export const listInput = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ALL', 'DRAFT', 'RELEASED', 'IN_PAYROLL']).default('ALL'),
  page: z.number().int().min(1).max(100000).default(1),
}).strict()

export const changeInput = z.object({ id: idSchema, expectedUpdatedAt: z.date() }).strict()

export const saveInput = z.object({
  existing: changeInput.optional(),
  employeeCode: z.string().trim().toUpperCase().min(1).max(40),
  bookingReference: z.string().trim().toUpperCase().min(1).max(100),
  checkIn: day,
  checkOut: day,
  amount: z.number().positive().max(1_000_000_000).refine(hasPaiseOnly, 'Enter an amount to the nearest paisa'),
}).strict().refine(({ checkIn, checkOut }) => checkIn <= checkOut, {
  path: ['checkOut'],
  message: 'Checkout must be on or after check-in',
})

export const releaseInput = changeInput.extend({ release: z.boolean() })
export type ListInput = z.infer<typeof listInput>
export type SaveInput = z.infer<typeof saveInput>
