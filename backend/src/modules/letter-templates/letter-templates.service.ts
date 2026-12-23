import type { CurrentUser } from '#core/rpc/procedures'
import { assertGroupWide, assertWholeSlice, levelOver } from '#core/auth/scope'
import { prisma, type ActorId, type JoiningType, type LetterKind, type SalaryComponentKind, type DbClient } from '#core/db/prisma'
import { markupToDocument, placementProblem, renderLetterPdf, type LetterImagePart, type LetterImagePlacement, type LetterNode, type PdfBlock, type PdfCell, type PdfTable } from '#core/pdf/letter-pdf'
import { InvalidLetterImageError, letterImageSize, validateLetterImage } from '#core/pdf/letter-images'
import { copyFile, deleteFile, isOldKey, namedOwner, readStoredFile, saveFile, type FilePlace } from '#core/storage/file-storage'
import { companiesService } from '#modules/organization'
import { employeesService } from '#modules/employees'
import { cleanFileName } from '#shared/utils/file-type'
import { periodLength, today } from '#shared/utils/dates'
import { inWords, rupeesInWords, sumMoney } from '#shared/utils/money'
import { parseNotice } from '#shared/utils/notice'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as letterTemplatesRepository from './letter-templates.repository.js'
import {
  TEMPLATE_IMAGE_PARTS,
  type createTemplateInput,
  type letterheadImageInput,
  type listLetterheadImagesInput,
  type previewTemplateInput,
  type setTemplateImageInput,
  type templateImageIdsSchema,
  type updateTemplateInput,
  type uploadTemplateImageInput,
} from './letter-templates.schema.js'

// Business rules for letter templates: the wording of the letters, edited by HR in a page-like editor, and writing a
// letter from it. A template is a rich-text document (core/pdf/letter-pdf.ts) with `field` tags - each kind of letter
// has its own fields (PLACEHOLDERS) - and `letterBlock`s (BLOCKS: the salary table, the stamp + signature). A field marked
// `optional` that has no value takes its whole line out (e.g. "Email ID: [e-mail]" for a candidate without e-mail);
// any other empty field stops the letter with a list of what is missing.
// The body is stored as the document's JSON; templates saved before the editor existed are plain text with a small
// markup and are read with markupToDocument (they become JSON when saved again).
// A template also carries its letterhead (header, footer, stamp + signature images): a template is a complete letter,
// and HR picks one when sending an offer (decided 2026-11-13). Its joining type only pre-selects it. Ready to send = a
// header (or the company logo) and a stamp + signature; the footer is optional (the user, 2026-12-14 - several companies'
// own letters have none).

type Placeholder = { name: string; label: string; optional?: boolean }

// The fields of every letter to an employee (2026-11-16)
const EMPLOYEE_PLACEHOLDERS: Placeholder[] = [
  { name: 'letter_number', label: 'Letter number' },
  { name: 'letter_date', label: 'Date of the letter' },
  { name: 'salutation', label: 'Salutation (Mr. / Ms. ...)' },
  { name: 'name', label: 'Full name' },
  { name: 'first_name', label: 'First name' },
  { name: 'employee_code', label: 'Employee code' },
  { name: 'address', label: 'Address (present, else permanent - its line is left out when there is none)', optional: true },
  { name: 'company', label: 'Company name' },
  { name: 'company_address', label: 'Company registered address', optional: true },
  { name: 'designation', label: 'Designation' },
  { name: 'department', label: 'Department' },
  { name: 'grade', label: 'Grade' },
  { name: 'location', label: 'Work location' },
  { name: 'employment_type', label: 'Employment type' },
  { name: 'joining_date', label: 'Date of joining' },
  { name: 'probation_end_date', label: 'Probation ends on (its line is left out when there is none)', optional: true },
  { name: 'contract_end_date', label: 'Contract ends on (its line is left out when there is none)', optional: true },
  { name: 'contract_duration', label: 'Contract duration, joining to contract end, e.g. "Eleven (11) months" (its line is left out when there is none)', optional: true },
]
const SALARY_PLACEHOLDERS: Placeholder[] = [
  { name: 'notice_probation', label: 'Notice period during probation, e.g. "one month" or "30 days"', optional: true },
  { name: 'notice_confirmed', label: 'Notice period after confirmation, e.g. "one month" or "30 days"', optional: true },
  { name: 'annual_ctc', label: 'Fixed CTC per year' },
  { name: 'monthly_ctc', label: 'Fixed CTC per month' },
  { name: 'performance_pay', label: 'Performance pay per year' },
  { name: 'total_ctc', label: 'Total CTC per year (fixed + performance pay)' },
]
const SIGNATURE_BLOCK = { name: 'signature', label: "Stamp + signature of the company's signatory" }
const CTC_BLOCK = { name: 'ctc_table', label: 'Salary breakup table (Annexure-I)' }
// Employment stages (the user, 2026-12-12): the pay of each stage the offer covers, and the confirmed pay's breakup - as
// HR's LOIs print them (Internship / Probation / Post confirmation; the percentage LOI's full breakup)
const STAGE_PAY_BLOCK = { name: 'stage_pay_table', label: 'Pay at each stage (training / probation / after confirmation)' }
const CONFIRMED_CTC_BLOCK = { name: 'confirmed_ctc_table', label: 'Salary breakup after confirmation' }
// The stages' fields, on the offer letter and the Letter of Intent (the offer's own salary is the first stage's: the
// training pay of a trainee's offer, else the probation pay)
const STAGE_PLACEHOLDERS: Placeholder[] = [
  { name: 'training_months', label: "Training (months) - a trainee's offer" },
  { name: 'notice_training', label: 'Notice period during training, e.g. "one month" or "30 days"' },
  { name: 'training_monthly_ctc', label: 'Fixed CTC per month during training' },
  { name: 'training_annual_ctc', label: 'Fixed CTC per year during training' },
  { name: 'probation_monthly_ctc', label: 'Fixed CTC per month during probation' },
  { name: 'probation_annual_ctc', label: 'Fixed CTC per year during probation' },
  { name: 'confirmed_monthly_ctc', label: 'Fixed CTC per month after confirmation' },
  { name: 'confirmed_annual_ctc', label: 'Fixed CTC per year after confirmation' },
  { name: 'probation_pay_percent', label: 'Probation pay as a % of the confirmed pay, e.g. "80"' },
  // Reach Dredging's LOI (2026-12-13): the share held back during probation, released on confirmation
  { name: 'probation_withheld_percent', label: 'Share of the confirmed pay held back during probation, e.g. "20"' },
]
// HR's appointment letters (the user, 2026-12-14): the probation in months, the position, the e-mail, the permanent address
// and the day the salary counts from - with the stages' pay (STAGE_PLACEHOLDERS) for the percentage, trainee and overseas
// letters
const APPOINTMENT_PLACEHOLDERS: Placeholder[] = [
  { name: 'probation_months', label: 'Probation (months)' },
  { name: 'position', label: 'Position' },
  { name: 'email', label: 'E-mail - work, else personal (its line is left out when there is none)', optional: true },
  { name: 'permanent_address', label: 'Permanent address (its line is left out when there is none)', optional: true },
  { name: 'salary_from', label: 'Salary from (the day the salary counts from)' },
  // the amounts print as plain numbers: an overseas letter writes the salary's currency next to them (2026-12-14)
  { name: 'currency', label: 'Salary currency, e.g. "USD"' },
]
// B3, the annual CTC statement (approved by the user 2026-12-10): what the tax year's pay runs paid
const PAID_BLOCK = { name: 'paid_table', label: "Paid in the tax year (the company's approved pay runs)" }
const CTC_STATEMENT_PLACEHOLDERS: Placeholder[] = [
  { name: 'tax_year', label: 'The tax year of the paid figures, e.g. "2025-26"' },
  { name: 'paid_months', label: 'How many months of the tax year were paid' },
  { name: 'paid_total', label: 'Paid in the tax year: earnings and employer contributions' },
]

// A payslip (payroll stage 6, approved by the user 2026-11-27): HR writes the title, any text and the footer note and
// places these fields and blocks; the blocks are drawn from the pay run (payslipBlocks, below)
const PAYSLIP_PLACEHOLDERS: Placeholder[] = [
  { name: 'pay_month', label: 'Pay month, e.g. "Jun 2026"' },
  { name: 'pay_from', label: 'Pay period start' },
  { name: 'pay_to', label: 'Pay period end' },
  { name: 'pay_period', label: 'Pay period, e.g. "26 May 2026 to 25 Jun 2026"' },
  { name: 'company', label: 'Company name' },
  { name: 'company_address', label: 'Company address (its line is left out when there is none)', optional: true },
  { name: 'name', label: 'Full name' },
  { name: 'employee_code', label: 'Employee code' },
  { name: 'designation', label: 'Designation (its line is left out when there is none)', optional: true },
  { name: 'department', label: 'Department' },
  { name: 'location', label: 'Work location' },
  { name: 'joining_date', label: 'Date of joining' },
  { name: 'leaving_date', label: 'Date of leaving (its line is left out when there is none)', optional: true },
  { name: 'period_days', label: 'Days in the pay period' },
  { name: 'paid_days', label: 'Days paid' },
  { name: 'unpaid_days', label: 'Unpaid days (LOP)' },
  { name: 'bank_name', label: 'Bank of the salary account (its line is left out when there is none)', optional: true },
  { name: 'bank_account', label: 'Salary account number - in full (its line is left out when there is none)', optional: true },
  { name: 'pan', label: 'PAN - in full (its line is left out when there is none)', optional: true },
  { name: 'uan', label: 'UAN (its line is left out when there is none)', optional: true },
  { name: 'pf_number', label: 'PF number (its line is left out when there is none)', optional: true },
  { name: 'esic_number', label: 'ESIC IP number (its line is left out when there is none)', optional: true },
  { name: 'monthly_earnings', label: 'Monthly earnings before proration' },
  { name: 'loan_deductions', label: 'Loan deductions this period (included in deductions)' },
  { name: 'total_earnings', label: 'Total earnings' },
  { name: 'total_deductions', label: 'Total deductions' },
  { name: 'net_pay', label: 'Net pay' },
  { name: 'net_pay_words', label: 'Net pay in words ("Rupees ... Only")' },
  { name: 'print_date', label: 'Date the payslip was made' },
]
const PAYSLIP_BLOCKS = [
  { name: 'employee_details', label: 'Employee details' },
  { name: 'pay_table', label: 'Earnings and deductions' },
  { name: 'leave_table', label: 'Leave balances' },
]

