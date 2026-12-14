import { z } from 'zod'

// Opening salaries at the cut-over (decided by the user 2026-12-08): HR's own salary sheet - one row per employee with
// the monthly breakup - loaded once as each person's opening salary, with no approval per person. The sheet is read as
// it is: HR says what each of its columns is (never a layout written in code).

export const MAX_OPENING_BYTES = 5 * 1024 * 1024
// (about 6 seconds for 1,600 people with 14 lines each in one transaction - measured 2026-12-08)
export const MAX_OPENING_ROWS = 5000

const id = z.number().int().positive()
const file = z.file().min(1, 'The file is empty').max(MAX_OPENING_BYTES, 'The file must be 5 MB or smaller')
// which sheet of the file (default: its first visible one)
const sheet = z.string().trim().min(1).max(100).optional()
// a calendar day (midnight UTC, as the date pickers send it)
const day = z.date().refine((d) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0 && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, 'Choose a day from 2000 to 2100')

// What a column of the sheet is: the employee number; the employee's name (it confirms a number that is found only
// with its leading zeros apart); one salary component's monthly amount; the sheet's OWN total of the monthly breakup,
// or its annual fixed CTC (12 x the breakup) - at least one of the two, so a column left out by mistake is caught; the
// annual variable pay; or not used
export const COLUMN_USES = ['EMPLOYEE_CODE', 'EMPLOYEE_NAME', 'COMPONENT', 'MONTHLY_TOTAL', 'ANNUAL_FIXED_CTC', 'ANNUAL_VARIABLE', 'IGNORE'] as const
export type ColumnUse = (typeof COLUMN_USES)[number]

// One column by its position in the sheet (0 = the first) - headings can repeat, positions cannot
const column = z
  .object({ index: z.number().int().min(0).max(499), use: z.enum(COLUMN_USES), salaryComponentId: id.optional() })
  .strict()
  .refine((c) => (c.use === 'COMPONENT') === (c.salaryComponentId !== undefined), { message: 'A component column names its salary component - the others none', path: ['salaryComponentId'] })

// The sheet's headings, to say what each column is
export const readInput = z.object({ file, sheet }).strict()

// Checks every row; `save`: true also saves - all the rows that can be loaded, or nothing while any row is to correct
const currencies = new Set<string>(Intl.supportedValuesOf('currency'))
const posting = z.strictObject({
  country: z.string().regex(/^[A-Z]{2}$/).refine(code => code !== 'IN'),
  currency: z.string().refine(code => currencies.has(code), 'Choose a supported salary currency'),
})
const check = { file, sheet, posting: posting.optional(), effectiveFrom: day, columns: z.array(column).min(1).max(500) }
export const checkInput = z.object({ ...check, save: z.boolean().optional() }).strict()
// Every row with what the import would do with it, as Excel
export const reportInput = z.object(check).strict()

export type ReadInput = z.infer<typeof readInput>
export type CheckInput = z.infer<typeof checkInput>
export type ReportInput = z.infer<typeof reportInput>
