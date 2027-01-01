import type { EmploymentType, Gender, PayHold, PayrollRunKind, SalaryComponentKind, StatutoryParameter, StatutoryRole, TaxClaimKind, TaxRegime, TaxRole, WageClassification, SettlementRole, LoanRole } from '#core/db/prisma'
import { formatDate, yearsOld } from '#shared/utils/dates'
import { toPaise } from '#shared/utils/money'
import * as statutoryService from '../statutory/statutory.service.js'
import type { Settings } from '../statutory/statutory.service.js'

// Payroll stage 4 (approved by the user 2026-11-27): the deductions, the employer contributions and the limit on them -
// worked out from the earnings of stage 3 and the dated statutory settings (payroll/statutory). Pure functions, unit
// tested with made-up rates; "Work out pay" (payroll/calculation) calls them for each person. Every rate, ceiling and
// slab comes from the settings: one that is not in force holds the person (NO_RATE), never a zero. Amounts are worked
// in whole paise (rates as whole ten-thousandths), never floating rupees.
//
// The user's decisions (2026-11-27):
// - PF: on the earnings marked "PF wages", up to the wage ceiling - on the whole PF wages for someone with "PF on full
//   wages"; for everyone whose statutory details say "PF applicable" (consultants included only if HR ticks it). The
//   employer's 12% is split: the pension (EPS) share on the wages up to the ceiling while the member is in EPS and under
//   its age limit, the rest to EPF; EDLI on the wages up to the ceiling. Each rounded to the nearest rupee.
// - ESIC: decided by the salary at the start of each ESIC period (1 April, 1 October; the joining day if later) - covered
//   when its monthly ESI wages are within the ceiling (a higher one for persons with disabilities), and covered until
//   the period ends; the shares on the month's earned ESI wages, each rounded UP to the rupee (the ESIC rule).
//   Not for consultants (paid a fee) or apprentices (outside ESIC).
// - Professional tax and LWF: by the State of the work location at the period's end; the slab by the month's earned
//   gross. Not for consultants, nor for a final settlement whose leaver has no day in its pay period (stage 7).
// - Income tax (TDS): worked out each month: the year's tax on the projected taxable salary, less what was deducted, over
//   the months left. A typed TDS replaces it; a consultant (fee rate - the CA) and income above the surcharge limit need a
//   typed figure (TAX_TO_TYPE).
//   Stage 7, the tax year (the user, 2026-12-04 - replaces "the old regime is typed"): by the regime chosen for the tax
//   year (none = new), each with its own standard deduction, rebate and slabs (senior citizens' slabs by the age reached
//   in the tax year); less what the employee declared under the claim heads HR / the CA set up for the regime - typed
//   amounts, the employee's own deductions the head takes from the pay runs (PF, professional tax), each head up to its
//   yearly limit - and the exempt part of the house rent allowance, month by month the least of the allowance paid, the
//   rent above a share of the salary and a share of the salary by the city. A declared amount counts at once (until
//   proofs are due - part 2). The same calculator gives the tax sheet employees and HR see (`taxSheet`).
// - All deductions together at most half of statutory wages (Code on Wages sections 2(y) and 18).
// The hold notes are shown to every Payroll viewer, so they never carry an amount (salary figures need Salary View).
// Arrears (stage 7, approved by the user 2026-11-28): an earlier month is worked out again with `ctx.arrears` - its PF,
// ESIC, professional tax and LWF only (income tax is never carried back; no half-of-wages check: that is this month's),
// ESIC by the coverage that month had (`esicCovered`). This month's TDS counts the arrears paid now as one-off income
// (never projected), and the half-of-wages check counts their earnings and deductions (`person.arrears`).

export type ComponentInfo = { kind: SalaryComponentKind; pfWage: boolean; esiWage: boolean; taxable: boolean; statutoryRole: StatutoryRole | null; taxRole: TaxRole | null; wageClassification: WageClassification | null; settlementRole?: SettlementRole | null; loanRole?: LoanRole | null }
type Amount = { salaryComponentId: number; amount: number }
export type Line = { salaryComponentId: number; amount: number; base: number | null }
// The months of the tax year a person was paid in. Taxable earnings and HRA roles come from the run line snapshots.
export type EarlierMonth = { taxable: number; tds: number; workedOut: boolean; offCycleOnly?: boolean; rentAllowance?: number; rentSalary?: number; byRole?: Partial<Record<StatutoryRole, number>>; taxableUnverified?: boolean }

// What the employee chose and declared for the tax year (stage 7): the regime (none chosen = NEW), the amounts typed
// under each claim head (rupees a year) and the rent paid (rupees a month, for whole months)
export type Declaration = {
  regime: TaxRegime
  claims: { headId: number; amount: number }[]
  rents: { fromMonth: Date; toMonth: Date; monthlyRent: number; inListedCity: boolean }[]
}
export const NO_DECLARATION: Declaration = { regime: 'NEW', claims: [], rents: [] }

// A line of an earlier pay run of the tax year, as the repository reads it (rupees)
export type TaxLine = { employeeId: number; runKind?: PayrollRunKind; payMonth: Date; amount: number; kind: SalaryComponentKind | null; taxable: boolean | null; taxRole: TaxRole | null; loanBenefit: number; statutoryRole: StatutoryRole | null; arrearsOfMonth?: Date | null }

