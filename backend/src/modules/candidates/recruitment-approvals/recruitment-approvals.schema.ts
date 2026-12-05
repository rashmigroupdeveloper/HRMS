import {z} from 'zod'
import {idSchema} from '#shared/schemas/common.schema'
export const candidateId=z.object({id:idSchema})
export const people=z.object({ id: z.number().int().positive(), kind: z.enum(['manager','hod']), q: z.string().trim().max(80).default('') })
export const submit=z.object({ id: z.number().int().positive(), managerId: z.number().int().positive(), hodId: z.number().int().positive(), expected: z.number().int().positive().nullable(), expectedCandidate: z.iso.datetime() })
export const batch=z.object({items:z.array(z.object({ id:z.number().int().positive(), stage:z.number().int().min(0).max(3) })).min(1).max(25)})
export const decision=z.object({ id: z.number().int().positive(), stage: z.number().int().min(0).max(3), action: z.enum(['APPROVE','RETURN','REJECT']), reason: z.string().trim().max(500).optional() })
