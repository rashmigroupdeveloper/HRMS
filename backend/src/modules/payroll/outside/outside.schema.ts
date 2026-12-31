import { z } from 'zod'

// Paid outside HRMS (the user, 2026-12-31): the pay months someone's payroll is done outside HRMS.

const id = z.number().int().positive()
// a pay month: its first day (midnight UTC)
const payMonth = z.date().refine((d) => d.getUTCDate() === 1 && d.getTime() % 86_400_000 === 0 && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, 'Choose a pay month')
const employeeCode = z.string().trim().min(1).max(30)

export const outsideListInput = z
  .object({
    companyId: id.optional(),
    // CURRENT: outside now or from a later month; ALL: also those HRMS pays again
    show: z.enum(['CURRENT', 'ALL']).default('CURRENT'),
    page: z.number().int().min(1).max(100000).default(1),
    pageSize: z.number().int().min(1).max(200).default(50),
  })
  .strict()

export const outsidePersonInput = z.object({ employeeCode }).strict()

export const setOutsideInput = z
  .object({ employeeCode, fromMonth: payMonth, reason: z.string().trim().min(3, 'Say why (at least 3 characters)').max(300) })
  .strict()

// `backFrom`: the first pay month HRMS pays them again; null: no return planned (takes a planned one back)
export const comeBackInput = z.object({ id, backFrom: payMonth.nullable(), expectedUpdatedAt: z.date() }).strict()

export const removeOutsideInput = z.object({ id, expectedUpdatedAt: z.date() }).strict()

export const outsideAttendanceInput = z.object({ payMonth, companyId: id.optional() }).strict()

export type OutsideListInput = z.infer<typeof outsideListInput>
export type SetOutsideInput = z.infer<typeof setOutsideInput>
export type ComeBackInput = z.infer<typeof comeBackInput>
export type RemoveOutsideInput = z.infer<typeof removeOutsideInput>
export type OutsideAttendanceInput = z.infer<typeof outsideAttendanceInput>