export const PLACEHOLDERS: Record<LetterKind, Placeholder[]> = {
  OFFER_LETTER: [
    { name: 'offer_number', label: 'Offer number' },
    { name: 'letter_date', label: 'Date of the letter' },
    { name: 'salutation', label: 'Salutation (Mr. / Ms. ...)' },
    { name: 'name', label: 'Full name' },
    { name: 'first_name', label: 'First name' },
    { name: 'address', label: 'Address' },
    { name: 'email', label: 'Personal e-mail (its line is left out when there is none)', optional: true },
    { name: 'mobile', label: 'Mobile' },
    { name: 'company', label: 'Company name' },
  { name: 'company_address', label: 'Company registered address', optional: true },
    { name: 'designation', label: 'Designation' },
    // HR's LOIs: "post of Designation (Position) - Department" (the user, 2026-12-14) - the candidate's position (2026-12-18), else the approved vacancy's
    { name: 'position', label: 'Position' },
    { name: 'department', label: 'Department' },
    { name: 'grade', label: 'Grade' },
    { name: 'location', label: 'Work location (initial posting)' },
    { name: 'employment_type', label: 'Employment type' },
    { name: 'joining_date', label: 'Joining date' },
    { name: 'valid_until', label: 'Offer valid until' },
    { name: 'contract_end_date', label: 'Contract end date' },
    // the user, 2026-12-22: HR's consultant agreements wrote "Contract Duration: Eleven (11) months" by hand
    { name: 'contract_duration', label: 'Contract duration, joining date to contract end, e.g. "Eleven (11) months"' },
    { name: 'probation_months', label: 'Probation (months)' },
    { name: 'notice_probation', label: 'Notice period during probation, e.g. "one month" or "30 days"' },
    { name: 'notice_confirmed', label: 'Notice period after confirmation, e.g. "one month" or "30 days"' },
    { name: 'annual_ctc', label: 'Fixed CTC per year' },
    { name: 'monthly_ctc', label: 'Fixed CTC per month' },
    { name: 'performance_pay', label: 'Performance pay per year' },
    { name: 'total_ctc', label: 'Total CTC per year (fixed + performance pay)' },
    ...STAGE_PLACEHOLDERS,
  ],
  // Sent before the full offer (2026-11-16). HR's own LOIs (RML Regular, 2026-12-12) also state the probation, the
  // notice period and the salary breakup (Annexure-I) - the same values the offer letter gets
  LETTER_OF_INTENT: [
    { name: 'loi_number', label: 'Letter of Intent number' },
    { name: 'letter_date', label: 'Date of the letter' },
    { name: 'salutation', label: 'Salutation (Mr. / Ms. ...)' },
    { name: 'name', label: 'Full name' },
    { name: 'first_name', label: 'First name' },
    { name: 'address', label: 'Address' },
    { name: 'email', label: 'Personal e-mail (its line is left out when there is none)', optional: true },
    { name: 'mobile', label: 'Mobile' },
    { name: 'company', label: 'Company name' },
  { name: 'company_address', label: 'Company registered address', optional: true },
    { name: 'designation', label: 'Designation' },
    // HR's LOIs: "post of Designation (Position) - Department" (the user, 2026-12-14) - the candidate's position (2026-12-18), else the approved vacancy's
    { name: 'position', label: 'Position' },
    { name: 'department', label: 'Department' },
    { name: 'grade', label: 'Grade' },
    { name: 'location', label: 'Work location' },
    { name: 'employment_type', label: 'Employment type' },
    { name: 'joining_date', label: 'Expected joining date' },
    { name: 'valid_until', label: 'Accept by (valid until)' },
    { name: 'probation_months', label: 'Probation (months)' },
    { name: 'notice_probation', label: 'Notice period during probation, e.g. "one month" or "30 days"' },
    { name: 'notice_confirmed', label: 'Notice period after confirmation, e.g. "one month" or "30 days"' },
    { name: 'annual_ctc', label: 'Fixed CTC per year' },
    { name: 'monthly_ctc', label: 'Fixed CTC per month' },
    { name: 'performance_pay', label: 'Performance pay per year' },
    { name: 'total_ctc', label: 'Total CTC per year (fixed + performance pay)' },
    ...STAGE_PLACEHOLDERS,
  ],
  // the notice periods are clauses of HR's appointment letter: one not recorded stops the letter ("The letter needs: ...")
  // rather than dropping its clause (2026-12-14)
  APPOINTMENT_LETTER: [...EMPLOYEE_PLACEHOLDERS, ...SALARY_PLACEHOLDERS.map((p) => (p.name.startsWith('notice_') ? { name: p.name, label: p.label } : p)), ...APPOINTMENT_PLACEHOLDERS, ...STAGE_PLACEHOLDERS],
  // with the salary of the confirmation date - HR's "with salary revision" letter (2026-12-14)
  CONFIRMATION_LETTER: [...EMPLOYEE_PLACEHOLDERS, { name: 'confirmation_date', label: 'Confirmed from (confirmation date)' }, ...SALARY_PLACEHOLDERS, { name: 'salary_from', label: 'Salary from (the day the salary counts from)' }],
  EXPERIENCE_LETTER: [...EMPLOYEE_PLACEHOLDERS, { name: 'last_working_day', label: 'Last working day' }],
  RELIEVING_LETTER: [...EMPLOYEE_PLACEHOLDERS, { name: 'last_working_day', label: 'Last working day (relieved at the close of it)' }],
  // the salary in effect on the letter date (old HRMS, 2026-11-16)
  SALARY_CERTIFICATE: [...EMPLOYEE_PLACEHOLDERS, ...SALARY_PLACEHOLDERS],
  PAYSLIP: PAYSLIP_PLACEHOLDERS,
  // the salary in force on the letter date, and what the tax year's approved pay runs paid (B3)
  CTC_STATEMENT: [...EMPLOYEE_PLACEHOLDERS, ...SALARY_PLACEHOLDERS, ...CTC_STATEMENT_PLACEHOLDERS],
}

// The blocks a letter can show (whole-width parts filled in when the letter is written)
export const BLOCKS: Record<LetterKind, { name: string; label: string }[]> = {
  OFFER_LETTER: [CTC_BLOCK, STAGE_PAY_BLOCK, CONFIRMED_CTC_BLOCK, SIGNATURE_BLOCK],
  LETTER_OF_INTENT: [CTC_BLOCK, STAGE_PAY_BLOCK, CONFIRMED_CTC_BLOCK, SIGNATURE_BLOCK],
  APPOINTMENT_LETTER: [CTC_BLOCK, STAGE_PAY_BLOCK, CONFIRMED_CTC_BLOCK, SIGNATURE_BLOCK],
  CONFIRMATION_LETTER: [CTC_BLOCK, SIGNATURE_BLOCK],
  EXPERIENCE_LETTER: [SIGNATURE_BLOCK],
  RELIEVING_LETTER: [SIGNATURE_BLOCK],
  SALARY_CERTIFICATE: [CTC_BLOCK, SIGNATURE_BLOCK],
  // "system generated - no signature" (the company's payslip)
  PAYSLIP: PAYSLIP_BLOCKS,
  CTC_STATEMENT: [CTC_BLOCK, PAID_BLOCK, SIGNATURE_BLOCK],
}

// A numbered letter (a payslip has no number)
export type NumberedLetterKind = Exclude<LetterKind, 'PAYSLIP'>

// The code of each kind in its letter numbers: RML/OFFER/2026/0001, RML/APPT/2026/0001...
const NUMBER_CODE: Record<NumberedLetterKind, string> = {
  OFFER_LETTER: 'OFFER',
  LETTER_OF_INTENT: 'LOI',
  APPOINTMENT_LETTER: 'APPT',
  CONFIRMATION_LETTER: 'CONF',
  EXPERIENCE_LETTER: 'EXP',
  RELIEVING_LETTER: 'REL',
  SALARY_CERTIFICATE: 'SAL',
  CTC_STATEMENT: 'CTC',
}

// The next number of a letter of this kind for the company: <e-code prefix>/<kind code>/<year>/<running number of the
// company, kind and year> - one series per kind (2026-11-16). Call it in the transaction that saves the letter.
export async function nextLetterNumber(company: { id: number; ecodePrefix: string }, kind: NumberedLetterKind, actorId: ActorId, db?: DbClient) {
  // India's year (a letter issued on 1 January after midnight IST is the new year's)
  const year = today().getUTCFullYear()
  const next = await letterTemplatesRepository.nextNumber(company.id, kind, year, actorId, db)
  return `${company.ecodePrefix}/${NUMBER_CODE[kind]}/${year}/${String(next).padStart(4, '0')}`
}

// The words of a letter: placeholder name -> value (missing / empty = not available)
export type LetterValues = Record<string, string | null | undefined>

const SIGNATURE_WIDTH = 110

function badRequest(message: string): never {
  throw new ORPCError('BAD_REQUEST', { message })
}

// Every node of a document, depth first
function* nodesOf(node: LetterNode): Generator<LetterNode> {
  yield node
  for (const child of node.content ?? []) yield* nodesOf(child)
}
const nameOf = (node: LetterNode) => String(node.attrs?.name ?? '')

