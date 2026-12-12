// Texts of the statutory settings page (payroll stage 4) shared with its skeleton - change both together.

export const STATUTORY_TITLE = 'Statutory settings'
export const STATUTORY_NOTE =
  'Every rate, ceiling and slab payroll works with, each from a date and with the notification it comes from. Nothing is filled in for you: enter them from the official notifications and have your CA check them. A pay run that finds no figure in force holds the person - it never counts it as zero.'
export const STATUTORY_TABS = [
  { value: 'rates', label: 'Rates' },
  { value: 'pt', label: 'Professional tax' },
  { value: 'lwf', label: 'Labour welfare fund' },
  { value: 'tax', label: 'Income tax' },
  // stage 7, the tax year: what an employee may claim against income tax
  { value: 'claims', label: 'Tax claims' },
  // stage 6 slice 3: when the statutory deposits are due
  { value: 'due', label: 'Due dates' },
  { value: 'openings', label: 'Opening tax figures' },
  { value: 'settings', label: 'Run settings' },
] as const
// The payroll settings (stage 5 - backend PayrollSetting; change both together)
export const SETTING_LABELS = {
  tdsCountsDraftRuns: ['Earlier months for TDS', 'Which runs of earlier months the monthly TDS counts'],
  bigChangePercent: ['Big change from last month', 'Net pay more than this % above or below last month is a warning'],
  epsAgeSoonMonths: ['EPS age limit soon', 'Warn this many months before a member reaches the EPS age limit'],
  // stage 6 slice 2: the owed list's days overdue
  paymentDueDays: ['Wages due', 'Regular pay is due this many days after the pay period ends'],
  // stage 6 slice 3: the daily reminder of the statutory deposits
  depositReminderDays: ['Deposit reminders', 'The people who record statutory deposits get a daily e-mail from this many days before a due date until its challan is paid'],
  // stage 7: how far back "Work out pay" looks for arrears
  arrearsMonths: ['Arrears look-back', 'Work out pay finds arrears of the approved months this far back by itself; older changes are listed for HR'],
} as const
export type StatutoryTab = (typeof STATUTORY_TABS)[number]['value']
export const CHANGE_NOTE = 'Changing them needs Payroll Edit for every company.'

