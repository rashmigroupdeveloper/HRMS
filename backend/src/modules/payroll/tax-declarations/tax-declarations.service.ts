import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { ALL_OF_GROUP, assertGroupWide, levelOver, wholeCompanyScopeOf } from '#core/auth/scope'
import { encrypt, last4 } from '#core/crypto/encryption'
import { prisma, type DbClient, type StatutoryRole, type TaxRegime } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { salaryComponentsService, workLocationsService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import * as deductionsRepository from '../deductions/deductions.repository.js'
import * as deductionsService from '../deductions/deductions.service.js'
import * as peopleService from '../people/people.service.js'
import * as statutoryService from '../statutory/statutory.service.js'
import * as openingsService from '../tax-openings/tax-openings.service.js'
import * as taxDeclarationsRepository from './tax-declarations.repository.js'
import type { DeclarationInput, ListInput, SaveYearSettingInput } from './tax-declarations.schema.js'

// Payroll stage 7, the tax year, part 1 (approved by the user 2026-12-04): the regime of each tax year, what employees
// declare, and the tax sheet.
// - The regime: NEW unless the employee chooses OLD (Income-tax Act 2025 s.202) - chosen by the employee in the period HR
//   opens for the tax year (TaxYearSetting, one for every company; a joiner of the year for some days from joining), then
//   locked: only HR changes it, with a reason. No period set = nobody chooses.
// - The declaration: lines with amounts under the claim heads HR / the CA set up (payroll/statutory), and the rent paid
//   (the landlord's PAN stored encrypted). It counts in the monthly TDS from the next "Work out pay" - at once, until
//   proofs are due (part 2); an approved month never changes. Employees: for the current tax year and the next one; HR
//   may also correct the tax year just ended (March's pay is worked out in April, a late settlement reads it too).
// - Never a choice that would only hold the person's pay (the user, 2026-12-04): the old regime is not chosen or set, and
//   rent is not declared, until the CA's figures for that tax year are entered (the old regime's standard deduction,
//   rebate and slabs; the house-rent percentages) - refused with what is missing.
// - Who: the employee, in Employee self-service; or someone with Payroll Edit covering the employee's whole company, for
//   them (a paper form) - never their own. Reading someone's declaration: Payroll View over their whole company (the
//   user: the people who will review it see it); the tax sheet shows salary figures, so it needs Salary View over the
//   company as well (as inside a pay run).
// - The tax sheet: worked out by the pay run's own calculator (payroll/deductions) - what the tax year has given so far
//   from the approved runs (an employee's own sheet: only runs whose payslips are released; never a draft), the next
//   month as a full month at today's salary, the months left the same - for both regimes side by side. An estimate,
//   labelled as one; the pay run decides.

const DAY = 86_400_000
const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const addDays = (day: Date, n: number) => new Date(day.getTime() + n * DAY)
const nextYearOf = (taxYearFrom: Date) => new Date(Date.UTC(taxYearFrom.getUTCFullYear() + 1, 3, 1))
const yearEndOf = (taxYearFrom: Date) => new Date(Date.UTC(taxYearFrom.getUTCFullYear() + 1, 2, 31))
const bad = (message: string) => new ORPCError('BAD_REQUEST', { message })
const rupeesText = (amount: number) => `₹${amount.toLocaleString('en-IN')}`
const monthsIn = (from: Date, to: Date) => (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth() + 1

// --- Pure rules (unit tested) ---

type ChoicePeriod = { regimeChoiceFrom: Date; regimeChoiceTo: Date; joinerChoiceDays: number }

// Whether an employee may choose their regime for a tax year on a day: inside the period HR opened - or, having joined in
// that tax year, within the joiner's days from the joining day (even after the period). No period = closed.
export function choiceOf(setting: ChoicePeriod | null, taxYearFrom: Date, dateOfJoining: Date, day: Date): { open: boolean; from: Date | null; to: Date | null; asJoiner: boolean } {
  if (!setting) return { open: false, from: null, to: null, asJoiner: false }
  if (day >= setting.regimeChoiceFrom && day <= setting.regimeChoiceTo) return { open: true, from: setting.regimeChoiceFrom, to: setting.regimeChoiceTo, asJoiner: false }
  const until = addDays(dateOfJoining, setting.joinerChoiceDays)
  if (dateOfJoining >= taxYearFrom && dateOfJoining < nextYearOf(taxYearFrom) && day >= dateOfJoining && day <= until) return { open: true, from: dateOfJoining, to: until, asJoiner: true }
  return { open: false, from: setting.regimeChoiceFrom, to: setting.regimeChoiceTo, asJoiner: false }
}

// A declaration is entered for the tax year a day is in, or the one after it (declared ahead in March) - an earlier
// year's pay runs are over
export function declarable(taxYearFrom: Date, day: Date) {
  const current = deductionsService.taxYearOf(day)
  return taxYearFrom.getTime() === current.getTime() || taxYearFrom.getTime() === nextYearOf(current).getTime()
}

type RentRow = { fromMonth: Date; toMonth: Date; monthlyRent: number }

// The rent rows of a tax year: whole months inside it, never two rows for one month. Returns the year's rent.
export function checkRents(rents: RentRow[], taxYearFrom: Date) {
  const sorted = [...rents].sort((a, b) => a.fromMonth.getTime() - b.fromMonth.getTime())
  sorted.forEach((r, i) => {
    if (r.fromMonth < taxYearFrom || r.toMonth >= nextYearOf(taxYearFrom)) throw bad('The rent months must be inside the tax year (April to March)')
    if (i > 0 && r.fromMonth <= sorted[i - 1]!.toMonth) throw bad('Two rent rows cover the same month - give each month one rent')
  })
  return sorted.reduce((sum, r) => sum + r.monthlyRent * monthsIn(r.fromMonth, r.toMonth), 0)
}

// ... and HR may still correct the tax year that just ended (the user, 2026-12-04: its March pay is worked out in April
// and a late settlement still reads it; approved months never change)
export function correctable(taxYearFrom: Date, day: Date) {
  const current = deductionsService.taxYearOf(day)
  return declarable(taxYearFrom, day) || taxYearFrom.getTime() === Date.UTC(current.getUTCFullYear() - 1, 3, 1)
}

// --- For a pay run ---

// The regime and the declaration of a tax year of a run's people (no viewer check: the payroll service found the run
// with whole-company Payroll scope first). Someone with nothing chosen or declared is not in the map.
export async function declarationsFor(employeeIds: number[], taxYearFrom: Date, db?: DbClient) {
  const { regimes, claims, rents } = await taxDeclarationsRepository.listForEmployees(employeeIds, taxYearFrom, db)
  const map = new Map<number, deductionsService.Declaration>()
  const of = (employeeId: number) => map.get(employeeId) ?? map.set(employeeId, { regime: 'NEW', claims: [], rents: [] }).get(employeeId)!
  for (const r of regimes) of(r.employeeId).regime = r.regime
  for (const c of claims) of(c.employeeId).claims.push({ headId: c.headId, amount: c.amount })
  for (const r of rents) of(r.employeeId).rents.push({ fromMonth: r.fromMonth, toMonth: r.toMonth, monthlyRent: r.monthlyRent, inListedCity: r.inListedCity })
  return map
}

// --- The tax sheet ---

type SheetView = { sheet: deductionsService.TaxSheet; problem: null } | { sheet: null; problem: string }
const NOT_YET = 'Your tax sheet cannot be worked out yet - HR has to complete the payroll settings first.'

// The year's tax of one employee for both regimes, by the pay run's calculator: the runs counted so far, the first month
// without figures as a full month at today's salary (its PF, professional tax and the rest worked out as a run would),
// the months after it the same. An employee's own sheet counts only approved runs whose payslips are released; HR's
// follows the payroll setting, as the next run will.
async function sheetsOf(employee: { id: number; companyId: number }, taxYearFrom: Date, declaration: Omit<deductionsService.Declaration, 'regime'>, audience: 'EMPLOYEE' | 'HR'): Promise<Record<TaxRegime, SheetView>> {
  const both = (problem: string): Record<TaxRegime, SheetView> => ({ NEW: { sheet: null, problem }, OLD: { sheet: null, problem } })
  const yearEnd = yearEndOf(taxYearFrom)
  const options = await statutoryService.runSettings()
  const [settings, components, locations, facts, openings, lines] = await Promise.all([
    statutoryService.loadSettings(),
    salaryComponentsService.listSalaryComponents(true),
    workLocationsService.listWorkLocations({ includeInactive: true }),
    employeesService.listPayrollFacts([employee.id], yearEnd),
    openingsService.openingsFor([employee.id], taxYearFrom),
    deductionsRepository.listEarlierTaxLines([employee.id], taxYearFrom, nextYearOf(taxYearFrom), audience === 'EMPLOYEE' ? { finalisedOnly: true, releasedOnly: true } : { finalisedOnly: !options.tdsCountsDraftRuns }),
  ])
  const fact = facts[0]
  if (!fact) return both('No employee record found')
  const { earlierOf, unverified } = deductionsService.earlierMonthsOf(lines)
  if (unverified) return both(audience === 'HR' ? peopleService.UNVERIFIED_CLASSIFICATIONS : NOT_YET)
  const earlier = earlierOf.get(employee.id) ?? new Map<string, deductionsService.EarlierMonth>()
  const opening = openings[0] ?? null
  const componentInfo = new Map(components.map((c) => [c.id, c]))
  const roleComponent = new Map<StatutoryRole, number>(components.filter((c) => c.statutoryRole).map((c) => [c.statutoryRole!, c.id]))

  // the month in work: the first month of the tax year the person is employed in that has no figures yet
  let asOf: Date | null = null
  for (let i = 0; i < 12 && !asOf; i++) {
    const m = new Date(Date.UTC(taxYearFrom.getUTCFullYear(), 3 + i, 1))
    const monthEnd = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 0))
    if (opening && m <= opening.throughPayMonth) continue
    if (earlier.get(deductionsService.monthKey(m))?.workedOut) continue
    if (fact.dateOfJoining <= monthEnd && (fact.dateOfLeaving === null || fact.dateOfLeaving >= m)) asOf = m
  }
  const base = { dateOfBirth: fact.dateOfBirth, dateOfJoining: fact.dateOfJoining, dateOfLeaving: fact.dateOfLeaving, opening, earlier }
  const view = (result: { sheet: deductionsService.TaxSheet } | { hold: unknown; note: string }): SheetView => ('sheet' in result ? { sheet: result.sheet, problem: null } : { sheet: null, problem: audience === 'HR' ? result.note : NOT_YET })

  if (!asOf) {
    // nothing left to work out: the year as it was paid
    const of = (regime: TaxRegime) => view(deductionsService.yearTax({ ...base, monthlyTaxable: 0, monthlyRentAllowance: 0, monthlyRentSalary: 0, tax: { ...declaration, regime } }, settings, taxYearFrom, null, null))
    return { NEW: of('NEW'), OLD: of('OLD') }
  }

  // a full month at the salary and the job in force then, as a pay run would copy them
  const period = await attendanceService.getPayrollPeriod(asOf.getUTCFullYear(), asOf.getUTCMonth() + 1)
  const sources = await employeesService.listForPayrollRun(employee.companyId, period.from, period.to, [employee.id])
  const last = peopleService.buildPeople(employee.companyId, period.from, period.to, sources)[0]?.segments.at(-1)
  const earnings = (last?.lines ?? []).filter((l) => componentInfo.get(l.salaryComponentId)?.kind === 'EARNING').map((l) => ({ salaryComponentId: l.salaryComponentId, amount: l.monthlyAmount }))
  if (!last || !earnings.length) return both(audience === 'HR' ? 'No salary on record for the next month to pay - the tax cannot be estimated' : NOT_YET)
  const monthlyOf = (pick: (c: (typeof components)[number]) => boolean) => earnings.reduce((sum, l) => (pick(componentInfo.get(l.salaryComponentId)!) ? sum + l.amount : sum), 0)
  const person: Omit<deductionsService.Person, 'tax'> = {
    ...base,
    earnings,
    deductionInputs: [],
    employmentType: last.employmentType,
    stateCode: last.workLocationId === null ? undefined : (locations.find((l) => l.id === last.workLocationId)?.stateCode ?? null),
    monthlyTaxable: monthlyOf((c) => c.taxable),
    monthlyRentAllowance: monthlyOf((c) => c.taxRole === 'HOUSE_RENT_ALLOWANCE'),
    monthlyRentSalary: monthlyOf((c) => c.taxRole === 'HOUSE_RENT_SALARY'),
    gender: fact.gender,
    isPhysicallyDisabled: fact.isPhysicallyDisabled,
    statutory: fact.statutory,
    salaries: fact.salaries,
  }
  const ctx: deductionsService.Context = { from: period.from, to: period.to, payMonth: asOf, settings, components: componentInfo, roleComponent }
  const of = (regime: TaxRegime): SheetView => {
    const result = deductionsService.workOutDeductions({ ...person, tax: { ...declaration, regime } }, ctx)
    if (result.taxSheet && !result.heldFor.length) return { sheet: result.taxSheet, problem: null }
    return { sheet: null, problem: audience === 'HR' ? result.notes.join('; ') || 'The tax of this person is typed by HR' : NOT_YET }
  }
  return { NEW: of('NEW'), OLD: of('OLD') }
}