// Fields and blocks the letter kind does not have
function checkBody(kind: LetterKind, doc: LetterNode) {
  const fields = new Set(PLACEHOLDERS[kind].map((p) => p.name))
  const blocks = new Set(BLOCKS[kind].map((b) => b.name))
  const unknown = new Set<string>()
  for (const node of nodesOf(doc)) {
    if (node.type === 'field' && !fields.has(nameOf(node))) unknown.add(nameOf(node))
    if (node.type === 'letterBlock' && !blocks.has(nameOf(node))) unknown.add(nameOf(node))
  }
  if (unknown.size) badRequest(`Unknown fields in the letter: ${[...unknown].join(', ')}`)
}

// The stored body as a document (older templates are text with markup)
function documentOf(body: string): LetterNode {
  return body.trimStart().startsWith('{') ? (JSON.parse(body) as LetterNode) : markupToDocument(body)
}

// --- Formatting helpers for the values of a letter ---

const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']

// 1 -> "one month", 3 -> "three months"
export function monthsInWords(months: number | null | undefined): string | undefined {
  if (months === null || months === undefined) return undefined
  const words = NUMBER_WORDS[months] ?? String(months)
  return `${words} ${months === 1 ? 'month' : 'months'}`
}

// A contract's length on a letter (the user, 2026-12-22 - it was typed into the template): joining date to contract end,
// both days included, as HR writes it - "Eleven (11) months", "Twelve (12) months and Fifteen (15) days", "Twenty (20) days"
export function durationInWords(start: Date | null | undefined, end: Date | null | undefined): string | undefined {
  const length = start && end ? periodLength(start, end) : null
  if (!length) return undefined
  const part = (n: number, unit: string) => `${inWords(n)} (${n}) ${unit}${n === 1 ? '' : 's'}`
  if (!length.months) return part(length.days, 'day')
  return length.days ? `${part(length.months, 'month')} and ${part(length.days, 'day')}` : part(length.months, 'month')
}

// A notice period on a letter (2026-12-22): months in words as before ("1M" -> "one month"), days in digits ("30D" ->
// "30 days" - the user's choice)
export function noticeInWords(notice: string | null | undefined): string | undefined {
  const parsed = parseNotice(notice)
  if (!parsed) return undefined
  return parsed.unit === 'M' ? monthsInWords(parsed.count) : `${parsed.count} ${parsed.count === 1 ? 'day' : 'days'}`
}

// A calendar date as printed on letters: "01 Sep 2025"
export function letterDate(date: Date | null | undefined): string | undefined {
  if (!date) return undefined
  return new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date)
}

// 840000 -> "8,40,000.00" for INR (Indian grouping), "840,000.00" otherwise
export function money(amount: number, currency: string): string {
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)
}

export type CtcTableInput = {
  name: string
  designation: string
  currency: string
  // monthly amounts to the paisa; a line's annual = monthly x 12
  lines: { name: string; kind: SalaryComponentKind; monthlyAmount: number }[]
  // the annual fixed CTC as agreed - the "Fixed CTC" and "Total" rows show it (the lines add up to it / 12 to the paisa,
  // so 12 x the monthly total can be a few paise off it - 2026-11-24)
  annualCtc: number
  performancePayAnnual: number | null
}

// The pay of each stage an offer covers (employment stages, 2026-12-12), as HR's trainee LOIs print it: "Internship (6
// months) - Rs 20,000 per month"
export type StagePayRow = { label: string; months: number | null; monthly: number; annual: number }
export function stagePayTable(currency: string, stages: StagePayRow[]): PdfTable {
  const head = (text: string, align: PdfCell['align'] = 'left'): PdfCell => ({ text, bold: true, shaded: true, align })
  return {
    kind: 'table',
    widths: ['*', 120, 120],
    rows: [
      [head('Stage'), head(`Monthly (In ${currency})`, 'center'), head(`Annual (In ${currency})`, 'center')],
      ...stages.map((s): PdfCell[] => [
        { text: s.months ? `${s.label} (${s.months} months)` : s.label },
        { text: money(s.monthly, currency), align: 'center' },
        { text: money(s.annual, currency), align: 'center' },
      ]),
    ],
  }
}

// Annexure-I of the offer letter: the salary breakup with its sub-totals, as on the printed RML letter
export function ctcTable({ name, designation, currency, lines, annualCtc, performancePayAnnual }: CtcTableInput): PdfTable {
  const sum = (kind?: SalaryComponentKind) => sumMoney(lines.filter((l) => !kind || l.kind === kind).map((l) => l.monthlyAmount))
  const row = (label: string, monthly: number | null, options: { bold?: boolean; shaded?: boolean } = {}, annual = monthly === null ? null : sumMoney([monthly * 12])): PdfCell[] => [
    { text: label, ...options },
    { text: monthly === null ? '' : money(monthly, currency), align: 'center', ...options },
    { text: annual === null ? '' : money(annual, currency), align: 'center', ...options },
  ]
  const fixed = sum()
  const totalCtc = annualCtc + (performancePayAnnual ?? 0)
  return {
    kind: 'table',
    widths: ['*', 120, 120],
    rows: [
      [{ text: 'Name', bold: true, shaded: true }, { text: name, bold: true, align: 'center', colSpan: 2, shaded: true }],
      [{ text: 'Designation', bold: true, shaded: true }, { text: designation, bold: true, align: 'center', colSpan: 2, shaded: true }],
      [
        { text: 'CTC', bold: true, shaded: true },
        { text: `Monthly (In ${currency})`, bold: true, align: 'center', shaded: true },
        { text: `Annual (In ${currency})`, bold: true, align: 'center', shaded: true },
      ],
      row(`FIXED CTC Amount in ${currency}`, fixed, { bold: true }, annualCtc),
      ...lines.filter((l) => l.kind === 'EARNING').map((l) => row(l.name, l.monthlyAmount)),
      row('Monthly Gross', sum('EARNING'), { shaded: true }),
      ...lines.filter((l) => l.kind === 'EMPLOYER_CONTRIBUTION').map((l) => row(l.name, l.monthlyAmount)),
      row('Total', fixed, { bold: true, shaded: true }, annualCtc),
      ...(performancePayAnnual
        ? [
            [{ text: 'In addition to the above you will also be eligible for target-oriented earnings based on your performance.', align: 'center' as const, colSpan: 3 }],
            [
              { text: 'Performance pay (Target Oriented Earnings)', align: 'right' as const, colSpan: 2 },
              { text: money(performancePayAnnual, currency), align: 'center' as const },
            ],
          ]
        : []),
      [
        { text: 'Total CTC', bold: true, align: 'center', colSpan: 2, shaded: true },
        { text: money(totalCtc, currency), bold: true, align: 'center', shaded: true },
      ],
    ],
  }
}

export type PaidTableInput = {
  // e.g. "2025-26"
  taxYear: string
  currency: string
  // how many pay months of the tax year were paid
  months: number
  // each component's total over the year, to the paisa
  lines: { name: string; kind: 'EARNING' | 'EMPLOYER_CONTRIBUTION'; amount: number }[]
}

// B3, the annual CTC statement: what the tax year's approved pay runs paid - the earnings, then the employer's
// contributions, then the two together (the cost to the company)
export function paidTable({ taxYear, currency, months, lines }: PaidTableInput): PdfTable {
  const sum = (kind?: PaidTableInput['lines'][number]['kind']) => sumMoney(lines.filter((l) => !kind || l.kind === kind).map((l) => l.amount))
  const row = (label: string, amount: number, options: { bold?: boolean; shaded?: boolean } = {}): PdfCell[] => [
    { text: label, ...options },
    { text: money(amount, currency), align: 'center', ...options },
  ]
  const employer = lines.filter((l) => l.kind === 'EMPLOYER_CONTRIBUTION')
  return {
    kind: 'table',
    widths: ['*', 140],
    rows: [
      [
        { text: `Paid in the tax year ${taxYear} (${months} ${months === 1 ? 'month' : 'months'})`, bold: true, shaded: true },
        { text: `Amount (In ${currency})`, bold: true, align: 'center', shaded: true },
      ],
      ...lines.filter((l) => l.kind === 'EARNING').map((l) => row(l.name, l.amount)),
      row('Earnings paid', sum('EARNING'), { shaded: true }),
      ...employer.map((l) => row(l.name, l.amount)),
      ...(employer.length ? [row("Employer's contributions", sum('EMPLOYER_CONTRIBUTION'), { shaded: true })] : []),
      row('Total cost to the company', sum(), { bold: true, shaded: true }),
    ],
  }
}

// --- Templates (the "Letter templates" page) ---

type TemplateRow = NonNullable<Awaited<ReturnType<typeof letterTemplatesRepository.findById>>>
type ImageRef = { storageKey: string } | null
// A template's letterhead: the image ids, and the images with their storage keys
type TemplateImages = {
  company: { id: number; name: string; code: string; logoStorageKey: string | null } | null
  headerImageId: number | null
  footerImageId: number | null
  signatureImageId: number | null
  backgroundImageId: number | null
  headerImage: ImageRef
  footerImage: ImageRef
  signatureImage: ImageRef
  backgroundImage: ImageRef
  headerX: number | null
  headerY: number | null
  headerWidth: number | null
  footerX: number | null
  footerY: number | null
  footerWidth: number | null
}
type ImagePart = (typeof TEMPLATE_IMAGE_PARTS)[number]

// --- Where the header / footer image sits (the user, 2026-12-23) ---
// The template's creator drags and resizes the image on the editor's page. Kept per template (one image serves several
// templates) as the image's top-left corner and width in points; null = the standard place. The rule for what fits is
// placementProblem (core/pdf/letter-pdf.ts) - the editor follows the same limits.
type Placement = LetterImagePlacement | null
const PLACED_PARTS = ['HEADER', 'FOOTER'] as const satisfies readonly LetterImagePart[]
const isPlacedPart = (part: ImagePart): part is LetterImagePart => part === 'HEADER' || part === 'FOOTER'

