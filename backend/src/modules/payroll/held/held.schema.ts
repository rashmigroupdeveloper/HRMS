import { z } from 'zod'

const id = z.number().int().positive()

export const heldListInput = z.object({ companyId: id.optional() }).strict()
// `runId`: the approved monthly run they were held out of; `personIds`: the people of that run to pay now
export const heldCreateInput = z.object({ runId: id, personIds: z.array(id).min(1).max(500).refine((ids) => new Set(ids).size === ids.length, 'Each person once') }).strict()
export const heldTakeOutInput = z.object({ runId: id, personId: id }).strict()
export const heldRemoveInput = z.object({ runId: id }).strict()

export type HeldListInput = z.infer<typeof heldListInput>
export type HeldCreateInput = z.infer<typeof heldCreateInput>
export type HeldTakeOutInput = z.infer<typeof heldTakeOutInput>
export type HeldRemoveInput = z.infer<typeof heldRemoveInput>