// The months of the tax year each person was paid in, from the runs' lines. `unverified`: a line from before the
// classification snapshots (its kind was not saved) - such history is never counted, the caller refuses or says so.
// A month paid later as arrears (a salary held back, 2026-12-31; a joiner recorded late) is income of the month that paid
// it: it counts as paid, with nothing of its own - never estimated at a full month's salary on top.
export function earlierMonthsOf(lines: TaxLine[]) {
  const earlierOf = new Map<number, Map<string, EarlierMonth>>()
  let unverified = false
  for (const line of lines) {
    if (line.kind === null) {
      unverified = true
      continue
    }
    const months = earlierOf.get(line.employeeId) ?? earlierOf.set(line.employeeId, new Map()).get(line.employeeId)!
    const key = monthKey(line.payMonth)
    const month = months.get(key) ?? { taxable: 0, tds: 0, workedOut: false, rentAllowance: 0, rentSalary: 0, byRole: {}, taxableUnverified: false }
    if (line.kind === 'EARNING') {
      const offCycle = line.runKind === 'BONUS' || line.runKind === 'SUPPLEMENTARY'
      month.offCycleOnly = offCycle && (!month.workedOut || month.offCycleOnly === true)
      month.workedOut = true
      if (line.taxable === null && line.amount !== 0) month.taxableUnverified = true
      if (line.taxable) month.taxable += line.amount
      if (line.taxRole === 'HOUSE_RENT_ALLOWANCE') month.rentAllowance = (month.rentAllowance ?? 0) + line.amount
      if (line.taxRole === 'HOUSE_RENT_SALARY') month.rentSalary = (month.rentSalary ?? 0) + line.amount
    }
    if (line.statutoryRole === 'INCOME_TAX') month.tds += line.amount
    // the employee's own statutory deductions (a claim head may take them in by itself)
    else if (line.kind === 'DEDUCTION' && line.statutoryRole) month.byRole![line.statutoryRole] = (month.byRole![line.statutoryRole] ?? 0) + line.amount
    // (the month's taxable benefit of a cheap or free loan was income then too)
    month.taxable += line.loanBenefit
    months.set(key, month)
  }
  for (const line of lines) if (line.arrearsOfMonth && line.kind === 'EARNING') markPaidLater(earlierOf, line.employeeId, line.arrearsOfMonth)
  return { earlierOf, unverified }
}

// The month of someone's year is paid as arrears of another month (`earlierMonthsOf`; and those "Work out pay" pays now)
export function markPaidLater(earlierOf: Map<number, Map<string, EarlierMonth>>, employeeId: number, payMonth: Date) {
  const months = earlierOf.get(employeeId) ?? earlierOf.set(employeeId, new Map()).get(employeeId)!
  const month = months.get(monthKey(payMonth)) ?? { taxable: 0, tds: 0, workedOut: false, rentAllowance: 0, rentSalary: 0, byRole: {}, taxableUnverified: false }
  months.set(monthKey(payMonth), { ...month, workedOut: true, offCycleOnly: false })
}

export type Person = {
  // stage 3's lines (the salary's earnings for the days paid, earning inputs) and the typed deduction inputs
  earnings: Amount[]
  deductionInputs: Amount[]
  // the stretch at the period's end
  employmentType: EmploymentType
  // its work location's State: undefined = no work location, null = a location without a State
  stateCode: string | null | undefined
  // the full monthly taxable earnings of the salary at the period's end (projecting the rest of the tax year) - and its
  // house rent allowance and the "salary" of the rent rule (stage 7, the tax year)
  monthlyTaxable: number
  monthlyRentAllowance: number
  monthlyRentSalary: number
  dateOfBirth: Date | null
  gender: Gender | null
  isPhysicallyDisabled: boolean
  dateOfJoining: Date
  dateOfLeaving: Date | null
  hasPan?: boolean
  statutory: { pfApplicable: boolean; pfOnFullWages: boolean; epsMember: boolean } | null
  // the regime and the declaration of the run's tax year (stage 7)
  tax: Declaration
  salaries: { effectiveFrom: Date; lines: { salaryComponentId: number; monthlyAmount: number }[] }[]
  opening: { throughPayMonth: Date; taxableIncome: number; taxDeducted: number } | null
  earlier: Map<string, EarlierMonth>
  // stage 7: the arrears paid with this month (rupees) - taxable earnings (one-off income for TDS), all earnings and the
  // employee's deductions of them (the half-of-wages check)
  arrears?: { taxable: number; deducted: number; rentAllowance?: number; rentSalary?: number }
  arrearLines?: Amount[]
  // Loan instalments and notice recovery use the allowance left after the other deductions.
  hasRecovery?: boolean
  // stage 7, working an earlier month out again: whether ESIC covered the person that month (as it was paid)
  esicCovered?: boolean
  // stage 7, loans and advances (rupees): the month's taxable benefit of cheap or free loans (income for the TDS, never
  // paid). The instalments are not here: they give way to the half-of-wages rule after these deductions (the user,
  // 2026-12-09 - calculation.service.ts takes what fits)
  loans?: { taxableBenefit: number }
}

export type Context = {
  from: Date
  to: Date
  payMonth: Date
  settings: Settings
  components: Map<number, ComponentInfo>
  roleComponent: Map<StatutoryRole, number>
  // stage 7: an earlier month worked out again for its arrears - no income tax, no half-of-wages check
  arrears?: boolean
  // A tax forecast takes no deductions. Apply the payment cap only when working out a run.
  taxForecast?: boolean
  // stage 7: a final settlement in the month after the leaving month - the leaver has no day in this pay period, so no
  // professional tax or LWF for it (confirmed by the user 2026-11-30, the CA to confirm the law - BACKLOG item 31)
  noDaysInPeriod?: boolean
  // off-cycle BONUS / SUPPLEMENTARY run: pay entered items with TDS & wage-rule checks only (no PF, ESIC, PT, LWF)
  offCycle?: boolean
}