// The saved place of a part's image (its three columns are set together)
function placementOf(template: TemplateImages, part: LetterImagePart): Placement {
  const [x, y, width] = part === 'HEADER' ? [template.headerX, template.headerY, template.headerWidth] : [template.footerX, template.footerY, template.footerWidth]
  return x === null || y === null || width === null ? null : { x, y, width }
}

const placementColumns = (part: LetterImagePart, placement: Placement) =>
  part === 'HEADER'
    ? { headerX: placement?.x ?? null, headerY: placement?.y ?? null, headerWidth: placement?.width ?? null }
    : { footerX: placement?.x ?? null, footerY: placement?.y ?? null, footerWidth: placement?.width ?? null }

async function storedImageSize(image: { storageKey: string }) {
  try { return await letterImageSize(await readStoredFile(image.storageKey)) }
  catch (error) {
    if (error instanceof InvalidLetterImageError) badRequest(error.message)
    throw error
  }
}

// BAD_REQUEST unless the part's image can sit at `placement` (nothing to check for the standard place)
async function checkPlacement(part: LetterImagePart, placement: Placement, image: ImageRef) {
  if (!placement) return
  if (!image) badRequest(`Choose a ${part.toLowerCase()} image before placing it`)
  const problem = placementProblem(part, placement, await storedImageSize(image))
  if (problem) badRequest(problem)
}

// What becomes of a part's saved place when the part gets another image (`size` in pixels; null = no image any more):
// kept when the new image fits there - its width stays, its height follows the new proportions - else back to the
// standard place. The columns to change.
function placementAfter(current: TemplateImages, part: ImagePart, size: { width: number; height: number } | null) {
  if (!isPlacedPart(part)) return {}
  const placement = placementOf(current, part)
  if (!placement || (size && !placementProblem(part, placement, size))) return {}
  return placementColumns(part, null)
}

// Stored as letter-templates/<id>-<name>/<part>/<date>_<random>.<ext> (e.g. letter-templates/1-offer-letter/HEADER/...)
const imagePlace = (template: { id: number; name: string }, part: ImagePart): FilePlace => ({
  area: 'letter-templates',
  owner: [namedOwner(template.id, template.name)],
  what: part,
})
const IMAGE_COLUMN = { HEADER: 'headerImageId', FOOTER: 'footerImageId', SIGNATURE: 'signatureImageId', FULL_PAGE: 'backgroundImageId' } as const satisfies Record<
  ImagePart,
  keyof TemplateImages
>

// For the API: the storage keys stay inside - whether each letterhead image is there, the image ids (to show them -
// `letterTemplates.image`), and readiness includes the owner company logo as a default header; a payslip needs no images.
// `missing`: what keeps it from being ready - the header (no image, no company logo) and / or the stamp + signature.
function withImages<T extends TemplateImages & { kind: LetterKind }>(template: T) {
  const { headerImageId, footerImageId, signatureImageId, backgroundImageId, headerImage, footerImage, signatureImage, backgroundImage, company, headerX, headerY, headerWidth, footerX, footerY, footerWidth, ...row } = template
  // where the header / footer image sits (null = the standard place)
  const placement = { header: placementOf(template, 'HEADER'), footer: placementOf(template, 'FOOTER') }
  const images = { header: headerImageId !== null, footer: footerImageId !== null, signature: signatureImageId !== null, background: backgroundImageId !== null }
  const imageIds = { header: headerImageId, footer: footerImageId, signature: signatureImageId, background: backgroundImageId }
  // a full-page letterhead stands in for the header
  const missing: ('HEADER' | 'SIGNATURE')[] = template.kind === 'PAYSLIP' ? [] : [...(images.header || images.background || company?.logoStorageKey ? [] : ['HEADER' as const]), ...(images.signature ? [] : ['SIGNATURE' as const])]
  return { ...row, company: company ? { id: company.id, code: company.code, name: company.name } : null, images, imageIds, placement, missing, ready: missing.length === 0 }
}

async function getTemplateRow(id: number) {
  const template = await letterTemplatesRepository.findById(id)
  if (!template) throw new ORPCError('NOT_FOUND', { message: `No letter template found with id ${id}` })
  return template
}

// The blocks a letter of this kind can use, for the editor: name, label and - for a table - the example table the
// preview PDF prints (the editor shows it on the page, so the pages break where the preview's do)
function blocksOf(kind: LetterKind) {
  return BLOCKS[kind].map((block) => ({ ...block, example: EXAMPLE_TABLES[kind][block.name] ?? null }))
}

// For the API: the body as a document, who created / last changed it, as { employeeCode, name }, and the fields and
// blocks it may use
async function toTemplate({ createdById, updatedById, body, ...template }: TemplateRow) {
  const person = await employeesService.lookupPeople([createdById, updatedById])
  return {
    ...withImages(template),
    // whose it may still become: 'ANY', or the company ids (none = its company is fixed) - ownerChoicesOf
    ownerChoices: await ownerChoicesOf(template),
    body: documentOf(body),
    placeholders: PLACEHOLDERS[template.kind],
    blocks: blocksOf(template.kind),
    createdBy: person(createdById),
    updatedBy: person(updatedById),
  }
}

// Every kind of letter with the fields and blocks its templates may use - for a new template of that kind (2026-11-16)
export function listKinds() {
  return (Object.keys(PLACEHOLDERS) as LetterKind[]).map((kind) => ({ kind, placeholders: PLACEHOLDERS[kind], blocks: blocksOf(kind) }))
}

export async function listTemplates(viewer?: CurrentUser) {
  const rows = (await letterTemplatesRepository.list()).filter(row => !viewer || canReadTemplate(viewer, row.companyId))
  const person = await employeesService.lookupPeople(rows.map((r) => r.updatedById))
  return rows.map(({ updatedById, ...row }) => ({
    ...withImages(row),
    placeholders: PLACEHOLDERS[row.kind],
    blocks: blocksOf(row.kind),
    updatedBy: person(updatedById),
  }))
}

export async function getTemplate(id: number) {
  return toTemplate(await getTemplateRow(id))
}

export async function createTemplate({ body, imageIds, headerPlacement, footerPlacement, ...input }: z.infer<typeof createTemplateInput>, actorId: ActorId) {
  checkBody(input.kind, body)
  const images = await checkImageIds(imageIds)
  // where the picked header / footer sits - each checked against its own image
  const asked = { HEADER: headerPlacement ?? null, FOOTER: footerPlacement ?? null }
  const placed = {}
  for (const part of PLACED_PARTS) {
    const imageId = images[IMAGE_COLUMN[part]]
    await checkPlacement(part, asked[part], imageId === undefined ? null : await getImageRow(imageId))
    if (asked[part]) Object.assign(placed, placementColumns(part, asked[part]))
  }
  return toTemplate(await letterTemplatesRepository.create({ ...input, ...images, ...placed, body: JSON.stringify(body) }, actorId))
}

// --- Whose template (the user, 2026-12-23 - replaces "ownership is set when created", 2026-12-01) ---
// A template's company (or "shared") may change while it is not used: no LOI / offer / employee letter written from it,
// no probation review, pay run or CTC statement batch naming it. A shared template used in ONE company only may become
// that company's own. Anything else is fixed - a company's template never issues another company's documents (the
// final writers check that, assertTemplateCompany), so a used template cannot leave the company it was used in.
// 'ANY', or the company ids it may be given to (none = fixed).
async function ownerChoicesOf(template: { id: number; companyId: number | null }, db?: DbClient): Promise<'ANY' | number[]> {
  const used = await letterTemplatesRepository.listUsedCompanyIds(template.id, db)
  if (used.length === 0) return 'ANY'
  return template.companyId === null && used.length === 1 ? used : []
}

// Letters already sent keep their wording - they are stored as PDFs.
export async function updateTemplate({ id, body, headerPlacement, footerPlacement, ...changes }: z.infer<typeof updateTemplateInput>, actorId: ActorId) {
  const current = await getTemplateRow(id)
  const moving = changes.companyId !== undefined && changes.companyId !== current.companyId
  if (moving) {
    const choices = await ownerChoicesOf(current)
    if (choices !== 'ANY' && !(changes.companyId != null && choices.includes(changes.companyId))) {
      const only = choices.length ? (await companiesService.getCompany(choices[0]!)).name : null
      throw new ORPCError('CONFLICT', {
        message: only
          ? `This template has been used for ${only} only - it can become that company's template, not another's. Create a separate template for another company.`
          : current.companyId === null
            ? 'This shared template has been used for more than one company, so it stays shared. Create a separate template for one company.'
            : 'Letters have been written from this template, so its company can no longer change. Create a separate template for another company.',
      })
    }
  }
  if (body !== undefined) checkBody(current.kind, body)
  // a moved header / footer (null = back to the standard place) - checked against the image the template has
  const asked = { HEADER: headerPlacement, FOOTER: footerPlacement }
  const placed = {}
  for (const part of PLACED_PARTS) {
    const placement = asked[part]
    if (placement === undefined) continue
    await checkPlacement(part, placement, part === 'HEADER' ? current.headerImage : current.footerImage)
    Object.assign(placed, placementColumns(part, placement))
  }
  const data = { ...changes, ...placed, ...(body !== undefined && { body: JSON.stringify(body) }) }
  if (!moving) return toTemplate(await letterTemplatesRepository.update(id, data, actorId))
  // A letter written from it for another company while this was being saved: the change is undone (checked again in
  // the same transaction, after the change).
  const updated = await prisma.$transaction(async (tx) => {
    const row = await letterTemplatesRepository.update(id, data, actorId, tx)
    const used = await letterTemplatesRepository.listUsedCompanyIds(id, tx)
    if (row.companyId !== null && used.some((companyId) => companyId !== row.companyId)) {
      throw new ORPCError('CONFLICT', { message: 'A letter was just written from this template for another company - its company was not changed.' })
    }
    return row
  })
  return toTemplate(updated)
}

