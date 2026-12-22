import { describe, expect, it } from 'vitest'
import type { StatutoryParameter, StatutoryRole } from '#core/db/prisma'
import * as statutoryService from '../statutory/statutory.service.js'
import { earlierMonthsOf, esicPeriodStart, monthlyTds, slabTax, taxSettingsMissing, taxYearOf, workOutDeductions, yearTax, type ComponentInfo, type Context, type Person } from './deductions.service.js'

// The deductions of payroll stage 4 (the user, 2026-11-27) - with MADE-UP rates and slabs: nothing here is a real rate.

const d = (text: string) => new Date(`${text}T00:00:00Z`)
// components: earnings 1 Basic (PF wage), 2 HRA, 3 Incentive (not taxable); deductions and employer contributions by role
const BASIC = 1
const HRA = 2
const BONUS = 3
const CANTEEN = 30
const ROLES: StatutoryRole[] = ['PF_EMPLOYEE', 'ESIC_EMPLOYEE', 'PROFESSIONAL_TAX', 'LWF_EMPLOYEE', 'INCOME_TAX', 'PF_EMPLOYER', 'EPS', 'EDLI', 'ESIC_EMPLOYER', 'LWF_EMPLOYER']
const roleId = (role: StatutoryRole) => 100 + ROLES.indexOf(role)
const EMPLOYEE_ROLES = new Set<StatutoryRole>(['PF_EMPLOYEE', 'ESIC_EMPLOYEE', 'PROFESSIONAL_TAX', 'LWF_EMPLOYEE', 'INCOME_TAX'])
const components = new Map<number, ComponentInfo>([
  // (for the house-rent rule: Basic is the "salary", HRA the allowance)
  [BASIC, { kind: 'EARNING', pfWage: true, esiWage: true, taxable: true, statutoryRole: null, taxRole: 'HOUSE_RENT_SALARY', wageClassification: 'WAGE' }],
  [HRA, { kind: 'EARNING', pfWage: false, esiWage: true, taxable: true, statutoryRole: null, taxRole: 'HOUSE_RENT_ALLOWANCE', wageClassification: 'WAGE' }],
  [BONUS, { kind: 'EARNING', pfWage: false, esiWage: false, taxable: false, statutoryRole: null, taxRole: null, wageClassification: 'ADD_BACK' }],
  [CANTEEN, { kind: 'DEDUCTION', pfWage: false, esiWage: false, taxable: false, statutoryRole: null, taxRole: null, wageClassification: null }],
  ...ROLES.map((role): [number, ComponentInfo] => [roleId(role), { kind: EMPLOYEE_ROLES.has(role) ? 'DEDUCTION' : 'EMPLOYER_CONTRIBUTION', pfWage: false, esiWage: false, taxable: false, statutoryRole: role, taxRole: null, wageClassification: null }]),
])

