import { idSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'

const pointSchema = z.strictObject({
  capturedAt: z.date(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().positive().max(10_000),
})

export const trackedPunchInput = z.strictObject({ ...pointSchema.shape, direction: z.enum(['IN', 'OUT']) })

export const addPointsInput = z.strictObject({ sessionId: idSchema, points: z.array(pointSchema).min(1).max(200) })

export type TrackedPunchInput = z.infer<typeof trackedPunchInput>
export type AddPointsInput = z.infer<typeof addPointsInput>
