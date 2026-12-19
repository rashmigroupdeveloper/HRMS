import {z} from 'zod'
import {idSchema} from '#shared/schemas/common.schema'
export const candidateId=z.object({id:idSchema})
export const people=z.object({ id: z.number().int().positive(), kind: z.enum(['manager','hod','hrHead','ceo']), q: z.string().trim().max(80).default('') })
// loiTemplateId (the user, 2026-12-13): the LOI the review is sent with - reviewers open it; once approved it is the one sent
// hrHeadId / ceoId (2026-12-18): the HR Head and CEO named for the review - needed when the role has several eligible holders
export const submit=z.object({ id: z.number().int().positive(), managerId: z.number().int().positive(), hodId: z.number().int().positive(), hrHeadId: idSchema.optional(), ceoId: idSchema.optional(), loiTemplateId: idSchema, expected: z.number().int().positive().nullable(), expectedCandidate: z.iso.datetime() })
export const loiPreview=z.object({ requestId: idSchema })
// requestId (2026-12-19): one pending review, read-only, for a Super Admin / Master Control about to override it
export const inbox=z.object({ requestId: idSchema.optional() }).optional()
export const batch=z.object({items:z.array(z.object({ id:z.number().int().positive(), stage:z.number().int().min(0).max(3), expectedStepId:idSchema })).min(1).max(25)})
export const decision=z.object({ id: z.number().int().positive(), stage: z.number().int().min(0).max(3), expectedStepId:idSchema, action: z.enum(['APPROVE','RETURN','REJECT']), reason: z.string().trim().max(500).optional() })
// the review's documents (2026-12-18)
export const reviewDocuments=z.object({ requestId: idSchema })
export const reviewDocumentFile=z.object({ requestId: idSchema, documentId: idSchema })
export const reviewDocumentDecision=z.object({ requestId: idSchema, documentId: idSchema, approve: z.boolean(), reason: z.string().trim().min(1).max(500).optional() })