// made-up values, from 1 Jan 2089 (tax values from 1 April 2090)
const rate = (parameter: StatutoryParameter, value: number, from = '2089-01-01') => ({ id: 0, parameter, effectiveFrom: d(from), value, reference: 'made up', createdAt: d(from), createdById: 0, updatedAt: d(from), updatedById: 0 })
const RATES = [
  rate('PF_EMPLOYEE_RATE', 10),
  rate('PF_EMPLOYER_RATE', 10),
  rate('EPS_RATE', 7),
  rate('EDLI_RATE', 1),
  rate('PF_WAGE_CEILING', 10000),
  rate('EPS_AGE_LIMIT', 50),
  rate('ESIC_EMPLOYEE_RATE', 1),
  rate('ESIC_EMPLOYER_RATE', 3),
  rate('ESIC_WAGE_CEILING', 20000),
  rate('ESIC_WAGE_CEILING_DISABLED', 30000),
  // the wage rule (B1)
  rate('WAGES_MIN_SHARE', 50),
  rate('TAX_STANDARD_DEDUCTION', 50000, '2090-04-01'),
  rate('TAX_REBATE_INCOME_LIMIT', 500000, '2090-04-01'),
  rate('TAX_REBATE_MAX', 20000, '2090-04-01'),
  rate('TAX_CESS_RATE', 4, '2090-04-01'),
  rate('TAX_NO_PAN_MIN_RATE', 20, '2090-04-01'),
  rate('TAX_SURCHARGE_FROM', 5000000, '2090-04-01'),
  // the old regime and the house-rent rule (stage 7, the tax year) - made up as well
  rate('TAX_OLD_STANDARD_DEDUCTION', 30000, '2090-04-01'),
  rate('TAX_OLD_REBATE_INCOME_LIMIT', 250000, '2090-04-01'),
  rate('TAX_OLD_REBATE_MAX', 5000, '2090-04-01'),
  rate('TAX_RENT_LISTED_CITY_PERCENT', 50, '2090-04-01'),
  rate('TAX_RENT_OTHER_CITY_PERCENT', 40, '2090-04-01'),
  rate('TAX_RENT_OVER_SALARY_PERCENT', 10, '2090-04-01'),
]
const audit = { id: 0, reference: 'made up', createdAt: d('2090-01-01'), createdById: 0, updatedAt: d('2090-01-01'), updatedById: 0 }
const SETTINGS: statutoryService.Settings = {
  rates: RATES,
  ptSlabs: [
    { ...audit, stateCode: 'ZA', effectiveFrom: d('2089-01-01'), gender: null, wagesFrom: 0, wagesTo: 9999, amount: 0, specialMonth: null, specialAmount: null },
    { ...audit, stateCode: 'ZA', effectiveFrom: d('2089-01-01'), gender: null, wagesFrom: 10000, wagesTo: null, amount: 150, specialMonth: 2, specialAmount: 250 },
    { ...audit, stateCode: 'ZA', effectiveFrom: d('2089-01-01'), gender: 'FEMALE', wagesFrom: 0, wagesTo: 19999, amount: 0, specialMonth: null, specialAmount: null },
    { ...audit, stateCode: 'ZA', effectiveFrom: d('2089-01-01'), gender: 'FEMALE', wagesFrom: 20000, wagesTo: null, amount: 150, specialMonth: null, specialAmount: null },
  ],
  lwf: [{ ...audit, stateCode: 'ZA', effectiveFrom: d('2089-01-01'), employeeAmount: 5, employerAmount: 15, months: [6, 12] }],
  // made-up new-regime slabs: 0 up to 3 lakh, 10% to 6 lakh, 20% above
  taxSlabs: [
    { ...audit, regime: 'NEW', taxYearFrom: d('2090-04-01'), ageFrom: 0, incomeFrom: 0, incomeTo: 300000, ratePercent: 0 },
    { ...audit, regime: 'NEW', taxYearFrom: d('2090-04-01'), ageFrom: 0, incomeFrom: 300000, incomeTo: 600000, ratePercent: 10 },
    { ...audit, regime: 'NEW', taxYearFrom: d('2090-04-01'), ageFrom: 0, incomeFrom: 600000, incomeTo: null, ratePercent: 20 },
    // made-up old-regime slabs: 0 up to 2 lakh, 10% to 5 lakh, 20% above - and from 60 years: 0 up to 3 lakh
    { ...audit, regime: 'OLD', taxYearFrom: d('2090-04-01'), ageFrom: 0, incomeFrom: 0, incomeTo: 200000, ratePercent: 0 },
    { ...audit, regime: 'OLD', taxYearFrom: d('2090-04-01'), ageFrom: 0, incomeFrom: 200000, incomeTo: 500000, ratePercent: 10 },
    { ...audit, regime: 'OLD', taxYearFrom: d('2090-04-01'), ageFrom: 0, incomeFrom: 500000, incomeTo: null, ratePercent: 20 },
    { ...audit, regime: 'OLD', taxYearFrom: d('2090-04-01'), ageFrom: 60, incomeFrom: 0, incomeTo: 300000, ratePercent: 0 },
    { ...audit, regime: 'OLD', taxYearFrom: d('2090-04-01'), ageFrom: 60, incomeFrom: 300000, incomeTo: 500000, ratePercent: 10 },
    { ...audit, regime: 'OLD', taxYearFrom: d('2090-04-01'), ageFrom: 60, incomeFrom: 500000, incomeTo: null, ratePercent: 20 },
  ],
  // no claim heads unless a test sets them up
  claimHeads: [],
}
// made-up claim heads: investments (the employee's own PF counts inside its limit), professional tax paid (from the pay
// runs alone), house rent, and one that counts in the new regime too
const head = (id: number, extra: Partial<statutoryService.Settings['claimHeads'][number]>): statutoryService.Settings['claimHeads'][number] => ({
  ...audit,
  id,
  name: `Head ${id}`,
  fields: [],
  proofChecklist: [],
  kind: 'AMOUNT',
  yearlyLimit: null,
  payrollRole: null,
  newRegimeToo: false,
  help: null,
  fromTaxYear: d('2090-04-01'),
  toTaxYear: null,
  ...extra,
})
const INVESTMENTS = head(1, { yearlyLimit: 100000, payrollRole: 'PF_EMPLOYEE' })
const PT_PAID = head(2, { kind: 'PAYROLL_ONLY', payrollRole: 'PROFESSIONAL_TAX' })
const RENT = head(3, { kind: 'HOUSE_RENT' })
const PENSION = head(4, { yearlyLimit: 50000, newRegimeToo: true })
const withHeads = (...claimHeads: statutoryService.Settings['claimHeads']) => ({ settings: { ...SETTINGS, claimHeads } })

// the June 2090 run: 26 May - 25 June (31 days)
const ctx = (extra: Partial<Context> = {}): Context => ({
  from: d('2090-05-26'),
  to: d('2090-06-25'),
  payMonth: d('2090-06-01'),
  settings: SETTINGS,
  components,
  roleComponent: new Map(ROLES.map((role) => [role, roleId(role)])),
  ...extra,
})
const person = (extra: Partial<Person> = {}): Person => ({
  earnings: [{ salaryComponentId: BASIC, amount: 15000 }, { salaryComponentId: HRA, amount: 5000 }],
  deductionInputs: [],
  employmentType: 'PERMANENT',
  stateCode: 'ZA',
  monthlyTaxable: 20000,
  monthlyRentAllowance: 5000,
  monthlyRentSalary: 15000,
  tax: { regime: 'NEW', claims: [], rents: [] },
  dateOfBirth: d('2060-01-01'),
  gender: 'MALE',
  isPhysicallyDisabled: false,
  dateOfJoining: d('2085-01-01'),
  dateOfLeaving: null,
  statutory: { pfApplicable: true, pfOnFullWages: false, epsMember: true },
  salaries: [{ effectiveFrom: d('2085-01-01'), lines: [{ salaryComponentId: BASIC, monthlyAmount: 15000 }, { salaryComponentId: HRA, monthlyAmount: 5000 }] }],
  opening: null,
  earlier: new Map(),
  ...extra,
})
const byRole = (lines: { salaryComponentId: number; amount: number; base: number | null }[]) =>
  Object.fromEntries(lines.map((l) => [components.get(l.salaryComponentId)?.statutoryRole ?? l.salaryComponentId, [l.amount, l.base]]))

describe('looking a rate up', () => {
  it('a change inside a pay period is split by days', () => {
    // 10,000 until 16 June, 20,000 from 17 June: 22 days at the old, 9 at the new over 31 days
    const rates = [rate('PF_WAGE_CEILING', 10000), rate('PF_WAGE_CEILING', 20000, '2090-06-17')]
    expect(statutoryService.valueOver(rates, 'PF_WAGE_CEILING', d('2090-05-26'), d('2090-06-25'))).toBeCloseTo((10000 * 22 + 20000 * 9) / 31, 6)
    expect(statutoryService.valueOver(rates, 'PF_WAGE_CEILING', d('2088-12-20'), d('2089-01-10'))).toBeNull()
  })
  it('the tax year and the ESIC period of a pay month', () => {
    expect(taxYearOf(d('2090-03-01'))).toEqual(d('2089-04-01'))
    expect(taxYearOf(d('2090-04-01'))).toEqual(d('2090-04-01'))
    expect([esicPeriodStart(d('2090-04-01')), esicPeriodStart(d('2090-09-01')), esicPeriodStart(d('2090-10-01')), esicPeriodStart(d('2091-03-01'))]).toEqual([d('2090-04-01'), d('2090-04-01'), d('2090-10-01'), d('2090-10-01')])
  })
})

