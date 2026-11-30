import { z } from 'zod'
import { salesGroupSchema } from '../employees.schema.js'

const ids = z.array(z.number().int().positive()).max(100).optional()

export const PROBATION_STATES = ['ATTENTION', 'OVERDUE', 'DUE_SOON', 'IN_PROBATION', 'CONFIRMED', 'UNSET', 'ALL'] as const
export const probationStateSchema = z.enum(PROBATION_STATES)

export const probationFilter = z.object({
  state: probationStateSchema.default('ATTENTION'),
  windowDays: z.number().int().min(1).max(365).default(30),
  search: z.string().trim().max(100).optional(),
  salesGroup: salesGroupSchema.optional(),
  companyIds: ids,
  plantIds: ids,
  departmentIds: ids,
})

export const probationInput = probationFilter.safeExtend({
  page: z.number().int().min(1).max(20_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(25),
})