// --- One employee's regime, declaration and sheet, as shown ---

async function viewOf(employee: { id: number; companyId: number }, taxYearFrom: Date, audience: 'EMPLOYEE' | 'HR', withSheets: boolean, db?: DbClient) {
  const [setting, regime, claims, rents, heads, rates, facts] = await Promise.all([
    taxDeclarationsRepository.findSetting(taxYearFrom, db),
    taxDeclarationsRepository.findRegime(employee.id, taxYearFrom, db),
    taxDeclarationsRepository.listClaims(employee.id, taxYearFrom, db),
    taxDeclarationsRepository.listRents(employee.id, taxYearFrom, db),
    statutoryService.claimHeadsOf(taxYearFrom, db),
    statutoryService.loadSettings(db),
    employeesService.listPayrollFacts([employee.id], yearEndOf(taxYearFrom), db),
  ])
  const person = await employeesService.lookupPeople([regime?.updatedById], db)
  const day = today()
  const missing = deductionsService.taxSettingsMissing(rates, taxYearFrom)
  return {
    taxYearFrom,
    // the current tax year and the next one can be declared for
    canDeclare: declarable(taxYearFrom, day),
    regime: regime?.regime ?? ('NEW' as TaxRegime),
    // who chose it and when; none = nothing chosen (the new regime, the law's default)
    regimeChoice: regime ? { by: person(regime.updatedById), at: regime.updatedAt, note: regime.note, byEmployee: regime.updatedById === employee.id } : null,
    choice: facts[0] ? choiceOf(setting, taxYearFrom, facts[0].dateOfJoining, day) : choiceOf(null, taxYearFrom, day, day),
    heads: heads.map((h) => ({ id: h.id, name: h.name, kind: h.kind, yearlyLimit: h.yearlyLimit, payrollRole: h.payrollRole, newRegimeToo: h.newRegimeToo, help: h.help })),
    claims,
    rents: rents.map(({ headId: _headId, ...r }) => r),
    // whether the old regime can be chosen and rent declared yet: only once the CA's figures of the tax year are entered
    ready: { oldRegime: !missing.oldRegime.length, rent: !missing.rent.length },
    // above this much rent a year the landlord's PAN is needed (none set = never asked for)
    landlordPanAbove: statutoryService.valueOn(rates.rates, 'TAX_RENT_PAN_ABOVE', taxYearFrom),
    sheets: withSheets
      ? await sheetsOf(employee, taxYearFrom, { claims: claims.map((c) => ({ headId: c.headId, amount: c.amount })), rents: rents.map((r) => ({ fromMonth: r.fromMonth, toMonth: r.toMonth, monthlyRent: r.monthlyRent, inListedCity: r.inListedCity })) }, audience)
      : null,
  }
}

