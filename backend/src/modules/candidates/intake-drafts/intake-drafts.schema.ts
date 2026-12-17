import { z } from 'zod'

const kind = z.enum(['CANDIDATE', 'VACANCY'])
const textFields = z.record(z.string().max(80), z.string().max(4000))
const section = z.string().regex(/^[a-z]+$/).max(20)
export const draftDetails = z.object({
  values: textFields,
  section,
  pay: z.record(z.enum(['FIRST', 'PROBATION', 'CONFIRMED']), textFields).optional(),
}).refine(value => JSON.stringify(value).length <= 32_000, 'Draft is too large')

export const draftKey = z.object({ kind })
export const saveDraft = draftKey.extend({ details: draftDetails, expected: z.uuid().nullable() })
export const removeDraft = draftKey.extend({ expected: z.uuid() })
export type DraftKind = z.infer<typeof kind>
export type DraftDetails = z.infer<typeof draftDetails>
