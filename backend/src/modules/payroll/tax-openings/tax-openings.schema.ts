import { z } from 'zod'

// Payroll stage 4 (approved 2026-11-27): what an employee earned and had deducted as income tax earlier in a tax year,
// outside this system (greytHR before the go-live, or a previous employer - Form 122).

const id = z.number().int().positive()
const midnight = (d: Date) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0
// 1 April of a tax year
const taxYearFrom = z.date().refine((d) => midnight(d) && d.getUTCMonth() === 3 && d.getUTCDate() === 1 && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, 'A tax year starts on 1 April')
// a pay month: its first day
const payMonth = z.date().refine((d) => midnight(d) && d.getUTCDate() === 1, 'Choose a month')
const rupees = z.number().int('Whole rupees').min(0).max(1_000_000_000)

export const openingsListInput = z
  .object({
    taxYearFrom,
    companyId: id.optional(),
    // employee code or name, any part
    search: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).max(100000).default(1),
    pageSize: z.number().int().min(1).max(200).default(50),
  })
  .strict()

export const saveOpeningInput = z
  .object({
    // a new row (no id) is for this employee; a changed row keeps its employee and tax year
    id: id.optional(),
    employeeCode: z.string().trim().toUpperCase().min(1).max(30),
    taxYearFrom,
    // the last month the figures cover (they cover the tax year up to and including it)
    throughPayMonth: payMonth,
    taxableIncome: rupees,
    taxDeducted: rupees,
    note: z.string().trim().max(500).nullable().optional(),
  })
  .strict()
  .refine((v) => v.throughPayMonth >= v.taxYearFrom && v.throughPayMonth < new Date(Date.UTC(v.taxYearFrom.getUTCFullYear() + 1, 3, 1)), {
    message: 'The last month covered must be inside the tax year',
    path: ['throughPayMonth'],
  })

export const deleteOpeningInput = z.object({ id }).strict()

// --- From a sheet (the cut-over, 2026-12-09): the old payroll's figures of the tax year so far, everyone at once ---
export const MAX_SHEET_BYTES = 5 * 1024 * 1024
export const MAX_SHEET_ROWS = 5000
const file = z.file().min(1, 'The file is empty').max(MAX_SHEET_BYTES, 'The file must be 5 MB or smaller')
// which sheet of the file (default: its first visible one)
const sheet = z.string().trim().min(1).max(100).optional()
// What a column of the sheet is: the employee number; the employee's name (it confirms a number found only with its
// leading zeros apart); the taxable income of the tax year so far; the income tax deducted so far; or not used
export const SHEET_USES = ['EMPLOYEE_CODE', 'EMPLOYEE_NAME', 'TAXABLE_INCOME', 'TAX_DEDUCTED', 'IGNORE'] as const
export type SheetUse = (typeof SHEET_USES)[number]
// one column by its position in the sheet (0 = the first)
const column = z.object({ index: z.number().int().min(0).max(499), use: z.enum(SHEET_USES) }).strict()

export const sheetReadInput = z.object({ file, sheet }).strict()
// The tax year and the last month the figures cover are typed once for the whole sheet. `replaceExisting`: also load
// the people who already have figures for the tax year (the user, 2026-12-09 - left alone unless ticked).
const sheetCheck = {
  file,
  sheet,
  taxYearFrom,
  throughPayMonth: payMonth,
  note: z.string().trim().max(500).nullable().optional(),
  replaceExisting: z.boolean().default(false),
  columns: z.array(column).min(1).max(500),
}
const insideTaxYear = (v: { taxYearFrom: Date; throughPayMonth: Date }) => v.throughPayMonth >= v.taxYearFrom && v.throughPayMonth < new Date(Date.UTC(v.taxYearFrom.getUTCFullYear() + 1, 3, 1))
const outsideYear = { message: 'The last month covered must be inside the tax year', path: ['throughPayMonth'] }
// checks every row; `save`: true also saves - all the rows that can be loaded, or nothing while any row is to correct
export const sheetCheckInput = z.object({ ...sheetCheck, save: z.boolean().optional() }).strict().refine(insideTaxYear, outsideYear)
export const sheetReportInput = z.object(sheetCheck).strict().refine(insideTaxYear, outsideYear)

export type OpeningsListInput = z.infer<typeof openingsListInput>
export type SaveOpeningInput = z.infer<typeof saveOpeningInput>
export type SheetReadInput = z.infer<typeof sheetReadInput>
export type SheetCheckInput = z.infer<typeof sheetCheckInput>
