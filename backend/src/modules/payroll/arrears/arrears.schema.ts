import { z } from 'zod'

// Payroll stage 7, arrears (approved by the user 2026-11-28): a run's arrears and what it lists instead

export const listInput = z.object({ runId: z.number().int().positive() }).strict()

export type ListInput = z.infer<typeof listInput>
