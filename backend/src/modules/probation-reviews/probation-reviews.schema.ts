import { z } from 'zod'
import { EvaluationCriterion } from '#core/db/prisma'
import { idSchema, calendarDateSchema, monthlyAmountSchema } from '#shared/schemas/common.schema'
import { employeesSchemas } from '#modules/employees'
const outcome = z.enum(['CONFIRM', 'EXTEND', 'SEPARATE'])
export const listInput = z.object({ companyId: idSchema.optional(), from: calendarDateSchema, to: calendarDateSchema, search: z.string().trim().max(100).optional() }).refine(v => v.to >= v.from, 'End date must follow start date')
export const startInput = z.object({ employeeCode: z.string().trim().min(1).max(30) })
export const reviewInput = z.object({ id: idSchema })
export const getInput = z.union([reviewInput, z.object({ approvalRequestId: idSchema })])
// the manager rates every criterion 1-10 with the evaluation (the user, 2026-12-13)
const ratingsSchema = z
  .array(z.object({ criterion: z.enum(EvaluationCriterion), score: z.number().int().min(1).max(10) }))
  .refine((rows) => new Set(rows.map((r) => r.criterion)).size === rows.length && rows.length === Object.keys(EvaluationCriterion).length, 'Rate every criterion once')
// An approved move into probation's PF (the user, 2026-12-13: HR fills it after the approval, for the approved employee
// only): from the move or not; the UAN when known; EPS - null = by the EPS rule
export const pfInput = reviewInput.extend({ pf: z.object({ applicable: z.boolean(), uan: employeesSchemas.uanSchema.optional(), epsMember: z.boolean().nullable() }) })
export const evaluationInput = reviewInput.extend({ recommendation: outcome, notes: z.string().trim().min(10).max(4000), ratings: ratingsSchema })
// A training review's CONFIRM moves the trainee into probation (employment stages, 2026-12-12): `probationEndDate` is the
// planned end of that probation. `salaryFrom`: the day the new salary starts - earlier than effectiveFrom for arrears
export const proposalInput = reviewInput.extend({
  outcome, notes: z.string().trim().min(10).max(4000), effectiveFrom: calendarDateSchema, extendedUntil: calendarDateSchema.optional(), templateId: idSchema.optional(),
  probationEndDate: calendarDateSchema.optional(), salaryFrom: calendarDateSchema.optional(),
  salary: z.object({ annualCtc: z.number().int().positive().max(2_000_000_000), performancePayAnnual: z.number().int().nonnegative().max(2_000_000_000).nullable(), currency: z.string().regex(/^[A-Z]{3}$/), lines: z.array(z.object({ salaryComponentId: idSchema, monthlyAmount: monthlyAmountSchema })).min(1).max(100),
    // the salary structure the form worked the breakup out by - recorded only when the lines are exactly what it gives (a record only - 2026-12-19)
    salaryStructureId: idSchema.nullable().optional() }).optional(),
}).superRefine((v,ctx) => {
  if (v.outcome === 'EXTEND' && (!v.extendedUntil || v.extendedUntil <= v.effectiveFrom)) ctx.addIssue({ code: 'custom', path: ['extendedUntil'], message: 'Give the new end date after the effective date' })
  if (v.outcome !== 'CONFIRM' && v.salary) ctx.addIssue({ code: 'custom', path: ['salary'], message: 'A new salary belongs to a confirmation or a move into probation' })
  if (v.salaryFrom && !v.salary) ctx.addIssue({ code: 'custom', path: ['salaryFrom'], message: 'A salary start date needs a new salary' })
  if (v.salaryFrom && v.salaryFrom > v.effectiveFrom) ctx.addIssue({ code: 'custom', path: ['salaryFrom'], message: 'The new salary cannot start after the decision takes effect' })
})
