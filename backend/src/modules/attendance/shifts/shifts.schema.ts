import { idSchema, nameSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'
import { clockSchema, employeeCodeSchema } from '../attendance.schema.js'

// Shifts, schedule patterns and who follows which (2026-11-16; patterns for everyone - the user, 2026-11-23).

const shiftCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9_-]{1,10}$/, 'Use up to 10 letters or digits, e.g. GEN, A, NIGHT')
const minutesSchema = (max: number) => z.number().int().min(0).max(max)

export const createShiftInput = z.object({
  code: shiftCodeSchema,
  name: nameSchema,
  start: clockSchema,
  end: clockSchema,
  breakMinutes: minutesSchema(240),
  // where the first half ends ("13:00"); null / left out: the middle of the shift (2026-11-22)
  halfSplit: clockSchema.nullable().optional(),
  // when its days may be regularized or asked on duty - compulsory (the user, 2026-12-11)
  regularizationPolicyId: idSchema,
})

// a change of the timing needs the date it applies from: the days before it keep the times they had (dated shifts -
// 2026-11-23)
export const updateShiftInput = z
  .object({
    id: idSchema,
    code: shiftCodeSchema.optional(),
    name: nameSchema.optional(),
    start: clockSchema.optional(),
    end: clockSchema.optional(),
    breakMinutes: minutesSchema(240).optional(),
    halfSplit: clockSchema.nullable().optional(),
    effectiveFrom: z.date().optional(),
    isActive: z.boolean().optional(),
    // another regularization policy - from now on, not dated (2026-12-11)
    regularizationPolicyId: idSchema.optional(),
  })
  .refine((v) => v.effectiveFrom !== undefined || (v.start === undefined && v.end === undefined && v.breakMinutes === undefined && v.halfSplit === undefined), {
    message: 'Give the date the new times apply from',
    path: ['effectiveFrom'],
  })

// The schedule of several employees from a date (HR, in bulk): a pattern, the week of it the start date falls in (a
// 7 / 14 / 21-day pattern lines up with Monday-Sunday), and the attendance policy
export const assignShiftInput = z.object({
  employeeCodes: z.array(employeeCodeSchema).min(1).max(2000),
  patternId: idSchema,
  // which week of the pattern the start date's week is (1 = the first)
  startWeek: z.number().int().min(1).max(8).default(1),
  // the attendance policy (null / left out: the default policy - 2026-11-22)
  policyId: idSchema.nullable().optional(),
  effectiveFrom: z.date(),
})

export const employeeAssignmentsInput = z.object({ employeeCode: employeeCodeSchema })

// Who follows which pattern and policy today (2026-11-23): optionally only those matching a name / code, a place (company,
// plant, department, cost centre), a pattern or a policy
export const listSchedulesInput = z
  .object({
    search: z.string().trim().max(100).optional(),
    companyIds: z.array(idSchema).max(100).optional(),
    plantIds: z.array(idSchema).max(200).optional(),
    departmentIds: z.array(idSchema).max(200).optional(),
    costCenterIds: z.array(idSchema).max(200).optional(),
    patternId: idSchema.optional(),
    policyId: idSchema.optional(),
    // those following this holiday list today (null: those without a list - 2026-11-24)
    holidayListId: idSchema.nullable().optional(),
    // true: only those whose attendance is not tracked today (or marked from a later day); false: only the others
    // (2026-11-27)
    notTracked: z.boolean().optional(),
  })
  .optional()

export const createPatternInput = z.object({
  name: nameSchema,
  // a shift id per day of the cycle, 0 = off - usually 7, 14 or 21 days (weeks of Monday-Sunday), up to 8 weeks
  days: z.array(z.number().int().min(0)).min(1).max(56),
  // the days (1 = the first) worked in their first half only (e.g. a half-day Saturday)
  halfDays: z.array(z.number().int().min(1).max(56)).max(56).default([]),
})
// a change of the days needs the date it applies from: the days before it keep what they had (dated patterns - 2026-11-23)
export const updatePatternInput = z
  .object({
    id: idSchema,
    name: nameSchema.optional(),
    days: createPatternInput.shape.days.optional(),
    halfDays: z.array(z.number().int().min(1).max(56)).max(56).optional(),
    effectiveFrom: z.date().optional(),
    // makes it the default pattern from today (the one of employees with no schedule given - dated, 2026-11-23)
    isDefault: z.literal(true).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.effectiveFrom !== undefined || (v.days === undefined && v.halfDays === undefined), { message: 'Give the date the new days apply from', path: ['effectiveFrom'] })

export const exportSetupInput = z.object({
  section:z.enum(['shifts','patterns','policies','holidays','punches','schedules','locks']),
  year:z.number().int().min(2020).max(2100).optional(),
  schedules:listSchedulesInput,
  // holidays: only one holiday list's (the page's list filter - 2026-11-25)
  holidayListId:idSchema.optional(),
}).refine(v=>!['holidays','locks'].includes(v.section)||v.year!==undefined,{message:'Choose a year',path:['year']})
