import { z } from 'zod'
import { hasPaiseOnly } from '#shared/utils/money'

// The cut-over's register comparison (the user, 2026-12-08: "proceed with the register comparison"): the old payroll's
// monthly salary register - one row per employee with the days, each earning, the gross, each deduction and the net -
// compared with what a pay run here worked out, person by person and component by component. The register is read as
// it is: HR says what each column is (never a layout written in code). Nothing is stored.

export const MAX_REGISTER_BYTES = 5 * 1024 * 1024
export const MAX_REGISTER_ROWS = 5000

const id = z.number().int().positive()
const file = z.file().min(1, 'The file is empty').max(MAX_REGISTER_BYTES, 'The file must be 5 MB or smaller')
// which sheet of the file (default: its first visible one)
const sheet = z.string().trim().min(1).max(100).optional()

// What a column of the register is: the employee number; the employee's name (it confirms a number found only with its
// leading zeros apart); the paid days and the unpaid (loss of pay) days; one salary component's amount of the month - an
// earning, a deduction or what the employer pays on top; the register's own gross, total deductions and net pay; or not
// used
export const COMPARE_USES = ['EMPLOYEE_CODE', 'EMPLOYEE_NAME', 'PAID_DAYS', 'UNPAID_DAYS', 'COMPONENT', 'GROSS', 'TOTAL_DEDUCTIONS', 'NET_PAY', 'IGNORE'] as const
export type CompareUse = (typeof COMPARE_USES)[number]

// One column by its position in the sheet (0 = the first) - headings can repeat, positions cannot
const column = z
  .object({ index: z.number().int().min(0).max(499), use: z.enum(COMPARE_USES), salaryComponentId: id.optional() })
  .strict()
  .refine((c) => (c.use === 'COMPONENT') === (c.salaryComponentId !== undefined), { message: 'A component column names its salary component - the others none', path: ['salaryComponentId'] })

// The register's headings, to say what each column is
export const readInput = z.object({ runId: id, file, sheet }).strict()

// `tolerance`: a difference in money up to this many rupees is not reported (0 = to the paisa) - HR's choice for the
// comparison at hand, never a figure kept in code; days always compare exactly
const compare = { runId: id, file, sheet, columns: z.array(column).min(1).max(500), tolerance: z.number().min(0).max(100_000).refine(hasPaiseOnly, { message: 'At most 2 decimals' }).default(0) }
export const compareInput = z.object(compare).strict()
// Every difference, as Excel
export const reportInput = z.object(compare).strict()

export type ReadInput = z.infer<typeof readInput>
export type CompareInput = z.infer<typeof compareInput>
