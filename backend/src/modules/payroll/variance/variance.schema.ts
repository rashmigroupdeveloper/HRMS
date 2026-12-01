import { idSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'

export const VARIANCE_KINDS = ['ALL', 'CHANGED', 'INCREASED', 'DECREASED', 'ADDED', 'REMOVED', 'HELD'] as const
export type VarianceKind = (typeof VARIANCE_KINDS)[number]

export const varianceFilter = z.object({
  runId: idSchema,
  compareRunId: idSchema.optional(),
  salesGroup: z.enum(['SALES', 'NON_SALES', 'NONE']).optional(),
  kind: z.enum(VARIANCE_KINDS).default('ALL'),
  search: z.string().trim().max(100).optional(),
})

export const varianceInput = varianceFilter
export type VarianceInput = z.infer<typeof varianceFilter>