// The rates (backend StatutoryParameter - change both together): what each is and its unit
export const PARAMETERS = {
  PF_EMPLOYEE_RATE: { label: "Employee's PF", unit: '%', group: 'PF' },
  PF_EMPLOYER_RATE: { label: "Employer's PF (EPF + EPS)", unit: '%', group: 'PF' },
  EPS_RATE: { label: 'Pension (EPS) share', unit: '%', group: 'PF' },
  EDLI_RATE: { label: 'EDLI', unit: '%', group: 'PF' },
  PF_WAGE_CEILING: { label: 'PF wage ceiling', unit: '₹ a month', group: 'PF' },
  EPS_AGE_LIMIT: { label: 'EPS age limit', unit: 'years', group: 'PF' },
  ESIC_EMPLOYEE_RATE: { label: "Employee's ESIC", unit: '%', group: 'ESIC' },
  ESIC_EMPLOYER_RATE: { label: "Employer's ESIC", unit: '%', group: 'ESIC' },
  ESIC_WAGE_CEILING: { label: 'ESIC wage ceiling', unit: '₹ a month', group: 'ESIC' },
  ESIC_WAGE_CEILING_DISABLED: { label: 'ESIC ceiling, persons with disabilities', unit: '₹ a month', group: 'ESIC' },
  TAX_STANDARD_DEDUCTION: { label: 'Standard deduction (new regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_REBATE_INCOME_LIMIT: { label: 'Rebate income limit (new regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_REBATE_MAX: { label: 'Largest rebate (new regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_CESS_RATE: { label: 'Health and education cess', unit: '%', group: 'Income tax' },
  TAX_NO_PAN_MIN_RATE: { label: 'Missing-PAN TDS minimum rate (s.206AA)', unit: '%', group: 'Income tax' },
  TAX_SURCHARGE_FROM: { label: 'Surcharge from (TDS typed above it)', unit: '₹ a year', group: 'Income tax' },
  // the tax year (stage 7): the old regime's figures and the house-rent rule
  TAX_OLD_STANDARD_DEDUCTION: { label: 'Standard deduction (old regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_OLD_REBATE_INCOME_LIMIT: { label: 'Rebate income limit (old regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_OLD_REBATE_MAX: { label: 'Largest rebate (old regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_RENT_LISTED_CITY_PERCENT: { label: 'House rent: share of salary, house in a listed city', unit: '%', group: 'Income tax' },
  TAX_RENT_OTHER_CITY_PERCENT: { label: 'House rent: share of salary, house elsewhere', unit: '%', group: 'Income tax' },
  TAX_RENT_OVER_SALARY_PERCENT: { label: 'House rent: rent counts above this share of salary', unit: '%', group: 'Income tax' },
  TAX_RENT_PAN_ABOVE: { label: "House rent: landlord's PAN needed above", unit: '₹ of rent a year', group: 'Income tax' },
  // loans and advances (stage 7): a cheap or free loan's taxable benefit
  LOAN_BENCHMARK_RATE: { label: 'Benchmark interest rate (cheap-loan benefit)', unit: '% a year', group: 'Loans' },
  LOAN_BENEFIT_EXEMPT_LIMIT: { label: 'Loans exempt up to (in all, per person)', unit: '₹', group: 'Loans' },
  // the Labour Codes' wage rule (B1, 2026-12-10)
  WAGES_MIN_SHARE: { label: 'Least share of wages in the whole pay (allowances above the rest count as wages)', unit: '%', group: 'Wages' },
} as const
export type Parameter = keyof typeof PARAMETERS
export const RATE_COLUMNS = ['Rate', 'From', 'Value', 'Notification', ''] as const
export const RATE_WIDTHS = ['30%', '14%', '16%', '32%', '8%'] as const

export const PT_COLUMNS = ['State', 'From', 'Slabs (monthly gross → tax)', 'Notification', ''] as const
export const PT_WIDTHS = ['10%', '14%', '42%', '26%', '8%'] as const
export const LWF_COLUMNS = ['State', 'From', 'Employee', 'Employer', 'Pay months', 'Notification', ''] as const
export const LWF_WIDTHS = ['10%', '14%', '12%', '12%', '16%', '28%', '8%'] as const
export const TAX_COLUMNS = ['Tax year', 'Regime', 'Slabs (taxable income → rate)', 'Notification', ''] as const
export const TAX_WIDTHS = ['14%', '14%', '38%', '26%', '8%'] as const
// What an employee may claim against income tax (stage 7, the tax year - backend TaxClaimHead; change both together)
export const CLAIM_COLUMNS = ['Head', 'Kind', 'Limit a year', 'Counts in', 'Tax years', 'Section / rule', ''] as const
export const CLAIM_WIDTHS = ['22%', '21%', '11%', '10%', '12%', '16%', '8%'] as const
export const CLAIM_NOTE =
  'What an employee may claim against income tax, set up from the law (nothing is filled in for you - have your CA check each head). A head with a limit counts at most that much a year; a changed limit is a new head from that tax year, and the old one is given a last tax year.'
export const CLAIM_KIND = {
  AMOUNT: 'Amounts the employee types',
  HOUSE_RENT: 'House rent (worked out)',
  PAYROLL_ONLY: 'From the pay runs only',
} as const
// the employee's own deductions a head can take from the pay runs by itself
export const CLAIM_ROLE = { PF_EMPLOYEE: "the employee's PF", ESIC_EMPLOYEE: "the employee's ESIC", PROFESSIONAL_TAX: 'professional tax', LWF_EMPLOYEE: "the employee's LWF" } as const
export type ClaimRole = keyof typeof CLAIM_ROLE
// When the statutory deposits are due (stage 6 slice 3): the day of the month after the pay month, per scheme (and State)
export const DUE_COLUMNS = ['Scheme', 'State', 'From', 'Due', 'Rule', ''] as const
export const DUE_WIDTHS = ['18%', '10%', '14%', '24%', '26%', '8%'] as const
export const DUE_NOTE = 'When each deposit of a pay month is due: a day of the month after it (November’s pay - 26 Oct to 25 Nov - PF by 15 December). PF and ESIC have one date for the group, professional tax and LWF one per State. A month without a date in force shows “no due date set” - never a guess.'
export const ordinalDay = (day: number) => `${day}${day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th'}`
export const OPENING_COLUMNS = ['Employee', 'Covers up to', 'Taxable income', 'Tax deducted', 'Note', ''] as const
export const OPENING_WIDTHS = ['26%', '14%', '15%', '15%', '22%', '8%'] as const
export const OPENING_NOTE = 'What an employee earned and had deducted as income tax earlier in the tax year outside this system - in greytHR before the go-live, or with a previous employer (Form 122). The monthly TDS spreads the rest of the year\'s tax over the months left.'

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
export const GENDER = { MALE: 'Men', FEMALE: 'Women', TRANSGENDER: 'Transgender' } as const
export const REGIME = { NEW: 'New', OLD: 'Old' } as const
// 2026-27 for the tax year from 1 April 2026
export const taxYearLabel = (from: Date) => `${from.getUTCFullYear()}-${String((from.getUTCFullYear() + 1) % 100).padStart(2, '0')}`
export const amountText = (value: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 }).format(value)
