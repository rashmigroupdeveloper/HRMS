import { z } from 'zod'

// Payroll stage 7, arrears (approved by the user 2026-11-28): a run's arrears and what it lists instead

export const listInput = z.object({ runId: z.number().int().positive() }).strict()

// Recovering a month listed as overpaid on this run, as instalments (the user, 2026-12-09): asked for through the
// approval service; the loan type is one without interest; the amount at most what is listed
const day = z.date().refine((d) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0, 'Choose a day')
export const recoverInput = z
  .object({
    runId: z.number().int().positive(),
    employeeCode: z.string().trim().min(1).max(40),
    // the approved run of the month that was overpaid
    forRunId: z.number().int().positive(),
    loanTypeId: z.number().int().positive(),
    amount: z.number().gt(0, 'The amount must be more than 0').max(100_000_000).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, { message: 'An amount has at most 2 decimals' }),
    // whole rupees a month
    instalment: z.number().int('Whole rupees').min(1).max(100_000_000),
    firstRecoveryMonth: day.refine((d) => d.getUTCDate() === 1, 'Choose a pay month'),
    reason: z.string().trim().min(2, 'Say why (at least 2 characters)').max(500),
  })
  .strict()

export type ListInput = z.infer<typeof listInput>
export type RecoverInput = z.infer<typeof recoverInput>
