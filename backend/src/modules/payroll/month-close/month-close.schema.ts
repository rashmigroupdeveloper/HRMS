import { z } from 'zod'

// Closing a company's pay month (approved by the user 2026-12-09): once the books match it is closed - a record of who,
// when and the figures; reopened with the reason.

const id = z.number().int().positive()
// a pay month: its first day (midnight UTC)
const payMonth = z.date().refine((d) => d.getUTCDate() === 1 && d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0, 'Choose a pay month')

export const monthInput = z.object({ companyId: id, payMonth }).strict()
export const closeInput = z.object({ companyId: id, payMonth, note: z.string().trim().max(500).optional() }).strict()
export const reopenInput = z.object({ companyId: id, payMonth, reason: z.string().trim().min(2, 'Say why (at least 2 characters)').max(500) }).strict()

export type MonthInput = z.infer<typeof monthInput>
export type CloseInput = z.infer<typeof closeInput>
export type ReopenInput = z.infer<typeof reopenInput>
