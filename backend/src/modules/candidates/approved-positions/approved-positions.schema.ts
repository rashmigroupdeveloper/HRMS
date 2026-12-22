import { z } from 'zod'
import { idSchema, nameSchema } from '#shared/schemas/common.schema'

const amount = z.number().int().positive().max(2_000_000_000)
export const positionFields = z.object({
  title: nameSchema,
  approvalReference: z.string().trim().min(1).max(150),
  approvedOn: z.date(),
  companyId: idSchema, plantId: idSchema, departmentId: idSchema,
  costCenterId: idSchema.nullable().optional(), oumisPostId: idSchema.nullable().optional(),
  workLocationId: idSchema.nullable().optional(), positionId: idSchema.nullable().optional(), gradeId: idSchema.nullable().optional(),
  managerId: idSchema, hodId: idSchema,
  annualCtcMin: amount, annualCtcMax: amount,
  currency: z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default('INR'),
  openings: z.number().int().min(1).max(1000).default(1),
})
export const createPositionInput = positionFields.extend({ draftRevision: z.uuid().optional() }).refine(x => x.annualCtcMax >= x.annualCtcMin, { path: ['annualCtcMax'], message: 'Maximum CTC must cover the minimum' })
export const updatePositionInput = positionFields.extend({ id: idSchema, expectedUpdatedAt: z.date() }).refine(x => x.annualCtcMax >= x.annualCtcMin, { path: ['annualCtcMax'], message: 'Maximum CTC must cover the minimum' })
export const positionIdInput = z.object({ id: idSchema })
export const listPositionsInput = z.object({ includeClosed: z.boolean().optional() }).optional()
export const closePositionInput = z.object({ id: idSchema, closed: z.boolean(), expectedUpdatedAt: z.date() })
export const peopleInput = z.object({
  companyId: idSchema, plantId: idSchema, departmentId: idSchema, oumisPostId: idSchema.optional(), costCenterId: idSchema.optional(),
  search: z.string().trim().max(100).default(''), hodSearch: z.string().trim().max(100).optional(),
})
export const replacementInput = z.object({ positionId: idSchema, employeeCode: z.string().trim().min(1).max(30) })

export const atsMastersInput = z.strictObject({ requesterEmail: z.email().optional() })
export const atsVacancyInput = positionFields.extend({
  approvalReference: z.string().regex(/^ATS-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  approvedOn: z.iso.date().transform(day => new Date(day + 'T00:00:00Z')),
}).strict().refine(x => x.annualCtcMax >= x.annualCtcMin, { message: 'Invalid fixed CTC range' })
