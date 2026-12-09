import { LoanDisbursalMode, LoanMethod, LoanStatus } from '#core/db/prisma'
import { hasPaiseOnly } from '#shared/utils/money'
import { z } from 'zod'

// Loans and advances (payroll stage 7, approved by the user 2026-12-02)

const id = z.number().int().positive()
const amount = z.number().gt(0, 'The amount must be more than 0').max(100_000_000).refine(hasPaiseOnly, { message: 'An amount has at most 2 decimals' })
// the first day of a calendar month (a pay month)
const month = z.date().refine((d) => d.getUTCDate() === 1 && d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0, 'Choose a pay month')
// a calendar day (00:00 UTC) - never a time of day, which would pass or fail "not in the future" by the hour
const day = z.date().refine((d) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0, 'Choose a day')
const text = (max: number) => z.string().trim().min(2, 'Write at least 2 characters').max(max)
const percent = z.number().min(0).max(100)

// a loan type with HR's settings; `id` = change that one
export const saveTypeInput = z
  .object({
    id: id.optional(),
    name: z.string().trim().min(2).max(80),
    method: z.enum(LoanMethod),
    interestRatePercent: percent.refine((v) => Math.abs(v * 1000 - Math.round(v * 1000)) < 1e-6, 'At most 3 decimals'),
    minServiceMonths: z.number().int().min(0).max(600),
    maxInstalments: z.number().int().min(1).max(360),
    maxOpen: z.number().int().min(1).max(20),
    maxInstalmentPercentOfGross: z.number().gt(0).max(100).refine(hasPaiseOnly, { message: 'At most 2 decimals' }),
    recoveryComponentId: id,
    taxableBenefit: z.boolean(),
    isActive: z.boolean(),
  })
  .strict()

const terms = { loanTypeId: id, amount, instalments: z.number().int().min(1).max(360) }
// what a loan of these terms would be - `employeeCode`: for someone else (HR, in the role portal)
const employeeCode = z.string().trim().min(1).max(40)
export const previewInput = z.object({ ...terms, employeeCode: employeeCode.optional() }).strict()
// asking for a loan - one's own (self-service), or `employeeCode`: HR for an employee
export const applyInput = z.object({ ...terms, firstRecoveryMonth: month, reason: text(500), employeeCode: employeeCode.optional() }).strict()
export const listInput = z
  .object({
    companyId: id.optional(),
    status: z.enum(LoanStatus).optional(),
    // employee code or name, any part
    search: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).max(100000).default(1),
    pageSize: z.number().int().min(1).max(200).default(50),
  })
  .strict()
export const idInput = z.object({ id }).strict()
export const modeInput = z.object({ id, disbursalMode: z.enum(LoanDisbursalMode) }).strict()
// paid out outside payroll: the day finance paid it and the bank reference
export const disburseInput = z.object({ id, disbursedOn: day, reference: text(100) }).strict()
export const pauseInput = z.object({ id, payMonth: month, reason: text(300) }).strict()
export const unpauseInput = z.object({ id, payMonth: month }).strict()
// paid back early by the employee
export const prepayInput = z.object({ id, amount, recoveredOn: day, reference: text(100), note: z.string().trim().max(300).optional() }).strict()
export const writeOffInput = z.object({ id, note: text(500) }).strict()
// a loan already running in SAP / greytHR, brought over as it stands (the cut-over)
export const bringOverInput = z
  .object({
    employeeCode: z.string().trim().min(1).max(40),
    ...terms,
    // the regular instalment as the old system takes it (whole rupees)
    instalment: z.number().int().positive().max(100_000_000),
    // percent a year as the old system has it (may differ from the type's rate today)
    interestRatePercent: percent,
    // of the amount, how much principal is repaid already
    alreadyRepaid: z.number().min(0).max(100_000_000).refine(hasPaiseOnly, { message: 'An amount has at most 2 decimals' }),
    // the last day it was repaid up to there
    repaidUpTo: day,
    firstRecoveryMonth: month,
    sourceReference: text(100),
    reason: text(500),
  })
  .strict()

// --- From a sheet (the cut-over, 2026-12-09): the old system's running loans, all at once ---
export const MAX_LOAN_SHEET_BYTES = 5 * 1024 * 1024
export const MAX_LOAN_SHEET_ROWS = 5000
const file = z.file().min(1, 'The file is empty').max(MAX_LOAN_SHEET_BYTES, 'The file must be 5 MB or smaller')
// which sheet of the file (default: its first visible one)
const sheet = z.string().trim().min(1).max(100).optional()
// What a column of the sheet is: the employee number and name; the loan's reference in the old system (it tells a loan
// already brought over from a new one); the loan type by its name; the amount lent; the number of instalments and the
// monthly instalment; the interest rate (percent a year); the principal already repaid; the day it was repaid up to;
// the first month an instalment is taken here; or not used
export const LOAN_SHEET_USES = ['EMPLOYEE_CODE', 'EMPLOYEE_NAME', 'REFERENCE', 'LOAN_TYPE', 'AMOUNT', 'INSTALMENTS', 'INSTALMENT', 'INTEREST_RATE', 'ALREADY_REPAID', 'REPAID_UP_TO', 'FIRST_RECOVERY_MONTH', 'IGNORE'] as const
export type LoanSheetUse = (typeof LOAN_SHEET_USES)[number]
const sheetColumn = z.object({ index: z.number().int().min(0).max(499), use: z.enum(LOAN_SHEET_USES) }).strict()
export const loanSheetReadInput = z.object({ file, sheet }).strict()
// The loan type, the day repaid up to and the first recovery month: typed here once for the whole sheet, unless the
// sheet has a column for it. `reason`: why these loans are brought over (kept on each).
const loanSheetCheck = { file, sheet, loanTypeId: id.optional(), repaidUpTo: day.optional(), firstRecoveryMonth: month.optional(), reason: text(500), columns: z.array(sheetColumn).min(1).max(500) }
// checks every row; `save`: true also saves - all the rows that can be loaded, or nothing while any row is to correct
export const loanSheetCheckInput = z.object({ ...loanSheetCheck, save: z.boolean().optional() }).strict()
export const loanSheetReportInput = z.object(loanSheetCheck).strict()
// taking back a loan brought over by mistake, while nothing has been recovered on it here
export const takeBackInput = z.object({ id, reason: text(300) }).strict()

export type SaveTypeInput = z.infer<typeof saveTypeInput>
export type LoanSheetReadInput = z.infer<typeof loanSheetReadInput>
export type LoanSheetCheckInput = z.infer<typeof loanSheetCheckInput>
export type TakeBackInput = z.infer<typeof takeBackInput>
export type PreviewInput = z.infer<typeof previewInput>
export type ApplyInput = z.infer<typeof applyInput>
export type ListInput = z.infer<typeof listInput>
export type ModeInput = z.infer<typeof modeInput>
export type DisburseInput = z.infer<typeof disburseInput>
export type PauseInput = z.infer<typeof pauseInput>
export type UnpauseInput = z.infer<typeof unpauseInput>
export type PrepayInput = z.infer<typeof prepayInput>
export type WriteOffInput = z.infer<typeof writeOffInput>
export type BringOverInput = z.infer<typeof bringOverInput>
