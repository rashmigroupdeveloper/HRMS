import { z } from 'zod'
import { idSchema } from '#shared/schemas/common.schema'

const date = z.coerce.date().refine(d => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0, 'Choose a calendar date')
export const companyInput = z.object({ companyId: idSchema.nullable() })
export const caseInput = z.object({ id: idSchema })
export const savePolicyInput = companyInput.extend({
  // Optimistic concurrency: null means this company has no saved policy yet.
  updatedAt: z.coerce.date().nullable(),
  hrFinaliserRoleId: idSchema.nullable().optional(),
  terminationApprovalRequired: z.boolean().nullable().optional(),
  interviewEnabled: z.boolean().optional(),
  interviewReviewerRoleId: idSchema.nullable().optional(),
  targets: z.array(z.object({ companyId: idSchema, updatedAt: z.coerce.date().nullable() })).min(1).max(100).optional(),
  rules: z.array(z.object({ label: z.string().trim().min(1).max(100), stage: z.enum(['IT', 'ADMIN', 'FINANCE']).nullable().optional(), roleId: idSchema, isRequired: z.boolean(), isActive: z.boolean() })).max(30),
}).refine(v => new Set(v.rules.map(r => r.label.toLocaleLowerCase())).size === v.rules.length, { message: 'Give every clearance a different name', path: ['rules'] })
export const getInput = z.union([caseInput, z.object({ approvalRequestId: idSchema })])
export const submitInput = z.object({ requestedLwd: date, reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(2000) })
export const resolveNoticeInput = caseInput.extend({ noticeMonths: z.number().int().min(0).max(24), reason: z.string().trim().min(10).max(1000) })
export const listInput = z.object({ phase: z.enum(['APPROVAL', 'CLEARANCE', 'POST_CLEARANCE', 'CLOSED']).optional(), companyId: idSchema.optional(), state: z.enum(['SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'EXITED']).optional(), page: z.number().int().min(1).max(100000).default(1) })

export const subjectsInput = z.object({ search: z.string().trim().min(2).max(100) })
export const terminationInput = submitInput.extend({ employeeCode: z.string().trim().min(1).max(30) })
export const noteInput = caseInput.extend({ note: z.string().trim().min(10).max(2000) })
export const referAssetInput = caseInput.extend({ assignmentId: idSchema, note: z.string().trim().min(10).max(2000), proposedAmount: z.number().nonnegative().max(999999999).nullable(), currency: z.string().regex(/^[A-Z]{3}$/).nullable() }).refine(v => (v.proposedAmount === null) === (v.currency === null), 'An amount needs its currency')
export const financeInput = caseInput.extend({ resolutionId: idSchema, outcome: z.enum(['RECOVERED', 'RECOVERY_ACCEPTED', 'WAIVED']), currency: z.string().regex(/^[A-Z]{3}$/).nullable(), amount: z.number().nonnegative().max(999999999).nullable(), note: z.string().trim().min(10).max(2000) }).refine(v => v.outcome !== 'RECOVERY_ACCEPTED' || v.amount !== null && v.currency !== null, 'Record the accepted recovery amount')
export const waiverInput = caseInput.extend({ days: z.number().int().positive().max(732), reason: z.string().trim().min(10).max(2000) })