// --- Letterhead images (kept, never erased; one image can serve several templates) ---

// The image with this id, or NOT_FOUND
async function getImageRow(imageId: number) {
  const image = await letterTemplatesRepository.findImage(imageId)
  if (!image) throw new ORPCError('NOT_FOUND', { message: `No letterhead image found with id ${imageId}` })
  return image
}

// Picked image ids -> the template's columns; each must exist and be of its part
async function checkImageIds(imageIds: z.infer<typeof templateImageIdsSchema> | undefined) {
  const columns: Partial<Record<(typeof IMAGE_COLUMN)[ImagePart], number>> = {}
  for (const part of TEMPLATE_IMAGE_PARTS) {
    const imageId = imageIds?.[PART_FIELD[part]]
    if (imageId === undefined) continue
    const image = await getImageRow(imageId)
    if (image.part !== part) badRequest(`Image ${imageId} is a ${image.part.toLowerCase()} image, not a ${part.toLowerCase()} image`)
    await checkLetterImage(await readStoredFile(image.storageKey))
    columns[IMAGE_COLUMN[part]] = imageId
  }
  return columns
}

const PART_FIELD = { HEADER: 'header', FOOTER: 'footer', SIGNATURE: 'signature', FULL_PAGE: 'background' } as const satisfies Record<ImagePart, string>

async function checkLetterImage(bytes: Uint8Array) {
  try { return await validateLetterImage(bytes) }
  catch (error) {
    if (error instanceof InvalidLetterImageError) badRequest(error.message)
    throw error
  }
}

// A new letterhead image for the template (cut from the printed letterhead, or a crop of one made on the template
// page), PNG or JPEG only. The image it replaces is kept - it can be picked again (setImage). A header / footer moved by
// hand stays where it is when the new image fits there (placementAfter).
export async function uploadImage({ id, part, file }: z.infer<typeof uploadTemplateImageInput>, actorId: ActorId) {
  const current = await getTemplateRow(id)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const type = await checkLetterImage(bytes)
  const size = await letterImageSize(bytes)
  const storageKey = await saveFile(imagePlace(current, part), type, bytes)
  try {
    const updated = await prisma.$transaction(async (tx) => {
      const image = await letterTemplatesRepository.createImage({ part, storageKey, fileName: cleanFileName(file.name, 'image'), mimeType: type }, actorId, tx)
      return letterTemplatesRepository.update(id, { [IMAGE_COLUMN[part]]: image.id, ...placementAfter(current, part, size) }, actorId, tx)
    })
    return toTemplate(updated)
  } catch (error) {
    await deleteFile(storageKey) // nothing was saved -> no orphan file
    throw error
  }
}

// Uses an image already uploaded (for this or another template) as the template's header / footer / stamp. A header /
// footer moved by hand stays where it is when the new image fits there; without an image its place is forgotten.
export async function setImage({ id, part, imageId }: z.infer<typeof setTemplateImageInput>, actorId: ActorId) {
  const current = await getTemplateRow(id)
  const columns = imageId === null ? { [IMAGE_COLUMN[part]]: null } : await checkImageIds({ [PART_FIELD[part]]: imageId })
  const size = imageId === null || !isPlacedPart(part) ? null : await storedImageSize(await getImageRow(imageId))
  return toTemplate(await letterTemplatesRepository.update(id, { ...columns, ...placementAfter(current, part, size) }, actorId))
}

// The uploaded images of one part, newest first, with who uploaded them and the templates using them
export async function listImages({ part }: z.infer<typeof listLetterheadImagesInput>, viewer?: CurrentUser) {
  const rows = await letterTemplatesRepository.listImages(part)
  const person = await employeesService.lookupPeople(rows.map((r) => r.createdById))
  return rows.map(({ createdById, headerOf, footerOf, signatureOf, backgroundOf, ...image }) => ({
    ...image,
    uploadedBy: person(createdById),
    usedBy: [...headerOf, ...footerOf, ...signatureOf, ...backgroundOf].filter(t => !viewer || canReadTemplate(viewer, t.companyId)),
  }))
}

// Gives letterhead images stored before the readable names (letterheads/<uuid>) their readable name. For
// scripts/rename-stored-files.ts; returns how many were renamed.
export async function renameOldFiles(actorId: ActorId) {
  let renamed = 0
  for (const image of await letterTemplatesRepository.listImageKeys()) {
    if (!isOldKey(image.storageKey)) continue
    // stored under a template that uses it (an unused one under its own id)
    const template = [...image.headerOf, ...image.footerOf, ...image.signatureOf, ...image.backgroundOf][0]
    const place = template ? imagePlace(template, image.part) : { area: 'letter-templates', owner: [`image-${image.id}`], what: image.part }
    const type = image.mimeType === 'image/jpeg' ? 'image/jpeg' : 'image/png'
    const storageKey = await copyFile(image.storageKey, place, { type })
    try {
      await letterTemplatesRepository.updateImage(image.id, { storageKey }, actorId)
    } catch (error) {
      await deleteFile(storageKey)
      throw error
    }
    await deleteFile(image.storageKey)
    renamed++
  }
  return renamed
}

// One letterhead image as a file (the template page, thumbnails when picking).
export async function getImage({ imageId }: z.infer<typeof letterheadImageInput>) {
  const image = await getImageRow(imageId)
  return new File([new Uint8Array(await readStoredFile(image.storageKey))], image.fileName, { type: image.mimeType })
}

// --- Sending: which template ---

// The active templates of `kind` HR can pick from, and the one to pre-select: a ready one (a header - its own or the
// recipient company's logo - and a stamp + signature) for the joining type, else a ready one for any joining type, else
// the first ready one
export async function listTemplatesToSend(kind: LetterKind, joiningType: JoiningType, companyId: number) {
  const company = await companiesService.getCompany(companyId)
  const templates = (await letterTemplatesRepository.listActive(kind)).filter(t => t.companyId === null || t.companyId === companyId).sort((a, b) => Number(b.companyId !== null) - Number(a.companyId !== null)).map((t) => {
    const { id, name, joiningType: type, ready, companyId } = withImages(t)
    return { id, name, joiningType: type, ready: ready || (company.hasLogo && t.signatureImageId !== null), companyId }
  })
  const ready = templates.filter((t) => t.ready && (t.joiningType === joiningType || t.joiningType === null))
  const suggested = ready.find(t => t.companyId === companyId && t.joiningType === joiningType) ?? ready.find(t => t.companyId === companyId) ?? ready.find(t => t.joiningType === joiningType) ?? ready[0]
  return { templates, suggestedId: suggested?.id ?? null }
}

// B3, the annual CTC statement (approved by the user 2026-12-10): the active CTC statement templates a company's
// statements can be written with - shared or the company's own (its own first) - and whether each is ready to send
// data access: templates are the group's wording, no one's records
export async function listCtcStatementTemplates(companyId: number) {
  const company = await companiesService.getCompany(companyId)
  return (await letterTemplatesRepository.listActive('CTC_STATEMENT'))
    .filter((t) => t.companyId === null || t.companyId === companyId)
    .sort((a, b) => Number(b.companyId !== null) - Number(a.companyId !== null))
    .map((t) => {
      const { id, name, ready } = withImages(t)
      return { id, name, ready: ready || (company.hasLogo && t.signatureImageId !== null) }
    })
}

// The active payslip templates to release a pay run's payslips with (payroll stage 6) - a payslip needs no letterhead
export async function listPayslipTemplates(companyId: number) {
  return (await letterTemplatesRepository.listActive('PAYSLIP')).filter(t => t.companyId === null || t.companyId === companyId).map(({ id, name }) => ({ id, name }))
}

// --- Writing a letter ---

// The letterhead images (a missing one is undefined) and where the header / footer sits (none = the standard place)
type Letterhead = { header: ImageRef; footer: ImageRef; signature: ImageRef; background?: ImageRef; headerPlacement?: Placement; footerPlacement?: Placement }
async function readImages(letterhead: Letterhead) {
  const read = async (image: ImageRef | undefined) => (image ? new Uint8Array(await readStoredFile(image.storageKey)) : undefined)
  const [header, footer, signature, background] = await Promise.all([read(letterhead.header), read(letterhead.footer), read(letterhead.signature), read(letterhead.background)])
  return { header, footer, signature, background, headerPlacement: letterhead.headerPlacement, footerPlacement: letterhead.footerPlacement }
}

const letterheadOf = (template: TemplateImages): Letterhead => ({
  header: template.headerImage,
  footer: template.footerImage,
  signature: template.signatureImage,
  background: template.backgroundImage,
  headerPlacement: placementOf(template, 'HEADER'),
  footerPlacement: placementOf(template, 'FOOTER'),
})