describe('PF', () => {
  it('on the PF wages up to the ceiling; the employer share split into EPS and EPF; EDLI on the capped wages', () => {
    const lines = byRole(workOutDeductions(person(), ctx()).lines)
    // Basic 15,000 capped at 10,000: employee 10% = 1,000; employer 10% = 1,000 of which EPS 7% = 700, EPF 300; EDLI 1%
    expect(lines).toMatchObject({ PF_EMPLOYEE: [1000, 10000], PF_EMPLOYER: [300, 10000], EPS: [700, 10000], EDLI: [100, 10000] })
  })
  it('on full wages with the joint option; no EPS past the age limit or outside the scheme', () => {
    expect(byRole(workOutDeductions(person({ statutory: { pfApplicable: true, pfOnFullWages: true, epsMember: true } }), ctx()).lines)).toMatchObject({ PF_EMPLOYEE: [1500, 15000], PF_EMPLOYER: [800, 15000], EPS: [700, 10000] })
    // 50 by 26 May 2090
    expect(byRole(workOutDeductions(person({ dateOfBirth: d('2040-01-01') }), ctx()).lines)).toMatchObject({ PF_EMPLOYER: [1000, 10000], EPS: [0, 0] })
    expect(byRole(workOutDeductions(person({ statutory: { pfApplicable: true, pfOnFullWages: false, epsMember: false } }), ctx()).lines)).toMatchObject({ EPS: [0, 0] })
  })
  it('none without "PF applicable"; a missing birth date or rate holds the person', () => {
    expect(byRole(workOutDeductions(person({ statutory: null }), ctx()).lines).PF_EMPLOYEE).toBeUndefined()
    expect(workOutDeductions(person({ dateOfBirth: null }), ctx())).toMatchObject({ heldFor: ['NO_RATE'], lines: [] })
    const noCeiling = workOutDeductions(person(), ctx({ settings: { ...SETTINGS, rates: RATES.filter((r) => r.parameter !== 'PF_WAGE_CEILING') } }))
    expect(noCeiling.heldFor).toEqual(['NO_RATE'])
    expect(noCeiling.notes[0]).toContain('the PF wage ceiling')
  })
})

describe('ESIC', () => {
  it('covered by the salary at the start of the ESIC period; each share rounded up on the earned ESI wages', () => {
    // ESI wages 20,000 a month on 1 April - within the ceiling; earned 20,000 (bonus not an ESI wage)
    const pay = person({ earnings: [...person().earnings, { salaryComponentId: BONUS, amount: 999 }] })
    expect(byRole(workOutDeductions(pay, ctx()).lines)).toMatchObject({ ESIC_EMPLOYEE: [200, 20000], ESIC_EMPLOYER: [600, 20000] })
    // 1% of 19,950.50 = 199.505 -> 200 (up)
    expect(byRole(workOutDeductions(person({ earnings: [{ salaryComponentId: BASIC, amount: 14950.5 }, { salaryComponentId: HRA, amount: 5000 }] }), ctx()).lines).ESIC_EMPLOYEE).toEqual([200, 19950.5])
  })
  it('an increment after 1 April keeps them covered until the period ends; above the ceiling on 1 April, never', () => {
    const raised = person({ salaries: [...person().salaries, { effectiveFrom: d('2090-05-01'), lines: [{ salaryComponentId: BASIC, monthlyAmount: 30000 }] }], earnings: [{ salaryComponentId: BASIC, amount: 30000 }] })
    expect(byRole(workOutDeductions(raised, ctx()).lines).ESIC_EMPLOYEE).toEqual([300, 30000])
    const high = person({ salaries: [{ effectiveFrom: d('2085-01-01'), lines: [{ salaryComponentId: BASIC, monthlyAmount: 25000 }] }] })
    expect(byRole(workOutDeductions(high, ctx()).lines).ESIC_EMPLOYEE).toBeUndefined()
    // a person with a disability: the higher ceiling
    expect(byRole(workOutDeductions({ ...high, isPhysicallyDisabled: true }, ctx()).lines).ESIC_EMPLOYEE).toBeDefined()
  })
  it('not for consultants or apprentices', () => {
    expect(byRole(workOutDeductions(person({ employmentType: 'APPRENTICE' }), ctx()).lines).ESIC_EMPLOYEE).toBeUndefined()
  })
})

