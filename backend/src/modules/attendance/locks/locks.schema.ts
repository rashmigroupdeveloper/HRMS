import { EmploymentType, WorkforceCategory } from '#core/db/prisma'
import { employeesSchemas } from '#modules/employees'
import { idSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'

// The attendance month lock (the user, 2026-11-22) and the month's start day.

export const yearInput = z.object({ year: z.number().int().min(2000).max(2100) })

// an attendance month ("November" with the 26th as start day = 26 Oct - 25 Nov)
export const monthLockInput = z.object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12) })

// `withSummary`: also the whole group's people of the month (the lock review page, 2026-12-18 - never the role home's card)
export const checklistInput = monthLockInput.extend({ withSummary: z.boolean().optional() })

// The lock review (the user, 2026-12-18): everyone's month before it is locked - the muster's filters, "only people with" a
// mark on a day of the month, and (the user, same day: "more filters - cost centre, OUMIS...") the directory's: cost
// centre, OUMIS (working) company / plant / department, work location, designation, grade, employment type, workforce
export const MONTH_MARKS = ['MISSED_PUNCH', 'ABSENT', 'LATE', 'LEAVE', 'ON_DUTY', 'CORRECTED'] as const
export const exportReviewInput = monthLockInput.extend({
  search: z.string().trim().max(100).optional(),
  companyIds: z.array(idSchema).max(100).optional(),
  plantIds: z.array(idSchema).max(100).optional(),
  departmentIds: z.array(idSchema).max(100).optional(),
  costCenterIds: z.array(idSchema).max(200).optional(),
  misCompanyIds: z.array(idSchema).max(100).optional(),
  misPlantIds: z.array(idSchema).max(200).optional(),
  misDepartmentIds: z.array(idSchema).max(100).optional(),
  workLocationIds: z.array(idSchema).max(100).optional(),
  designationIds: z.array(idSchema).max(200).optional(),
  gradeIds: z.array(idSchema).max(100).optional(),
  employmentTypes: z.array(z.enum(EmploymentType)).max(10).optional(),
  workforceCategories: z.array(z.enum(WorkforceCategory)).max(2).optional(),
  salesGroup: employeesSchemas.salesGroupSchema.optional(),
  onlyWith: z.enum(MONTH_MARKS).optional(),
})
export const reviewInput = exportReviewInput.extend({ page: z.number().int().min(1).max(100000).default(1), pageSize: z.number().int().min(1).max(200).default(50) })

export const unlockMonthInput = monthLockInput.extend({ reason: z.string().trim().min(3, 'Give the reason').max(500) })

// the day an attendance month starts: 1 = the calendar month; up to 28
export const cycleStartInput = z.object({ cycleStartDay: z.number().int().min(1).max(28) })