// Section 18: all deductions together at most half of the wages of section 2(y) (above)
function deductionLimit(earnings: Amount[], contributions: Amount[], components: Context['components'], sharePercent: number) {
  const wages = statutoryService.codeWagesOf([...earnings, ...contributions], components, sharePercent)
  // Keep the wages' fraction of a paisa until the deduction ceiling is rounded down.
  const limit = Math.floor(wages.codeWagesMicro / 2_000_000)
  return { limit: Math.max(0, Math.min(wages.available, limit)), missing: wages.missing }
}

// --- Arithmetic in whole paise ---

// a rate in percent as whole ten-thousandths of a percent: 8.33 -> 83,300
const units = (percent: number) => Math.round(percent * 10_000)
// paise x percent, to the nearest rupee (50 paise up) / rounded up to the rupee - in rupees
const nearestRupeeOf = (paise: number, percent: number) => Math.floor((2 * paise * units(percent) + 100_000_000) / 200_000_000)
const upRupeeOf = (paise: number, percent: number) => Math.floor((paise * units(percent) + 100_000_000 - 1) / 100_000_000)
const rupees = (paise: number) => paise / 100

export const monthKey = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`

// The tax year a pay month belongs to: its 1 April (a run's pay month is the month its salary is for)
export function taxYearOf(payMonth: Date) {
  const year = payMonth.getUTCFullYear()
  return new Date(Date.UTC(payMonth.getUTCMonth() >= 3 ? year : year - 1, 3, 1))
}

// The ESIC contribution period a pay month falls in starts on 1 April (April - September) or 1 October (October - March)
export function esicPeriodStart(payMonth: Date) {
  const year = payMonth.getUTCFullYear()
  const month = payMonth.getUTCMonth()
  if (month >= 3 && month <= 8) return new Date(Date.UTC(year, 3, 1))
  return new Date(Date.UTC(month >= 9 ? year : year - 1, 9, 1))
}

// The year's tax on a taxable income by the slabs (rupees in, paise out - not rounded)
export function slabTax(slabs: { incomeFrom: number; incomeTo: number | null; ratePercent: number }[], taxable: number) {
  let paise = 0
  for (const s of slabs) {
    const top = s.incomeTo === null ? taxable : Math.min(taxable, s.incomeTo)
    if (top > s.incomeFrom) paise += ((top - s.incomeFrom) * 100 * units(s.ratePercent)) / 1_000_000
  }
  return paise
}

// --- The rule ---

const NAMES: Partial<Record<StatutoryParameter, string>> = {
  PF_EMPLOYEE_RATE: "the employee's PF rate",
  PF_EMPLOYER_RATE: "the employer's PF rate",
  EPS_RATE: 'the EPS rate',
  EDLI_RATE: 'the EDLI rate',
  PF_WAGE_CEILING: 'the PF wage ceiling',
  EPS_AGE_LIMIT: 'the EPS age limit',
  ESIC_EMPLOYEE_RATE: "the employee's ESIC rate",
  ESIC_EMPLOYER_RATE: "the employer's ESIC rate",
  ESIC_WAGE_CEILING: 'the ESIC wage ceiling',
  ESIC_WAGE_CEILING_DISABLED: 'the ESIC ceiling for persons with disabilities',
  TAX_STANDARD_DEDUCTION: 'the standard deduction',
  TAX_REBATE_INCOME_LIMIT: 'the rebate income limit',
  TAX_REBATE_MAX: 'the largest rebate',
  TAX_CESS_RATE: 'the cess rate',
  TAX_SURCHARGE_FROM: 'the surcharge limit',
  TAX_OLD_STANDARD_DEDUCTION: "the old regime's standard deduction",
  TAX_OLD_REBATE_INCOME_LIMIT: "the old regime's rebate income limit",
  TAX_OLD_REBATE_MAX: "the old regime's largest rebate",
  TAX_RENT_LISTED_CITY_PERCENT: "the house-rent share of salary for a listed city",
  TAX_RENT_OTHER_CITY_PERCENT: 'the house-rent share of salary elsewhere',
  TAX_RENT_OVER_SALARY_PERCENT: 'the share of salary the rent must be above',
  WAGES_MIN_SHARE: 'the least share of wages (the wage rule)',
  TAX_NO_PAN_MIN_RATE: 'the missing-PAN TDS minimum rate (s.206AA)',
}
const ROLE_NAMES: Record<StatutoryRole, string> = {
  PF_EMPLOYEE: 'Employee PF',
  ESIC_EMPLOYEE: 'Employee ESIC',
  PROFESSIONAL_TAX: 'Professional tax',
  LWF_EMPLOYEE: 'Employee LWF',
  INCOME_TAX: 'Income tax (TDS)',
  PF_EMPLOYER: 'Employer PF (EPF share)',
  EPS: 'Employer pension (EPS)',
  EDLI: 'EDLI',
  ESIC_EMPLOYER: 'Employer ESIC',
  LWF_EMPLOYER: 'Employer LWF',
}

export function workOutDeductions(person: Person, ctx: Context): { heldFor: PayHold[]; notes: string[]; lines: Line[]; taxSheet: TaxSheet | null; recoveryRoomPaise: number } {
  const holds = new Set<PayHold>()
  const notes: string[] = []
  const hold = (reason: PayHold, note: string) => {
    holds.add(reason)
    notes.push(note)
  }
  const lines: Line[] = []
  let taxSheet: TaxSheet | null = null
  const add = (role: StatutoryRole, amount: number, base: number | null) => {
    const componentId = ctx.roleComponent.get(role)
    if (componentId === undefined) return hold('NO_COMPONENT', `No salary component carries ${ROLE_NAMES[role]} (Salaries › Salary components)`)
    lines.push({ salaryComponentId: componentId, amount, base })
  }
  const rates = ctx.settings.rates
  // a value over the pay period (split by days), or null - noting what is missing
  const missing: string[] = []
  const over = (parameter: StatutoryParameter) => {
    const v = statutoryService.valueOver(rates, parameter, ctx.from, ctx.to)
    if (v === null) missing.push(NAMES[parameter] ?? parameter)
    return v
  }
  const on = (parameter: StatutoryParameter, day: Date) => {
    const v = statutoryService.valueOn(rates, parameter, day)
    if (v === null) missing.push(NAMES[parameter] ?? parameter)
    return v
  }
  const flag = (c: ComponentInfo | undefined, key: 'pfWage' | 'esiWage' | 'taxable') => !!c && c.kind === 'EARNING' && c[key]
  const sumOf = (key: 'pfWage' | 'esiWage' | 'taxable' | null) =>
    person.earnings.reduce((sum, e) => (key === null || flag(ctx.components.get(e.salaryComponentId), key) ? sum + toPaise(e.amount) : sum), 0)
  const gross = sumOf(null)
  const consultant = person.employmentType === 'CONSULTANT'
  const month = ctx.payMonth.getUTCMonth() + 1

  // --- PF ---
  if (!ctx.offCycle && person.statutory?.pfApplicable) {
    const [employeeRate, employerRate, epsRate, edliRate, ceiling] = (['PF_EMPLOYEE_RATE', 'PF_EMPLOYER_RATE', 'EPS_RATE', 'EDLI_RATE', 'PF_WAGE_CEILING'] as const).map(over)
    const ageLimit = on('EPS_AGE_LIMIT', ctx.from)
    if (!person.dateOfBirth) hold('NO_RATE', 'Date of birth missing - the EPS age limit needs it')
    if (missing.length) hold('NO_RATE', `Not in force for the pay period: ${missing.splice(0).join(', ')} (Payroll › Statutory settings)`)
    else if (person.dateOfBirth) {
      const wages = sumOf('pfWage')
      const capped = Math.min(wages, Math.round(ceiling! * 100))
      const epfWages = person.statutory.pfOnFullWages ? wages : capped
      const inEps = person.statutory.epsMember && yearsOld(person.dateOfBirth, ctx.from) < ageLimit!
      const epsWages = inEps ? capped : 0
      const employerTotal = nearestRupeeOf(epfWages, employerRate!)
      const eps = nearestRupeeOf(epsWages, epsRate!)
      add('PF_EMPLOYEE', nearestRupeeOf(epfWages, employeeRate!), rupees(epfWages))
      add('PF_EMPLOYER', Math.max(0, employerTotal - eps), rupees(epfWages))
      add('EPS', eps, rupees(epsWages))
      add('EDLI', nearestRupeeOf(capped, edliRate!), rupees(capped))
    }
  }

  // --- ESIC ---
  if (!ctx.offCycle && !consultant && person.employmentType !== 'APPRENTICE') {
    const periodStart = esicPeriodStart(ctx.payMonth)
    const coverageDay = person.dateOfJoining > periodStart ? person.dateOfJoining : periodStart
    const salary = [...person.salaries].reverse().find((s) => s.effectiveFrom <= coverageDay) ?? person.salaries[0]
    const ceiling = on(person.isPhysicallyDisabled ? 'ESIC_WAGE_CEILING_DISABLED' : 'ESIC_WAGE_CEILING', coverageDay)
    if (missing.length) hold('NO_RATE', `Not in force on ${formatDate(coverageDay)}: ${missing.splice(0).join(', ')} (Payroll › Statutory settings)`)
    else if (salary) {
      const fullEsi = salary.lines.reduce((sum, l) => (flag(ctx.components.get(l.salaryComponentId), 'esiWage') ? sum + toPaise(l.monthlyAmount) : sum), 0)
      if (person.esicCovered ?? fullEsi <= Math.round(ceiling! * 100)) {
        const [employeeRate, employerRate] = (['ESIC_EMPLOYEE_RATE', 'ESIC_EMPLOYER_RATE'] as const).map(over)
        if (missing.length) hold('NO_RATE', `Not in force for the pay period: ${missing.splice(0).join(', ')} (Payroll › Statutory settings)`)
        else {
          const wages = sumOf('esiWage')
          add('ESIC_EMPLOYEE', upRupeeOf(wages, employeeRate!), rupees(wages))
          add('ESIC_EMPLOYER', upRupeeOf(wages, employerRate!), rupees(wages))
        }
      }
    }
  }

  // --- Professional tax and LWF, by the State of the work location (none for a period without a day in the company) ---
  if (!ctx.offCycle && !consultant && !ctx.noDaysInPeriod) {
    if (person.stateCode === undefined) hold('NO_WORK_LOCATION', 'No work location on the job timeline at the end of the pay period (its State decides professional tax and LWF) - set it, then refresh the run')
    else if (person.stateCode === null) hold('NO_RATE', 'The work location has no State (Organization › Work locations)')
    else {
      const state = person.stateCode
      const slabs = statutoryService.ptSlabsOn(ctx.settings.ptSlabs, state, ctx.to)
      if (!slabs) hold('NO_RATE', `No professional-tax slabs for ${state} on ${formatDate(ctx.to)} - a State without it gets a nil slab (Payroll › Statutory settings)`)
      else {
        const gendered = slabs.some((s) => s.gender !== null)
        if (gendered && !person.gender) hold('NO_RATE', `Gender missing - ${state} has professional-tax slabs by gender`)
        else {
          const own = slabs.filter((s) => s.gender === person.gender)
          const pick = own.length ? own : slabs.filter((s) => s.gender === null)
          const whole = Math.floor(gross / 100)
          const slab = pick.find((s) => s.wagesFrom <= whole && (s.wagesTo === null || whole <= s.wagesTo))
          if (!slab) hold('NO_RATE', `No professional-tax slab of ${state} covers this month's gross`)
          else {
            const amount = slab.specialMonth === month ? slab.specialAmount! : slab.amount
            if (amount > 0) add('PROFESSIONAL_TAX', amount, rupees(gross))
          }
        }
      }
      const lwf = statutoryService.lwfOn(ctx.settings.lwf, state, ctx.to)
      if (!lwf) hold('NO_RATE', `No labour welfare fund row for ${state} on ${formatDate(ctx.to)} - a State without it gets a nil row (Payroll › Statutory settings)`)
      else if (!lwf.months.length || lwf.months.includes(month)) {
        if (lwf.employeeAmount > 0) add('LWF_EMPLOYEE', lwf.employeeAmount, null)
        if (lwf.employerAmount > 0) add('LWF_EMPLOYER', lwf.employerAmount, null)
      }
    }
  }

  // --- Income tax (TDS) - never for an earlier month worked out again (arrears are taxed in the month they are paid) ---
  const role = (id: number) => ctx.components.get(id)?.statutoryRole ?? null
  const typedTax = person.deductionInputs.filter((d) => role(d.salaryComponentId) === 'INCOME_TAX')
  if (ctx.arrears) {
    // (nothing)
  } else if (typedTax.length) {
    add('INCOME_TAX', rupees(typedTax.reduce((sum, d) => sum + toPaise(d.amount), 0)), null)
  } else if (consultant) {
    hold('TAX_TO_TYPE', "A consultant's TDS is typed (the fee rate - your CA confirms): add an Income tax input")
  } else {
    // (the arrears paid now are this month's income - one-off, not projected over the months left)
    const taxRoleSum = (taxRole: TaxRole) => person.earnings.reduce((sum, e) => (ctx.components.get(e.salaryComponentId)?.taxRole === taxRole ? sum + toPaise(e.amount) : sum), 0)
    // the employee's own statutory deductions of this month, as worked out above (a head may take them in by itself)
    const byRole: Partial<Record<StatutoryRole, number>> = {}
    for (const l of lines) {
      const component = ctx.components.get(l.salaryComponentId)
      if (component?.kind === 'DEDUCTION' && component.statutoryRole) byRole[component.statutoryRole] = (byRole[component.statutoryRole] ?? 0) + toPaise(l.amount)
    }
    const tds = yearTax(
      person,
      ctx.settings,
      taxYearOf(ctx.payMonth),
      ctx.payMonth,
      {
        taxable: sumOf('taxable') + toPaise(person.arrears?.taxable ?? 0) + toPaise(person.loans?.taxableBenefit ?? 0),
        rentAllowance: taxRoleSum('HOUSE_RENT_ALLOWANCE') + toPaise(person.arrears?.rentAllowance ?? 0),
        rentSalary: taxRoleSum('HOUSE_RENT_SALARY') + toPaise(person.arrears?.rentSalary ?? 0),
        byRole,
      },
      person.tax.regime,
      { offCycle: ctx.offCycle },
    )
    if ('hold' in tds) hold(tds.hold, tds.note)
    else {
      taxSheet = tds.sheet
      if (tds.sheet.monthly > 0) add('INCOME_TAX', tds.sheet.monthly, tds.sheet.taxableIncome)
    }
  }

  // --- Other deductions typed for the month (canteen...) ---
  const other = new Map<number, number>()
  for (const d of person.deductionInputs) {
    if (role(d.salaryComponentId) === null) other.set(d.salaryComponentId, (other.get(d.salaryComponentId) ?? 0) + toPaise(d.amount))
  }
  for (const [salaryComponentId, paise] of other) lines.push({ salaryComponentId, amount: rupees(paise), base: null })

  // Arrears are tested when paid. A historical recalculation only supplies the signed difference lines.
  let recoveryRoomPaise = 0
  const deducted = lines.reduce((sum, l) => (ctx.components.get(l.salaryComponentId)?.kind === 'DEDUCTION' ? sum + toPaise(l.amount) : sum), 0) + toPaise(person.arrears?.deducted ?? 0)
  if (!ctx.arrears && !ctx.taxForecast && !holds.size && (deducted > 0 || person.hasRecovery)) {
    // (the share in force on the pay period's last day)
    const share = statutoryService.valueOn(rates, 'WAGES_MIN_SHARE', ctx.to)
    const { limit, missing } = deductionLimit([...person.earnings, ...(person.arrearLines ?? [])], lines, ctx.components, share ?? 0)
    if (share === null) hold('NO_RATE', `Not in force on ${formatDate(ctx.to)}: ${NAMES.WAGES_MIN_SHARE} (Payroll › Statutory settings)`)
    else if (missing) hold('NO_RATE', 'Set the statutory wage classification for the earnings in Salaries › Salary components')
    else if (deducted > limit) {
      hold('OVER_HALF', 'The deductions are more than half of statutory wages (Code on Wages) - reduce an input')
    } else recoveryRoomPaise = Math.max(0, limit - deducted)
  }

  return { heldFor: [...holds], notes, lines: holds.size ? [] : lines, taxSheet, recoveryRoomPaise }
}