describe('professional tax and LWF', () => {
  it('the slab by the earned gross, the special month, the slabs by gender', () => {
    expect(byRole(workOutDeductions(person(), ctx()).lines).PROFESSIONAL_TAX).toEqual([150, 20000])
    // (February 2090 is in the tax year of 2089, which has no slabs here: the TDS is typed)
    const february = ctx({ from: d('2090-01-26'), to: d('2090-02-25'), payMonth: d('2090-02-01') })
    expect(byRole(workOutDeductions(person({ deductionInputs: [{ salaryComponentId: roleId('INCOME_TAX'), amount: 100 }] }), february).lines).PROFESSIONAL_TAX).toEqual([250, 20000])
    const small = person({ earnings: [{ salaryComponentId: BASIC, amount: 9999.99 }] })
    expect(byRole(workOutDeductions(small, ctx()).lines).PROFESSIONAL_TAX).toBeUndefined()
    // a woman: her own slabs (nil below 20,000)
    expect(byRole(workOutDeductions(person({ gender: 'FEMALE', earnings: [{ salaryComponentId: BASIC, amount: 15000 }] }), ctx()).lines).PROFESSIONAL_TAX).toBeUndefined()
    expect(workOutDeductions(person({ gender: null }), ctx()).heldFor).toEqual(['NO_RATE'])
  })
  it('LWF only in its months', () => {
    expect(byRole(workOutDeductions(person(), ctx()).lines)).toMatchObject({ LWF_EMPLOYEE: [5, null], LWF_EMPLOYER: [15, null] })
    expect(byRole(workOutDeductions(person(), ctx({ from: d('2090-06-26'), to: d('2090-07-25'), payMonth: d('2090-07-01') })).lines).LWF_EMPLOYEE).toBeUndefined()
  })
  it('neither for a settlement whose leaver has no day in the pay period (stage 7)', () => {
    const lines = byRole(workOutDeductions(person(), ctx({ noDaysInPeriod: true })).lines)
    expect([lines.PROFESSIONAL_TAX, lines.LWF_EMPLOYEE, lines.LWF_EMPLOYER]).toEqual([undefined, undefined, undefined])
  })
  it('a State with no slabs, no work location or a location with no State holds; consultants pay neither', () => {
    expect(workOutDeductions(person({ stateCode: 'ZB' }), ctx()).heldFor).toEqual(['NO_RATE'])
    expect(workOutDeductions(person({ stateCode: undefined }), ctx()).heldFor).toEqual(['NO_WORK_LOCATION'])
    expect(workOutDeductions(person({ stateCode: null }), ctx()).heldFor).toEqual(['NO_RATE'])
    const consultant = workOutDeductions(person({ employmentType: 'CONSULTANT', statutory: null, deductionInputs: [{ salaryComponentId: roleId('INCOME_TAX'), amount: 2000 }] }), ctx())
    expect(byRole(consultant.lines)).toEqual({ INCOME_TAX: [2000, null] })
  })
})

describe('income tax (TDS)', () => {
  it('slab tax', () => {
    const slabs = SETTINGS.taxSlabs.filter((t) => t.regime === 'NEW')
    expect(slabTax(slabs, 250000)).toBe(0)
    // 10% of 3 lakh + 20% of 1 lakh
    expect(slabTax(slabs, 700000)).toBe(5000000)
  })
  it('the year\'s tax on the projected salary over the months left; the rebate and the marginal relief', () => {
    // 50,000 a month from April: 6 lakh - 50,000 standard = 5.5 lakh taxable -> 25,000 tax; above the 5 lakh limit, so
    // the marginal relief caps it at 50,000 - no change; +4% cess = 26,000; nothing deducted yet; June: 10 months left
    const p = person({ earnings: [{ salaryComponentId: BASIC, amount: 50000 }], monthlyTaxable: 50000, statutory: null, stateCode: 'ZA' })
    expect(monthlyTds(p, ctx(), 5_000_000)).toEqual({ amount: 2600, base: 550000 })
    // 40,000 a month: 4.8 lakh - 50,000 = 4.3 lakh <= 5 lakh: rebate up to 20,000 wipes the 13,000
    expect(monthlyTds(person({ monthlyTaxable: 40000 }), ctx(), 4_000_000)).toEqual({ amount: 0, base: 430000 })
    // marginal relief: 5.1 lakh taxable -> slab tax 21,000, capped at 10,000 above the limit -> 10,400 with cess
    const relief = monthlyTds(person({ monthlyTaxable: 46666.67 }), ctx(), toPaiseOf(46666.67))
    // 10,000 + 4% cess = 10,400 over the 10 months June - March
    expect(relief).toEqual({ amount: 1040, base: 510000 })
  })
  it('the opening figures and earlier months count; a month with no figures is counted at the salary, not as nothing', () => {
    const p = person({ monthlyTaxable: 50000, opening: { throughPayMonth: d('2090-04-01'), taxableIncome: 50000, taxDeducted: 1000 } })
    // April from the opening figures (1,000 deducted), May unknown -> 50,000, June 50,000, 9 months more: 6 lakh -> 26,000
    // with cess; left 25,000 over 10 months
    expect(monthlyTds(p, ctx(), 5_000_000)).toEqual({ amount: 2500, base: 550000 })
    const withMay = person({ monthlyTaxable: 50000, earlier: new Map([['2090-05', { taxable: 50000, tds: 3000, workedOut: true }]]) })
    // April unknown -> 50,000; May known with 3,000 deducted: 23,000 left over 10 months
    expect(monthlyTds(withMay, ctx(), 5_000_000)).toEqual({ amount: 2300, base: 550000 })
  })
  it('stops at a known leaving date', () => {
    // leaves in August: April - August = 2.5 lakh -> below the rebate: nothing
    expect(monthlyTds(person({ monthlyTaxable: 50000, dateOfLeaving: d('2090-08-20') }), ctx(), 5_000_000)).toEqual({ amount: 0, base: 200000 })
  })
  it('a typed TDS replaces it; a consultant without one holds; missing slabs or old-regime figures hold', () => {
    const typed = workOutDeductions(person({ deductionInputs: [{ salaryComponentId: roleId('INCOME_TAX'), amount: 1234 }] }), ctx())
    expect(byRole(typed.lines).INCOME_TAX).toEqual([1234, null])
    expect(typed.taxSheet).toBeNull()
    expect(workOutDeductions(person({ employmentType: 'CONSULTANT' }), ctx()).heldFor).toEqual(['TAX_TO_TYPE'])
    expect(workOutDeductions(person(), ctx({ settings: { ...SETTINGS, taxSlabs: [] } })).heldFor).toEqual(['NO_RATE'])
    // the old regime is worked out (stage 7) - it holds only while its own figures are missing
    const old = person({ tax: { regime: 'OLD', claims: [], rents: [] } })
    expect(workOutDeductions(old, ctx()).heldFor).toEqual([])
    const noOldStandard = workOutDeductions(old, ctx({ settings: { ...SETTINGS, rates: RATES.filter((r) => r.parameter !== 'TAX_OLD_STANDARD_DEDUCTION') } }))
    expect(noOldStandard.heldFor).toEqual(['NO_RATE'])
    expect(noOldStandard.notes.join()).toContain("the old regime's standard deduction")
    expect(workOutDeductions(old, ctx({ settings: { ...SETTINGS, taxSlabs: SETTINGS.taxSlabs.filter((t) => t.regime === 'NEW') } })).notes.join()).toContain('the old-regime slabs')
  })
})