// --- Saving a declaration (the caller checked whose it is) ---

async function applyDeclaration(employeeId: number, input: DeclarationInput, actorId: number, byHr: boolean, tx: DbClient) {
  const { taxYearFrom } = input
  if (byHr ? !correctable(taxYearFrom, today()) : !declarable(taxYearFrom, today())) {
    throw bad(byHr ? 'A declaration can be entered for the current tax year, the next one or the one just ended' : 'A declaration can be entered only for the current tax year or the next one')
  }
  const [heads, settings, savedClaims, savedRents] = await Promise.all([
    statutoryService.claimHeadsOf(taxYearFrom, tx),
    statutoryService.loadSettings(tx),
    taxDeclarationsRepository.listClaims(employeeId, taxYearFrom, tx),
    taxDeclarationsRepository.listRents(employeeId, taxYearFrom, tx),
  ])
  const gone = () => new ORPCError('CONFLICT', { message: 'The declaration was changed meanwhile - reload and try again' })

  // --- the typed lines ---
  const amountHeads = new Set(heads.filter((h) => h.kind === 'AMOUNT').map((h) => h.id))
  const claimOf = new Map(savedClaims.map((c) => [c.id, c]))
  for (const c of input.claims) {
    if (!amountHeads.has(c.headId)) throw bad('One of the lines is under a head that cannot be declared for this tax year - reload and try again')
    if (c.id && !claimOf.has(c.id)) throw gone()
  }
  const keptClaims = new Set(input.claims.flatMap((c) => (c.id ? [c.id] : [])))
  for (const saved of savedClaims) if (!keptClaims.has(saved.id)) await taxDeclarationsRepository.deleteClaim(saved.id, tx)
  for (const { id, ...c } of input.claims) {
    const saved = id ? claimOf.get(id) : undefined
    if (!id) await taxDeclarationsRepository.createClaim({ employeeId, taxYearFrom, ...c }, actorId, tx)
    else if (saved!.headId !== c.headId || saved!.description !== c.description || saved!.amount !== c.amount) await taxDeclarationsRepository.updateClaim(id, c, actorId, tx)
  }

  // --- the rent ---
  const rentHead = heads.find((h) => h.kind === 'HOUSE_RENT')
  if (input.rents.length && !rentHead) throw bad('House rent cannot be declared for this tax year - no house-rent head is set up')
  // (rent declared before the rule's figures exist would only hold the person's pay)
  const rentMissing = input.rents.length ? deductionsService.taxSettingsMissing(settings, taxYearFrom).rent : []
  if (rentMissing.length) throw bad(byHr ? `House rent cannot be declared for this tax year yet - not entered on Payroll › Statutory settings: ${rentMissing.join(', ')}` : 'House rent cannot be declared for this tax year yet - HR has to enter the house-rent figures first')
  const yearRent = checkRents(input.rents, taxYearFrom)
  const panAbove = statutoryService.valueOn(settings.rates, 'TAX_RENT_PAN_ABOVE', taxYearFrom)
  const rentOf = new Map(savedRents.map((r) => [r.id, r]))
  for (const r of input.rents) {
    const saved = r.id ? rentOf.get(r.id) : undefined
    if (r.id && !saved) throw gone()
    const hasPan = r.landlordPan ? true : r.landlordPan === null ? false : !!saved?.landlordPanLast4
    if (panAbove !== null && yearRent > panAbove && !hasPan) throw bad(`The landlord's PAN is needed when the year's rent is above ${rupeesText(panAbove)}`)
  }
  const keptRents = new Set(input.rents.flatMap((r) => (r.id ? [r.id] : [])))
  for (const saved of savedRents) if (!keptRents.has(saved.id)) await taxDeclarationsRepository.deleteRent(saved.id, tx)
  for (const { id, landlordPan, ...r } of input.rents) {
    const pan = landlordPan === undefined ? undefined : landlordPan === null ? { landlordPanEncrypted: null, landlordPanLast4: null } : { landlordPanEncrypted: encrypt(landlordPan), landlordPanLast4: last4(landlordPan) }
    const saved = id ? rentOf.get(id) : undefined
    if (!id) await taxDeclarationsRepository.createRent({ employeeId, taxYearFrom, headId: rentHead!.id, ...r, ...(pan ?? { landlordPanEncrypted: null, landlordPanLast4: null }) }, actorId, tx)
    else if (
      pan !== undefined ||
      saved!.headId !== rentHead!.id ||
      saved!.fromMonth.getTime() !== r.fromMonth.getTime() ||
      saved!.toMonth.getTime() !== r.toMonth.getTime() ||
      saved!.monthlyRent !== r.monthlyRent ||
      saved!.inListedCity !== r.inListedCity ||
      saved!.landlordName !== r.landlordName ||
      saved!.landlordAddress !== r.landlordAddress
    ) {
      await taxDeclarationsRepository.updateRent(id, { ...r, headId: rentHead!.id }, pan, actorId, tx)
    }
  }
}

