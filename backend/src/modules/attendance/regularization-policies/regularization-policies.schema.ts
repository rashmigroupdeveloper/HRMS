import { idSchema, nameSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'
import { clockSchema } from '../attendance.schema.js'

// Regularization policies (the user, 2026-12-11): when a day may be regularized or asked on duty - a window from the day's
// shift end. Each shift names one.

const DAY = 1440

const rules = {
  // minutes after the shift's end the window opens (0 = at the end), at most a week
  opensAfterMinutes: z.number().int().min(0).max(7 * DAY),
  closeRule: z.enum(['AFTER_OPENING', 'FIXED_TIME']),
  // AFTER_OPENING: how long it stays open - an hour to a month
  openForMinutes: z.number().int().min(60).max(31 * DAY).nullable(),
  // FIXED_TIME: the day it closes, counted from the day it opens (at least the next day - a window opening in the
  // evening would be shut at once by an early hour the same day), and the time ("04:00")
  closeDaysAfter: z.number().int().min(1).max(31).nullable(),
  closeAt: clockSchema.nullable(),
}

type Rules = { closeRule: 'AFTER_OPENING' | 'FIXED_TIME'; openForMinutes: number | null; closeDaysAfter: number | null; closeAt: number | null }
// each close rule with its own fields only
export const rulesComplete = (v: Rules) =>
  v.closeRule === 'AFTER_OPENING'
    ? v.openForMinutes !== null && v.closeDaysAfter === null && v.closeAt === null
    : v.openForMinutes === null && v.closeDaysAfter !== null && v.closeAt !== null
export const RULES_MESSAGE = 'Give how long it stays open, or the day and time it closes - one of the two'

export const createRegularizationPolicyInput = z.object({ name: nameSchema, ...rules }).refine(rulesComplete, { message: RULES_MESSAGE, path: ['closeRule'] })

// the rules are given all together or not at all (checked in the service on the policy as it would be saved)
export const updateRegularizationPolicyInput = z.object({
  id: idSchema,
  name: nameSchema.optional(),
  opensAfterMinutes: rules.opensAfterMinutes.optional(),
  closeRule: rules.closeRule.optional(),
  openForMinutes: rules.openForMinutes.optional(),
  closeDaysAfter: rules.closeDaysAfter.optional(),
  closeAt: rules.closeAt.optional(),
  isActive: z.boolean().optional(),
})