describe('the tax year: regimes, claims and house rent (stage 7)', () => {
  // 50,000 a month (Basic 30,000 + HRA 20,000) from April, June in work: 6 lakh a year, 10 months left
  const paid = { earnings: [{ salaryComponentId: BASIC, amount: 30000 }, { salaryComponentId: HRA, amount: 20000 }], monthlyTaxable: 50000, monthlyRentAllowance: 20000, monthlyRentSalary: 30000, salaries: [{ effectiveFrom: d('2085-01-01'), lines: [{ salaryComponentId: BASIC, monthlyAmount: 30000 }, { salaryComponentId: HRA, monthlyAmount: 20000 }] }] }
  const old = (claims: { headId: number; amount: number }[] = [], rents: Person['tax']['rents'] = []) => ({ tax: { regime: 'OLD' as const, claims, rents } })

  it('the old regime has its own standard deduction, slabs and rebate - without the marginal relief', () => {
    // 6 lakh - 30,000 = 5.7 lakh: 10% of 3 lakh + 20% of 70,000 = 44,000, + 4% cess = 45,760 over 10 months
    expect(monthlyTds(person({ ...paid, ...old() }), ctx(), 5_000_000)).toEqual({ amount: 4576, base: 570000 })
    // 23,000 a month: 2.76 lakh - 30,000 = 2.46 lakh, within the rebate limit of 2.5 lakh: the 4,600 is wiped
    expect(monthlyTds(person({ monthlyTaxable: 23000, ...old() }), ctx(), 2_300_000)).toEqual({ amount: 0, base: 246000 })
    // 2.51 lakh taxable, just above the limit: the whole 5,100 is due (the new regime would cap it at the 1,000 above)
    expect(monthlyTds(person({ monthlyTaxable: 23000, ...old() }), ctx(), 2_800_000)).toEqual({ amount: 530, base: 251000 })
  })
  it("senior citizens' slabs go by the age reached in the tax year", () => {
    // 60 on 1 June 2090 -> the set from 60: 10% of 2 lakh + 20% of 70,000 = 34,000, + cess = 35,360
    expect(monthlyTds(person({ ...paid, ...old(), dateOfBirth: d('2030-06-01') }), ctx(), 5_000_000)).toEqual({ amount: 3536, base: 570000 })
    // 60 only on 1 April 2091, after the tax year: everyone's slabs
    expect(monthlyTds(person({ ...paid, ...old(), dateOfBirth: d('2031-04-01') }), ctx(), 5_000_000)).toEqual({ amount: 4576, base: 570000 })
    expect(statutoryService.taxSlabsFor(SETTINGS.taxSlabs, 'OLD', d('2090-04-01'), 75)?.[0]).toMatchObject({ ageFrom: 60, incomeTo: 300000 })
    expect(statutoryService.taxSlabsFor(SETTINGS.taxSlabs, 'NEW', d('2090-04-01'), 75)?.[0]).toMatchObject({ ageFrom: 0 })
  })
  it("typed claims count up to the head's limit, with what the head takes from the pay runs by itself", () => {
    const heads = withHeads(INVESTMENTS, PT_PAID, RENT, PENSION)
    // PF 1,000 a month (10% of the 10,000 ceiling) and professional tax 150 a month, for the 12 months: 12,000 and 1,800.
    // 60,000 typed + 12,000 PF = 72,000 under investments; 6 lakh - 73,800 - 30,000 = 4,96,200 -> 29,620 + 4% = 30,804.80
    const first = workOutDeductions(person({ ...paid, ...old([{ headId: 1, amount: 60000 }]) }), ctx(heads))
    expect(byRole(first.lines).INCOME_TAX).toEqual([3080, 496200])
    expect(first.taxSheet).toMatchObject({ regime: 'OLD', income: 600000, standardDeduction: 30000, claimed: 73800, taxableIncome: 496200, monthsLeft: 10, monthly: 3080 })
    expect(first.taxSheet!.heads).toEqual([
      { headId: 1, name: 'Head 1', kind: 'AMOUNT', limit: 100000, declared: 60000, fromPayroll: 12000, counted: 72000 },
      { headId: 2, name: 'Head 2', kind: 'PAYROLL_ONLY', limit: null, declared: 0, fromPayroll: 1800, counted: 1800 },
      { headId: 3, name: 'Head 3', kind: 'HOUSE_RENT', limit: null, declared: 0, fromPayroll: 0, counted: 0 },
      { headId: 4, name: 'Head 4', kind: 'AMOUNT', limit: 50000, declared: 0, fromPayroll: 0, counted: 0 },
    ])
    // 1,10,000 typed + 12,000 PF: capped at the 1 lakh limit -> 6 lakh - 1,01,800 - 30,000 = 4,68,200
    const capped = workOutDeductions(person({ ...paid, ...old([{ headId: 1, amount: 60000 }, { headId: 1, amount: 50000 }]) }), ctx(heads))
    expect(byRole(capped.lines).INCOME_TAX).toEqual([2789, 468200])
    // the new regime counts only the heads marked for it: the investments are left out, the pension up to its limit
    const inNew = workOutDeductions(person({ ...paid, tax: { regime: 'NEW', claims: [{ headId: 1, amount: 60000 }, { headId: 4, amount: 70000 }], rents: [] } }), ctx(heads))
    expect(inNew.taxSheet).toMatchObject({ regime: 'NEW', claimed: 50000, taxableIncome: 500000, monthly: 0 })
    expect(inNew.taxSheet!.heads.map((h) => h.headId)).toEqual([4])
    // a head that ended before the tax year, or starts after it, does not count
    const ended = workOutDeductions(person({ ...paid, ...old([{ headId: 1, amount: 60000 }]) }), ctx(withHeads({ ...INVESTMENTS, fromTaxYear: d('2080-04-01'), toTaxYear: d('2089-04-01') })))
    expect(ended.taxSheet).toMatchObject({ claimed: 0, taxableIncome: 570000 })
  })
  it('the exempt part of the house rent allowance: month by month the least of the allowance, the rent above a share of the salary, a share of the salary by the city', () => {
    const rent = (extra: Partial<Person['tax']['rents'][number]> = {}) => ({ fromMonth: d('2090-04-01'), toMonth: d('2091-03-01'), monthlyRent: 20000, inListedCity: true, ...extra })
    const tds = (p: Person, c = ctx(withHeads(RENT))) => monthlyTds(p, c, 5_000_000)
    // (monthlyTds counts this month's taxable pay alone - the allowance and salary of June come with workOutDeductions)
    const run = (rents: Person['tax']['rents'], extra: Partial<Person> = {}) => workOutDeductions(person({ ...paid, statutory: null, ...old([], rents), ...extra }), ctx(withHeads(RENT))).taxSheet!
    // listed city: least of 20,000 allowance, 20,000 - 10% of 30,000 = 17,000, 50% of 30,000 = 15,000 -> 15,000 x 12
    expect(run([rent()])).toMatchObject({ claimed: 180000, taxableIncome: 390000, monthly: 1976 })
    expect(run([rent()]).heads).toEqual([{ headId: 3, name: 'Head 3', kind: 'HOUSE_RENT', limit: null, declared: 240000, fromPayroll: 0, counted: 180000 }])
    // elsewhere: 40% of 30,000 = 12,000 a month
    expect(run([rent({ inListedCity: false })])).toMatchObject({ claimed: 144000 })
    // only the months the rent was paid in: July - March
    expect(run([rent({ fromMonth: d('2090-07-01') })])).toMatchObject({ claimed: 135000, taxableIncome: 435000, monthly: 2444 })
    // a month already paid counts as it was paid: May with an allowance of 10,000 only -> 10,000 for May
    const may = new Map([['2090-05', { taxable: 50000, tds: 0, workedOut: true, rentAllowance: 10000, rentSalary: 30000 }]])
    expect(run([rent()], { earlier: may })).toMatchObject({ claimed: 175000 })
    // a rent below the share of the salary gives nothing; the new regime never counts the rent
    expect(run([rent({ monthlyRent: 3000 })])).toMatchObject({ claimed: 0 })
    expect(tds(person({ ...paid, tax: { regime: 'NEW', claims: [], rents: [rent()] } }))).toEqual({ amount: 2600, base: 550000 })
    // rent declared but the rule's figures are missing: held, never guessed - only for someone who declared rent
    const noRule = ctx({ settings: { ...SETTINGS, claimHeads: [RENT], rates: RATES.filter((r) => r.parameter !== 'TAX_RENT_OVER_SALARY_PERCENT') } })
    expect(tds(person({ ...paid, ...old([], [rent()]) }), noRule)).toMatchObject({ hold: 'NO_RATE' })
    expect(tds(person({ ...paid, ...old() }), noRule)).toEqual({ amount: 4576, base: 570000 })
  })
  it('the tax sheet: the months, and a year with no month left to deduct in', () => {
    const sheet = workOutDeductions(person({ ...paid, statutory: null }), ctx()).taxSheet!
    expect(sheet.months.map((m) => m.kind)).toEqual(['ESTIMATE', 'ESTIMATE', 'THIS', ...Array(9).fill('ESTIMATE')])
    expect(sheet).toMatchObject({ income: 600000, taxableIncome: 550000, slabTax: 25000, rebate: 0, cess: 1000, yearTax: 26000, deducted: 0, remaining: 26000, monthsLeft: 10, monthly: 2600 })
    // the year as it was paid: every month from the runs, 2,000 deducted each - 2,000 was not taken, no month is left
    const months = new Map(Array.from({ length: 12 }, (_, i) => [`${i < 9 ? 2090 : 2091}-${String(((i + 3) % 12) + 1).padStart(2, '0')}`, { taxable: 50000, tds: 2000, workedOut: true }]))
    const over = yearTax(person({ earlier: months }), SETTINGS, d('2090-04-01'), null, null)
    expect(over).toMatchObject({ sheet: { income: 600000, yearTax: 26000, deducted: 24000, remaining: 2000, monthsLeft: 0, monthly: 0 } })
    expect('sheet' in over && over.sheet.months.every((m) => m.kind === 'PAID' && m.tds === 2000)).toBe(true)
  })
  it('what the settings of a tax year still lack for the old regime and for the rent rule', () => {
    expect(taxSettingsMissing(SETTINGS, d('2090-04-01'))).toEqual({ oldRegime: [], rent: [] })
    // the year before: nothing of income tax is entered yet
    expect(taxSettingsMissing(SETTINGS, d('2089-04-01'))).toEqual({
      oldRegime: ['the old-regime slabs', "the old regime's standard deduction", "the old regime's rebate income limit", "the old regime's largest rebate"],
      rent: ['the house-rent share of salary for a listed city', 'the house-rent share of salary elsewhere', 'the share of salary the rent must be above'],
    })
    // only senior citizens' slabs entered: the slabs for everyone are still missing
    const seniorOnly = { ...SETTINGS, taxSlabs: SETTINGS.taxSlabs.filter((t) => !(t.regime === 'OLD' && t.ageFrom === 0)) }
    expect(taxSettingsMissing(seniorOnly, d('2090-04-01')).oldRegime).toEqual(['the old-regime slabs'])
    expect(taxSettingsMissing({ ...SETTINGS, rates: RATES.filter((r) => r.parameter !== 'TAX_RENT_OTHER_CITY_PERCENT') }, d('2090-04-01')).rent).toEqual(['the house-rent share of salary elsewhere'])
  })
  it("the earlier months from the runs' lines: the rent allowance and salary, the employee's own deductions by role", () => {
    const line = (extra: Partial<Parameters<typeof earlierMonthsOf>[0][number]>) => ({ employeeId: 7, payMonth: d('2090-05-01'), amount: 0, kind: 'EARNING' as const, taxable: true, taxRole: null, loanBenefit: 0, statutoryRole: null, ...extra })
    const { earlierOf, unverified } = earlierMonthsOf([
      line({ amount: 30000, taxRole: 'HOUSE_RENT_SALARY' }),
      line({ amount: 20000, taxRole: 'HOUSE_RENT_ALLOWANCE' }),
      line({ amount: 4000, taxable: false }),
      line({ amount: 1000, kind: 'DEDUCTION', statutoryRole: 'PF_EMPLOYEE' }),
      line({ amount: 150, kind: 'DEDUCTION', statutoryRole: 'PROFESSIONAL_TAX' }),
      line({ amount: 2600, kind: 'DEDUCTION', statutoryRole: 'INCOME_TAX' }),
      line({ amount: 1000, kind: 'EMPLOYER_CONTRIBUTION', statutoryRole: 'PF_EMPLOYER' }),
    ])
    expect(unverified).toBe(false)
    expect(earlierOf.get(7)!.get('2090-05')).toEqual({ taxable: 50000, tds: 2600, workedOut: true, offCycleOnly: false, rentAllowance: 20000, rentSalary: 30000, taxableUnverified: false, byRole: { PF_EMPLOYEE: 1000, PROFESSIONAL_TAX: 150 } })
    // a line from before the classification snapshots is never counted - the caller is told
    expect(earlierMonthsOf([line({ kind: null, amount: 100 })])).toMatchObject({ unverified: true })
    const legacy = earlierMonthsOf([line({ amount: 100, taxable: null })])
    expect(legacy.earlierOf.get(7)?.get('2090-05')).toMatchObject({ taxableUnverified: true })
    const taxpayer = person({ earlier: legacy.earlierOf.get(7)! })
    expect(workOutDeductions(taxpayer, ctx()).heldFor).toContain('TAX_TO_TYPE')
    const withOpening = { ...taxpayer, opening: { throughPayMonth: d('2090-05-01'), taxableIncome: 100, taxDeducted: 0 } }
    expect(workOutDeductions(withOpening, ctx()).heldFor).not.toContain('TAX_TO_TYPE')
  })
})

