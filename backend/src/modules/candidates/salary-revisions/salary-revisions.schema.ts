import { z } from 'zod'
import { idSchema } from '#shared/schemas/common.schema'
import { annualCtcSchema, salaryLinesSchema, stagePaysSchema } from '../candidates.schema.js'

export const candidateRevisionsInput = z.object({ candidateId: idSchema })
export const revisionRequestInput = z.object({ requestId: idSchema })

// The whole pay asked for: the offer's own (its first stage) and the stages after it, as the offer form sends them
export const raiseRevisionInput = z.object({
  candidateId: idSchema,
  // the version of the candidate HR saw
  expectedUpdatedAt: z.date(),
  reason: z.string().trim().min(3, 'Give the reason for the revision').max(500),
  annualCtc: annualCtcSchema,
  performancePayAnnual: annualCtcSchema.nullable().optional(),
  salaryLines: salaryLinesSchema,
  salaryStructureId: idSchema.nullable().optional(),
  stagePays: stagePaysSchema,
  // named only when the hiring review's own HR Head / CEO can no longer decide and the role has several holders
  hrHeadId: idSchema.optional(),
  ceoId: idSchema.optional(),
})
