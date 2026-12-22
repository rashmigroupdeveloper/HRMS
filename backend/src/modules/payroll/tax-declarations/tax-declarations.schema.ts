import { z } from 'zod'
import { TaxRegime, TaxReviewStatus } from '#core/db/prisma'

// Payroll stage 7, the tax year, part 1 (approved by the user 2026-12-04): the regime of a tax year and what an employee
// declares against income tax - typed amounts under the claim heads HR / the CA set up, and the rent paid.

const id = z.number().int().positive()
const midnight = (d: Date) => d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0
// 1 April of a tax year
const taxYearFrom = z.date().refine((d) => midnight(d) && d.getUTCMonth() === 3 && d.getUTCDate() === 1 && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, 'A tax year starts on 1 April')
// a calendar day (midnight UTC, as the date pickers send it)
const day = z.date().refine((d) => midnight(d) && d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, 'Choose a day from 2000 to 2100')
// a month: its first day
const month = z.date().refine((d) => midnight(d) && d.getUTCDate() === 1, 'Choose a month')
const rupees = z.number().int('Whole rupees').min(1, 'More than 0').max(1_000_000_000)
const employeeCode = z.string().trim().toUpperCase().min(1).max(30)

// An answer to a detail the head asks for (the user, 2026-12-22): as text - a number as typed, a day as YYYY-MM-DD; empty =
// not answered. Checked against the head's fields in the service.
const detail = z.object({ fieldId: id, value: z.string().trim().max(200) }).strict()

// One typed line under a claim head of kind AMOUNT (an id = a line already saved)
const claim = z
  .object({ id: id.optional(), headId: id, description: z.string().trim().min(2, 'Say what it is (at least 2 characters)').max(120), amount: rupees, details: z.array(detail).max(15).default([]) })
  .strict()
  .refine((c) => new Set(c.details.map((d) => d.fieldId)).size === c.details.length, { message: 'One answer a detail', path: ['details'] })

// The rent of some months. The landlord's PAN: a string sets it, null removes it, left out keeps the one saved (it is
// never sent back - only its last 4 characters are shown).
const rent = z
  .object({
    id: id.optional(),
    fromMonth: month,
    toMonth: month,
    monthlyRent: rupees,
    inListedCity: z.boolean(),
    landlordName: z.string().trim().min(2).max(120),
    landlordAddress: z.string().trim().min(5).max(500),
    landlordPan: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'A PAN looks like ABCDE1234F')
      .nullable()
      .optional(),
  })
  .strict()
  .refine((r) => r.toMonth >= r.fromMonth, { message: 'The last month is on or after the first', path: ['toMonth'] })

// Every save confirms the verification statement (the user, 2026-12-22): the employee - or HR, holding the employee's
// signed paper form
const declaration = { taxYearFrom, claims: z.array(claim).max(100), rents: z.array(rent).max(12), verified: z.literal(true, 'Tick the statement that the declaration is true') }

// One's own (Employee self-service)
// (`sheets: false` - the IT declaration page: without the tax sheets, which take the longest to work out)
export const mineInput = z.object({ taxYearFrom: taxYearFrom.optional(), sheets: z.boolean().optional() }).strict()
// The tax calculator (Pay & career, 2026-12-21): a what-if on one's own facts - a left-out field is taken from one's own
// salary and declaration; nothing is saved
const calculatorClaim = z.object({ headId: id, amount: z.number().int('Whole rupees').min(0).max(1_000_000_000) }).strict()
export const calculateInput = z
  .object({
    taxYearFrom: taxYearFrom.optional(),
    annualCtc: z.number().int('Whole rupees').positive().max(2_400_000_000).optional(),
    structureId: id.optional(),
    claims: z.array(calculatorClaim).max(50).refine((c) => new Set(c.map((x) => x.headId)).size === c.length, 'One amount a claim head').optional(),
    rent: z.object({ monthlyRent: z.number().int('Whole rupees').min(0).max(100_000_000), inListedCity: z.boolean() }).strict().nullable().optional(),
  })
  .strict()
export type CalculateInput = z.infer<typeof calculateInput>
export const chooseRegimeInput = z.object({ taxYearFrom, regime: z.enum(TaxRegime) }).strict()
export const saveMineInput = z.object(declaration).strict()