// --- The tax of the year (stage 4; the regimes, the claims and the house rent: stage 7, the user 2026-12-04) ---

// What a month gave, or is expected to give, in paise
export type MonthFigures = { taxable: number; rentAllowance: number; rentSalary: number; byRole: Partial<Record<StatutoryRole, number>> }

// How the year's tax is worked out, for the pay run and for the tax sheet employees and HR see - amounts in rupees.
// A month is OPENING (inside the opening figures typed for the year), PAID (a pay run's own lines), THIS (the month being
// worked out), ESTIMATE (employed, no figures yet: counted at the monthly salary) or NONE (not employed).
export type TaxSheet = {
  regime: TaxRegime
  taxYearFrom: Date
  months: { month: Date; kind: 'OPENING' | 'PAID' | 'THIS' | 'ESTIMATE' | 'NONE'; taxable: number | null; tds: number | null }[]
  // the opening figures typed for the year, when there are any
  opening: { throughPayMonth: Date; taxableIncome: number; taxDeducted: number } | null
  // the year's salary income: what is known + this month + the months left at the monthly salary
  income: number
  standardDeduction: number
  // each claim head of the regime: typed by the employee, taken from the pay runs, the head's limit and what counts
  heads: { headId: number; name: string; kind: TaxClaimKind; limit: number | null; declared: number; fromPayroll: number; counted: number }[]
  claimed: number
  taxableIncome: number
  slabTax: number
  rebate: number
  cess: number
  noPanMinApplied: boolean
  yearTax: number
  deducted: number
  remaining: number
  // this month and the months after it the person is employed in; 0 = no month left to deduct in
  monthsLeft: number
  monthly: number
}

