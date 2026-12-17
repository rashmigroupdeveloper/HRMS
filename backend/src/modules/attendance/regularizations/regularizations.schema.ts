import { calendarDateSchema, idSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'
import { employeeCodeSchema } from '../attendance.schema.js'

// Regularization / on-duty requests (2026-11-22, the old HRMS's AR and OD): an employee asks for time to count on a day
// - a late in, an early out or a missing punch regularized, or official duty; approved through the approval service.

// "09:05" - a clock time on the employee's work-location clock
const clockSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Give the time as HH:MM (24 hours)')

// A request by time (the user, 2026-12-16 - replaces whole days / one half): one work day and the time asked to count on
// it. The server reads the two clock times on the employee's work-location clock (a night shift's morning time is the
// next calendar day) - never an instant made in the browser.
export const createRegularizationInput = z.object({
  kind: z.enum(['MISSED_PUNCH', 'ON_DUTY']),
  date: calendarDateSchema,
  fromTime: clockSchema,
  toTime: clockSchema,
  reason: z.string().trim().min(5, 'Give the reason (at least 5 letters)').max(500),
  // the colleagues to copy on the e-mail that goes to the first approver (the user, 2026-12-17 - as greytHR's "Add CC"):
  // employee codes, at most 5; only when the request is first sent - a correction never changes them
  cc: z.array(employeeCodeSchema).max(5, 'At most 5 people can be copied').optional(),
})

// What a day has and what a time asked would make of it - `kind`, `fromTime` and `toTime` together, or none of them
export const previewRegularizationInput = z
  .object({ date: calendarDateSchema, kind: z.enum(['MISSED_PUNCH', 'ON_DUTY']).optional(), fromTime: clockSchema.optional(), toTime: clockSchema.optional() })
  .refine((v) => (v.kind === undefined) === (v.fromTime === undefined) && (v.fromTime === undefined) === (v.toTime === undefined), { message: 'Give the kind and both times, or none of them', path: ['fromTime'] })

export const regularizationIdInput = z.object({ id: idSchema })
export const regularizationApprovalInput = z.object({ approvalRequestId: idSchema })

// One's own days whose regularization windows are asked for (2026-12-11) - a calendar month and a little more
export const regularizationWindowsInput = z
  .object({ from: calendarDateSchema, to: calendarDateSchema })
  .refine((v) => v.to >= v.from && v.to.getTime() - v.from.getTime() <= 61 * 86_400_000, { message: 'Ask for at most 62 days', path: ['to'] })
