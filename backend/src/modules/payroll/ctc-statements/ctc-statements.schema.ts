import { z } from 'zod'

// B3, the annual CTC statement (approved by the user 2026-12-10): the salary in force and what the tax year's approved
// pay runs of the company paid, as a letter (Letter templates, kind CTC_STATEMENT) - for one employee or the whole company.

const id = z.number().int().positive()
const midnight = (d: Date) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0
// a calendar day
const day = z.date().refine((d) => midnight(d) && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, 'Choose a day from 2000 to 2100')
// 1 April of the tax year whose paid figures the statement shows
const taxYearFrom = day.refine((d) => d.getUTCMonth() === 3 && d.getUTCDate() === 1, 'A tax year starts on 1 April')
const employeeCode = z.string().trim().toUpperCase().min(1).max(30)

export const listInput = z.object({ companyId: id }).strict()

// one employee's statement: previewed, or issued (letterDate: none = today)
export const personInput = z.object({ employeeCode, templateId: id, taxYearFrom, letterDate: day.optional() }).strict()

// the whole company's statements: made by the job, one per person active or on notice with a salary on the letter date
export const companyInput = z.object({ companyId: id, templateId: id, taxYearFrom, letterDate: day.optional() }).strict()

export type PersonInput = z.infer<typeof personInput>
export type CompanyInput = z.infer<typeof companyInput>
