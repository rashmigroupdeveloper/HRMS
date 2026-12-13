import type { client } from '@/lib/orpc'

// Types and display labels of the Letter templates pages (typed from the API).

export type Template = Awaited<ReturnType<typeof client.letterTemplates.get>>
export type TemplateRow = Awaited<ReturnType<typeof client.letterTemplates.list>>[number]
export type JoiningType = NonNullable<Template['joiningType']>
export type Placeholder = Template['placeholders'][number]
// A block a letter can use (the salary table, the stamp + signature); a table comes with the example the preview prints
export type LetterBlockInfo = Template['blocks'][number]
export type ExampleTable = NonNullable<LetterBlockInfo['example']>
// The letter as a rich-text document (what the editor saves and the backend writes the PDF from)
export type LetterDocument = Template['body']

export const JOINING_TYPE: Record<JoiningType, string> = { REGULAR: 'Regular', CONSULTANT_INTERN: 'Consultant & Intern', OVERSEAS: 'Overseas' }
export type LetterKind = Template['kind']
export const KIND: Record<LetterKind, string> = {
  LETTER_OF_INTENT: 'Letter of Intent',
  OFFER_LETTER: 'Offer letter',
  APPOINTMENT_LETTER: 'Appointment letter',
  CONFIRMATION_LETTER: 'Confirmation letter',
  EXPERIENCE_LETTER: 'Experience letter',
  RELIEVING_LETTER: 'Relieving letter',
  SALARY_CERTIFICATE: 'Salary certificate',
  PAYSLIP: 'Payslip',
  CTC_STATEMENT: 'CTC statement',
}
// What each letter is for (the templates page), in this order
export const KIND_HINT: Record<LetterKind, string> = {
  LETTER_OF_INTENT: 'Sent to a candidate before the full offer; once accepted, the full offer follows.',
  OFFER_LETTER: 'Sent to a candidate with the salary breakup; accepting it opens the joining form.',
  APPOINTMENT_LETTER: 'Issued to the new employee automatically on the joining day.',
  CONFIRMATION_LETTER: 'Issued by HR when the probation ends and the employee is confirmed.',
  EXPERIENCE_LETTER: 'Issued by HR when the employee leaves.',
  RELIEVING_LETTER: 'Issued by HR on the last working day.',
  SALARY_CERTIFICATE: 'Issued by HR on request - states the salary in effect (e.g. for a bank loan).',
  PAYSLIP: "Made for everyone in an approved pay run when HR releases its payslips. No letterhead or signature needed - a header image is printed if there is one.",
  // B3 (2026-12-10)
  CTC_STATEMENT: "Issued by payroll once a year (one employee or the whole company): the salary in force and what the tax year's approved pay runs paid.",
}
export const KIND_ORDER = Object.keys(KIND_HINT) as LetterKind[]
// The kinds as the templates page's side list groups them (in KIND_ORDER's order; every kind in one group)
export const KIND_GROUPS: readonly { title: string; kinds: readonly LetterKind[] }[] = [
  { title: 'To candidates', kinds: ['LETTER_OF_INTENT', 'OFFER_LETTER'] },
  { title: 'To employees', kinds: ['APPOINTMENT_LETTER', 'CONFIRMATION_LETTER', 'EXPERIENCE_LETTER', 'RELIEVING_LETTER', 'SALARY_CERTIFICATE'] },
  { title: 'Payroll', kinds: ['PAYSLIP', 'CTC_STATEMENT'] },
]
export const isLetterKind = (value: string | null): value is LetterKind => value !== null && value in KIND

// Keep company branding in the automatic header. The fields below resolve separately for each run and employee.
export function payslipName(company?: string) {
  const suffix = ' · Monthly payslip'
  return (company || 'All companies').slice(0, 100 - suffix.length).trimEnd() + suffix
}

const bold = [{ type: 'bold' as const }]
const large = [...bold, { type: 'textStyle' as const, attrs: { fontSize: '15pt' } }]
export const NEW_PAYSLIP: LetterDocument = {
  type: 'doc',
  content: [
    { type: 'splitLine', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Monthly payslip', marks: large }] },
      { type: 'paragraph', content: [{ type: 'field', attrs: { name: 'pay_month' }, marks: large }] },
    ] },
    { type: 'letterBlock', attrs: { name: 'employee_details' } },
    { type: 'letterBlock', attrs: { name: 'pay_table' } },
    { type: 'splitLine', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Net pay', marks: large }] },
      { type: 'paragraph', content: [{ type: 'text', text: '₹ ', marks: large }, { type: 'field', attrs: { name: 'net_pay' }, marks: large }] },
    ] },
    { type: 'paragraph', attrs: { textAlign: 'right' }, content: [{ type: 'field', attrs: { name: 'net_pay_words' }, marks: [{ type: 'italic' }] }] },
    { type: 'paragraph', attrs: { textAlign: 'left' }, content: [{ type: 'text', text: 'Leave balances', marks: bold }] },
    { type: 'letterBlock', attrs: { name: 'leave_table' } },
    { type: 'splitLine', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'System-generated. No signature required.' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Print date: ' }, { type: 'field', attrs: { name: 'print_date' } }] },
    ] },
  ],
}