// The old regime is chosen or set only once its figures of the tax year are entered - otherwise the next pay run would
// only hold the person (the user, 2026-12-04)
async function assertRegimeReady(regime: TaxRegime, taxYearFrom: Date, byHr: boolean) {
  if (regime !== 'OLD') return
  const missing = deductionsService.taxSettingsMissing(await statutoryService.loadSettings(), taxYearFrom).oldRegime
  if (missing.length) throw bad(byHr ? `The old regime cannot be set for this tax year yet - not entered on Payroll › Statutory settings: ${missing.join(', ')}` : "The old regime cannot be chosen for this tax year yet - HR has to enter its figures first")
}

// --- One's own (Employee self-service) ---

async function me(viewer: CurrentUser) {
  const employee = await employeesService.findSummaryById(viewer.employeeId)
  if (!employee) throw new ORPCError('NOT_FOUND', { message: 'No employee record found' })
  return { id: employee.id, companyId: employee.companyId }
}

// One's own regime, declaration and tax sheet of a tax year (the current one when none is given) - both portals
export async function mine(viewer: CurrentUser, { taxYearFrom }: { taxYearFrom?: Date | undefined }) {
  return viewOf(await me(viewer), taxYearFrom ?? deductionsService.taxYearOf(today()), 'EMPLOYEE', true)
}