// The document with every field replaced by its words. A line (up to a line break) with an empty optional field is
// left out - and a paragraph that is left empty that way too; any other empty field or a block without content is
// listed in `missing`.
function fillIn(kind: LetterKind, doc: LetterNode, values: LetterValues, blocks: Record<string, PdfBlock>) {
  const fields = new Map(PLACEHOLDERS[kind].map((p) => [p.name, p]))
  const blockLabels = new Map(BLOCKS[kind].map((b) => [b.name, b.label]))
  const missing = new Set<string>()
  // one line of a value: a line break inside it (e.g. an address) becomes ", "
  const valueOf = (name: string) => values[name]?.trim().replace(/\s*\n\s*/g, ', ') || undefined
  // On a payslip an absent optional value must never suppress another field, especially net pay.
  const mixedPayslipLine = (line: LetterNode[]) => kind === 'PAYSLIP' && line.filter(n => n.type === 'field').length > 1
  const droppedLine = (line: LetterNode[]) => !mixedPayslipLine(line) && line.some((n) => n.type === 'field' && fields.get(nameOf(n))?.optional && !valueOf(nameOf(n)))

  function inline(nodes: LetterNode[]): LetterNode[] {
    const lines: LetterNode[][] = [[]]
    for (const node of nodes) {
      if (node.type === 'hardBreak') lines.push([])
      else lines.at(-1)!.push(node)
    }
    return lines
      .filter((line) => !droppedLine(line))
      .flatMap((line, i) => [
        ...(i > 0 ? [{ type: 'hardBreak' }] : []),
        ...line.map((node): LetterNode => {
          if (node.type !== 'field') return node
          const value = valueOf(nameOf(node))
          if (!value && mixedPayslipLine(line) && fields.get(nameOf(node))?.optional) return { type: 'text', text: '—', marks: node.marks }
          if (!value) missing.add(fields.get(nameOf(node))?.label ?? nameOf(node))
          return { type: 'text', text: value ?? '', marks: node.marks }
        }),
      ])
  }

  function walk(node: LetterNode): LetterNode | null {
    if (node.type === 'letterBlock' && !blocks[nameOf(node)]) missing.add(blockLabels.get(nameOf(node)) ?? nameOf(node))
    if (node.type === 'paragraph') {
      const had = (node.content ?? []).length > 0
      const content = inline(node.content ?? [])
      // a paragraph whose every line was left out disappears (an empty paragraph stays an empty line)
      return had && content.length === 0 ? null : { ...node, content }
    }
    if (!node.content) return node
    return { ...node, content: node.content.map(walk).filter((n): n is LetterNode => n !== null) }
  }

  return { doc: walk(doc)!, missing }
}

// The candidate signs these (the editor draws the box too: LetterTemplatePage's CANDIDATE_SIGNS - change both together)
const CANDIDATE_SIGNS: ReadonlySet<LetterKind> = new Set<LetterKind>(['LETTER_OF_INTENT', 'OFFER_LETTER'])
// A letter with the company's stamp in several places has the candidate's box beside the first one only
const SECOND_SIGNATURE = 'signature_again'
function oneSignatureBox(doc: LetterNode): LetterNode {
  let boxed = false
  const walk = (node: LetterNode): LetterNode => {
    if (node.type === 'letterBlock' && nameOf(node) === 'signature') {
      if (boxed) return { ...node, attrs: { ...node.attrs, name: SECOND_SIGNATURE } }
      boxed = true
      return node
    }
    return node.content ? { ...node, content: node.content.map(walk) } : node
  }
  return walk(doc)
}

async function render(options: {
  kind: LetterKind
  body: LetterNode
  values: LetterValues
  blocks: Record<string, PdfBlock>
  // the letterhead images used (none: no letterhead)
  images?: Letterhead | undefined
  companyIdentity?: Awaited<ReturnType<typeof companiesService.documentIdentity>> | undefined
  // a real letter must have its header (or the company logo) and stamp + signature - the footer is optional (2026-12-14);
  // a preview shows whatever there is
  requireLetterhead: boolean
  title: string
}) {
  const { kind, body, values, title } = options
  const blocks = { ...options.blocks }
  const letterhead = options.images ? await readImages(options.images) : undefined
  if (options.requireLetterhead && !((letterhead?.header || letterhead?.background || options.companyIdentity?.logo) && letterhead?.signature)) {
    badRequest("This template is not ready - upload its header (or the company logo) and its stamp + signature on the Letter templates page")
  }
  const companySignature: PdfBlock = letterhead?.signature
    ? { kind: 'image', data: letterhead.signature, width: SIGNATURE_WIDTH }
    : { kind: 'note', text: '[stamp + signature - not uploaded for this template yet]' }
  // the letters a candidate answers (the user, 2026-12-23): a box for the candidate's signature beside the company's stamp,
  // on every template - signed when they accept online (offer-letters.service.ts), or by hand on paper
  const signed = CANDIDATE_SIGNS.has(kind)
  blocks.signature = signed ? { ...companySignature, signatureBox: { caption: "Candidate's signature", name: values.name?.trim() || ' ' } } : companySignature
  blocks[SECOND_SIGNATURE] = companySignature

  const { doc: filled, missing } = fillIn(kind, body, values, blocks)
  if (missing.size) badRequest(`The letter needs: ${[...missing].join(', ')}`)
  const doc = signed ? oneSignatureBox(filled) : filled
  try {
    return await renderLetterPdf({
      doc, blocks, header: letterhead?.header, footer: letterhead?.footer, headerPlacement: letterhead?.headerPlacement, footerPlacement: letterhead?.footerPlacement,
      background: letterhead?.background, companyIdentity: options.companyIdentity, title,
    })
  } catch (error) {
    if (error instanceof InvalidLetterImageError) badRequest(error.message)
    throw error
  }
}

// A letter of `kind` from the active template `templateId` (its wording and letterhead), filled with `values`.
// BAD_REQUEST: the template is retired / of another kind, has no complete letterhead, or the letter needs something
// that is missing (listed).
export async function writeLetter(options: {
  templateId: number
  companyId: number
  kind: LetterKind
  values: LetterValues
  blocks: Record<string, PdfBlock>
  title: string
}) {
  const template = await getTemplateRow(options.templateId)
  assertTemplateCompany(template, options.companyId)
  if (!template.isActive || template.kind !== options.kind) badRequest(`"${template.name}" cannot be used - pick an active template of this kind of letter`)
  const companyIdentity = await companiesService.documentIdentity(options.companyId)
  return render({ ...options, values: { ...options.values, company: companyIdentity.name, company_address: companyIdentity.address }, companyIdentity, body: documentOf(template.body), images: letterheadOf(template), requireLetterhead: true })
}

// --- Payslips (payroll stage 6, approved by the user 2026-11-27) ---
// Payroll gathers what one person's payslip shows; the template's text and fields and these blocks turn it into the PDF.
// The bank account number and PAN come in full (the user's choice, 2026-11-27).

export type PayslipData = {
  companyId: number
  company: string
  companyAddress: string | null
  // the month the salary is for (its 1st) and the pay period (the attendance cycle the run pays)
  payMonth: Date
  payFrom: Date
  payTo: Date
  name: string
  employeeCode: string
  designation: string | null
  department: string
  location: string
  joiningDate: Date
  leavingDate: Date | null
  periodDays: number
  paidDays: number
  unpaidDays: number
  bankName: string | null
  bankAccount: string | null
  pan: string | null
  uan: string | null
  pfNumber: string | null
  esicNumber: string | null
  // what was worked out, in the payslip's order: earnings with the monthly amount of the salary at the period's end (null
  // for a typed input), and deductions
  earnings: { name: string; monthly: number | null; amount: number }[]
  deductions: { name: string; amount: number; loanLinked?: boolean }[]
  // paid leave in the period (leave without pay is the unpaid days)
  leave: { name: string; opening: number; earned: number; taken: number; other: number; closing: number }[]
  madeOn: Date
}

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const rupees = (amount: number) => money(amount, 'INR')
// 30 -> "30", 29.5 -> "29.5"
const dayCount = (days: number) => String(Math.round(days * 100) / 100)

function payslipTotals(p: PayslipData) {
  const earned = sumMoney(p.earnings.map((e) => e.amount))
  const deducted = sumMoney(p.deductions.map((d) => d.amount))
  const monthly = sumMoney(p.earnings.map(e => e.monthly ?? 0))
  const loanDeductions = sumMoney(p.deductions.filter(d => d.loanLinked).map(d => d.amount))
  return { earned, deducted, monthly, loanDeductions, net: sumMoney([earned, -deducted]) }
}

function payslipValues(p: PayslipData): LetterValues {
  const { earned, deducted, net, monthly, loanDeductions } = payslipTotals(p)
  return {
    pay_month: MONTH.format(p.payMonth),
    pay_from: letterDate(p.payFrom),
    pay_to: letterDate(p.payTo),
    monthly_earnings: rupees(monthly),
    loan_deductions: rupees(loanDeductions),
    pay_period: `${letterDate(p.payFrom)} to ${letterDate(p.payTo)}`,
    company: p.company,
    company_address: p.companyAddress,
    name: p.name,
    employee_code: p.employeeCode,
    designation: p.designation,
    department: p.department,
    location: p.location,
    joining_date: letterDate(p.joiningDate),
    leaving_date: letterDate(p.leavingDate),
    period_days: dayCount(p.periodDays),
    paid_days: dayCount(p.paidDays),
    unpaid_days: dayCount(p.unpaidDays),
    bank_name: p.bankName,
    bank_account: p.bankAccount,
    pan: p.pan,
    uan: p.uan,
    pf_number: p.pfNumber,
    esic_number: p.esicNumber,
    total_earnings: rupees(earned),
    total_deductions: rupees(deducted),
    net_pay: rupees(net),
    net_pay_words: rupeesInWords(net),
    print_date: letterDate(p.madeOn),
  }
}

