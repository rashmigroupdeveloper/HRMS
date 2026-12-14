import { z } from 'zod'
import { clockSchema, employeeCodeSchema } from '../attendance.schema.js'

// HR can review and upload the machines' Excel or CSV export separately from the signed Kent feed.

export const mobilePunchInput = z.strictObject({
  direction: z.enum(['IN', 'OUT']),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracyMeters: z.number().positive(),
  capturedAt: z.date(),
})

export const MAX_PUNCH_FILE_BYTES = 10 * 1024 * 1024
// raised from 50,000 (the user, 2026-12-14): a Kent export of about 18 days for the group is ~76,000 rows
export const MAX_PUNCH_ROWS = 100_000
export const MAX_KENT_SWIPE_ROWS = 500

export const kentSwipeForm = z.strictObject({
  id: z.string().min(1).max(128),
  swipes: z.string().min(1),
  sign: z.base64().min(1).max(2048),
})

export const kentSwipeTimestamp = z.iso.datetime({ offset: true })
export const kentSwipeRow = z.tuple([
  kentSwipeTimestamp,
  z.string().min(1).max(50),
  z.string().min(1).max(255),
  z.enum(['0', '1']),
])

const swipeText = (max: number) => z.string().trim().min(1).max(max).regex(/^[^,\r\n\x00]+$/)
export const kentWebhookInput = z.array(z.looseObject({
  accountId: z.union([z.string().trim().min(1).max(64), z.number().int()]),
  empId: swipeText(50),
  deviceName: swipeText(255),
  time: z.union([z.string().trim().min(1).max(64), z.number().int()]),
})).min(1).max(MAX_KENT_SWIPE_ROWS)

export const uploadPunchesInput = z.object({
  file: z.file().min(1, 'The file is empty').max(MAX_PUNCH_FILE_BYTES, 'The file must be 10 MB or smaller'),
  page: z.number().int().min(1).max(1000).optional(),
  search: z.string().trim().max(100).optional(),
  onlyReview: z.boolean().optional(),
  reviewToken: z.string().regex(/^[a-f0-9]{64}$/).optional(),
})

export const recalculatePunchesInput = z.object({ uploadId: z.number().int().positive() })

// Punches typed by hand for one employee on one day - for testing only (the user, 2026-11-22; refused in production)
export const addManualPunchesInput = z.object({
  employeeCode: employeeCodeSchema,
  date: z.date(),
  // the times on the employee's work-location clock, e.g. ["09:02", "18:10"]
  times: z.array(clockSchema).min(1, 'Add at least one time').max(10),
})

// Give the punches of a code that matched no employee to an employee (a code typed differently on the machine)
export const linkUnmatchedInput = z.object({ code: z.string().trim().min(1).max(50), employeeCode: employeeCodeSchema })
