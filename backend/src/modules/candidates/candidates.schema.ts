import { CandidateStatus, EmploymentType, JoiningType, MedicalResult, Salutation, WorkforceCategory } from '#core/db/prisma'
import { emailSchema, idSchema, mobileSchema, monthlyAmountSchema, nameSchema, noticeSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'
import { REQUESTABLE_DOCUMENTS } from './documents/documents.service.js'

// ISO 4217 currency code, e.g. INR
const currencySchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code, e.g. INR')

// Whole currency units per year (fits the Int column)
export const annualCtcSchema = z.number().int().positive().max(2_000_000_000)

// Postal address printed on the offer letter
const addressSchema = z.string().trim().min(1).max(300)

// Probation / training length in months
const monthsSchema = z.number().int().min(0).max(24)

// The salary breakup (offer letter Annexure-I): one monthly amount per salary component, each component at most
// once. Sent as a whole - it replaces the offer's breakup ([] removes it).
export const salaryLinesSchema = z
  .array(z.object({ salaryComponentId: idSchema, monthlyAmount: monthlyAmountSchema }))
  .max(50)
  .refine((lines) => new Set(lines.map((l) => l.salaryComponentId)).size === lines.length, 'Each salary component can appear only once')

// The planned pay of the stages after the offer's first (employment stages, approved by the user 2026-12-12): PROBATION
// (a trainee's offer only, optional) and CONFIRMED (required on an HRMS offer - the user, 2026-12-27), each at most once.
// Sent as a whole: it replaces the offer's stage pay ([] removes it). Each stage's fixed CTC is at least the one before
// (checked in the service)
export const stagePaysSchema = z
  .array(
    z.object({
      stage: z.enum(['PROBATION', 'CONFIRMED']),
      annualCtc: annualCtcSchema,
      performancePayAnnual: annualCtcSchema.nullable().optional(),
      salaryLines: salaryLinesSchema.optional(),
    }),
  )
  .max(2)
  .refine((stages) => new Set(stages.map((s) => s.stage)).size === stages.length, 'Each stage can appear only once')

// Training before probation, in months (a trainee's offer; 6 by default in the form)
const trainingMonthsSchema = z.number().int().min(1).max(36)

// The candidate's background at the interview (2026-12-28) - a record for the "LOI pending for approval" sheet, never an
// offer term
const birthDateSchema = z.date().refine((d) => d >= new Date('1900-01-01') && d < new Date(), 'The date of birth must be in the past')
const experienceYearsSchema = z.number().min(0).max(60).multipleOf(0.1, 'Use at most one decimal, e.g. 5.5')
const backgroundTextSchema = z.string().trim().min(1).max(150)

export const candidateIdInput = z.object({ id: idSchema })

// the mobile / e-mail typed on a new offer, checked against the employees before it is saved
export const duplicatesInput = z
  .object({ mobile: mobileSchema.optional(), personalEmail: emailSchema.optional() })
  .refine((v) => v.mobile || v.personalEmail, 'Give a mobile or an e-mail')

export const listCandidatesInput = z
  .object({ status: z.enum(CandidateStatus).optional(), companyId: idSchema.optional() })
  .optional()

// Export accepts grouped lifecycle filters used by the board, while retaining the list's company/single-status filters.
export const exportCandidatesInput = listCandidatesInput.unwrap().extend({
  statuses: z.array(z.enum(CandidateStatus)).max(20).optional(),
  ids: z.array(idSchema).max(10_000).optional(),
}).optional()

export const createCandidateInput = z.object({
  draftRevision: z.uuid().optional(),
  approvedPositionId: idSchema,
  hiringReason: z.enum(['NEW_POSITION', 'REPLACEMENT']),
  replacementEmployeeCode: z.string().trim().min(1).max(30).optional(),
  // person
  salutation: z.enum(Salutation).optional(),
  firstName: nameSchema,
  middleName: nameSchema.optional(),
  lastName: nameSchema.optional(),
  mobile: mobileSchema,
  personalEmail: emailSchema.optional(),
  address: addressSchema.optional(),
  // background at the interview (2026-12-28)
  dateOfBirth: birthDateSchema.optional(),
  totalExperienceYears: experienceYearsSchema.optional(),
  lastCompany: backgroundTextSchema.optional(),
  existingAnnualCtc: annualCtcSchema.optional(),
  finalInterviewer: backgroundTextSchema.optional(),
  recruiterName: backgroundTextSchema.optional(),
  // offer terms
  companyId: idSchema,
  // a plant of the company (company -> plant -> department, 2026-11-18)
  plantId: idSchema,
  // compulsory (the user, 2026-12-18): equal to the approved vacancy's when it names one
  workLocationId: idSchema,
  // the post hired for, from the Position master - compulsory like the work location (2026-12-18)
  positionId: idSchema,
  departmentId: idSchema.optional(),
  designationId: idSchema,
  gradeId: idSchema.optional(),
  joiningType: z.enum(JoiningType),
  employmentType: z.enum(EmploymentType),
  workforceCategory: z.enum(WorkforceCategory),
  annualCtc: annualCtcSchema,
  performancePayAnnual: annualCtcSchema.optional(),
  ctcCurrency: currencySchema.optional(),
  proposedJoiningDate: z.date(),
  contractEndDate: z.date().optional(),
  offerValidUntil: z.date().optional(),
  probationMonths: monthsSchema.optional(),
  noticeMonthsProbation: noticeSchema.optional(),
  noticeMonthsConfirmed: noticeSchema.optional(),
  trainingMonths: trainingMonthsSchema.optional(),
  noticeMonthsTraining: noticeSchema.optional(),
  salaryLines: salaryLinesSchema.optional(),
  // the salary structure the form worked the breakup out by - recorded only when the lines are exactly what it gives
  // (checked in the service; a record only, never an offer term - 2026-12-19); null = none
  salaryStructureId: idSchema.nullable().optional(),
  stagePays: stagePaysSchema.optional(),
  // true = the joining form opens when the candidate accepts, its link e-mailed then; false (default) = HR sends the
  // link later (2026-11-20)
  joiningFormOnAcceptance: z.boolean().optional(),
  // documents this offer needs on top of the pack's compulsory ones (2026-11-20); each once
  extraRequiredDocuments: z.array(z.enum(REQUESTABLE_DOCUMENTS)).max(REQUESTABLE_DOCUMENTS.length).optional(),
})

// Only the fields sent are changed; `null` clears an optional field.
export const updateCandidateInput = z.object({
  id: idSchema,
  expectedUpdatedAt: z.date().optional(),
  approvedPositionId: idSchema.optional(),
  hiringReason: z.enum(['NEW_POSITION', 'REPLACEMENT']).optional(),
  replacementEmployeeCode: z.string().trim().min(1).max(30).nullable().optional(),
  // person
  salutation: z.enum(Salutation).nullable().optional(),
  firstName: nameSchema.optional(),
  middleName: nameSchema.nullable().optional(),
  lastName: nameSchema.nullable().optional(),
  mobile: mobileSchema.optional(),
  personalEmail: emailSchema.nullable().optional(),
  address: addressSchema.nullable().optional(),
  // background at the interview (2026-12-28)
  dateOfBirth: birthDateSchema.nullable().optional(),
  totalExperienceYears: experienceYearsSchema.nullable().optional(),
  lastCompany: backgroundTextSchema.nullable().optional(),
  existingAnnualCtc: annualCtcSchema.nullable().optional(),
  finalInterviewer: backgroundTextSchema.nullable().optional(),
  recruiterName: backgroundTextSchema.nullable().optional(),
  // offer terms
  companyId: idSchema.optional(),
  plantId: idSchema.optional(),
  // never cleared once given (compulsory - 2026-12-18); a candidate from before may still have none
  workLocationId: idSchema.optional(),
  positionId: idSchema.optional(),
  departmentId: idSchema.nullable().optional(),
  designationId: idSchema.optional(),
  gradeId: idSchema.nullable().optional(),
  joiningType: z.enum(JoiningType).optional(),
  employmentType: z.enum(EmploymentType).optional(),
  workforceCategory: z.enum(WorkforceCategory).optional(),
  annualCtc: annualCtcSchema.optional(),
  performancePayAnnual: annualCtcSchema.nullable().optional(),
  ctcCurrency: currencySchema.optional(),
  proposedJoiningDate: z.date().optional(),
  contractEndDate: z.date().nullable().optional(),
  offerValidUntil: z.date().nullable().optional(),
  probationMonths: monthsSchema.nullable().optional(),
  noticeMonthsProbation: noticeSchema.nullable().optional(),
  noticeMonthsConfirmed: noticeSchema.nullable().optional(),
  trainingMonths: trainingMonthsSchema.nullable().optional(),
  noticeMonthsTraining: noticeSchema.nullable().optional(),
  salaryLines: salaryLinesSchema.optional(),
  // the salary structure the form worked the breakup out by - recorded only when the lines are exactly what it gives
  // (checked in the service; a record only, never an offer term - 2026-12-19); null = none
  salaryStructureId: idSchema.nullable().optional(),
  stagePays: stagePaysSchema.optional(),
  // not printed on the letter: changing it never sends the offer back to draft; locked once the offer is accepted
  joiningFormOnAcceptance: z.boolean().optional(),
  // not printed on the letter either; changeable until joining (2026-11-20). The whole list (`[]` = none)
  extraRequiredDocuments: z.array(z.enum(REQUESTABLE_DOCUMENTS)).max(REQUESTABLE_DOCUMENTS.length).optional(),
})

// The ways a candidate can leave the process without joining
export const CLOSE_OUTCOMES = ['DECLINED', 'EXPIRED', 'WITHDRAWN', 'BACKED_OUT', 'NO_SHOW'] as const satisfies readonly CandidateStatus[]

export const closeCandidateInput = z.object({
  id: idSchema,
  outcome: z.enum(CLOSE_OUTCOMES),
  // Required for WITHDRAWN (checked in the service)
  reason: z.string().trim().min(1).max(500).optional(),
})

// HR's fitness declaration from the joining form's medical answers (2026-12-14)
export const declareMedicalInput = z.object({
  id: idSchema,
  declaration: z.enum(MedicalResult),
  // the restrictions (fit with restrictions) or why (unfit) - required for those two (checked in the service)
  note: z.string().trim().min(1).max(500).optional(),
})

export const recordMedicalInput = z.object({
  id: idSchema,
  result: z.enum(MedicalResult),
  examDate: z.date(),
  examiner: z.string().trim().min(1).max(200),
  // Required for FIT_WITH_RESTRICTIONS (checked in the service); not stored for other results
  restrictions: z.string().trim().min(1).max(500).optional(),
})

// ATS uses ISO calendar dates on the wire and the same candidate terms as the ordinary draft form.
const atsCalendarDate = z.iso.date().transform((date) => new Date(date + 'T00:00:00.000Z'))
const atsCandidateTerms = createCandidateInput.pick({
  firstName: true, middleName: true, lastName: true, mobile: true, personalEmail: true, approvedPositionId: true,
  hiringReason: true, replacementEmployeeCode: true, companyId: true, plantId: true, departmentId: true,
  workLocationId: true, positionId: true, designationId: true, gradeId: true, joiningType: true,
  employmentType: true, workforceCategory: true, annualCtc: true, ctcCurrency: true,
  totalExperienceYears: true, lastCompany: true, existingAnnualCtc: true, finalInterviewer: true, recruiterName: true,
}).extend({ dateOfBirth: atsCalendarDate.pipe(birthDateSchema).optional(), proposedJoiningDate: atsCalendarDate, contractEndDate: atsCalendarDate.optional(), trainingMonths: trainingMonthsSchema.optional() })
  .strict()

export const atsDraftInput = z.strictObject({
  selectionId: z.uuid(),
  approvalReference: z.string().trim().min(1).max(150),
  terms: atsCandidateTerms,
})
export const atsProgressInput = z.union([
  z.strictObject({ selectionId: z.uuid() }),
  z.strictObject({ approvedPositionId: idSchema, approvalReference: z.string().regex(/^ATS-[0-9a-f-]{36}$/) }),
])
