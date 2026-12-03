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

export type SaveTypeInput = z.infer<typeof saveTypeInput>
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