describe('the limit and the rest', () => {
  it('typed deductions are taken as typed; all together at most half of the wages', () => {
    expect(byRole(workOutDeductions(person({ deductionInputs: [{ salaryComponentId: CANTEEN, amount: 300.5 }] }), ctx()).lines)[CANTEEN]).toEqual([300.5, null])
    const over = workOutDeductions(person({ deductionInputs: [{ salaryComponentId: CANTEEN, amount: 9000 }] }), ctx())
    expect(over).toMatchObject({ heldFor: ['OVER_HALF'], lines: [] })
  })
  it('adds back excess remuneration including signed arrears and employer PF, and rounds the limit down to a paisa', () => {
    const pay = person({
      statutory: null,
      esicCovered: false,
      earnings: [{ salaryComponentId: BASIC, amount: 1000 }, { salaryComponentId: BONUS, amount: 3000 }],
      arrearLines: [
        { salaryComponentId: BONUS, amount: -100 },
        { salaryComponentId: roleId('PF_EMPLOYER'), amount: 100.03 },
      ],
      hasRecovery: true,
    })
    const context = ctx({ noDaysInPeriod: true })
    // The 50% wage floor is ₹2,000.015, then deductions are capped at ₹1,000.00.
    const base = workOutDeductions(pay, context)
    expect(base).toMatchObject({ heldFor: [], recoveryRoomPaise: 100000 })
    const input = (amount: number) => ({ ...pay, deductionInputs: [{ salaryComponentId: CANTEEN, amount }] })
    expect(workOutDeductions(input(1000), context)).toMatchObject({ heldFor: [], recoveryRoomPaise: 0 })
    expect(workOutDeductions(input(1000.01), context).heldFor).toEqual(['OVER_HALF'])
  })

  // B1, the wage rule (approved by the user 2026-12-10): the share is a dated figure, never 50 in code
  it('works the wages out by the dated least share: wages, what is outside them and what is added back', () => {
    const lines = (basic: number, bonus: number) => [{ salaryComponentId: BASIC, amount: basic }, { salaryComponentId: BONUS, amount: bonus }]
    // Basic 1,000 is wages, the bonus 3,000 outside them: at 50% of the whole 4,000 the wages are 2,000 - 1,000 added back
    expect(statutoryService.codeWagesOf(lines(1000, 3000), components, 50)).toMatchObject({ wages: 100000, outside: 300000, whole: 400000, codeWagesMicro: 200000 * 1_000_000, addedBack: true, missing: false })
    // at 60%: 2,400
    expect(statutoryService.codeWagesOf(lines(1000, 3000), components, 60).codeWagesMicro).toBe(240000 * 1_000_000)
    // wages above the share: nothing added back
    expect(statutoryService.codeWagesOf(lines(3000, 1000), components, 50)).toMatchObject({ codeWagesMicro: 300000 * 1_000_000, addedBack: false })
  })
  it('limits the deductions by the share in force, and holds the person when none is', () => {
    const pay = person({ statutory: null, esicCovered: false, earnings: [{ salaryComponentId: BASIC, amount: 1000 }, { salaryComponentId: BONUS, amount: 3000 }], hasRecovery: true })
    const without = SETTINGS.rates.filter((r) => r.parameter !== 'WAGES_MIN_SHARE')
    // 60% of 4,000 = 2,400 of wages; the deductions at most half of them: 1,200
    expect(workOutDeductions(pay, ctx({ settings: { ...SETTINGS, rates: [...without, rate('WAGES_MIN_SHARE', 60)] }, noDaysInPeriod: true }))).toMatchObject({ heldFor: [], recoveryRoomPaise: 120000 })
    expect(workOutDeductions(pay, ctx({ settings: { ...SETTINGS, rates: without }, noDaysInPeriod: true }))).toMatchObject({ heldFor: ['NO_RATE'], notes: [expect.stringContaining('the least share of wages')] })
  })

  it('a statutory amount with no component carrying it holds the person', () => {
    const roles = new Map(ROLES.filter((r) => r !== 'EDLI').map((role) => [role, roleId(role)]))
    expect(workOutDeductions(person(), ctx({ roleComponent: roles })).heldFor).toEqual(['NO_COMPONENT'])
  })
})

