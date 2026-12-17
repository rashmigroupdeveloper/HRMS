import { z } from 'zod'
import { idSchema } from '#shared/schemas/common.schema'

const textFields = z.record(z.string().max(80), z.string().max(4000))
const section = z.string().regex(/^[a-z]+$/).max(20)
export const draftDetails = z.object({
  values: textFields,
  section,
  pay: z.partialRecord(z.enum(['FIRST', 'PROBATION', 'CONFIRMED']), textFields).optional(),
}).refine(value => JSON.stringify(value).length <= 32_000, 'Draft is too large')

export const draftKey = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['CANDIDATE', 'VACANCY']) }),
  z.object({ kind: z.literal('JOINING'), candidateId: idSchema }),
])
export const saveDraft = draftKey.and(z.object({ details: draftDetails, expected: z.uuid().nullable() }))
export const removeDraft = draftKey.and(z.object({ expected: z.uuid() }))
export type DraftKey = z.infer<typeof draftKey>
export type DraftDetails = z.infer<typeof draftDetails>
