import { z } from 'zod'
import { idSchema } from '#shared/schemas/common.schema'
export const caseInput = z.object({ id: idSchema })
export const scopeInput = z.object({ companyId: idSchema.nullable() })
export const questionInput = scopeInput.extend({ id: idSchema.optional(), code: z.string().trim().toUpperCase().min(1).max(40), prompt: z.string().trim().min(5).max(1000), answerKind: z.enum(['TEXT', 'CHOICE', 'RATING']), options: z.array(z.string().trim().min(1).max(200)).max(20), minRating: z.number().int().min(0).max(10).nullable(), maxRating: z.number().int().min(1).max(10).nullable(), isRequired: z.boolean(), displayOrder: z.number().int().min(0).max(1000), isActive: z.boolean() }).superRefine((v, ctx) => {
  if (v.answerKind === 'CHOICE' && (v.options.length < 2 || new Set(v.options).size !== v.options.length)) ctx.addIssue({ code: 'custom', message: 'Choice questions need at least two distinct options' })
  if (v.answerKind === 'RATING' && (v.minRating === null || v.maxRating === null || v.minRating >= v.maxRating)) ctx.addIssue({ code: 'custom', message: 'Enter a rating range with a lower and upper bound' })
})
export const responseInput = caseInput.extend({ answers: z.record(z.string(), z.union([z.string().max(5000), z.number()])), submit: z.boolean() })
export const reviewInput = caseInput.extend({ note: z.string().trim().min(3).max(5000) })
