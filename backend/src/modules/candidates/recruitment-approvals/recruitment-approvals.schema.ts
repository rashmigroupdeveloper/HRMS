import {z} from 'zod'
import {idSchema} from '#shared/schemas/common.schema'
export const candidateId=z.object({id:idSchema})
export const people=z.object({ id: z.number().int().positive(), kind: z.enum(['manager','hod']), q: z.string().trim().max(80).default('') })
// loiTemplateId (the user, 2026-12-13): the LOI the review is sent with - reviewers open it; once approved it is the one sent
export const submit=z.object({ id: z.number().int().positive(), managerId: z.number().int().positive(), hodId: z.number().int().positive(), loiTemplateId: idSchema, expected: z.number().int().positive().nullable(), expectedCandidate: z.iso.datetime() })
export const loiPreview=z.object({ requestId: idSchema })
export const batch=z.object({items:z.array(z.object({ id:z.number().int().positive(), stage:z.number().int().min(0).max(3) })).min(1).max(25)})
export const decision=z.object({ id: z.number().int().positive(), stage: z.number().int().min(0).max(3), action: z.enum(['APPROVE','RETURN','REJECT']), reason: z.string().trim().max(500).optional() })