// Choosing one's regime, inside the period HR opened (or a joiner's days)
export async function chooseRegime(viewer: CurrentUser, { taxYearFrom, regime }: { taxYearFrom: Date; regime: TaxRegime }) {
  const employee = await me(viewer)
  const day = today()
  if (!declarable(taxYearFrom, day)) throw bad('The regime can be chosen only for the current tax year or the next one')
  const [setting, facts] = await Promise.all([taxDeclarationsRepository.findSetting(taxYearFrom), employeesService.listPayrollFacts([employee.id], yearEndOf(taxYearFrom))])
  if (!facts[0] || !choiceOf(setting, taxYearFrom, facts[0].dateOfJoining, day).open) {
    throw new ORPCError('FORBIDDEN', { message: setting ? 'The period for choosing the tax regime is over - ask HR to change it for you' : 'HR has not opened the period for choosing the tax regime yet' })
  }
  await assertRegimeReady(regime, taxYearFrom, false)
  await prisma.$transaction((tx) => taxDeclarationsRepository.saveRegime(employee.id, taxYearFrom, regime, null, viewer.employeeId, tx))
  return viewOf(employee, taxYearFrom, 'EMPLOYEE', true)
}

export async function saveMine(viewer: CurrentUser, input: DeclarationInput) {
  const employee = await me(viewer)
  await prisma.$transaction((tx) => applyDeclaration(employee.id, input, viewer.employeeId, false, tx))
  return viewOf(employee, input.taxYearFrom, 'EMPLOYEE', true)
}