// HR, for an employee of a company covered in full with Payroll
export const listInput = z
  .object({
    companyId: id,
    taxYearFrom,
    // employee code or name, any part
    search: z.string().trim().max(100).optional(),
    regime: z.enum(TaxRegime).optional(),
    // only people who declared something (true) or nothing (false)
    declared: z.boolean().optional(),
    // only people with a line HR has not reviewed yet (part 2)
    toReview: z.boolean().optional(),
    page: z.number().int().min(1).max(100000).default(1),
    pageSize: z.number().int().min(1).max(200).default(50),
  })
  .strict()
export const getInput = z.object({ employeeCode, taxYearFrom }).strict()
// The yearly tax sheet of one company (part 4): everyone its approved pay runs of the tax year paid
export const yearSheetInput = z.object({ companyId: id, taxYearFrom }).strict()
export const saveInput = z.object({ employeeCode, ...declaration }).strict()
export const setRegimeInput = z.object({ employeeCode, taxYearFrom, regime: z.enum(TaxRegime), note: z.string().trim().min(3, 'Say why (at least 3 characters)').max(500) }).strict()

// The regime choice period of a tax year (one for every company)
// ... and its proof period (part 2): both days or neither (null removes it; left out = it stays)
export const saveYearSettingInput = z
  .object({ taxYearFrom, regimeChoiceFrom: day, regimeChoiceTo: day, joinerChoiceDays: z.number().int().min(0).max(90), proofFrom: day.nullable().optional(), proofTo: day.nullable().optional() })
  .strict()
  .refine((s) => s.regimeChoiceTo >= s.regimeChoiceFrom, { message: 'The last day is on or after the first', path: ['regimeChoiceTo'] })
  .refine((s) => (s.proofFrom == null) === (s.proofTo == null) && (s.proofFrom === undefined) === (s.proofTo === undefined), { message: 'Give both days of the proof period, or neither', path: ['proofTo'] })
  .refine((s) => !s.proofFrom || !s.proofTo || s.proofTo >= s.proofFrom, { message: 'The last day is on or after the first', path: ['proofTo'] })

// --- Proofs and their review (part 2, approved 2026-12-07) ---

// 5 MB, as employee documents
const MAX_PROOF_BYTES = 5 * 1024 * 1024
// A proof file of one line: one's own (no employeeCode - Employee self-service) or, with employeeCode, HR for an employee
export const uploadProofInput = z
  .object({
    employeeCode: employeeCode.optional(),
    claimId: id.optional(),
    rentClaimId: id.optional(),
    file: z.file().min(1, 'The file is empty').max(MAX_PROOF_BYTES, 'The file must be 5 MB or smaller'),
    // the items of the head's proof checklist ticked by the uploader - all of them (the user, 2026-12-22)
    confirmed: z.array(z.string().trim().max(200)).max(10).default([]),
  })
  .strict()
  .refine((p) => (p.claimId === undefined) !== (p.rentClaimId === undefined), { message: 'Say which line the proof is for' })
export const proofInput = z.object({ id }).strict()

// HR's decision on a line: accepted in full, in part (the amount that counts - a rent row: a month - with the reason),
// rejected (with the reason), or back to "to be reviewed"
const decision = z
  .object({ id, status: z.enum(TaxReviewStatus), acceptedAmount: z.number().int().min(1).max(1_000_000_000).optional(), note: z.string().trim().min(3, 'Say why (at least 3 characters)').max(500).optional() })
  .strict()
  .refine((d) => (d.status === 'PARTLY') === (d.acceptedAmount !== undefined), { message: 'Give the accepted amount for a line accepted in part - and only then', path: ['acceptedAmount'] })
  .refine((d) => (d.status !== 'PARTLY' && d.status !== 'REJECTED') || !!d.note, { message: 'Say why it is not accepted in full', path: ['note'] })
export const reviewInput = z
  .object({ employeeCode, taxYearFrom, claims: z.array(decision).max(100).default([]), rents: z.array(decision).max(12).default([]) })
  .strict()
  .refine((r) => r.claims.length + r.rents.length > 0, { message: 'Nothing to review' })

export type ListInput = z.infer<typeof listInput>
export type YearSheetInput = z.infer<typeof yearSheetInput>
// (a line's details left out = none answered)
export type DeclarationInput = { taxYearFrom: Date; claims: z.input<typeof claim>[]; rents: z.infer<typeof rent>[]; verified: true }
export type SaveYearSettingInput = z.infer<typeof saveYearSettingInput>
export type UploadProofInput = z.input<typeof uploadProofInput>
export type ReviewInput = z.infer<typeof reviewInput>
