import { z } from 'zod'
import { Gender, StatutoryParameter, StatutoryRole, StatutoryScheme, TaxClaimFieldType, TaxClaimKind, TaxRegime } from '#core/db/prisma'
import { hasPaiseOnly } from '#shared/utils/money'

// Payroll stage 4 (approved 2026-11-27): the statutory settings - dated rates, professional-tax slabs, labour welfare
// fund and income-tax slabs. Entered from the official notifications (the CA checks them); nothing is seeded.

const id = z.number().int().positive()
// a calendar day (midnight UTC, as the date pickers send it)
const day = z.date().refine((d) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0 && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, 'Choose a day from 2000 to 2100')
// 1 April of a tax year
const taxYearFrom = day.refine((d) => d.getUTCMonth() === 3 && d.getUTCDate() === 1, 'A tax year starts on 1 April')
// a State as work locations name it (WorkLocation.stateCode), e.g. WB
const stateCode = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'A 2-letter State code, e.g. WB')
// where the figure comes from - for the CA's check
const reference = z.string().trim().min(3, 'Name the notification or section (at least 3 characters)').max(300)
const rupees = z.number().int('Whole rupees').min(0).max(1_000_000_000)
const money = z.number().min(0).max(1_000_000).refine(hasPaiseOnly, { message: 'At most 2 decimals' })
const month = z.number().int().min(1).max(12)

// A rate or limit: up to 4 decimals (8.33, 0.75)
const value = z.number().min(0).max(1_000_000_000).refine((v) => Math.abs(v * 10_000 - Math.round(v * 10_000)) < 1e-6, { message: 'At most 4 decimals' })

export const saveRateInput = z.object({ id: id.optional(), parameter: z.enum(StatutoryParameter), effectiveFrom: day, value, reference }).strict()
export const deleteRateInput = z.object({ id }).strict()

const ptSlab = z
  .object({ gender: z.enum(Gender).nullable(), wagesFrom: rupees, wagesTo: rupees.nullable(), amount: rupees, specialMonth: month.nullable(), specialAmount: rupees.nullable() })
  .strict()
  .refine((s) => s.wagesTo === null || s.wagesTo >= s.wagesFrom, { message: 'A slab ends at or after it starts' })
  .refine((s) => (s.specialMonth === null) === (s.specialAmount === null), { message: 'Give both the special month and its amount, or neither' })
// The slabs of one State from one day. `replaces`: the set being edited, when its State or day changes.
export const savePtSlabsInput = z
  .object({ stateCode, effectiveFrom: day, slabs: z.array(ptSlab).min(1).max(30), reference, replaces: z.object({ stateCode, effectiveFrom: day }).strict().optional() })
  .strict()
export const deletePtSlabsInput = z.object({ stateCode, effectiveFrom: day }).strict()

export const saveLwfInput = z
  .object({ id: id.optional(), stateCode, effectiveFrom: day, employeeAmount: money, employerAmount: money, months: z.array(month).max(12), reference })
  .strict()
export const deleteLwfInput = z.object({ id }).strict()

const taxSlab = z
  .object({ incomeFrom: rupees, incomeTo: rupees.nullable(), ratePercent: z.number().min(0).max(100).refine(hasPaiseOnly, { message: 'At most 2 decimals' }) })
  .strict()
  .refine((s) => s.incomeTo === null || s.incomeTo > s.incomeFrom, { message: 'A slab ends after it starts' })
// the slabs of people who reach this age by the end of the tax year (senior citizens - stage 7); 0 = everyone
const ageFrom = z.number().int().min(0).max(120)
export const saveTaxSlabsInput = z
  .object({ regime: z.enum(TaxRegime), taxYearFrom, ageFrom, slabs: z.array(taxSlab).min(1).max(20), reference, replaces: z.object({ regime: z.enum(TaxRegime), taxYearFrom, ageFrom }).strict().optional() })
  .strict()
export const deleteTaxSlabsInput = z.object({ regime: z.enum(TaxRegime), taxYearFrom, ageFrom }).strict()

