import { z } from 'zod'
import { calendarDateSchema } from '#shared/schemas/common.schema'

// Bulk annual salary increments / revisions from HR's Excel workbook:
// each valid row raises a SALARY_REVISION JobChangeRequest through the company's existing approval chain.

export const MAX_BULK_REVISION_BYTES = 5 * 1024 * 1024
export const MAX_BULK_REVISION_ROWS = 2000

const file = z.file().min(1, 'The file is empty').max(MAX_BULK_REVISION_BYTES, 'The file must be 5 MB or smaller')
const sheet = z.string().trim().min(1).max(100).optional()

export const COLUMN_USES = [
  'EMPLOYEE_CODE',
  'EMPLOYEE_NAME',
  'EFFECTIVE_FROM',
  'REASON',
  'ANNUAL_VARIABLE',
  'COMPONENT',
  'MONTHLY_TOTAL',
  'ANNUAL_FIXED_CTC',
  'IGNORE',
] as const
export type ColumnUse = (typeof COLUMN_USES)[number]

const column = z
  .object({
    index: z.number().int().min(0).max(499),
    use: z.enum(COLUMN_USES),
    salaryComponentId: z.number().int().positive().optional(),
  })
  .strict()
  .refine((c) => (c.use === 'COMPONENT') === (c.salaryComponentId !== undefined), 'Choose a salary component for each component column')

const baseCheck = {
  file,
  sheet,
  // Used for every row whose Effective from / Reason column is absent or blank.
  effectiveFrom: calendarDateSchema.optional(),
  reason: z.string().trim().min(1, 'Reason cannot be empty').max(500).optional(),
  columns: z.array(column).min(1).max(500),
}

export const readInput = z.object({ file, sheet }).strict()
export const checkInput = z.object({ ...baseCheck, save: z.boolean().optional() }).strict()
export const reportInput = z.object(baseCheck).strict()

export type ReadInput = z.infer<typeof readInput>
export type CheckInput = z.infer<typeof checkInput>
export type ReportInput = z.infer<typeof reportInput>
