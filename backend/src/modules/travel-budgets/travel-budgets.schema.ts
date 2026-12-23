import { z } from 'zod'

export const domesticLevels = ['Dom-A', 'Dom-B', 'Dom-C', 'Dom-D', 'Dom-E', 'Dom-F'] as const
export const internationalLevels = ['Int-A', 'Int-B', 'Int-C'] as const
export const regions = ['USA / Canada / UK / Europe', 'Africa', 'South America (Chile / Peru)', 'South East Asia', 'Middle East Asia', 'China', 'Others'] as const

const text = z.string().trim().max(200)
const notes = z.string().trim().max(2000)
const day = z.union([z.iso.date(), z.literal('')])
const money = z.number().min(0).max(100_000_000)
const days = z.number().int().min(0).max(31)
const id = z.number().int().positive()
const revision = z.iso.datetime({ offset: true })
const booking = z.enum(['SELF', 'TRAVEL_DESK', 'SEATD'])

export const costsSchema = z.strictObject({
  travelModes: z.array(z.strictObject({
    mode: z.enum(['Air', 'Train', 'Bus']),
    travelClass: text,
    amount: money,
    flyingHour: z.number().min(0).max(1000),
    deskBooked: z.boolean(),
  })).max(30),
  localConveyanceDetails: z.array(z.strictObject({
    mode: z.enum(['auto', 'cab', 'self_vehicle']),
    vehicleType: z.enum(['', 'two_wheeler', 'four_wheeler']),
    distanceKm: z.number().min(0).max(100_000),
    amount: money,
  })).max(30),
  localTravelRequired: z.boolean(),
  airBooking: booking,
  hotelBooking: booking,
  visaBooking: booking,
  lowestLogicalAirfare: money,
  flyingHour: z.number().min(0).max(1000),
  hotelBudgetPerNight: money,
  noOfNights: days,
  ownArrangementBudgetPerNight: money,
  ownArrangementNoOfNights: days,
  ownArrangementReason: notes.optional(),
  localTransport: money,
  localTransportPerDay: money,
  localTransportDays: days,
  dailyAllowance: money,
  dailyAllowancePerDay: money,
  dailyAllowanceDays: days,
  visaStatus: text,
  visaCost: money,
  miscellaneousExpense: money,
  miscellaneousReason: notes,
  advanceRequired: money,
  advanceReason: notes.optional(),
  adminExpense: money,
  bdExpense: money,
  limitExceedReason: notes,
  remarks: notes,
})

export const budgetSchema = z.strictObject({
  travelType: z.enum(['Domestic', 'International']),
  travelMonth: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  travelStart: day,
  travelEnd: day,
  fromLocation: text,
  toLocation: text,
  city: text,
  region: z.union([z.enum(regions), z.literal('')]),
  regionOther: text,
  purposeOfTravel: notes,
  currency: z.string().regex(/^[A-Z]{3}$/),
  costs: costsSchema,
})

const supportingFile = z.file().min(1).max(5 * 1024 * 1024)
export const saveInput = z.strictObject({
  record: z.strictObject({ id, revision }).optional(),
  budget: budgetSchema,
  intent: z.enum(['draft', 'submit']),
  file: supportingFile.optional(),
  removeAttachment: z.boolean().optional(),
})
export const saveBatchInput = z.strictObject({
  intent: z.enum(['draft', 'submit']),
  items: z.array(z.strictObject({ budget: budgetSchema, file: supportingFile.optional() })).min(2).max(20),
})
export const recordInput = z.strictObject({ id, revision })
export const idInput = z.strictObject({ id })
export const approvalInput = z.strictObject({ approvalRequestId: id })
export const listInput = z.strictObject({ beforeId: id.optional() })
export const employeeCodeInput = z.strictObject({ employeeCode: z.string().trim().min(1).max(40) })
export const levelsInput = employeeCodeInput.extend({
  domesticLevel: z.enum(domesticLevels).nullable(),
  internationalLevel: z.enum(internationalLevels).nullable(),
})
export const attachmentSchema = z.strictObject({
  key: z.string(),
  name: z.string(),
  mime: z.enum(['application/pdf', 'image/jpeg', 'image/png']),
})

export type BudgetInput = z.infer<typeof budgetSchema>
export type BudgetCosts = z.infer<typeof costsSchema>

export const reviewCostsInput = z.strictObject({
  id, revision, expectedStepId: id,
  action: z.enum(['approve', 'sendBack', 'save', 'revert']),
  reason: z.string().trim().max(500).optional(),
  budget: budgetSchema,
})

export const storedReviewDraftSchema = z.strictObject({
  stepId: id,
  actorId: id,
  revised: budgetSchema,
  reason: z.string().max(500),
})

export const approvalQueueInput = z.strictObject({
  tab: z.enum(['Pending Action', 'Approved', 'Sent Back', 'Expired', 'Rejected']),
  from: z.iso.date().optional(),
  through: z.iso.date().optional(),
  order: z.enum(['Newest', 'Oldest']).default('Newest'),
  page: z.number().int().positive().max(1000).default(1),
}).refine(value => !value.from || !value.through || value.through >= value.from, { message: 'The end date must follow the start date.' })

export const reviseApprovedInput = recordInput.extend({
  action: z.enum(['sendBack', 'reject']),
  reason: z.string().trim().min(3).max(500),
})