// --- HR (Payroll over the employee's whole company) ---

// The employee by code, inside the viewer's whole-company Payroll scope - else NOT_FOUND
async function employeeFor(viewer: CurrentUser, employeeCode: string, db?: DbClient) {
  const employee = await employeesService.findForPayroll(employeeCode, db)
  const level = employee && levelOver(viewer, 'PAYROLL', companySlice(employee.companyId))
  if (!employee || !level) throw new ORPCError('NOT_FOUND', { message: `No employee ${employeeCode} found` })
  return { ...employee, level }
}

// ... to change: Payroll Edit over the whole company (View only: FORBIDDEN), never one's own
async function employeeToChange(viewer: CurrentUser, employeeCode: string, db?: DbClient) {
  const employee = await employeeFor(viewer, employeeCode, db)
  if (employee.level !== 'WRITE') throw new ORPCError('FORBIDDEN', { message: "Income-tax declarations - changing someone's needs Payroll Edit for their whole company" })
  if (employee.id === viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'Nobody enters their own declaration here - do it in Employee self-service' })
  return employee
}

export async function list(viewer: CurrentUser, input: ListInput) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const level = levelOver(viewer, 'PAYROLL', companySlice(input.companyId))
  if (!level) throw new ORPCError('NOT_FOUND', { message: 'No payroll company found' })
  const [{ items, total }, setting] = await Promise.all([
    taxDeclarationsRepository.listPeople(wholeCompanyScopeOf(viewer, 'PAYROLL'), { ...input, yearEnd: yearEndOf(input.taxYearFrom) }),
    taxDeclarationsRepository.findSetting(input.taxYearFrom),
  ])
  const person = await employeesService.lookupPeople([setting?.updatedById])
  return {
    items: items.map((e) => {
      const changed = [...e.taxRegimeChoices, ...e.taxClaims, ...e.taxRentClaims].map((r) => r.updatedAt.getTime())
      return {
        employeeCode: e.employeeCode,
        name: employeesService.fullName(e),
        regime: e.taxRegimeChoices[0]?.regime ?? ('NEW' as TaxRegime),
        regimeChosen: e.taxRegimeChoices.length > 0,
        // what they typed under the heads, and the rent of the year
        claimLines: e.taxClaims.length,
        claimed: e.taxClaims.reduce((sum, c) => sum + c.amount, 0),
        rent: e.taxRentClaims.reduce((sum, r) => sum + r.monthlyRent * monthsIn(r.fromMonth, r.toMonth), 0),
        changedAt: changed.length ? new Date(Math.max(...changed)) : null,
        own: e.id === viewer.employeeId,
      }
    }),
    total,
    // the regime choice period of the tax year (one for every company), or none
    setting: setting ? { regimeChoiceFrom: setting.regimeChoiceFrom, regimeChoiceTo: setting.regimeChoiceTo, joinerChoiceDays: setting.joinerChoiceDays, updatedAt: setting.updatedAt, updatedBy: person(setting.updatedById) } : null,
    canChangeSetting: levelOver(viewer, 'PAYROLL', ALL_OF_GROUP) === 'WRITE',
    canEdit: level === 'WRITE' && correctable(input.taxYearFrom, today()),
  }
}

