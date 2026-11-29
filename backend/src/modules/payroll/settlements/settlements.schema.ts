import { z } from 'zod'

// Payroll stage 7, the final settlement (approved by the user 2026-11-29)

const id = z.number().int().positive()

// the leavers a settlement can be made for - of one company, or of every company the caller runs payroll for
export const leaversInput = z.object({ companyId: id.optional() }).strict()
export const createInput = z.object({ employeeId: id }).strict()
export const runInput = z.object({ runId: id }).strict()
export const updateInput = z
  .object({
    runId: id,
    // the days of notice the leaver did not serve (printed with the notice recovery); null = none
    noticeDaysShort: z.number().int().min(1).max(366).nullable(),
    // the clearance with its remarks (recorded now by the caller, kept as it was when only the remarks change); null = not
    // cleared yet
    clearance: z.object({ note: z.string().trim().min(1, 'Write what was cleared').max(1000) }).nullable(),
    // the settlement's last change as the screen saw it, so a stale screen cannot overwrite a newer one
    expectedUpdatedAt: z.date(),
  })
  .strict()

export type LeaversInput = z.infer<typeof leaversInput>
export type CreateInput = z.infer<typeof createInput>
export type RunInput = z.infer<typeof runInput>
export type UpdateInput = z.infer<typeof updateInput>
