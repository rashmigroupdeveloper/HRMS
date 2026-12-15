import { z } from 'zod'

export const retryRecalculationInput = z.object({ id: z.number().int().positive() })