// The three blocks of a payslip
export function payslipBlocks(p: PayslipData): Record<'employee_details' | 'pay_table' | 'leave_table', PdfTable> {
  const { earned, deducted, monthly } = payslipTotals(p)
  const dash = (value: string | null | undefined) => value || '-'
  const left: [string, string][] = [
    ['Name', p.name],
    ['Employee code', p.employeeCode],
    ['Designation', dash(p.designation)],
    ['Department', p.department],
    ['Location', p.location],
    ['Joining date', dash(letterDate(p.joiningDate))],
    ['Days paid', `${dayCount(p.paidDays)} of ${dayCount(p.periodDays)}`],
    ['Unpaid days (LOP)', dayCount(p.unpaidDays)],
  ]
  const right: [string, string][] = [
    ['Pay period', `${letterDate(p.payFrom)} to ${letterDate(p.payTo)}`],
    ['Bank', dash(p.bankName)],
    ['Account number', dash(p.bankAccount)],
    ['PAN', dash(p.pan)],
    ['UAN', dash(p.uan)],
    ['PF number', dash(p.pfNumber)],
    ['ESIC number', dash(p.esicNumber)],
    ['Leaving date', dash(letterDate(p.leavingDate))],
  ]
  const head = (text: string, align: PdfCell['align'] = 'left'): PdfCell => ({ text, bold: true, shaded: true, align })
  const rows = Math.max(p.earnings.length, p.deductions.length)
  return {
    employee_details: {
      kind: 'table',
      widths: [92, '*', 92, '*'],
      rows: left.map(([label, value], i) => [{ text: label, bold: true }, { text: value }, { text: right[i]![0], bold: true }, { text: right[i]![1] }]),
    },
    pay_table: {
      kind: 'table',
      widths: ['*', 64, 64, '*', 64],
      rows: [
        [head('Earnings'), head('Monthly', 'right'), head('Earned', 'right'), head('Deductions'), head('Amount', 'right')],
        ...Array.from({ length: rows }, (_, i): PdfCell[] => {
          const e = p.earnings[i]
          const d = p.deductions[i]
          return [
            { text: e?.name ?? '' },
            { text: e?.monthly !== undefined && e.monthly !== null ? rupees(e.monthly) : '', align: 'right' },
            { text: e ? rupees(e.amount) : '', align: 'right' },
            { text: d?.name ?? '' },
            { text: d ? rupees(d.amount) : '', align: 'right' },
          ]
        }),
        [head('Total earnings'), head(rupees(monthly), 'right'), head(rupees(earned), 'right'), head('Total deductions'), head(rupees(deducted), 'right')],
      ],
    },
    leave_table: {
      kind: 'table',
      widths: ['*', 56, 56, 56, 92, 56],
      rows: [
        [head('Leave'), head('Opening', 'right'), head('Earned', 'right'), head('Taken', 'right'), head('Lapsed / adjusted', 'right'), head('Closing', 'right')],
        ...(p.leave.length
          ? p.leave.map((l): PdfCell[] => [
              { text: l.name },
              ...[l.opening, l.earned, l.taken, l.other, l.closing].map((n): PdfCell => ({ text: dayCount(n), align: 'right' })),
            ])
          : [[{ text: 'No leave balances', colSpan: 6, align: 'center' as const }]]),
      ],
    },
  }
}

// One person's payslip as a PDF, from the payslip template `templateId` (its text and fields, and its header / footer
// image when it has them - none is needed). BAD_REQUEST: not a payslip template, or retired - unless `released`: the
// payslips of a run already released with it are still made after it is retired.
export async function writePayslip(templateId: number, payslip: PayslipData, released = false) {
  const template = await payslipTemplateRow(templateId, payslip.companyId, released)
  const companyIdentity = await companiesService.documentIdentity(payslip.companyId)
  return render({
    kind: 'PAYSLIP',
    body: documentOf(template.body),
    values: payslipValues(payslip),
    companyIdentity: { ...companyIdentity, name: payslip.company, address: payslip.companyAddress ?? companyIdentity.address },
    blocks: payslipBlocks(payslip),
    images: letterheadOf(template),
    requireLetterhead: false,
    title: `Payslip ${MONTH.format(payslip.payMonth)} - ${payslip.employeeCode}`,
  })
}

async function payslipTemplateRow(templateId: number, companyId: number, evenIfRetired = false) {
  const template = await getTemplateRow(templateId)
  assertTemplateCompany(template, companyId)
  if ((!template.isActive && !evenIfRetired) || template.kind !== 'PAYSLIP') badRequest(`"${template.name}" cannot be used - pick an active payslip template`)
  // A template may be saved while being drafted, but a new slip must disclose its pay lines and numeric net pay.
  // Never repair a user's layout silently or rewrite an already stored PDF.
  const parts = [...nodesOf(documentOf(template.body))]
  if (parts.filter(node => node.type === 'letterBlock' && nameOf(node) === 'pay_table').length !== 1) {
    badRequest(`"${template.name}": add exactly one Earnings and deductions block in Letter templates before issuing payslips`)
  }
  if (!parts.some(node => node.type === 'field' && nameOf(node) === 'net_pay')) {
    badRequest(`"${template.name}": add the Net pay field in Letter templates before issuing payslips`)
  }
  return template
}

// The template is an active payslip template, or BAD_REQUEST (payroll checks it before releasing)
export async function assertPayslipTemplate(templateId: number, companyId: number) {
  const { id, name } = await payslipTemplateRow(templateId, companyId)
  return { id, name }
}

// Made-up values for the editor and the preview
const EXAMPLE_PAYSLIP: PayslipData = {
  companyId: 0,
  company: 'Rashmi Metaliks Limited',
  companyAddress: '12 Park Street, Kolkata, West Bengal - 700016',
  payMonth: new Date(Date.UTC(2026, 10, 1)),
  payFrom: new Date(Date.UTC(2026, 9, 26)),
  payTo: new Date(Date.UTC(2026, 10, 25)),
  name: 'Demo Employee',
  employeeCode: 'DEMO001',
  designation: 'Junior Graduate Engineer',
  department: 'Production',
  location: 'Kharagpur',
  joiningDate: new Date(Date.UTC(2025, 11, 1)),
  leavingDate: null,
  periodDays: 31,
  paidDays: 30,
  unpaidDays: 1,
  bankName: 'Example Bank',
  bankAccount: 'XXXX XXXX 0000',
  pan: 'XXXXX0000X',
  uan: 'XXXX XXXX 0000',
  pfNumber: null,
  esicNumber: null,
  earnings: [
    { name: 'Basic', monthly: 21000, amount: 20323 },
    { name: 'HRA', monthly: 10500, amount: 10161 },
    { name: 'Special Allowance', monthly: 32970, amount: 31906 },
    { name: 'Incentive', monthly: null, amount: 2500 },
  ],
  deductions: [
    { name: 'Employee PF', amount: 1800 },
    { name: 'Professional Tax', amount: 200 },
    { name: 'Canteen', amount: 650 },
    { name: 'Loan instalment', amount: 1200, loanLinked: true },
  ],
  leave: [
    { name: 'Earned Leave', opening: 6, earned: 1.25, taken: 0, other: 0, closing: 7.25 },
    { name: 'Casual Leave', opening: 4, earned: 1, taken: 1, other: 0, closing: 4 },
  ],
  madeOn: new Date(Date.UTC(2026, 11, 1)),
}

function EXAMPLE_EMPLOYEE(letterNumber: string): LetterValues {
  return {
    letter_number: letterNumber,
    letter_date: letterDate(new Date()),
    salutation: 'Mr.',
    name: 'Demo Employee',
    first_name: 'Demo',
    employee_code: 'DEMO001',
    address: '12 Park Street, Kolkata, West Bengal - 700016',
    company: 'Rashmi Metaliks Limited',
    designation: 'Junior Graduate Engineer',
    department: 'Production',
    grade: 'M1',
    location: 'Kharagpur',
    employment_type: 'Permanent',
    joining_date: '01 Dec 2026',
    probation_end_date: '31 May 2027',
    contract_end_date: undefined,
  }
}
const EXAMPLE_SALARY: LetterValues = {
  notice_probation: 'one month',
  notice_confirmed: 'one month',
  annual_ctc: money(840000, 'INR'),
  monthly_ctc: money(70000, 'INR'),
  performance_pay: money(120000, 'INR'),
  total_ctc: money(960000, 'INR'),
}

// A trainee's offer as an example (employment stages, 2026-12-12): 6 months' training at 50,000 a month, then probation at
// 70,000, then 1,00,000 after confirmation
const EXAMPLE_STAGE_VALUES: LetterValues = {
  training_months: '6',
  notice_training: 'one month',
  training_monthly_ctc: money(50000, 'INR'),
  training_annual_ctc: money(600000, 'INR'),
  probation_monthly_ctc: money(70000, 'INR'),
  probation_annual_ctc: money(840000, 'INR'),
  confirmed_monthly_ctc: money(100000, 'INR'),
  confirmed_annual_ctc: money(1200000, 'INR'),
  probation_pay_percent: '70',
  probation_withheld_percent: '30',
}
const EXAMPLE_STAGE_TABLE = () =>
  stagePayTable('INR', [
    { label: 'Training', months: 6, monthly: 50000, annual: 600000 },
    { label: 'Probation', months: 6, monthly: 70000, annual: 840000 },
    { label: 'After confirmation', months: null, monthly: 100000, annual: 1200000 },
  ])

