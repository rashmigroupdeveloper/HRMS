import { emailSchema, idSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'

// E-mail settings (the user, 2026-12-22)

// One kind or several at once (a whole row or column of the approval notices) - each a key from the list in
// core/mail/types.ts, checked in the service
export const setSwitchesInput = z.object({
  keys: z.array(z.string().trim().min(1).max(80)).min(1).max(100),
  enabled: z.boolean(),
})

// An address that never gets e-mail; `note`: why (shown on the list)
export const blockAddressInput = z.object({
  email: emailSchema,
  note: z.string().trim().max(200).optional(),
})

export const unblockAddressInput = z.object({ id: idSchema })
