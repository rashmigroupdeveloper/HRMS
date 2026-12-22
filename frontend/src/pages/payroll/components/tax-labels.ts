// Texts of the income-tax pages (payroll stage 7, the tax year) shared with their skeletons - change both together.

export { taxYearLabel } from './statutory-labels'

export const REGIME_NAME = { NEW: 'New regime', OLD: 'Old regime' } as const
export type Regime = keyof typeof REGIME_NAME

// The tax year a day is in (from 1 April), and the one after it
export const taxYearOf = (day: Date) => new Date(Date.UTC(day.getUTCMonth() >= 3 ? day.getUTCFullYear() : day.getUTCFullYear() - 1, 3, 1))
export const nextTaxYear = (from: Date) => new Date(Date.UTC(from.getUTCFullYear() + 1, 3, 1))
export const MONTH_SHORT = new Intl.DateTimeFormat('en-IN', { month: 'short', timeZone: 'UTC' })
export const MONTH_YEAR = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
// "2026-04" for a month input, and back
export const toMonthInput = (date: Date) => date.toISOString().slice(0, 7)
export const fromMonthInput = (value: string) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? new Date(`${value}-01T00:00:00Z`) : null)
export const monthsIn = (from: Date, to: Date) => (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth() + 1

// --- One's own view (Pay & career › Income tax) ---
export const MY_TAX_TITLE = 'Income tax'
export const MY_TAX_NOTE = 'Your tax regime for the year, what you declare against income tax, and how your monthly tax is worked out.'
export const REGIME_CARD = 'Tax regime'
export const DECLARATION_CARD = 'My declaration'
export const DECLARATION_NOTE = 'Counts in your monthly tax from the next pay run. Most claims count in the old regime only.'
export const SHEET_CARD = 'How the tax is worked out'
export const SHEET_ESTIMATE = 'An estimate from today’s salary and the pay already released - each pay run works the month out again.'
export const SHEET_FINAL = 'The tax year as it was paid - no month is left to deduct in.'

// The rows of the tax sheet, in order (the claim heads come between the standard deduction and the taxable income)
export const SHEET_ROWS = {
  income: 'Salary income for the year',
  standardDeduction: 'Standard deduction',
  taxableIncome: 'Taxable income',
  slabTax: 'Tax on the slabs',
  rebate: 'Rebate',
  cess: 'Health and education cess',
  yearTax: 'Tax for the year',
  deducted: 'Deducted so far',
  remaining: 'Still to deduct',
  monthly: 'Each month from now',
  // the tax calculator's whole year (Pay & career › Tax calculator)
  eachMonth: 'Each month',
} as const
export const MONTH_KIND = { OPENING: 'earlier figures', PAID: 'paid', THIS: 'next to pay', ESTIMATE: 'estimate', NONE: 'not employed' } as const

// HR's review of a line (part 2 - backend TaxReviewStatus; change both together)
export const REVIEW = {
  PENDING: ['To review', 'neutral'],
  ACCEPTED: ['Accepted', 'positive'],
  PARTLY: ['Accepted in part', 'warning'],
  REJECTED: ['Not accepted', 'negative'],
} as const
export type ReviewStatus = keyof typeof REVIEW
// The statement every save of a declaration confirms (the user, 2026-12-22)
export const VERIFY_BY_EMPLOYEE = 'I declare that what is stated above is true and complete, and that the proofs I attach are genuine and about these payments.'
export const VERIFY_BY_HR = 'I hold the employee’s signed declaration with these figures.'

// --- The IT declaration page (/ess/it-declaration - the user, 2026-12-22) ---
export const IT_TITLE = 'IT declaration'
export const IT_NOTE =
  'What you claim against income tax for the year, with the details of each payment and its proofs. HR checks each line against its proof; after the proof period only what HR accepted counts in your monthly tax. Most claims count in the old regime only.'
export const IT_FACTS = { regime: 'Tax regime', age: 'Your age', proof: 'Proof period', confirmed: 'Last confirmed' } as const
export const IT_DECLARATION = 'Declaration'
export const PROOF_TITLE = 'Proof period'
export const PROOF_NONE = 'No proof period yet - what is declared counts as typed.'

// --- HR's page (Payroll › Income tax) ---
export const TAX_PAGE_TITLE = 'Income tax declarations'
export const TAX_PAGE_NOTE =
  'Each person’s tax regime for the year and what they declared against income tax. Employees choose and declare in self-service; with Payroll Edit over the whole company you can enter a paper form for them, or set a regime with the reason. It counts from the next “Work out pay”.'
export const TAX_PEOPLE_COLUMNS = ['Employee', 'Regime', 'Typed claims', 'Rent for the year', 'Last change'] as const
export const TAX_PEOPLE_WIDTHS = ['34%', '18%', '18%', '15%', '15%'] as const
export const PERIOD_TITLE = 'Period for choosing the regime'
// The yearly tax workbook shows completed salary payments and payroll calculation workpapers.
export const YEAR_SHEET_BUTTON = 'Yearly sheet'
export const YEAR_SHEET_NEEDS = 'The yearly sheet shows everyone’s pay and tax - it needs Salary View over this whole company as well.'
export const YEAR_SHEET_HINT =
  'Download the year’s completed salary payments by payment date, plus payroll calculations and claims, as an Excel workpaper.'
export const PERIOD_NONE = 'Not opened yet - nobody can choose, and everyone without a choice is on the new regime.'
// (the person's panel: the same blocks as one's own view)
export const PERSON_DECLARATION = 'Declaration'
export const SHEET_HIDDEN_NOTE = 'The tax sheet shows salary figures - it needs Salary View over this company as well.'
