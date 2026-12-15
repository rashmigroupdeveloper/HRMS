import { calendarDateSchema, idSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'

// Announcements (the user, 2026-12-16). The files: PDF, JPG or PNG (checked from their content in the service), one per
// call - a request is at most 6 MB (core/rpc/handler.ts).
export const MAX_FILES = 5
export const MAX_FILE_BYTES = 5 * 1024 * 1024

// Who it is for - one row: company -> plant -> department, null = all (a role's data-access rows have the same shape)
const audienceRow = z
  .object({ companyId: idSchema.nullable(), plantId: idSchema.nullable(), departmentId: idSchema.nullable() })
  .refine((row) => row.plantId === null || row.companyId !== null, { message: 'Choose the company of the plant', path: ['companyId'] })

const fields = z.object({
  title: z.string().trim().min(1, 'Give the announcement a title').max(150),
  // plain text - line breaks are kept, links are made clickable when shown; never HTML
  body: z.string().trim().min(1, 'Write the announcement').max(10_000),
  showFrom: calendarDateSchema,
  // null = until it is withdrawn
  showUntil: calendarDateSchema.nullable(),
  audience: z.array(audienceRow).min(1, 'Choose who the announcement is for').max(20),
})

const lastDayAfterFirst = (a: { showFrom: Date; showUntil: Date | null }) => a.showUntil === null || a.showUntil >= a.showFrom
const lastDayMessage = { message: 'The last day cannot be before the first day', path: ['showUntil'] }

export const createAnnouncementInput = fields.refine(lastDayAfterFirst, lastDayMessage)

// expectedUpdatedAt: the announcement as the form opened it - a change by someone else meanwhile is refused
export const updateAnnouncementInput = fields.extend({ id: idSchema, expectedUpdatedAt: z.date() }).refine(lastDayAfterFirst, lastDayMessage)

export const withdrawAnnouncementInput = z.object({ id: idSchema, expectedUpdatedAt: z.date() })

export const addFileInput = z.object({
  announcementId: idSchema,
  file: z.file().min(1, 'The file is empty').max(MAX_FILE_BYTES, 'The file must be 5 MB or smaller'),
})

export const fileIdInput = z.object({ id: idSchema })