const EXAMPLE_VALUES: Record<LetterKind, LetterValues> = {
  OFFER_LETTER: {
    offer_number: 'RML/OFFER/2026/0001',
    letter_date: letterDate(new Date()),
    salutation: 'Mr.',
    name: 'Demo Candidate',
    first_name: 'Demo',
    address: '12 Park Street, Kolkata, West Bengal - 700016',
    email: 'demo@example.invalid',
    mobile: '0000000000',
    company: 'Rashmi Metaliks Limited',
    designation: 'Junior Graduate Engineer',
    position: 'Process Engineer',
    department: 'Production',
    grade: 'M1',
    location: 'Kharagpur',
    employment_type: 'Permanent',
    joining_date: '01 Dec 2026',
    valid_until: '20 Nov 2026',
    contract_end_date: '30 Nov 2027',
    contract_duration: 'Twelve (12) months',
    probation_months: '6',
    notice_probation: 'one month',
    notice_confirmed: 'one month',
    annual_ctc: money(840000, 'INR'),
    monthly_ctc: money(70000, 'INR'),
    performance_pay: money(120000, 'INR'),
    total_ctc: money(960000, 'INR'),
    ...EXAMPLE_STAGE_VALUES,
  },
  LETTER_OF_INTENT: {
    loi_number: 'RML/LOI/2026/0001',
    letter_date: letterDate(new Date()),
    salutation: 'Mr.',
    name: 'Demo Candidate',
    first_name: 'Demo',
    address: '12 Park Street, Kolkata, West Bengal - 700016',
    email: 'demo@example.invalid',
    mobile: '0000000000',
    company: 'Rashmi Metaliks Limited',
    designation: 'Junior Graduate Engineer',
    position: 'Process Engineer',
    department: 'Production',
    grade: 'M1',
    location: 'Kharagpur',
    employment_type: 'Permanent',
    joining_date: '01 Dec 2026',
    valid_until: '20 Nov 2026',
    probation_months: '6',
    notice_probation: 'one month',
    notice_confirmed: 'one month',
    annual_ctc: money(840000, 'INR'),
    monthly_ctc: money(70000, 'INR'),
    performance_pay: money(120000, 'INR'),
    total_ctc: money(960000, 'INR'),
    ...EXAMPLE_STAGE_VALUES,
  },
  APPOINTMENT_LETTER: {
    ...EXAMPLE_EMPLOYEE('RML/APPT/2026/0001'),
    ...EXAMPLE_SALARY,
    probation_months: '6',
    position: 'Process Engineer',
    email: 'demo@example.invalid',
    permanent_address: '12 Park Street, Kolkata, West Bengal - 700016',
    salary_from: '01 Dec 2026',
    currency: 'INR',
    ...EXAMPLE_STAGE_VALUES,
  },
  CONFIRMATION_LETTER: { ...EXAMPLE_EMPLOYEE('RML/CONF/2027/0001'), confirmation_date: '01 Jun 2027', ...EXAMPLE_SALARY, salary_from: '01 Jun 2027' },
  EXPERIENCE_LETTER: { ...EXAMPLE_EMPLOYEE('RML/EXP/2029/0001'), last_working_day: '31 Mar 2029' },
  RELIEVING_LETTER: { ...EXAMPLE_EMPLOYEE('RML/REL/2029/0001'), last_working_day: '31 Mar 2029' },
  SALARY_CERTIFICATE: { ...EXAMPLE_EMPLOYEE('RML/SAL/2027/0001'), ...EXAMPLE_SALARY },
  PAYSLIP: payslipValues(EXAMPLE_PAYSLIP),
  CTC_STATEMENT: { ...EXAMPLE_EMPLOYEE('RML/CTC/2027/0001'), ...EXAMPLE_SALARY, tax_year: '2026-27', paid_months: '12', paid_total: money(828000, 'INR') },
}

const EXAMPLE_LINES: CtcTableInput['lines'] = [
  { name: 'Basic', kind: 'EARNING', monthlyAmount: 21000 },
  { name: 'HRA', kind: 'EARNING', monthlyAmount: 10500 },
  { name: 'Conveyance', kind: 'EARNING', monthlyAmount: 2000 },
  { name: 'Special Allowance', kind: 'EARNING', monthlyAmount: 32970 },
  { name: 'Employer Contribution to PF', kind: 'EMPLOYER_CONTRIBUTION', monthlyAmount: 2520 },
  { name: 'Employer Contribution to Gratuity', kind: 'EMPLOYER_CONTRIBUTION', monthlyAmount: 1010 },
]

// The example tables of each kind of letter (in the preview PDF and on the editor's page)
const EXAMPLE_CTC = () => ctcTable({ name: 'Mr. Demo Employee', designation: 'Junior Graduate Engineer', currency: 'INR', lines: EXAMPLE_LINES, annualCtc: 840000, performancePayAnnual: 120000 })
const EXAMPLE_TABLES: Record<LetterKind, Partial<Record<string, PdfTable>>> = {
  OFFER_LETTER: { ctc_table: EXAMPLE_CTC(), stage_pay_table: EXAMPLE_STAGE_TABLE(), confirmed_ctc_table: EXAMPLE_CTC() },
  LETTER_OF_INTENT: { ctc_table: EXAMPLE_CTC(), stage_pay_table: EXAMPLE_STAGE_TABLE(), confirmed_ctc_table: EXAMPLE_CTC() },
  APPOINTMENT_LETTER: { ctc_table: EXAMPLE_CTC(), stage_pay_table: EXAMPLE_STAGE_TABLE(), confirmed_ctc_table: EXAMPLE_CTC() },
  CONFIRMATION_LETTER: { ctc_table: EXAMPLE_CTC() },
  EXPERIENCE_LETTER: {},
  RELIEVING_LETTER: {},
  SALARY_CERTIFICATE: { ctc_table: EXAMPLE_CTC() },
  PAYSLIP: payslipBlocks(EXAMPLE_PAYSLIP),
  CTC_STATEMENT: {
    ctc_table: EXAMPLE_CTC(),
    paid_table: paidTable({
      taxYear: '2026-27',
      currency: 'INR',
      months: 12,
      lines: [
        { name: 'Basic', kind: 'EARNING', amount: 252000 },
        { name: 'HRA', kind: 'EARNING', amount: 126000 },
        { name: 'Conveyance', kind: 'EARNING', amount: 24000 },
        { name: 'Special Allowance', kind: 'EARNING', amount: 384000 },
        { name: 'Employer Contribution to PF', kind: 'EMPLOYER_CONTRIBUTION', amount: 30240 },
        { name: 'Employer Contribution to Gratuity', kind: 'EMPLOYER_CONTRIBUTION', amount: 11760 },
      ],
    }),
  },
}

// The (possibly unsaved) wording filled with example values, as a PDF
export async function previewTemplate({ kind, body, id, imageIds, companyId, headerPlacement, footerPlacement }: z.infer<typeof previewTemplateInput>) {
  checkBody(kind, body)
  // a saved template: its own letterhead; a new one: the images picked for it
  const picked = async (imageId: number | undefined): Promise<ImageRef> => (imageId ? { storageKey: (await getImageRow(imageId)).storageKey } : null)
  const letterhead: Letterhead = id
    ? letterheadOf(await getTemplateRow(id))
    : { header: await picked(imageIds?.header), footer: await picked(imageIds?.footer), signature: await picked(imageIds?.signature), background: await picked(imageIds?.background) }
  // the header / footer as moved on the page just now, saved or not (a part without an image has no place)
  const images: Letterhead = { ...letterhead, ...(headerPlacement !== undefined && { headerPlacement }), ...(footerPlacement !== undefined && { footerPlacement }) }
  if (images.header) await checkPlacement('HEADER', images.headerPlacement ?? null, images.header)
  if (images.footer) await checkPlacement('FOOTER', images.footerPlacement ?? null, images.footer)
  const ownerId = companyId ?? (id ? (await getTemplateRow(id)).companyId : null)
  const companyIdentity = ownerId ? await companiesService.documentIdentity(ownerId) : undefined
  const example = { ...EXAMPLE_VALUES[kind], company_address: EXAMPLE_PAYSLIP.companyAddress, ...(companyIdentity && { company: companyIdentity.name, company_address: companyIdentity.address }) }
  const pdf = await render({
    kind,
    body,
    values: example,
    companyIdentity,
    blocks: EXAMPLE_TABLES[kind] as Record<string, PdfBlock>,
    images,
    requireLetterhead: false,
    title: 'Letter preview',
  })
  return new File([new Uint8Array(pdf)], 'letter-preview.pdf', { type: 'application/pdf' })
}


// Shared wording needs group Edit; company-owned wording needs Edit covering that entire company.
const templateSlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
function canReadTemplate(viewer: CurrentUser, companyId: number | null) {
  return companyId === null || levelOver(viewer, 'LETTER_TEMPLATES', templateSlice(companyId)) !== undefined
}
function assertTemplateCompany(template: { companyId: number | null }, companyId: number) {
  if (template.companyId !== null && template.companyId !== companyId) badRequest('Choose a template belonging to this company or a shared template')
}
async function assertTemplateWrite(viewer: CurrentUser, companyId: number | null | undefined) {
  if (companyId == null) assertGroupWide(viewer, 'LETTER_TEMPLATES', 'A shared letter template')
  else {
    assertWholeSlice(viewer, 'LETTER_TEMPLATES', templateSlice(companyId), 'Company letter templates')
    await companiesService.getCompany(companyId)
  }
}
export async function getTemplateFor(viewer: CurrentUser, id: number) {
  const row = await getTemplateRow(id)
  if (!canReadTemplate(viewer, row.companyId)) throw new ORPCError('NOT_FOUND', { message: 'Template not found' })
  return toTemplate(row)
}
export async function previewTemplateFor(viewer: CurrentUser, input: z.infer<typeof previewTemplateInput>) {
  if (input.id !== undefined) {
    const current = await getTemplateFor(viewer, input.id)
    if (input.companyId != null && input.companyId !== current.companyId) badRequest('Preview the template in its own company')
  }
  if (input.companyId != null && !canReadTemplate(viewer, input.companyId)) throw new ORPCError('NOT_FOUND', { message: 'Company template access not found' })
  return previewTemplate(input)
}
export async function createTemplateFor(viewer: CurrentUser, input: z.infer<typeof createTemplateInput>) {
  await assertTemplateWrite(viewer, input.companyId)
  return createTemplate(input, viewer.employeeId)
}
export async function updateTemplateFor(viewer: CurrentUser, input: z.infer<typeof updateTemplateInput>) {
  const current = await getTemplateFor(viewer, input.id)
  await assertTemplateWrite(viewer, current.companyId)
  if (input.companyId !== undefined) await assertTemplateWrite(viewer, input.companyId)
  return updateTemplate(input, viewer.employeeId)
}
export async function uploadImageFor(viewer: CurrentUser, input: z.infer<typeof uploadTemplateImageInput>) {
  await assertTemplateWrite(viewer, (await getTemplateFor(viewer, input.id)).companyId)
  return uploadImage(input, viewer.employeeId)
}
export async function setImageFor(viewer: CurrentUser, input: z.infer<typeof setTemplateImageInput>) {
  await assertTemplateWrite(viewer, (await getTemplateFor(viewer, input.id)).companyId)
  return setImage(input, viewer.employeeId)
}