describe('missing-PAN 20% TDS and off-cycle bonus/supplementary deductions', () => {
  it('enforces the missing-PAN minimum rate only when regular annual tax is above zero, and holds if unset', () => {
    // 50,000 a month -> 5,50,000 taxable; regular tax is 26,000 (~4.7%), so 20% floor raises annual tax to 1,10,000 -> 11,000/month over 10 months
    const taxableNoPan = person({ hasPan: false, earnings: [{ salaryComponentId: BASIC, amount: 50000 }], monthlyTaxable: 50000, statutory: null })
    const res = workOutDeductions(taxableNoPan, ctx())
    expect(res.heldFor).toEqual([])
    expect(res.taxSheet).toMatchObject({ yearTax: 110000, monthly: 11000, noPanMinApplied: true })
    expect(byRole(res.lines).INCOME_TAX).toEqual([11000, 550000])

    // Below rebate limit: regular tax is 0 -> missing-PAN floor does NOT apply (₹0 tax)
    const belowRebate = person({ hasPan: false, earnings: [{ salaryComponentId: BASIC, amount: 40000 }], monthlyTaxable: 40000, statutory: null })
    const zeroTax = workOutDeductions(belowRebate, ctx())
    expect(zeroTax.heldFor).toEqual([])
    expect(zeroTax.taxSheet).toMatchObject({ yearTax: 0, monthly: 0, noPanMinApplied: false })

    // The missing rate holds positive-tax calculations without PAN. A zero-tax result needs no minimum.
    const noRateCtx = ctx({ settings: { ...SETTINGS, rates: RATES.filter((r) => r.parameter !== 'TAX_NO_PAN_MIN_RATE') } })
    expect(workOutDeductions(belowRebate, noRateCtx)).toMatchObject({ heldFor: [], taxSheet: { yearTax: 0, noPanMinApplied: false } })
    expect(workOutDeductions(taxableNoPan, noRateCtx)).toMatchObject({ heldFor: ['NO_RATE'], notes: [expect.stringContaining('missing-PAN TDS minimum rate')] })
    expect(workOutDeductions(person({ hasPan: true, earnings: [{ salaryComponentId: BASIC, amount: 50000 }], monthlyTaxable: 50000, statutory: null }), noRateCtx).heldFor).toEqual([])
  })

  it('off-cycle BONUS / SUPPLEMENTARY skips PF, ESIC, PT, LWF while still computing TDS and the wage limit', () => {
    const offCycle = workOutDeductions(
      person({ earnings: [{ salaryComponentId: BASIC, amount: 50000 }], monthlyTaxable: 50000 }),
      ctx({ offCycle: true }),
    )
    expect(offCycle.heldFor).toEqual([])
    const map = byRole(offCycle.lines)
    expect(map.PF_EMPLOYEE).toBeUndefined()
    expect(map.PF_EMPLOYER).toBeUndefined()
    expect(map.ESIC_EMPLOYEE).toBeUndefined()
    expect(map.PROFESSIONAL_TAX).toBeUndefined()
    expect(map.LWF_EMPLOYEE).toBeUndefined()
    expect(map.INCOME_TAX).toBeDefined()

    // Code on Wages 50% cap still applies on off-cycle runs
    const overCap = workOutDeductions(
      person({ earnings: [{ salaryComponentId: BASIC, amount: 10000 }], deductionInputs: [{ salaryComponentId: CANTEEN, amount: 6000 }], monthlyTaxable: 0 }),
      ctx({ offCycle: true }),
    )
    expect(overCap.heldFor).toEqual(['OVER_HALF'])
  })

  it('accumulates same-month regular and bonus earnings & TDS accurately without double counting or dropping regular salary', () => {
    // Same month (June 2090): REGULAR run already worked out 50,000 & deducted 2,600 TDS; now BONUS pays extra 50,000 taxable in June
    const line = (extra: Partial<Parameters<typeof earlierMonthsOf>[0][number]>) => ({ employeeId: 1, runKind: 'REGULAR' as const, payMonth: d('2090-06-01'), amount: 0, kind: 'EARNING' as const, taxable: true, taxRole: null, loanBenefit: 0, statutoryRole: null, ...extra })
    const { earlierOf } = earlierMonthsOf([line({ amount: 50000 }), line({ amount: 2600, kind: 'DEDUCTION', statutoryRole: 'INCOME_TAX' })])
    const afterRegular = workOutDeductions(
      person({ earnings: [{ salaryComponentId: BASIC, amount: 50000 }], monthlyTaxable: 50000, statutory: null, earlier: earlierOf.get(1)! }),
      ctx({ offCycle: true }),
    )
    // Total annual taxable = 6,50,000 - 50,000 = 6,00,000; new regime slabs (0..3L 0%, 3..6L 10%) = 30,000 + 4% cess = 31,200; deducted 2,600 = 28,600 over 10 months -> 2,860
    expect(afterRegular.taxSheet).toMatchObject({ income: 650000, taxableIncome: 600000, deducted: 2600, monthly: 2860 })
  })

  it('adds an off-cycle payout to projected regular salary until the month has a salary-bearing run', () => {
    const bonus = { employeeId: 1, runKind: 'BONUS' as const, payMonth: d('2090-05-01'), amount: 20000, kind: 'EARNING' as const, taxable: true, taxRole: null, loanBenefit: 0, statutoryRole: null }
    const salary = { ...bonus, runKind: 'REGULAR' as const, amount: 45000 }
    const compute = (lines: Parameters<typeof earlierMonthsOf>[0]) => workOutDeductions(
      person({ earnings: [{ salaryComponentId: BASIC, amount: 50000 }], monthlyTaxable: 50000, statutory: null, earlier: earlierMonthsOf(lines).earlierOf.get(1)! }),
      ctx(),
    ).taxSheet
    expect(compute([bonus])).toMatchObject({ income: 620000 })
    expect(compute([bonus])?.months[1]).toMatchObject({ kind: 'ESTIMATE', taxable: 70000 })
    expect(compute([salary, bonus])).toMatchObject({ income: 615000 })
    expect(compute([bonus, salary])?.months[1]).toMatchObject({ kind: 'PAID', taxable: 65000 })
  })

})

function toPaiseOf(rupees: number) {
  return Math.round(rupees * 100)
}