// A detail each line under a head asks for (the user, 2026-12-22): an id = a field already saved; the list's order is the
// form's order. A CHOICE field has 2 to 20 choices, the other types none.
const claimField = z
  .object({
    id: id.optional(),
    label: z.string().trim().min(2, 'Name the detail (at least 2 characters)').max(60),
    type: z.enum(TaxClaimFieldType),
    choices: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
    required: z.boolean(),
  })
  .strict()
  .refine((f) => (f.type === 'CHOICE' ? f.choices.length >= 2 : f.choices.length === 0), { message: 'A choice list has at least 2 choices; the other kinds of detail have none', path: ['choices'] })
  .refine((f) => new Set(f.choices.map((c) => c.toLowerCase())).size === f.choices.length, { message: 'Each choice once', path: ['choices'] })

// A claim head (stage 7, the tax year - approved 2026-12-04): what an employee may claim against income tax
export const saveClaimHeadInput = z
  .object({
    id: id.optional(),
    name: z.string().trim().min(2).max(100),
    kind: z.enum(TaxClaimKind),
    yearlyLimit: rupees.nullable(),
    payrollRole: z.enum(StatutoryRole).nullable(),
    newRegimeToo: z.boolean(),
    reference,
    help: z.string().trim().min(1).max(1000).nullable(),
    fromTaxYear: taxYearFrom,
    toTaxYear: taxYearFrom.nullable(),
    // the details a line asks for (AMOUNT heads only) and what a proof must show (the user, 2026-12-22)
    fields: z.array(claimField).max(15).default([]),
    proofChecklist: z.array(z.string().trim().min(3, 'Say what the proof must show (at least 3 characters)').max(200)).max(10).default([]),
  })
  .strict()
  .refine((h) => h.toTaxYear === null || h.toTaxYear >= h.fromTaxYear, { message: 'The last tax year is on or after the first', path: ['toTaxYear'] })
  .refine((h) => new Set(h.fields.map((f) => f.label.toLowerCase())).size === h.fields.length, { message: 'Each detail once (two have the same name)', path: ['fields'] })
  .refine((h) => new Set(h.proofChecklist.map((c) => c.toLowerCase())).size === h.proofChecklist.length, { message: 'Each checklist item once', path: ['proofChecklist'] })
export const deleteClaimHeadInput = z.object({ id }).strict()

// When a statutory deposit is due (stage 6 slice 3, approved 2026-11-28): the day of the month after the pay month, from a
// date; professional tax and LWF per State, PF and ESIC without one
export const saveDueDateInput = z
  .object({
    id: id.optional(),
    scheme: z.enum(StatutoryScheme),
    stateCode: stateCode.nullable(),
    effectiveFrom: day,
    day: z.number().int().min(1).max(31),
    // a pay month with a due day of its own (March's income tax - stage 7, the tax year part 3): both or neither
    specialMonth: month.nullable().optional(),
    specialDay: z.number().int().min(1).max(31).nullable().optional(),
    reference,
  })
  .strict()
  .refine((d) => (d.specialMonth == null) === (d.specialDay == null), { message: 'Give both the special pay month and its due day, or neither', path: ['specialDay'] })
  .refine((d) => (d.scheme === 'PROFESSIONAL_TAX' || d.scheme === 'LWF') === (d.stateCode !== null), {
    message: 'Professional tax and LWF go by State (give it); PF and ESIC have one due date for the group (no State)',
    path: ['stateCode'],
  })
export const deleteDueDateInput = z.object({ id }).strict()

// The payroll settings (stage 5, approved 2026-11-27 - "nothing should be hardcoded")
export const saveSettingsInput = z
  .object({
    tdsCountsDraftRuns: z.boolean(),
    bigChangePercent: z.number().int().min(1).max(1000),
    epsAgeSoonMonths: z.number().int().min(0).max(24),
    paymentDueDays: z.number().int().min(0).max(60),
    // stage 6 slice 3: reminders of a statutory deposit start this many days before it is due
    depositReminderDays: z.number().int().min(0).max(30),
    // stage 7: how many months back "Work out pay" looks for arrears by itself
    arrearsMonths: z.number().int().min(0).max(24),
  })
  .strict()

export type SavePtSlabsInput = z.infer<typeof savePtSlabsInput>
export type SaveTaxSlabsInput = z.infer<typeof saveTaxSlabsInput>
// (as the router passes it - or a caller in code, the details and checklist left out = none)
export type SaveClaimHeadInput = z.input<typeof saveClaimHeadInput>

// B1, the wage rule: a salary breakup to check (the monthly amounts a screen shows) on a day (none: today)
export const wageCheckInput = z
  .object({ on: day.optional(), lines: z.array(z.object({ salaryComponentId: id, monthlyAmount: money }).strict()).max(100) })
  .strict()
