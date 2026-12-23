import { idSchema, nameSchema } from '#shared/schemas/common.schema'
import { employeesSchemas } from '#modules/employees'
import { z } from 'zod'

// One sent letter: the copy the candidate signed when there is one, or (`original`) the letter as it was sent
export const downloadLetterInput = z.object({ id: idSchema, original: z.boolean().optional() })

// Sending / previewing an offer letter: the candidate (`id`) and the letter template HR picked
export const offerTemplateInput = z.object({ id: idSchema, templateId: idSchema })

// Sending it: also the colleagues HR copies on the candidate's e-mail (the user, 2026-12-22) - employee codes, at most 5
export const MAX_LETTER_CC = 5
const letterCcSchema = z.array(employeesSchemas.employeeCodeSchema).max(MAX_LETTER_CC, `At most ${MAX_LETTER_CC} people can be copied`)
export const sendOfferInput = offerTemplateInput.extend({ cc: letterCcSchema.optional() })

// A new link for the candidate (`id`): also the colleagues copied on the letter's e-mail sent again (the user,
// 2026-12-22 - as when the letter was first sent); only while the letter is open, not for the joining-form link
export const newLinkInput = z.object({ id: idSchema, cc: letterCcSchema.optional() })

// The templates to pick from for this candidate: the full offer (default) or the Letter of Intent (2026-11-16)
// APPOINTMENT_LETTER (2026-12-14): the appointment letters HR picks from in Complete joining, with a guess
export const offerTemplatesInput = z.object({ id: idSchema, kind: z.enum(['OFFER_LETTER', 'LETTER_OF_INTENT', 'APPOINTMENT_LETTER']).optional() })

// --- The candidate's page (public, no login): the secret link token is the only key ---

// 32 random bytes, base64url (43 characters)
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'This link is not valid')
// The 6-digit one-time code e-mailed to the candidate
export const codeSchema = z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code from the e-mail')

export const tokenInput = z.object({ token: tokenSchema })

const MAX_SIGNATURE_BYTES = 1024 * 1024
export const acceptOnlineInput = z.object({
  token: tokenSchema,
  code: codeSchema,
  // The candidate types their full name as it is on the letter - their electronic acceptance
  name: z.string().trim().min(1, 'Type your full name').max(300),
  // Their signature (the user, 2026-12-23): the picture the page cleaned from their photo or drawing - a small PNG
  signature: z.file('Add your signature').min(1, 'Add your signature').max(MAX_SIGNATURE_BYTES, 'The signature picture is too large - add it again'),
})

export const declineOnlineInput = z.object({
  token: tokenSchema,
  code: codeSchema,
  // Optional: why - drop-out analysis
  reason: nameSchema.max(500).optional(),
})
