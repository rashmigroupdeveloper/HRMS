import { z } from 'zod'
import { idSchema } from '#shared/schemas/common.schema'

const date = z.coerce.date().refine(d => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0, 'Choose a calendar date')
export const companyInput = z.object({ companyId: idSchema })
export const caseInput = z.object({ id: idSchema })
export const savePolicyInput = companyInput.extend({
  // Optimistic concurrency: null means this company has no saved policy yet.
  updatedAt: z.coerce.date().nullable(),
  rules: z.array(z.object({ label: z.string().trim().min(1).max(100), roleId: idSchema, isRequired: z.boolean(), isActive: z.boolean() })).max(30),
}).refine(v => new Set(v.rules.map(r => r.label.toLocaleLowerCase())).size === v.rules.length, { message: 'Give every clearance a different name', path: ['rules'] })
export const getInput = z.union([caseInput, z.object({ approvalRequestId: idSchema })])
export const submitInput = z.object({ requestedLwd: date, reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(2000) })
export const resolveNoticeInput = caseInput.extend({ noticeMonths: z.number().int().min(0).max(24), reason: z.string().trim().min(10).max(1000) })
export const listInput = z.object({ companyId: idSchema.optional(), state: z.enum(['SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'EXITED']).optional(), page: z.number().int().min(1).max(100000).default(1) })
