import { z } from 'zod'

const id = z.number().int().positive()
export const month = z.date().refine(d => d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100 && d.getUTCDate() === 1 && d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0, 'Choose a calendar month from 2000 to 2100')
const monthsBetween = (from: Date, to: Date) => (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth() + 1
export const setupInput = z.object({ payMonth: month }).strict()
// The runs of a calendar year, or of a range of pay months (`from`..`to`, both included; one month = the same twice) - the
// Payroll page's year rail and month board (2026-12-31). `kinds`: only these run kinds
export const listInput = z
  .object({
    year: z.number().int().min(2000).max(2100).optional(),
    from: month.optional(),
    to: month.optional(),
    companyId: id.optional(),
    kinds: z.array(z.enum(['REGULAR', 'SETTLEMENT', 'BONUS', 'SUPPLEMENTARY', 'HELD'])).min(1).max(5).optional(),
    // what each run pays out - and, for one pay month, the month: added up from every line, so only where it is shown
    withNet: z.boolean().optional(),
    page: z.number().int().min(1).max(100000).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .strict()
  .refine((i) => (i.year !== undefined) !== (i.from !== undefined || i.to !== undefined) && (i.from !== undefined) === (i.to !== undefined), 'Give a year, or both the first and the last pay month')
  .refine((i) => !i.from || !i.to || (i.from <= i.to && monthsBetween(i.from, i.to) <= 24), 'Choose at most 24 pay months, the first before the last')
export const getInput = z.object({ id }).strict()
export const runKindInput = z.enum(['REGULAR', 'BONUS', 'SUPPLEMENTARY']).default('REGULAR')
export const createInput = z.object({ companyId: id, kind: runKindInput, payMonth: month, expectedAttendanceFrom: z.date(), expectedAttendanceTo: z.date() }).strict()
// "Send for approval" (stage 5)
export const sendInput = z.object({ runId: id }).strict()
export type ListInput = z.infer<typeof listInput>
export type SendInput = z.infer<typeof sendInput>
export type CreateInput = z.input<typeof createInput>
