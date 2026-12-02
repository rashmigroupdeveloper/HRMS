import { z } from 'zod'
import { idSchema, calendarDateSchema, monthlyAmountSchema } from '#shared/schemas/common.schema'
const outcome = z.enum(['CONFIRM', 'EXTEND', 'SEPARATE'])
export const listInput = z.object({ companyId: idSchema.optional(), from: calendarDateSchema, to: calendarDateSchema, search: z.string().trim().max(100).optional() }).refine(v => v.to >= v.from, 'End date must follow start date')
export const startInput = z.object({ employeeCode: z.string().trim().min(1).max(30) })
export const reviewInput = z.object({ id: idSchema })
export const getInput = z.union([reviewInput, z.object({ approvalRequestId: idSchema })])
export const evaluationInput = reviewInput.extend({ recommendation: outcome, notes: z.string().trim().min(10).max(4000) })
export const proposalInput = reviewInput.extend({
  outcome, notes: z.string().trim().min(10).max(4000), effectiveFrom: calendarDateSchema, extendedUntil: calendarDateSchema.optional(), templateId: idSchema.optional(),
  salary: z.object({ annualCtc: z.number().int().positive().max(2_000_000_000), performancePayAnnual: z.number().int().nonnegative().max(2_000_000_000).nullable(), currency: z.string().regex(/^[A-Z]{3}$/), lines: z.array(z.object({ salaryComponentId: idSchema, monthlyAmount: monthlyAmountSchema })).min(1).max(100) }).optional(),
}).superRefine((v,ctx) => {
  if (v.outcome === 'CONFIRM' && !v.templateId) ctx.addIssue({ code: 'custom', path: ['templateId'], message: 'Choose a confirmation letter template' })
  if (v.outcome === 'EXTEND' && (!v.extendedUntil || v.extendedUntil <= v.effectiveFrom)) ctx.addIssue({ code: 'custom', path: ['extendedUntil'], message: 'Give the new probation end date after the effective date' })
  if (v.outcome !== 'CONFIRM' && v.salary) ctx.addIssue({ code: 'custom', path: ['salary'], message: 'A confirmation salary belongs to a confirmation decision' })
})
