import { idSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'
import { employeeCodeSchema, gratuityDeclarationsSchema, keptFamilyMemberSchema, nomineesSchema } from '../employees.schema.js'

export const PROFILE_CHANGE_SECTIONS = ['FAMILY', 'NOMINEES'] as const
export type ProfileChangeSectionInput = (typeof PROFILE_CHANGE_SECTIONS)[number]

export const gratuityChangeSchema = gratuityDeclarationsSchema.omit({ gratuityNoFamily: true })

export const submitProfileChangeInput = z
  .object({
    section: z.enum(PROFILE_CHANGE_SECTIONS),
    reason: z.string().trim().min(10, 'Give a reason of at least 10 characters').max(500),
    familyMembers: z.array(keptFamilyMemberSchema).max(15).optional(),
    nominees: nomineesSchema.optional(),
    gratuity: gratuityChangeSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.section === 'FAMILY') {
      if (val.familyMembers === undefined) {
        ctx.addIssue({ code: 'custom', path: ['familyMembers'], message: 'Send the proposed family details list' })
      }
      if (val.nominees !== undefined || val.gratuity !== undefined) {
        ctx.addIssue({ code: 'custom', path: ['section'], message: 'Family requests cannot also change nominees' })
      }
    } else {
      if (val.nominees === undefined) {
        ctx.addIssue({ code: 'custom', path: ['nominees'], message: 'Send the proposed nominees list' })
      }
      if (val.familyMembers !== undefined) {
        ctx.addIssue({ code: 'custom', path: ['section'], message: 'Nominee requests cannot also change family details' })
      }
    }
  })

export const profileRequestIdInput = z.object({ id: idSchema })
export const getProfileRequestInput = z.union([z.object({ id: idSchema }), z.object({ approvalRequestId: idSchema })])

export const listProfileRequestsInput = z
  .object({
    section: z.enum(PROFILE_CHANGE_SECTIONS).optional(),
    status: z.enum(['PENDING', 'ALL']).default('PENDING'),
    employeeCode: employeeCodeSchema.optional(),
    page: z.number().int().min(1).max(100000).default(1),
    pageSize: z.number().int().min(1).max(100).default(25),
  })
  .default({ status: 'PENDING', page: 1, pageSize: 25 })