// The year's tax of a person for one regime: the year's tax on the projected taxable salary - what is known of the tax
// year (opening figures, the runs' lines) + the month in work + the months left at the current monthly salary - less the
// standard deduction and the claims of the regime, and what it leaves to deduct in the month in work (`asOf`) and each
// month after it. A month of the tax year with no figures (not in the opening figures, no run counted) while employed is
// counted at the current monthly salary with no tax deducted - never as nothing. The months left stop at a known leaving
// date. `asOf` null = no month in work (the year is over, or the person left): nothing is projected, nothing left to take.
// Rules that sit here and not in a setting, for the CA to confirm (BACKLOG item 31): the rebate's marginal relief is the
// new regime's only; the senior citizens' slabs go by the age reached by 31 March of the tax year; the months inside the
// opening figures are taken as typed (no rent exemption or pay-run amounts for them).
export type TaxPerson = Pick<Person, 'dateOfBirth' | 'dateOfJoining' | 'dateOfLeaving' | 'hasPan' | 'opening' | 'earlier' | 'tax' | 'monthlyTaxable' | 'monthlyRentAllowance' | 'monthlyRentSalary'>
export function yearTax(person: TaxPerson, settings: Settings, taxYearFrom: Date, asOf: Date | null, thisMonth: MonthFigures | null, regime: TaxRegime = person.tax.regime, options: { offCycle?: boolean } = {}): { sheet: TaxSheet } | { hold: PayHold; note: string } {
  const v = (parameter: StatutoryParameter) => statutoryService.valueOn(settings.rates, parameter, taxYearFrom)
  const old = regime === 'OLD'
  const hasPan = person.hasPan ?? true
  const names = {
    standard: old ? 'TAX_OLD_STANDARD_DEDUCTION' : 'TAX_STANDARD_DEDUCTION',
    rebateLimit: old ? 'TAX_OLD_REBATE_INCOME_LIMIT' : 'TAX_REBATE_INCOME_LIMIT',
    rebateMax: old ? 'TAX_OLD_REBATE_MAX' : 'TAX_REBATE_MAX',
    cess: 'TAX_CESS_RATE',
    surcharge: 'TAX_SURCHARGE_FROM',
  } as const
  const params = { standard: v(names.standard), rebateLimit: v(names.rebateLimit), rebateMax: v(names.rebateMax), cess: v(names.cess), surcharge: v(names.surcharge) }
  const yearEnd = new Date(Date.UTC(taxYearFrom.getUTCFullYear() + 1, 2, 31))
  const slabs = statutoryService.taxSlabsFor(settings.taxSlabs, regime, taxYearFrom, person.dateOfBirth ? yearsOld(person.dateOfBirth, yearEnd) : 0)
  const absent = (Object.entries(params) as [keyof typeof params, number | null][]).filter(([, value]) => value === null).map(([key]) => NAMES[names[key]]!)
  if (!slabs) absent.unshift(`the ${old ? 'old' : 'new'}-regime slabs`)

  // the claim heads of the tax year that count in this regime; the rent rule only when the person declared rent
  const heads = settings.claimHeads.filter((h) => h.fromTaxYear <= taxYearFrom && (h.toTaxYear === null || h.toTaxYear >= taxYearFrom) && (old || h.newRegimeToo))
  const rentHead = person.tax.rents.length ? heads.find((h) => h.kind === 'HOUSE_RENT') : undefined
  const rentRule = { listed: v('TAX_RENT_LISTED_CITY_PERCENT'), other: v('TAX_RENT_OTHER_CITY_PERCENT'), over: v('TAX_RENT_OVER_SALARY_PERCENT') }
  if (rentHead) {
    if (rentRule.listed === null) absent.push(NAMES.TAX_RENT_LISTED_CITY_PERCENT!)
    if (rentRule.other === null) absent.push(NAMES.TAX_RENT_OTHER_CITY_PERCENT!)
    if (rentRule.over === null) absent.push(NAMES.TAX_RENT_OVER_SALARY_PERCENT!)
  }
  if (absent.length) return { hold: 'NO_RATE', note: `Not set for the tax year from ${formatDate(taxYearFrom)}: ${absent.join(', ')} (Payroll › Statutory settings)` }

  const monthly: MonthFigures = { taxable: toPaise(person.monthlyTaxable), rentAllowance: toPaise(person.monthlyRentAllowance), rentSalary: toPaise(person.monthlyRentSalary), byRole: thisMonth?.byRole ?? {} }
  const employedIn = (monthStart: Date) => {
    const monthEnd = new Date(Date.UTC(monthStart.getUTCFullYear(), monthStart.getUTCMonth() + 1, 0))
    return person.dateOfJoining <= monthEnd && (person.dateOfLeaving === null || person.dateOfLeaving >= monthStart)
  }
  const share = (paise: number, percent: number) => Math.round((paise * units(percent)) / 1_000_000)
  let income = person.opening ? person.opening.taxableIncome * 100 : 0
  let deducted = person.opening ? person.opening.taxDeducted * 100 : 0
  let monthsLeft = 0
  let rentPaid = 0
  let rentExempt = 0
  const roleTotals: Partial<Record<StatutoryRole, number>> = {}
  const months: TaxSheet['months'] = []
  for (let i = 0; i < 12; i++) {
    const m = new Date(Date.UTC(taxYearFrom.getUTCFullYear(), 3 + i, 1))
    if (person.opening && m <= person.opening.throughPayMonth) {
      // (opening figures that cover the month in work replace its income - it is still a month to deduct in; an off-cycle
      // payout in the cutover month still adds its own taxable income on top of opening regular figures)
      if (asOf && thisMonth && m.getTime() === asOf.getTime()) {
        monthsLeft += 1
        if (options.offCycle) income += thisMonth.taxable
      }
      months.push({ month: m, kind: 'OPENING', taxable: null, tds: null })
      continue
    }
    const earlier = person.earlier.get(monthKey(m))
    let figures: MonthFigures
    let kind: TaxSheet['months'][number]['kind']
    let tds: number | null = null
    if (asOf && thisMonth && m.getTime() === asOf.getTime()) {
      if (earlier?.workedOut && earlier.taxableUnverified) return { hold: 'TAX_TO_TYPE', note: 'An earlier run has no saved taxable-pay classification. Enter verified opening tax figures covering that month or type the reviewed Income tax input.' }
      const addExpectedRegular = !!options.offCycle && (!earlier?.workedOut || earlier.offCycleOnly) && employedIn(m)
      const byRole: Partial<Record<StatutoryRole, number>> = { ...thisMonth.byRole }
      for (const [role, amount] of Object.entries(earlier?.byRole ?? {}) as [StatutoryRole, number][]) {
        byRole[role] = (byRole[role] ?? 0) + toPaise(amount)
      }
      figures = {
        taxable: thisMonth.taxable + (earlier?.workedOut ? toPaise(earlier.taxable) : 0) + (addExpectedRegular ? monthly.taxable : 0),
        rentAllowance: thisMonth.rentAllowance + (earlier?.workedOut ? toPaise(earlier.rentAllowance ?? 0) : 0) + (addExpectedRegular ? monthly.rentAllowance : 0),
        rentSalary: thisMonth.rentSalary + (earlier?.workedOut ? toPaise(earlier.rentSalary ?? 0) : 0) + (addExpectedRegular ? monthly.rentSalary : 0),
        byRole,
      }
      kind = 'THIS'
      if (earlier?.workedOut) {
        tds = toPaise(earlier.tds)
        deducted += tds
      }
      monthsLeft += 1
    } else if (earlier?.workedOut) {
      if (earlier.taxableUnverified) return { hold: 'TAX_TO_TYPE', note: 'An earlier run has no saved taxable-pay classification. Enter verified opening tax figures covering that month or type the reviewed Income tax input.' }
      const estimateSalary = !!asOf && earlier.offCycleOnly === true && employedIn(m)
      figures = {
        taxable: toPaise(earlier.taxable) + (estimateSalary ? monthly.taxable : 0),
        rentAllowance: toPaise(earlier.rentAllowance ?? 0) + (estimateSalary ? monthly.rentAllowance : 0),
        rentSalary: toPaise(earlier.rentSalary ?? 0) + (estimateSalary ? monthly.rentSalary : 0),
        byRole: Object.fromEntries(Object.entries(earlier.byRole ?? {}).map(([role, amount]) => [role, toPaise(amount)])),
      }
      kind = estimateSalary ? 'ESTIMATE' : 'PAID'
      if (estimateSalary && asOf && m > asOf) monthsLeft += 1
      tds = toPaise(earlier.tds)
      deducted += tds
    } else if (employedIn(m)) {
      figures = monthly
      kind = 'ESTIMATE'
      if (asOf && m > asOf) monthsLeft += 1
    } else {
      months.push({ month: m, kind: 'NONE', taxable: null, tds: null })
      continue
    }
    income += figures.taxable
    for (const [role, amount] of Object.entries(figures.byRole) as [StatutoryRole, number][]) roleTotals[role] = (roleTotals[role] ?? 0) + amount
    // the exempt part of the house rent allowance, for a month the declared rent covers
    const rent = rentHead ? person.tax.rents.find((r) => r.fromMonth <= m && m <= r.toMonth) : undefined
    if (rent) {
      rentPaid += rent.monthlyRent * 100
      rentExempt += Math.max(0, Math.min(figures.rentAllowance, rent.monthlyRent * 100 - share(figures.rentSalary, rentRule.over!), share(figures.rentSalary, rent.inListedCity ? rentRule.listed! : rentRule.other!)))
    }
    months.push({ month: m, kind, taxable: rupees(figures.taxable), tds: tds === null ? null : rupees(tds) })
  }

  // each head: what was typed, what the pay runs give it, and what counts within its limit
  const capped = (paise: number, limit: number | null) => (limit === null ? paise : Math.min(paise, limit * 100))
  const sheetHeads = heads.map((h) => {
    const fromPayroll = h.payrollRole ? Math.max(0, roleTotals[h.payrollRole] ?? 0) : 0
    const declared = h.kind === 'HOUSE_RENT' ? (h.id === rentHead?.id ? rentPaid : 0) : h.kind === 'AMOUNT' ? person.tax.claims.reduce((sum, c) => (c.headId === h.id ? sum + c.amount * 100 : sum), 0) : 0
    const counted = capped(h.kind === 'HOUSE_RENT' ? (h.id === rentHead?.id ? rentExempt : 0) : declared + fromPayroll, h.yearlyLimit)
    return { headId: h.id, name: h.name, kind: h.kind, limit: h.yearlyLimit, declared: rupees(declared), fromPayroll: rupees(fromPayroll), counted: rupees(counted), paise: counted }
  })
  const claimed = Math.min(Math.max(0, income), sheetHeads.reduce((sum, h) => sum + h.paise, 0))

  const taxable = Math.max(0, Math.floor((income - claimed) / 100) - params.standard!)
  if (taxable > params.surcharge!) return { hold: 'TAX_TO_TYPE', note: "The projected taxable income is above the surcharge limit - type the month's TDS as an Income tax input" }
  const onSlabs = slabTax(slabs!, taxable)
  // the rebate (Income-tax Act 2025 s.156) up to its limit; in the new regime also the marginal relief just above it: the
  // tax never exceeds the income above the limit
  let tax = onSlabs
  if (taxable <= params.rebateLimit!) tax = Math.max(0, tax - params.rebateMax! * 100)
  else if (!old) tax = Math.min(tax, (taxable - params.rebateLimit!) * 100)
  const cess = (tax * units(params.cess!)) / 1_000_000
  let yearTaxPaise = tax + cess
  let noPanMinApplied = false
  // s.206AA: apply missing-PAN minimum TDS % only when annual regular taxable income yields regular tax > 0
  if (!hasPan && yearTaxPaise > 0) {
    const noPanMinRate = v('TAX_NO_PAN_MIN_RATE')
    if (noPanMinRate === null) return { hold: 'NO_RATE', note: `Not set for the tax year from ${formatDate(taxYearFrom)}: ${NAMES.TAX_NO_PAN_MIN_RATE} (Payroll › Statutory settings)` }
    const floorTaxPaise = (taxable * 100 * units(noPanMinRate)) / 1_000_000
    if (floorTaxPaise > yearTaxPaise) {
      yearTaxPaise = floorTaxPaise
      noPanMinApplied = true
    }
  }
  const remaining = Math.max(0, yearTaxPaise - deducted)
  return {
    sheet: {
      regime,
      taxYearFrom,
      months,
      opening: person.opening,
      income: rupees(income),
      standardDeduction: params.standard!,
      heads: sheetHeads.map(({ paise: _paise, ...h }) => h),
      claimed: rupees(claimed),
      taxableIncome: taxable,
      slabTax: rupees(Math.round(onSlabs)),
      rebate: rupees(Math.round(onSlabs - tax)),
      cess: rupees(Math.round(cess)),
      noPanMinApplied,
      yearTax: rupees(Math.round(yearTaxPaise)),
      deducted: rupees(deducted),
      remaining: rupees(Math.round(remaining)),
      monthsLeft,
      monthly: monthsLeft ? Math.floor((2 * remaining + 100 * monthsLeft) / (200 * monthsLeft)) : 0,
    },
  }
}

