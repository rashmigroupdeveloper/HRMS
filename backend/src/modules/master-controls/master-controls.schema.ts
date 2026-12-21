import { employeesSchemas } from '#modules/employees'
import { z } from 'zod'

export const runsInput = z
  .object({
    hours: z.union([z.literal(24), z.literal(168)]).default(24),
    status: z.enum(['ALL', 'RUNNING', 'OK', 'FAILED']).default('ALL'),
    search: z.string().trim().max(100).default(''),
    page: z.number().int().min(1).max(10000).default(1),
  })
  .strict()
export type RunsInput = z.infer<typeof runsInput>

export const organisationInput = employeesSchemas.organisationBoardInput
export type OrganisationInput = z.infer<typeof organisationInput>

const reason = z.string().trim().min(8).max(240)
const id = z.number().int().positive().max(2147483647)
export const actionInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('MAINTENANCE'), minutes: z.union([z.literal(15), z.literal(30), z.literal(60)]), reason }),
  z.strictObject({ action: z.literal('RESUME'), id, reason }),
  z.strictObject({ action: z.literal('ACKNOWLEDGE'), id, reason }),
  z.strictObject({ action: z.literal('RESOLVE'), id, reason }),
  z.strictObject({ action: z.literal('RETRY_JOB'), id, reason }),
  z.strictObject({ action: z.literal('RETRY_MAIL'), id, attempts: z.number().int().min(1).max(4), reason }),
  z.strictObject({ action: z.literal('BACKUP'), reason }),
  z.strictObject({ action: z.literal('DRILL'), id, reason }),
])
export type ActionInput = z.infer<typeof actionInput>
export const queueInput = z.strictObject({
  page: z.number().int().min(1).max(10000),
  status: z.enum(['ALL', 'FAILED', 'PENDING']),
})
export type QueueInput = z.infer<typeof queueInput>
export const incidentInput = z.strictObject({
  page: z.number().int().min(1).max(10000),
  state: z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED', 'ALL']),
})
export type IncidentInput = z.infer<typeof incidentInput>
