import { Banknote, HeartPulse, HandCoins, Landmark, PiggyBank, ReceiptIndianRupee, ReceiptText, Scale, type LucideIcon } from 'lucide-react'
import { formatDate, todayDay } from '@/lib/utils'
import { SCHEMES } from './deposits-labels'

// Texts of the statutory settings page (payroll stage 4) shared with its skeleton - change both together.

export const STATUTORY_TITLE = 'Statutory settings'
export const STATUTORY_NOTE =
  'Every rate, ceiling and slab payroll works with, each from a date and with the notification it comes from. Nothing is filled in for you: enter them from the official notifications and have your CA check them. A pay run that finds no figure in force holds the person - it never counts it as zero.'
export const STATUTORY_TABS = [
  { value: 'rates', label: 'Rates' },
  { value: 'pt', label: 'Professional tax' },
  { value: 'lwf', label: 'Labour welfare fund' },
  { value: 'tax', label: 'Income tax' },
  // (the tax claim heads moved to Payroll › Income tax › Claim heads - the user, 2026-12-22; ?tab=claims goes there)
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
export const SETTINGS_TITLE = 'Run settings'
export const SETTINGS_HINT = 'For every company. Draft runs follow them from the next “Work out pay”.'

// The rates (backend StatutoryParameter - change both together): what each is and its unit - a percentage names what it
// is of, as the pay run applies it (backend payroll/deductions; the user, 2026-12-21: "percentage of what?")
export const PARAMETERS = {
  PF_EMPLOYEE_RATE: { label: "Employee's PF", unit: '% of PF wages', group: 'PF' },
  PF_EMPLOYER_RATE: { label: "Employer's PF (EPF + EPS)", unit: '% of PF wages', group: 'PF' },
  EPS_RATE: { label: 'Pension (EPS) share', unit: '% of PF wages up to the ceiling', group: 'PF' },
  EDLI_RATE: { label: 'EDLI', unit: '% of PF wages up to the ceiling', group: 'PF' },
  PF_WAGE_CEILING: { label: 'PF wage ceiling', unit: '₹ a month', group: 'PF' },
  EPS_AGE_LIMIT: { label: 'EPS age limit', unit: 'years', group: 'PF' },
  ESIC_EMPLOYEE_RATE: { label: "Employee's ESIC", unit: '% of ESI wages', group: 'ESIC' },
  ESIC_EMPLOYER_RATE: { label: "Employer's ESIC", unit: '% of ESI wages', group: 'ESIC' },
  ESIC_WAGE_CEILING: { label: 'ESIC wage ceiling', unit: '₹ a month', group: 'ESIC' },
  ESIC_WAGE_CEILING_DISABLED: { label: 'ESIC ceiling, persons with disabilities', unit: '₹ a month', group: 'ESIC' },
  TAX_STANDARD_DEDUCTION: { label: 'Standard deduction (new regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_REBATE_INCOME_LIMIT: { label: 'Rebate income limit (new regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_REBATE_MAX: { label: 'Largest rebate (new regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_CESS_RATE: { label: 'Health and education cess', unit: '% of the income tax', group: 'Income tax' },
  TAX_NO_PAN_MIN_RATE: { label: 'Missing-PAN TDS minimum rate (s.206AA)', unit: '% of taxable income', group: 'Income tax' },
  TAX_SURCHARGE_FROM: { label: 'Surcharge from (TDS typed above it)', unit: '₹ a year', group: 'Income tax' },
  // the tax year (stage 7): the old regime's figures and the house-rent rule
  TAX_OLD_STANDARD_DEDUCTION: { label: 'Standard deduction (old regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_OLD_REBATE_INCOME_LIMIT: { label: 'Rebate income limit (old regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_OLD_REBATE_MAX: { label: 'Largest rebate (old regime)', unit: '₹ a year', group: 'Income tax' },
  TAX_RENT_LISTED_CITY_PERCENT: { label: 'House rent: share of salary, house in a listed city', unit: '% of salary for the rent rule', group: 'Income tax' },
  TAX_RENT_OTHER_CITY_PERCENT: { label: 'House rent: share of salary, house elsewhere', unit: '% of salary for the rent rule', group: 'Income tax' },
  TAX_RENT_OVER_SALARY_PERCENT: { label: 'House rent: rent counts above this share of salary', unit: '% of salary for the rent rule', group: 'Income tax' },
  TAX_RENT_PAN_ABOVE: { label: "House rent: landlord's PAN needed above", unit: '₹ of rent a year', group: 'Income tax' },
  // loans and advances (stage 7): a cheap or free loan's taxable benefit
  LOAN_BENCHMARK_RATE: { label: 'Benchmark interest rate (cheap-loan benefit)', unit: '% a year of what is owed', group: 'Loans' },
  LOAN_BENEFIT_EXEMPT_LIMIT: { label: 'Loans exempt up to (in all, per person)', unit: '₹', group: 'Loans' },
  // the Labour Codes' wage rule (B1, 2026-12-10)
  WAGES_MIN_SHARE: { label: 'Least share of wages in the whole pay (allowances above the rest count as wages)', unit: '% of the whole pay', group: 'Wages' },
} as const
export type Parameter = keyof typeof PARAMETERS
// Rates and due dates are one card per group (the user, 2026-12-19: the wide table was "boring, not aligned") - its
// icon, shared with the skeleton
export const RATE_GROUP_ICONS: Record<(typeof RATE_GROUPS)[number], LucideIcon> = { PF: PiggyBank, ESIC: HeartPulse, 'Income tax': ReceiptText, Loans: Banknote, Wages: Scale }
export const DUE_GROUP_ICONS: Record<keyof typeof DUE_GROUP, LucideIcon> = { PF: PiggyBank, ESIC: HeartPulse, PROFESSIONAL_TAX: Landmark, LWF: HandCoins, INCOME_TAX: ReceiptText, INCOME_TAX_FEES: ReceiptIndianRupee }
// The card grids: a State's professional tax or fund - packed in columns, so a short card leaves no hole beside a tall
// one (read down each column; a card's bottom margin ends at a column's foot, so none is left under the grid); a
// regime's slabs (wider - its rate bars)
export const ITEM_GRID = 'gap-4 md:columns-2 xl:columns-3 *:mb-4 *:break-inside-avoid'
export const TAX_GRID = 'grid gap-4 lg:grid-cols-2'
// a group card's weight when the columns are balanced: its rows and its heading
export const groupWeight = (rows: number) => rows + 2
// the groups the skeletons draw, with a typical number of rows: every rate of a group; one date a scheme for the group,
// four States for professional tax and LWF
export const rateGroupRows = () => RATE_GROUPS.map((title) => ({ title, icon: RATE_GROUP_ICONS[title], rows: Object.values(PARAMETERS).filter((p) => p.group === title).length, chip: false }))
export const dueGroupRows = () => SCHEMES.map((s) => ({ title: DUE_GROUP[s], icon: DUE_GROUP_ICONS[s], rows: s === 'PROFESSIONAL_TAX' || s === 'LWF' ? 4 : 1, chip: s === 'PROFESSIONAL_TAX' || s === 'LWF' }))
// Group cards in two columns on a wide screen, each card in the shorter column (by its weight - its rows), so neither
// column runs on alone; each column keeps the groups' own order, and the column with the first group comes first
export function balanceColumns<T>(items: readonly T[], weight: (item: T) => number): T[][] {
  const columns: { items: T[]; weight: number }[] = [{ items: [], weight: 0 }, { items: [], weight: 0 }]
  const order = new Map(items.map((item, i) => [item, i]))
  for (const item of [...items].sort((a, b) => weight(b) - weight(a) || order.get(a)! - order.get(b)!)) {
    const shorter = columns[0]!.weight <= columns[1]!.weight ? columns[0]! : columns[1]!
    shorter.items.push(item)
    shorter.weight += weight(item)
  }
  const sorted = columns.map((c) => c.items.sort((a, b) => order.get(a)! - order.get(b)!)).filter((c) => c.length)
  return sorted.sort((a, b) => order.get(a[0]!)! - order.get(b[0]!)!)
}
// The days a value applied: "01 Apr 2026 – 30 Sept 2026", or "From 01 Oct 2026" while no later value follows it
export const periodText = (from: Date, until?: Date) => (until ? `${formatDate(from)} – ${formatDate(until)}` : `From ${formatDate(from)}`)

// The tables of the page (tax claims, opening tax figures) - shared with their skeleton. Widths: the last column holds
// the change / remove buttons. A column marked in `*_WIDE` shows from md up; below it its value is written under the
// row's first cell.
export const ACTIONS_WIDTH = '5.5rem'
// below md the table sizes its columns to their content (the folded columns' widths would squeeze the first one); the
// widths apply from md up, through --col-w (`COL_WIDTH_CLASS`)
export const TABLE_CLASS = 'w-full text-sm md:table-fixed'
export const COL_WIDTH_CLASS = 'md:w-(--col-w)'
export const HEAD_CLASS = 'pb-2 pr-3 text-left text-xs font-normal text-muted-foreground'
export const ROW_CLASS = 'align-top transition-colors hover:bg-surface-2/50'
export const CELL_CLASS = 'py-2.5 pr-3'
export const RATE_GROUPS = ['PF', 'ESIC', 'Income tax', 'Loans', 'Wages'] as const
export const RATES_TITLE = 'Rates and ceilings'
export const RATES_HINT = 'One figure from a date. A change inside a pay period is split by days; income-tax figures go by tax year (from 1 April). Each figure shows the value in force today; the ones it replaced are under its "old values", with the days each applied. One from a date still to come is marked "Upcoming".'

export const PT_TITLE = 'Professional-tax slabs'
// the headings of a State card's slabs, of a fund's two figures and of a regime's slabs (the cards and their skeleton)
export const PT_SLAB_HEADS = ['Monthly gross (₹)', 'Tax (₹)'] as const
export const PT_HINT = "One set per State from a date: the month's tax by the month's earned gross (whole rupees). A State without professional tax gets a nil slab (0, no upper limit, 0). Women's slabs (Maharashtra) form their own list."
export const LWF_TITLE = 'Labour welfare fund'
export const LWF_FIGURES = ['Employee', 'Employer'] as const
// a fund's pay months on its year strip: quiet - a soft tint and the letter, never a strong fill (shared with the skeleton)
export const MONTH_ON = 'bg-foreground/10 font-medium text-foreground'
export const MONTH_OFF = 'bg-surface-2/50 text-muted-foreground/60'
// the card of the States without the tax or the fund (a nil row), and its rows (StatutoryCard's NilPanel)
export const PT_NIL_TITLE = 'States without professional tax'
export const LWF_NIL_TITLE = 'States without the fund'
export const NIL_ROW = 'border-t border-border/60 py-3 first:pt-3 last:pb-3'
export const LWF_HINT = "One row per State from a date: the employee's and the employer's amount, deducted in the pay months shown. A State without the fund gets a nil row (0 and 0)."
export const TAX_TITLE = 'Income-tax slabs'
export const TAX_SLAB_HEADS = ['Taxable income (₹)', 'Rate'] as const
export const TAX_HINT = "The slabs of each regime and tax year (from 1 April); senior citizens' slabs from their age. The standard deductions, rebates and cess are on Rates."
// What an employee may claim against income tax (stage 7, the tax year - backend TaxClaimHead; change both together)
export const CLAIM_COLUMNS = ['Head', 'Kind', 'Limit a year', 'Counts in', 'Tax years', 'Section / rule', ''] as const
export const CLAIM_WIDTHS = ['25%', '19%', '11%', '13%', '11%', '21%', ACTIONS_WIDTH] as const
export const CLAIM_WIDE = [1, 3, 4, 5]
export const CLAIM_TITLE = 'Tax claim heads'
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
// a table column shown from md up only (folded under the first cell below it), and a whole number or nothing typed
export const wideOnly = (wide: number[], i: number) => (wide.includes(i) ? 'hidden md:table-cell' : '')
export const wholeOrEmpty = (text: string) => /^\d+$/.test(text.trim())
// The kinds of answer a detail of a line takes (the user, 2026-12-22 - backend TaxClaimFieldType; change both together)
export const CLAIM_FIELD_TYPE = {
  TEXT: 'Text',
  NUMBER: 'Number',
  DATE: 'Date',
  CHOICE: 'One of a list',
  PAID_ON: 'Payment date',
} as const
export type ClaimFieldType = keyof typeof CLAIM_FIELD_TYPE
// When the statutory deposits are due (stage 6 slice 3): the day of the month after the pay month, per scheme (and State)
export const DUE_TITLE = 'Deposit due dates'
// the due dates' group headings - the scheme's name in full (the deposits pages say LWF)
export const DUE_GROUP = { PF: 'PF', ESIC: 'ESIC', PROFESSIONAL_TAX: 'Professional tax', LWF: 'Labour welfare fund', INCOME_TAX: 'Income tax (salary)', INCOME_TAX_FEES: 'Income tax (consultants)' } as const
export const DUE_NOTE = 'When each deposit of a pay month is due: a day of the month after it (November’s pay - 26 Oct to 25 Nov - PF by 15 December). PF and ESIC have one date for the group, professional tax and LWF one per State. A month without a date in force shows “no due date set” - never a guess.'
export const ordinalDay = (day: number) => `${day}${day % 10 === 1 && day !== 11 ? 'st' : day % 10 === 2 && day !== 12 ? 'nd' : day % 10 === 3 && day !== 13 ? 'rd' : 'th'}`
export const OPENING_COLUMNS = ['Employee', 'Covers up to', 'Taxable income', 'Tax deducted', 'Note', ''] as const
export const OPENING_WIDTHS = ['26%', '14%', '16%', '16%', '28%', ACTIONS_WIDTH] as const
export const OPENING_RIGHT = [2, 3]
export const OPENING_TITLE = 'Opening tax figures'
export const OPENING_NOTE = 'What an employee earned and had deducted as income tax earlier in the tax year outside this system - in greytHR before the go-live, or with a previous employer (Form 122). The monthly TDS spreads the rest of the year\'s tax over the months left.'

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const
export const GENDER = { MALE: 'Men', FEMALE: 'Women', TRANSGENDER: 'Transgender' } as const
export const REGIME = { NEW: 'New', OLD: 'Old' } as const
// 2026-27 for the tax year from 1 April 2026
export const taxYearLabel = (from: Date) => `${from.getUTCFullYear()}-${String((from.getUTCFullYear() + 1) % 100).padStart(2, '0')}`
export const amountText = (value: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 }).format(value)

// Where a dated figure stands today: the one in force, one a later figure replaced, or one from a date still to come.
// By the pretend clock in development (todayDay), never the raw system date.
export type Standing = 'current' | 'replaced' | 'upcoming'
export function standingsOf<T>(rows: readonly T[], key: (row: T) => string, from: (row: T) => Date): Map<T, Standing> {
  const today = todayDay().getTime()
  const groups = new Map<string, T[]>()
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row])
  const result = new Map<T, Standing>()
  for (const group of groups.values()) {
    let found = false
    for (const row of [...group].sort((a, b) => from(b).getTime() - from(a).getTime())) {
      const standing: Standing = from(row).getTime() > today ? 'upcoming' : found ? 'replaced' : 'current'
      if (standing === 'current') found = true
      result.set(row, standing)
    }
  }
  return result
}