// What the settings of a tax year still lack before the old regime, or the house-rent rule, can be worked out (their
// names, for a message). A choice that would only get the person's pay held is refused instead (the user, 2026-12-04):
// the old regime is not chosen, and rent not declared, until these figures are entered. The old regime needs its
// standard deduction, rebate and the slabs for everyone (a set from age 0); the rent rule its three percentages.
export function taxSettingsMissing(settings: Settings, taxYearFrom: Date) {
  const absent = (parameters: readonly StatutoryParameter[]) => parameters.filter((p) => statutoryService.valueOn(settings.rates, p, taxYearFrom) === null).map((p) => NAMES[p] ?? p)
  return {
    oldRegime: [...(statutoryService.taxSlabsFor(settings.taxSlabs, 'OLD', taxYearFrom) ? [] : ['the old-regime slabs']), ...absent(['TAX_OLD_STANDARD_DEDUCTION', 'TAX_OLD_REBATE_INCOME_LIMIT', 'TAX_OLD_REBATE_MAX'])],
    rent: absent(['TAX_RENT_LISTED_CITY_PERCENT', 'TAX_RENT_OTHER_CITY_PERCENT', 'TAX_RENT_OVER_SALARY_PERCENT']),
  }
}

// The month's TDS on this month's taxable earnings alone (paise) - the amount and the taxable income it is worked out on
export function monthlyTds(person: Person, ctx: Context, thisMonthTaxable: number): { amount: number; base: number } | { hold: PayHold; note: string } {
  const result = yearTax(person, ctx.settings, taxYearOf(ctx.payMonth), ctx.payMonth, { taxable: thisMonthTaxable, rentAllowance: 0, rentSalary: 0, byRole: {} })
  return 'hold' in result ? result : { amount: result.sheet.monthly, base: result.sheet.taxableIncome }
}
