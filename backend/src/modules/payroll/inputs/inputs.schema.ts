import { z } from 'zod'
import { hasPaiseOnly } from '#shared/utils/money'

const id = z.number().int().positive()

// An input's amount: more than 0, at most 1 crore, to the paisa
const amount = z.number().gt(0, 'The amount must be more than 0').max(10_000_000).refine(hasPaiseOnly, { message: 'An amount has at most 2 decimals' })
// Why it is entered - shown on the run and kept in the change history
const note = z.string().trim().min(2, 'Say why (at least 2 characters)').max(500)

export const inputsListInput = z
  .object({
    runId: id,
    // only one person's inputs
    personId: id.optional(),
    salaryComponentId: id.optional(),
    // employee code or name, any part
    search: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).max(100000).default(1),
    pageSize: z.number().int().min(1).max(200).default(50),
  })
  .strict()

export const createInputInput = z.object({ runId: id, personId: id, salaryComponentId: id, amount, note }).strict()

export const updateInputInput = z.object({ runId: id, id, salaryComponentId: id.optional(), amount: amount.optional(), note: note.optional() }).strict()

export const deleteInputInput = z.object({ runId: id, id }).strict()

// --- From a sheet (the user, 2026-12-09): one row per employee, one column per component ---
export const MAX_SHEET_BYTES = 5 * 1024 * 1024
export const MAX_SHEET_ROWS = 5000
// the largest input (1 crore, as the single entry), in paise
export const MAX_INPUT_PAISE = 1_000_000_000
const file = z.file().min(1, 'The file is empty').max(MAX_SHEET_BYTES, 'The file must be 5 MB or smaller')
// which sheet of the file (default: its first visible one)
const sheet = z.string().trim().min(1).max(100).optional()
// What a column of the sheet is: the employee number; the employee's name (it confirms a number found only with its
// leading zeros apart); one component's amount of the month; a note of the row (it takes the place of the sheet's note
// for that person); or not used
export const SHEET_USES = ['EMPLOYEE_CODE', 'EMPLOYEE_NAME', 'COMPONENT', 'NOTE', 'IGNORE'] as const
export type SheetUse = (typeof SHEET_USES)[number]
const column = z
  .object({ index: z.number().int().min(0).max(499), use: z.enum(SHEET_USES), salaryComponentId: id.optional() })
  .strict()
  .refine((c) => (c.use === 'COMPONENT') === (c.salaryComponentId !== undefined), { message: 'A component column names its salary component - the others none', path: ['salaryComponentId'] })
export const sheetReadInput = z.object({ runId: id, file, sheet }).strict()
// `note`: why these amounts are entered (kept on each, unless the row has its own); `replaceExisting`: for each person of
// the sheet, remove the inputs of the sheet's components and put the sheet's in their place (the user, 2026-12-09)
const sheetCheck = { runId: id, file, sheet, note, replaceExisting: z.boolean().default(false), columns: z.array(column).min(1).max(500) }
// checks every row; `save`: true also saves - all the rows that can be loaded, or nothing while any row is to correct
export const sheetCheckInput = z.object({ ...sheetCheck, save: z.boolean().optional() }).strict()
export const sheetReportInput = z.object(sheetCheck).strict()

// Closing the month's inputs, and reopening them with the reason (the user, 2026-12-09)
export const closeInputsInput = z.object({ runId: id }).strict()
export const reopenInputsInput = z.object({ runId: id, reason: note }).strict()

export type InputsListInput = z.infer<typeof inputsListInput>
export type SheetReadInput = z.infer<typeof sheetReadInput>
export type SheetCheckInput = z.infer<typeof sheetCheckInput>
