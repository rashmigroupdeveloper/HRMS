import { employeesSchemas } from '#modules/employees'
import { idSchema, mobileSchema, nameSchema } from '#shared/schemas/common.schema'
import { z } from 'zod'

// The joining-form draft of a candidate: one section per employee table, validated with the employees module's
// own schemas, so the draft can always be turned into employee rows on the joining day.
// Filled by the candidate on their page (candidates.portal.*) and / or by HR (candidates.joiningForm.*).

const onePerType = <T extends { type: string }>(items: T[]) => new Set(items.map((item) => item.type)).size === items.length

export const joiningFormSchema = z.object({
  // JF §2. With the name as on the candidate's documents and their own mobile: HR types both on the offer and may
  // get them wrong, so the candidate (or HR) corrects them here - the offer stays as it was sent. Without them here
  // the offer's are used. (The personal e-mail is not part of the form: the candidate's codes go to it, so only HR
  // changes it, on the candidate.)
  personal: employeesSchemas.personalDetailsSchema
    .extend({
      firstName: nameSchema.optional(),
      middleName: nameSchema.optional(),
      lastName: nameSchema.optional(),
      mobile: mobileSchema.optional(),
      // a second number to reach them on (not on the offer)
      alternateMobile: mobileSchema.optional(),
    })
    .superRefine(employeesSchemas.checkMarriage),
  // JF §3
  // permanent and present (both needed to join - the present one may be a copy of the permanent), plus up to 3 others
  addresses: employeesSchemas.addressesSchema,
  // JF §9
  emergencyContacts: z.array(employeesSchemas.emergencyContactSchema).max(5),
  // JF §2 / §4
  identityDocuments: z
    .array(employeesSchemas.identityDocumentSchema)
    .max(6)
    .refine(onePerType, 'Only one document of each type'),
  // JF §5
  bankAccount: employeesSchemas.bankAccountSchema,
  // JF §4, EPF Form 11, ESIC Form 1. The PF member number is allotted by the employer after joining, so it is not
  // part of the draft
  statutory: employeesSchemas.statutorySchema.omit({
    pfNumber: true,
    // asked with the nominees (the `gratuity` section)
    gratuityNoFamily: true,
    gratuityParentsNotDependent: true,
    gratuityHusbandsParentsNotDependent: true,
    gratuityHusbandExcludedOn: true,
  }),
  // JF §6, §7, §8
  qualifications: z.array(employeesSchemas.qualificationSchema).max(15),
  certifications: z.array(employeesSchemas.certificationSchema).max(15),
  previousJobs: z.array(employeesSchemas.previousEmploymentSchema).max(15),
  // JF family details + ESIC Form 1 family
  familyMembers: z.array(employeesSchemas.familyMemberSchema).max(15),
  // "I have no family members to list" - lets someone with nobody to list complete the family details (decided
  // 2026-11-15). Only in the draft: on the joining day the employee simply has no family rows
  noFamilyMembers: z.boolean(),
  // JF §4 nominee, Gratuity Form F, ESIC Form 1
  nominees: employeesSchemas.nomineesSchema,
  // Gratuity Form F declarations (Regular) - saved with the PF / ESIC answers on the joining day. "I have no family"
  // is not asked: it is worked out from the family details and these answers (gratuityNoFamilyOf, 2026-11-15)
  gratuity: employeesSchemas.gratuityDeclarationsSchema.omit({ gratuityNoFamily: true }),
  // the "Employee Medical Information" pages (Regular and Consultant & Intern) - health data, given with consent. Every
  // yes / no question answered, its details when "Yes" (the user, 2026-12-14 - HR declares fitness from these answers);
  // the condition ticks and the family history stay optional (left empty = none). Only on the joining form: the
  // employee's own medical record keeps its optional fields.
  medical: employeesSchemas.medicalInfoSchema
    .extend({
      consent: z.literal(true, { error: 'Please agree to share your medical information with the company' }),
    })
    .superRefine((medical, ctx) => {
      for (const problem of medicalAnswersMissing(medical)) ctx.addIssue({ code: 'custom', path: [problem.field], message: problem.message })
    }),
})

// The medical questions that must be answered on the joining form, with the details asked when the answer is "Yes" -
// the questions as the form asks them (frontend JoiningFormSections MEDICAL - change both together)
const MEDICAL_QUESTIONS = [
  { question: 'takesMedication', details: 'medications', label: 'Taking any medication now?', detailsLabel: 'which medications' },
  { question: 'hasPhysicalLimitations', details: 'physicalLimitations', label: 'Physical limitation that may affect your work?', detailsLabel: 'which limitations' },
  { question: 'hadSurgery', details: 'surgeries', label: 'Surgery or major treatment in the past 5 years?', detailsLabel: 'the surgery / treatment' },
  { question: 'hasAllergies', details: 'allergies', label: 'Any known allergies?', detailsLabel: 'which allergies' },
  { question: 'hasHereditaryCondition', details: 'hereditaryCondition', label: 'Hereditary condition that could affect your health or work?', detailsLabel: 'which condition' },
  { question: 'needsHealthLeave', details: 'healthLeave', label: 'A condition needing unplanned leave?', detailsLabel: 'the details' },
  { question: 'smokes', details: null, label: 'Smoke or use tobacco?', detailsLabel: null },
  { question: 'drinksAlcohol', details: null, label: 'Drink alcohol?', detailsLabel: null },
  { question: 'exercisesRegularly', details: 'exerciseFrequency', label: 'Exercise regularly?', detailsLabel: 'how often' },
  { question: 'needsEmergencyCare', details: 'emergencyCare', label: 'Need any specific emergency medical care?', detailsLabel: 'what care' },
] as const

// What is still to answer in the medical information: each unanswered question, and the details of a "Yes" (empty: all
// answered). ONE copy: the joining form's validation and the joining checklist (checkForm) both use it.
export function medicalAnswersMissing(medical: Partial<Record<string, unknown>>): { field: string; message: string }[] {
  const problems: { field: string; message: string }[] = []
  for (const q of MEDICAL_QUESTIONS) {
    const answer = medical[q.question]
    if (typeof answer !== 'boolean') problems.push({ field: q.question, message: `Answer "${q.label}"` })
    else if (answer && q.details && !String(medical[q.details] ?? '').trim()) {
      problems.push({ field: q.details, message: `"${q.label}" is Yes - write ${q.detailsLabel}` })
    }
  }
  return problems
}

export const JOINING_FORM_SECTIONS = Object.keys(joiningFormSchema.shape) as (keyof typeof joiningFormSchema.shape)[]
export type JoiningFormSection = (typeof JOINING_FORM_SECTIONS)[number]

// A draft can be incomplete: any section may be missing until the joining day.
export type JoiningForm = Partial<z.output<typeof joiningFormSchema>>

export const getJoiningFormInput = z.object({ candidateId: idSchema })

// Each section sent replaces that whole section; sections not sent are kept.
// `loadedAt`: when the form being edited was loaded - if someone else (HR / the candidate) changed one of the sent
// sections since then, the save is refused instead of silently overwriting their change.
export const saveJoiningFormInput = joiningFormSchema.partial().extend({ candidateId: idSchema, loadedAt: z.date().optional() })

// HR sends the submitted form back to the candidate for changes; the reason is e-mailed to them
export const sendBackJoiningFormInput = z.object({
  candidateId: idSchema,
  reason: z.string().trim().min(1, 'Tell the candidate what to change').max(1000),
})
