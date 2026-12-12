import { idSchema } from '#shared/schemas/common.schema'
import { hasPaiseOnly } from '#shared/utils/money'
import { z } from 'zod'

const day = z.date().refine((date) => date.getTime() % 86_400_000 === 0, 'Use a calendar date')

export const listInput = z.object({
  search: z.string().trim().max(100).optional(),
  status: z.enum(['ALL', 'DRAFT', 'RELEASED', 'IN_PAYROLL']).default('ALL'),
  checkoutMonth: day.refine((date) => date.getUTCDate() === 1 && date.getUTCFullYear() >= 1990 && date.getUTCFullYear() <= 2100, 'Choose a checkout month from 1990 to 2100').optional(),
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
export const releaseManyInput = z.object({
  charges: z.array(changeInput).min(1).max(50).refine((charges) => new Set(charges.map(({ id }) => id)).size === charges.length, 'Select each charge once'),
}).strict()

export const MAX_IMPORT_ROWS = 500
export const IMPORT_FIELDS = ['EMPLOYEE_CODE', 'BOOKING_REFERENCE', 'CHECK_IN', 'CHECK_OUT', 'AMOUNT'] as const
const importUse = z.enum([...IMPORT_FIELDS, 'IGNORE'])
export type ImportUse = z.infer<typeof importUse>

export const readImportInput = z.object({
  file: z.file().min(1).max(5 * 1024 * 1024, 'The workbook must be 5 MB or smaller'),
  sheet: z.string().trim().min(1).max(100).optional(),
}).strict()

export const checkImportInput = readImportInput.extend({
  columns: z.array(z.object({ index: z.number().int().min(0).max(499), use: importUse }).strict()).min(1).max(500),
  save: z.boolean().default(false),
})

export type ListInput = z.infer<typeof listInput>
export type SaveInput = z.infer<typeof saveInput>
export type ReadImportInput = z.infer<typeof readImportInput>
export type CheckImportInput = z.infer<typeof checkImportInput>
export type ReleaseManyInput = z.infer<typeof releaseManyInput>