// One employee's regime and declaration; the tax sheet only with Salary View over their company as well
export async function get(viewer: CurrentUser, { employeeCode, taxYearFrom }: { employeeCode: string; taxYearFrom: Date }) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const employee = await employeeFor(viewer, employeeCode)
  const seesSalary = levelOver(viewer, 'SALARY', companySlice(employee.companyId)) !== undefined
  const view = await viewOf(employee, taxYearFrom, 'HR', seesSalary)
  return {
    ...view,
    employee: { employeeCode: employee.employeeCode, name: employee.name },
    sheetHidden: !seesSalary,
    // (HR may still correct the tax year just ended)
    canEdit: employee.level === 'WRITE' && employee.id !== viewer.employeeId && correctable(taxYearFrom, today()),
  }
}

// HR enters or corrects an employee's declaration (a paper form) - also for the tax year just ended
export async function save(viewer: CurrentUser, { employeeCode, ...input }: DeclarationInput & { employeeCode: string }) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  await prisma.$transaction(async (tx) => {
    const employee = await employeeToChange(viewer, employeeCode, tx)
    await applyDeclaration(employee.id, input, viewer.employeeId, true, tx)
  })
  return get(viewer, { employeeCode, taxYearFrom: input.taxYearFrom })
}

// HR sets or changes an employee's regime, any day, with the reason - also for the tax year just ended
export async function setRegime(viewer: CurrentUser, { employeeCode, taxYearFrom, regime, note }: { employeeCode: string; taxYearFrom: Date; regime: TaxRegime; note: string }) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  if (!correctable(taxYearFrom, today())) throw bad('The regime can be set for the current tax year, the next one or the one just ended')
  await assertRegimeReady(regime, taxYearFrom, true)
  await prisma.$transaction(async (tx) => {
    const employee = await employeeToChange(viewer, employeeCode, tx)
    await taxDeclarationsRepository.saveRegime(employee.id, taxYearFrom, regime, note, viewer.employeeId, tx)
  })
  return get(viewer, { employeeCode, taxYearFrom })
}

// The regime choice period of a tax year - one for every company: Payroll Edit for every company. It lies between the
// January before the tax year and the tax year's end.
export async function saveYearSetting(viewer: CurrentUser, { taxYearFrom, ...data }: SaveYearSettingInput) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  assertGroupWide(viewer, 'PAYROLL', 'The period for choosing the tax regime')
  if (data.regimeChoiceFrom < new Date(Date.UTC(taxYearFrom.getUTCFullYear(), 0, 1)) || data.regimeChoiceTo > yearEndOf(taxYearFrom)) {
    throw bad('The period lies between 1 January before the tax year and the 31 March that ends it')
  }
  const setting = await prisma.$transaction((tx) => taxDeclarationsRepository.saveSetting(taxYearFrom, data, viewer.employeeId, tx))
  return { taxYearFrom: setting.taxYearFrom, regimeChoiceFrom: setting.regimeChoiceFrom, regimeChoiceTo: setting.regimeChoiceTo, joinerChoiceDays: setting.joinerChoiceDays }
}
