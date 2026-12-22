import { createHash } from 'node:crypto'
import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { ALL_OF_GROUP, assertGroupWide, levelOver, wholeCompanyScopeOf } from '#core/auth/scope'
import { encrypt, last4 } from '#core/crypto/encryption'
import { prisma, type DbClient, type StatutoryRole, type TaxClaimFieldType, type TaxRegime } from '#core/db/prisma'
import { reportFile, reportSheet } from '#core/excel/report'
import { assertSelfService } from '#core/auth/access'
import { deleteFile, readStoredFile, saveFile } from '#core/storage/file-storage'
import { cleanFileName, detectFileType } from '#shared/utils/file-type'
import type { CurrentUser } from '#core/rpc/procedures'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService, salaryStructuresService, workLocationsService } from '#modules/organization'
import { today, yearsOld } from '#shared/utils/dates'
import { fromPaise, toPaise } from '#shared/utils/money'
import * as deductionsRepository from '../deductions/deductions.repository.js'
import * as deductionsService from '../deductions/deductions.service.js'
import * as depositsRepository from '../deposits/deposits.repository.js'
import * as depositsService from '../deposits/deposits.service.js'
import * as peopleService from '../people/people.service.js'
import * as statutoryService from '../statutory/statutory.service.js'
import * as openingsService from '../tax-openings/tax-openings.service.js'
import * as taxDeclarationsRepository from './tax-declarations.repository.js'
import type { CalculateInput, DeclarationInput, ListInput, ReviewInput, SaveYearSettingInput, UploadProofInput, YearSheetInput } from './tax-declarations.schema.js'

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
// - Proofs and review (part 2, the user 2026-12-07): HR sets a proof period for the tax year. From its first day the
//   employee's declaration is locked and they attach proof files to its lines (PDF / JPG / PNG); HR reviews each line -
//   accepted in full, in part (a rent row: the rent a month the receipts prove) or rejected, with the reason. Until the
//   period's last day a declared amount still counts as typed; after it only what HR accepted counts, in the pay run and
//   on the tax sheet. A line changed after its review, or given another proof by the employee, is reviewed again.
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

// Where a tax year stands with its proofs on a day (part 2): `locked` - the employee no longer changes the declaration
// (from the proof period's first day on); `open` - proofs can be attached (inside the period); `due` - the period is
// over: only what HR accepted counts. No proof period = none of them.
export function proofStage(setting: { proofFrom: Date | null; proofTo: Date | null } | null, day: Date) {
  const [from, to] = [setting?.proofFrom ?? null, setting?.proofTo ?? null]
  if (!from || !to) return { from: null, to: null, locked: false, open: false, due: false }
  return { from, to, locked: day >= from, open: day >= from && day <= to, due: day > to }
}

// What counts of a declaration: as typed - or, once proofs are due, what HR accepted of each line (nothing of a line
// not reviewed or rejected; a rent row at the accepted rent a month)
export function countedOf<C extends { headId: number; amount: number; acceptedAmount: number | null }, R extends { fromMonth: Date; toMonth: Date; monthlyRent: number; inListedCity: boolean; acceptedAmount: number | null }>(claims: C[], rents: R[], due: boolean) {
  return {
    claims: claims.map((c) => ({ headId: c.headId, amount: due ? (c.acceptedAmount ?? 0) : c.amount })).filter((c) => c.amount > 0),
    rents: rents.map((r) => ({ fromMonth: r.fromMonth, toMonth: r.toMonth, monthlyRent: due ? (r.acceptedAmount ?? 0) : r.monthlyRent, inListedCity: r.inListedCity })).filter((r) => r.monthlyRent > 0),
  }
}

// The answer to a detail a head asks for (the user, 2026-12-22): why it is not right, or null. `value` trimmed; empty = not
// answered. A PAID_ON day lies inside the tax year - a future day too (what is planned is declared ahead).
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/
export function detailProblem(field: { label: string; type: TaxClaimFieldType; choices: string[]; required: boolean }, value: string, taxYearFrom: Date): string | null {
  if (!value) return field.required ? `"${field.label}" is needed` : null
  if (field.type === 'NUMBER' && !/^\d+(\.\d{1,2})?$/.test(value)) return `"${field.label}" is a number (at most 2 decimals)`
  if (field.type === 'CHOICE' && !field.choices.includes(value)) return `"${field.label}": choose one of ${field.choices.join(', ')}`
  if (field.type === 'DATE' || field.type === 'PAID_ON') {
    const m = ISO_DAY.exec(value)
    const day = m && new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
    if (!m || !day || day.getUTCDate() !== Number(m[3]) || day.getUTCMonth() !== Number(m[2]) - 1) return `"${field.label}" is a day`
    if (field.type === 'PAID_ON' && (day < taxYearFrom || day > yearEndOf(taxYearFrom))) return `"${field.label}" must be inside the tax year (1 April to 31 March) - a payment of another year does not count in this one`
  }
  return null
}

// --- For a pay run ---

// The regime and the declaration of a tax year of a run's people (no viewer check: the payroll service found the run
// with whole-company Payroll scope first). Someone with nothing chosen or declared is not in the map.
export async function declarationsFor(employeeIds: number[], taxYearFrom: Date, db?: DbClient) {
  const [rows, setting] = await Promise.all([taxDeclarationsRepository.listForEmployees(employeeIds, taxYearFrom, db), taxDeclarationsRepository.findSetting(taxYearFrom, db)])
  // (after the proof period only what HR accepted counts - part 2)
  return declarationsOf(rows, proofStage(setting, today()).due)
}

// ... from the rows as read; `due`: the proof period is over
function declarationsOf({ regimes, claims, rents }: Awaited<ReturnType<typeof taxDeclarationsRepository.listForEmployees>>, due: boolean) {
  const map = new Map<number, deductionsService.Declaration>()
  const of = (employeeId: number) => map.get(employeeId) ?? map.set(employeeId, { regime: 'NEW', claims: [], rents: [] }).get(employeeId)!
  for (const r of regimes) of(r.employeeId).regime = r.regime
  for (const c of claims) of(c.employeeId).claims.push(...countedOf([c], [], due).claims)
  for (const r of rents) of(r.employeeId).rents.push(...countedOf([], [r], due).rents)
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
    const recorded = earlier.get(deductionsService.monthKey(m))
    if (recorded?.workedOut && !recorded.offCycleOnly) continue
    if (fact.dateOfJoining <= monthEnd && (fact.dateOfLeaving === null || fact.dateOfLeaving >= m)) asOf = m
  }
  const base = { dateOfBirth: fact.dateOfBirth, dateOfJoining: fact.dateOfJoining, dateOfLeaving: fact.dateOfLeaving, hasPan: fact.hasPan, opening, earlier }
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
  const ctx: deductionsService.Context = { from: period.from, to: period.to, payMonth: asOf, settings, components: componentInfo, roleComponent, taxForecast: true }
  const of = (regime: TaxRegime): SheetView => {
    const result = deductionsService.workOutDeductions({ ...person, tax: { ...declaration, regime } }, ctx)
    if (result.taxSheet && !result.heldFor.length) return { sheet: result.taxSheet, problem: null }
    return { sheet: null, problem: audience === 'HR' ? result.notes.join('; ') || 'The tax of this person is typed by HR' : NOT_YET }
  }
  return { NEW: of('NEW'), OLD: of('OLD') }
}

// --- One employee's regime, declaration and sheet, as shown ---

async function viewOf(employee: { id: number; companyId: number }, taxYearFrom: Date, audience: 'EMPLOYEE' | 'HR', withSheets: boolean, db?: DbClient) {
  const [setting, regime, claims, rents, heads, rates, facts, verification] = await Promise.all([
    taxDeclarationsRepository.findSetting(taxYearFrom, db),
    taxDeclarationsRepository.findRegime(employee.id, taxYearFrom, db),
    taxDeclarationsRepository.listClaims(employee.id, taxYearFrom, db),
    taxDeclarationsRepository.listRents(employee.id, taxYearFrom, db),
    statutoryService.claimHeadsOf(taxYearFrom, db),
    statutoryService.loadSettings(db),
    employeesService.listPayrollFacts([employee.id], yearEndOf(taxYearFrom), db),
    taxDeclarationsRepository.findVerification(employee.id, taxYearFrom, db),
  ])
  const person = await employeesService.lookupPeople([regime?.updatedById, verification?.verifiedById, ...claims.map((c) => c.reviewedById), ...rents.map((r) => r.reviewedById)], db)
  // a proof file also attached to another line, or by another employee (the user, 2026-12-22): only counts - and the other
  // employees only for HR
  const proofs = [...claims, ...rents].flatMap((line) => line.proofs)
  const same = await taxDeclarationsRepository.listSameFiles([...new Set(proofs.flatMap((p) => (p.sha256 ? [p.sha256] : [])))], db)
  const sameFileOf = (proof: { id: number; sha256: string | null }) => {
    const others = same.filter((x) => x.sha256 !== null && x.sha256 === proof.sha256 && x.id !== proof.id)
    return { ownLines: others.filter((x) => x.employeeId === employee.id).length, otherEmployees: audience === 'HR' ? new Set(others.filter((x) => x.employeeId !== employee.id).map((x) => x.employeeId)).size : 0 }
  }
  const proofsOf = (line: { proofs: (typeof proofs)[number][] }) => line.proofs.map(({ sha256, ...p }) => ({ ...p, sameFile: sameFileOf({ id: p.id, sha256 }) }))
  const birth = facts[0]?.dateOfBirth ?? null
  const day = today()
  const missing = deductionsService.taxSettingsMissing(rates, taxYearFrom)
  const stage = proofStage(setting, day)
  const counted = countedOf(claims, rents, stage.due)
  const reviewOf = (line: { reviewStatus: taxDeclarationsRepository.Review['reviewStatus']; acceptedAmount: number | null; reviewNote: string | null; reviewedAt: Date | null; reviewedById: number | null }) => ({
    status: line.reviewStatus,
    acceptedAmount: line.acceptedAmount,
    note: line.reviewNote,
    at: line.reviewedAt,
    by: person(line.reviewedById),
  })
  return {
    taxYearFrom,
    // the current tax year and the next one can be declared for
    canDeclare: declarable(taxYearFrom, day),
    regime: regime?.regime ?? ('NEW' as TaxRegime),
    // who chose it and when; none = nothing chosen (the new regime, the law's default)
    regimeChoice: regime ? { by: person(regime.updatedById), at: regime.updatedAt, note: regime.note, byEmployee: regime.updatedById === employee.id } : null,
    choice: facts[0] ? choiceOf(setting, taxYearFrom, facts[0].dateOfJoining, day) : choiceOf(null, taxYearFrom, day, day),
    heads: heads.map((h) => ({ id: h.id, name: h.name, kind: h.kind, yearlyLimit: h.yearlyLimit, payrollRole: h.payrollRole, newRegimeToo: h.newRegimeToo, help: h.help, fields: h.fields, proofChecklist: h.proofChecklist })),
    // the age, for the senior citizens' limits (the user, 2026-12-22): on 31 March of the tax year - and today, on one's own
    // page only (HR never sees the birth date through it)
    age: { today: birth && audience === 'EMPLOYEE' ? yearsOld(birth, day) : null, atYearEnd: birth ? yearsOld(birth, yearEndOf(taxYearFrom)) : null },
    // the last save's verification statement (the user, 2026-12-22); none = saved before it was asked, or nothing saved
    verification: verification ? { at: verification.verifiedAt, by: person(verification.verifiedById), byEmployee: verification.verifiedById === employee.id } : null,
    // the proof period of the tax year (part 2): the employee's declaration is locked from its first day, proofs are
    // attached inside it, and after it only what HR accepted counts
    proof: stage,
    claims: claims.map(({ reviewStatus, acceptedAmount, reviewNote, reviewedAt, reviewedById, details, proofs: _proofs, ...c }) => ({
      ...c,
      details: details.map((d) => ({ fieldId: d.fieldId, value: d.value })),
      proofs: proofsOf({ proofs: _proofs }),
      review: reviewOf({ reviewStatus, acceptedAmount, reviewNote, reviewedAt, reviewedById }),
    })),
    rents: rents.map(({ headId: _headId, reviewStatus, acceptedAmount, reviewNote, reviewedAt, reviewedById, proofs: _proofs, ...r }) => ({ ...r, proofs: proofsOf({ proofs: _proofs }), review: reviewOf({ reviewStatus, acceptedAmount, reviewNote, reviewedAt, reviewedById }) })),
    // whether the old regime can be chosen and rent declared yet: only once the CA's figures of the tax year are entered
    ready: { oldRegime: !missing.oldRegime.length, rent: !missing.rent.length },
    // above this much rent a year the landlord's PAN is needed (none set = never asked for)
    landlordPanAbove: statutoryService.valueOn(rates.rates, 'TAX_RENT_PAN_ABOVE', taxYearFrom),
    sheets: withSheets
      ? await sheetsOf(employee, taxYearFrom, counted, audience)
      : null,
  }
}

// --- Saving a declaration (the caller checked whose it is) ---

async function applyDeclaration(employeeId: number, input: DeclarationInput, actorId: number, byHr: boolean, tx: DbClient) {
  const { taxYearFrom } = input
  if (byHr ? !correctable(taxYearFrom, today()) : !declarable(taxYearFrom, today())) {
    throw bad(byHr ? 'A declaration can be entered for the current tax year, the next one or the one just ended' : 'A declaration can be entered only for the current tax year or the next one')
  }
  const [heads, settings, savedClaims, savedRents, setting] = await Promise.all([
    statutoryService.claimHeadsOf(taxYearFrom, tx),
    statutoryService.loadSettings(tx),
    taxDeclarationsRepository.listClaims(employeeId, taxYearFrom, tx),
    taxDeclarationsRepository.listRents(employeeId, taxYearFrom, tx),
    taxDeclarationsRepository.findSetting(taxYearFrom, tx),
  ])
  // from the proof period's first day the employee's declaration is locked - they attach proofs; HR can still correct it
  if (!byHr && proofStage(setting, today()).locked) throw new ORPCError('FORBIDDEN', { message: 'The proof period has started - the declaration can no longer be changed here. Attach your proofs, or ask HR to correct a line' })
  const gone = () => new ORPCError('CONFLICT', { message: 'The declaration was changed meanwhile - reload and try again' })

  // --- the typed lines ---
  const amountHeads = new Map(heads.filter((h) => h.kind === 'AMOUNT').map((h) => [h.id, h]))
  const claimOf = new Map(savedClaims.map((c) => [c.id, c]))
  // a line's answers by field, empty answers left out
  const answersOf = (details: { fieldId: number; value: string }[]) => new Map(details.filter((d) => d.value !== '').map((d) => [d.fieldId, d.value]))
  const sameAnswers = (a: Map<number, string>, b: Map<number, string>) => a.size === b.size && [...a].every(([field, value]) => b.get(field) === value)
  for (const c of input.claims) {
    const head = amountHeads.get(c.headId)
    if (!head) throw bad('One of the lines is under a head that cannot be declared for this tax year - reload and try again')
    if (c.id && !claimOf.has(c.id)) throw gone()
    const answers = answersOf(c.details ?? [])
    const fieldOf = new Map(head.fields.map((f) => [f.id, f]))
    if ([...answers.keys()].some((id) => !fieldOf.has(id))) throw bad(`${head.name}: a detail is not asked for any more - reload and try again`)
    // a new or changed line answers its head's details as they are now; a line saved before a detail was added stays as it is
    // until it is changed (the user, 2026-12-22)
    const saved = c.id ? claimOf.get(c.id) : undefined
    const unchanged = saved && saved.headId === c.headId && saved.amount === c.amount && saved.description === c.description && sameAnswers(answers, answersOf(saved.details))
    if (unchanged) continue
    for (const field of head.fields) {
      const problem = detailProblem(field, answers.get(field.id) ?? '', taxYearFrom)
      if (problem) throw bad(`${head.name}, "${c.description}": ${problem}`)
    }
  }
  const keptClaims = new Set(input.claims.flatMap((c) => (c.id ? [c.id] : [])))
  const goneClaims = savedClaims.filter((saved) => !keptClaims.has(saved.id)).map((saved) => saved.id)
  const goneRents = savedRents.filter((saved) => !input.rents.some((r) => r.id === saved.id)).map((saved) => saved.id)
  // the proof files of the lines that go: taken from file storage once the change is saved
  const orphans = goneClaims.length || goneRents.length ? await taxDeclarationsRepository.proofKeysOf({ claimIds: goneClaims, rentClaimIds: goneRents }, tx) : []
  for (const id of goneClaims) await taxDeclarationsRepository.deleteClaim(id, tx)
  for (const { id, details = [], ...c } of input.claims) {
    const saved = id ? claimOf.get(id) : undefined
    const answers = answersOf(details)
    if (!id) {
      const created = await taxDeclarationsRepository.createClaim({ employeeId, taxYearFrom, ...c }, actorId, tx)
      for (const [fieldId, value] of answers) await taxDeclarationsRepository.createDetail(created.id, fieldId, value, actorId, tx)
      continue
    }
    // (a changed amount, head or detail is reviewed again; a reworded description keeps its review)
    const detailsChanged = !sameAnswers(answers, answersOf(saved!.details))
    if (saved!.headId !== c.headId || saved!.description !== c.description || saved!.amount !== c.amount || detailsChanged) {
      await taxDeclarationsRepository.updateClaim(id, c, saved!.headId !== c.headId || saved!.amount !== c.amount || detailsChanged, actorId, tx)
    }
    for (const d of saved!.details) {
      const value = answers.get(d.fieldId)
      if (value === undefined) await taxDeclarationsRepository.deleteDetail(d.id, tx)
      else if (value !== d.value) await taxDeclarationsRepository.updateDetail(d.id, value, actorId, tx)
    }
    for (const [fieldId, value] of answers) if (!saved!.details.some((d) => d.fieldId === fieldId)) await taxDeclarationsRepository.createDetail(id, fieldId, value, actorId, tx)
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
  for (const id of goneRents) await taxDeclarationsRepository.deleteRent(id, tx)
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
      // (the months, the rent or the city changed: reviewed again)
      const again = saved!.fromMonth.getTime() !== r.fromMonth.getTime() || saved!.toMonth.getTime() !== r.toMonth.getTime() || saved!.monthlyRent !== r.monthlyRent || saved!.inListedCity !== r.inListedCity
      await taxDeclarationsRepository.updateRent(id, { ...r, headId: rentHead!.id }, pan, again, actorId, tx)
    }
  }
  // every save confirms the verification statement (the user, 2026-12-22) - its time and who made it
  await taxDeclarationsRepository.saveVerification(employeeId, taxYearFrom, actorId, tx)
  return orphans
}

// Files whose rows are gone leave file storage too (after the change is saved - a failure is logged, never undoes it)
async function removeFiles(storageKeys: string[]) {
  for (const key of storageKeys) await deleteFile(key).catch((error: unknown) => console.error(`Could not delete ${key}:`, error))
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
  return { id: employee.id, companyId: employee.companyId, employeeCode: employee.employeeCode }
}

// One's own regime, declaration and tax sheet of a tax year (the current one when none is given) - both portals
// (`sheets: false`: without the tax sheets - the IT declaration page)
export async function mine(viewer: CurrentUser, { taxYearFrom, sheets }: { taxYearFrom?: Date | undefined; sheets?: boolean | undefined }) {
  return viewOf(await me(viewer), taxYearFrom ?? deductionsService.taxYearOf(today()), 'EMPLOYEE', sheets !== false)
}

// --- The tax calculator (Pay & career, the user 2026-12-21) ---
// A what-if on one's own facts: a CTC (one's own by default) split by a salary structure (one's own - the one the salary
// was worked out by, else the one one's job matches - or another active one), and the claims and rent typed (one's own
// declaration by default), worked out by the pay run's own calculator for a whole tax year at that salary from April,
// for both regimes: the year's tax, the monthly TDS, the other deductions (PF, ESIC, professional tax, LWF - by one's own
// statutory details and work location) and the take-home. Nothing is saved; one's own facts only (the session's
// employee, never an id from the request).

const SURCHARGE = 'Above the surcharge limit the tax has a surcharge, which is not worked out here - HR types the TDS'
const CONSULTANT = "A consultant's TDS is typed by HR (the fee rate), so it is not worked out here"
const CANNOT = 'The tax cannot be worked out yet - HR has to complete the payroll settings first.'

export async function calculate(viewer: CurrentUser, input: CalculateInput) {
  const employee = await me(viewer)
  const day = today()
  const taxYearFrom = input.taxYearFrom ?? deductionsService.taxYearOf(day)
  if (!declarable(taxYearFrom, day)) throw bad('Choose the current tax year or the next one')
  const yearEnd = yearEndOf(taxYearFrom)
  const [own, facts, settings, components, structures, heads, setting, ownClaims, ownRents] = await Promise.all([
    employeesService.findTaxCalculatorFacts(employee.id),
    employeesService.listPayrollFacts([employee.id], yearEnd),
    statutoryService.loadSettings(),
    salaryComponentsService.listSalaryComponents(true),
    salaryStructuresService.listSalaryStructures(),
    statutoryService.claimHeadsOf(taxYearFrom),
    taxDeclarationsRepository.findSetting(taxYearFrom),
    taxDeclarationsRepository.listClaims(employee.id, taxYearFrom),
    taxDeclarationsRepository.listRents(employee.id, taxYearFrom),
  ])
  const fact = facts[0]
  if (!own || !fact) throw new ORPCError('NOT_FOUND', { message: 'No employee record found' })

  // what one has: the CTC (rupees only), the structure and the declaration as it counts today
  const ownCtc = own.salary && own.salary.currency === 'INR' ? own.salary.annualCtc : null
  const ownStructure =
    structures.find((s) => s.id === own.salary?.salaryStructureId) ??
    (own.joiningType && own.employmentType && own.workforceCategory ? salaryStructuresService.pickStructure(structures, { joiningType: own.joiningType, employmentType: own.employmentType, workforceCategory: own.workforceCategory }) : null)
  const counted = countedOf(ownClaims, ownRents, proofStage(setting, day).due)
  const ownClaimsByHead = new Map<number, number>()
  for (const c of counted.claims) ownClaimsByHead.set(c.headId, (ownClaimsByHead.get(c.headId) ?? 0) + c.amount)
  const ownRentYear = counted.rents.reduce((sum, r) => sum + r.monthlyRent * monthsIn(r.fromMonth, r.toMonth), 0)
  const ownRent = ownRentYear > 0 ? { monthlyRent: Math.round(ownRentYear / 12), inListedCity: counted.rents[0]!.inListedCity } : null

  // the claim heads one types amounts under (the others count by themselves: the house rent below, the pay-run ones)
  const amountHeads = heads.filter((h) => h.kind === 'AMOUNT')
  if (input.claims?.some((c) => !amountHeads.some((h) => h.id === c.headId))) throw bad('A claim is not under a claim head of the tax year that takes typed amounts')
  const claims = input.claims ?? [...ownClaimsByHead].map(([headId, amount]) => ({ headId, amount }))
  const rent = input.rent === undefined ? ownRent : input.rent
  const annualCtc = input.annualCtc ?? ownCtc
  const structureId = input.structureId ?? ownStructure?.id ?? null
  if (input.structureId && !structures.some((s) => s.id === input.structureId)) throw bad('Choose an active salary structure')

  const used = { taxYearFrom, annualCtc, structureId, claims, rent }
  const base = {
    inputs: used,
    own: { annualCtc: ownCtc, structureId: ownStructure?.id ?? null },
    heads: heads.map((h) => ({ id: h.id, name: h.name, kind: h.kind, yearlyLimit: h.yearlyLimit, payrollRole: h.payrollRole, newRegimeToo: h.newRegimeToo, help: h.help })),
    missing: deductionsService.taxSettingsMissing(settings, taxYearFrom),
  }
  if (annualCtc === null || structureId === null) return { ...base, breakup: null, rentCounted: false, regimes: null }

  const breakup = await salaryStructuresService.calculateBreakup({ annualCtc, structureId })
  const info = new Map(components.map((c) => [c.id, c]))
  const lines = breakup.lines.map((l) => {
    const c = info.get(l.salaryComponentId)!
    return { salaryComponentId: l.salaryComponentId, name: c.name, kind: c.kind, monthlyAmount: l.monthlyAmount, taxable: c.kind === 'EARNING' && c.taxable, taxRole: c.taxRole, statutoryRole: c.statutoryRole }
  })
  const earnings = lines.filter((l) => l.kind === 'EARNING').map((l) => ({ salaryComponentId: l.salaryComponentId, amount: l.monthlyAmount }))
  const monthlyOf = (pick: (l: (typeof lines)[number]) => boolean) => fromPaise(lines.reduce((sum, l) => (l.kind === 'EARNING' && pick(l) ? sum + toPaise(l.monthlyAmount) : sum), 0))
  const gross = monthlyOf(() => true)
  const rentCounted = lines.some((l) => l.kind === 'EARNING' && l.taxRole === 'HOUSE_RENT_ALLOWANCE') && lines.some((l) => l.kind === 'EARNING' && l.taxRole === 'HOUSE_RENT_SALARY')

  // a whole tax year at this salary: joined before it, nothing paid or typed for it yet
  const joined = new Date(taxYearFrom.getTime() - DAY)
  const yearEndMonth = new Date(Date.UTC(taxYearFrom.getUTCFullYear() + 1, 2, 1))
  const person: Omit<deductionsService.Person, 'tax'> = {
    earnings,
    deductionInputs: [],
    employmentType: own.employmentType,
    stateCode: own.workLocation ? own.workLocation.stateCode : undefined,
    monthlyTaxable: monthlyOf((l) => l.taxable),
    monthlyRentAllowance: monthlyOf((l) => l.taxRole === 'HOUSE_RENT_ALLOWANCE'),
    monthlyRentSalary: monthlyOf((l) => l.taxRole === 'HOUSE_RENT_SALARY'),
    dateOfBirth: fact.dateOfBirth,
    gender: fact.gender,
    isPhysicallyDisabled: fact.isPhysicallyDisabled,
    dateOfJoining: joined,
    dateOfLeaving: null,
    hasPan: fact.hasPan,
    statutory: fact.statutory,
    salaries: [{ effectiveFrom: joined, lines: breakup.lines }],
    opening: null,
    earlier: new Map(),
  }
  const roleComponent = new Map<StatutoryRole, number>(components.filter((c) => c.statutoryRole).map((c) => [c.statutoryRole!, c.id]))
  const declaration = { claims: claims.filter((c) => c.amount > 0), rents: rent && rent.monthlyRent > 0 ? [{ fromMonth: taxYearFrom, toMonth: yearEndMonth, monthlyRent: rent.monthlyRent, inListedCity: rent.inListedCity }] : [] }

  const regimeOf = (regime: TaxRegime) => {
    // each month of the year (professional tax and LWF can differ by month); the tax from April, the first month
    let sheet: deductionsService.TaxSheet | null = null
    const year = new Map<StatutoryRole, number>()
    let firstMonth: { role: StatutoryRole; amount: number }[] = []
    for (let i = 0; i < 12; i++) {
      const from = new Date(Date.UTC(taxYearFrom.getUTCFullYear(), 3 + i, 1))
      const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 0))
      const result = deductionsService.workOutDeductions({ ...person, tax: { ...declaration, regime } }, { from, to, payMonth: from, settings, components: info, roleComponent, taxForecast: true })
      if (result.heldFor.length) {
        const problem = own.employmentType === 'CONSULTANT' ? CONSULTANT : result.notes.some((n) => n.includes('surcharge')) ? SURCHARGE : CANNOT
        return { sheet: null, problem, monthly: null, yearly: null }
      }
      if (i === 0) sheet = result.taxSheet
      const deductions = result.lines.flatMap((l) => {
        const c = info.get(l.salaryComponentId)
        return c?.kind === 'DEDUCTION' && c.statutoryRole && c.statutoryRole !== 'INCOME_TAX' ? [{ role: c.statutoryRole, amount: l.amount }] : []
      })
      if (i === 0) firstMonth = deductions
      for (const d of deductions) year.set(d.role, fromPaise((toPaise(year.get(d.role) ?? 0)) + toPaise(d.amount)))
    }
    if (!sheet) return { sheet: null, problem: CANNOT, monthly: null, yearly: null }
    const yearGross = fromPaise(toPaise(gross) * 12)
    const yearDeductions = [...year].map(([role, amount]) => ({ role, amount }))
    const otherYear = yearDeductions.reduce((sum, d) => sum + toPaise(d.amount), 0)
    const takeHomeYear = fromPaise(toPaise(yearGross) - otherYear - toPaise(sheet.yearTax))
    const otherMonth = firstMonth.reduce((sum, d) => sum + toPaise(d.amount), 0)
    return {
      sheet,
      problem: null,
      // April's month: the gross, the deductions and its TDS (the year's tax / 12 - the pay run spreads it this way when
      // nothing changes in the year)
      monthly: { gross, deductions: firstMonth, tds: sheet.monthly, takeHome: fromPaise(toPaise(gross) - otherMonth - toPaise(sheet.monthly)) },
      yearly: { gross: yearGross, deductions: yearDeductions, tax: sheet.yearTax, takeHome: takeHomeYear },
    }
  }
  return { ...base, breakup: { structure: breakup.structure, monthlyCtc: breakup.monthlyCtc, gross, lines }, rentCounted, regimes: { NEW: regimeOf('NEW'), OLD: regimeOf('OLD') } }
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
  await removeFiles(await prisma.$transaction((tx) => applyDeclaration(employee.id, input, viewer.employeeId, false, tx)))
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
        // lines HR has not reviewed yet (part 2)
        toReview: [...e.taxClaims, ...e.taxRentClaims].filter((line) => line.reviewStatus === 'PENDING').length,
        changedAt: changed.length ? new Date(Math.max(...changed)) : null,
        own: e.id === viewer.employeeId,
      }
    }),
    total,
    // the regime choice period of the tax year (one for every company), or none
    setting: setting ? { regimeChoiceFrom: setting.regimeChoiceFrom, regimeChoiceTo: setting.regimeChoiceTo, joinerChoiceDays: setting.joinerChoiceDays, proofFrom: setting.proofFrom, proofTo: setting.proofTo, updatedAt: setting.updatedAt, updatedBy: person(setting.updatedById) } : null,
    // where the tax year stands with its proofs today
    proof: proofStage(setting, today()),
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
  const orphans = await prisma.$transaction(async (tx) => {
    const employee = await employeeToChange(viewer, employeeCode, tx)
    return applyDeclaration(employee.id, input, viewer.employeeId, true, tx)
  })
  await removeFiles(orphans)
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
  // (the proof period lies inside the tax year)
  if (data.proofFrom && data.proofTo && (data.proofFrom < taxYearFrom || data.proofTo > yearEndOf(taxYearFrom))) throw bad('The proof period lies inside the tax year (1 April to 31 March)')
  const setting = await prisma.$transaction((tx) => taxDeclarationsRepository.saveSetting(taxYearFrom, data, viewer.employeeId, tx))
  return { taxYearFrom: setting.taxYearFrom, regimeChoiceFrom: setting.regimeChoiceFrom, regimeChoiceTo: setting.regimeChoiceTo, joinerChoiceDays: setting.joinerChoiceDays, proofFrom: setting.proofFrom, proofTo: setting.proofTo }
}

// --- Proofs and their review (part 2, approved by the user 2026-12-07) ---

const MAX_PROOFS_A_LINE = 10
const taxYearLabel = (from: Date) => `${from.getUTCFullYear()}-${String((from.getUTCFullYear() + 1) % 100).padStart(2, '0')}`

// The line a proof is for, with whose it is - or NOT_FOUND
async function lineOf(line: { claimId?: number | undefined; rentClaimId?: number | undefined }, employeeId: number, db?: DbClient) {
  const found = line.claimId ? await taxDeclarationsRepository.findClaim(line.claimId, db) : line.rentClaimId ? await taxDeclarationsRepository.findRent(line.rentClaimId, db) : null
  if (!found || found.employeeId !== employeeId) throw new ORPCError('NOT_FOUND', { message: 'No such line of the declaration' })
  return found
}

// Attaches a proof file to a line (PDF / JPG / PNG, checked from the file's content) - stored as
// employees/<code>/TAX_PROOF-<tax year>/<date>_<random>.<ext>. One's own: in Employee self-service, inside the proof
// period - a line already reviewed is then reviewed again. HR for an employee (a paper proof): any day the tax year can
// be corrected.
export async function uploadProof(viewer: CurrentUser, { employeeCode, file, confirmed, ...line }: UploadProofInput) {
  const own = employeeCode === undefined
  if (own) assertSelfService(viewer)
  else assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  const employee = own ? await me(viewer) : await employeeToChange(viewer, employeeCode)
  const found = await lineOf(line, employee.id)
  const day = today()
  if (own && !proofStage(await taxDeclarationsRepository.findSetting(found.taxYearFrom), day).open) throw new ORPCError('FORBIDDEN', { message: 'Proofs are attached inside the proof period HR sets for the tax year - ask HR' })
  if (!own && !correctable(found.taxYearFrom, day)) throw bad('Proofs can be added for the current tax year, the next one or the one just ended')
  if (found.proofs >= MAX_PROOFS_A_LINE) throw bad(`A line has at most ${MAX_PROOFS_A_LINE} proof files - remove one first`)
  // every item of the head's proof checklist ticked (the user, 2026-12-22) - for HR's paper proof too
  const ticked = new Set(confirmed ?? [])
  const unticked = found.checklist.filter((item) => !ticked.has(item))
  if (unticked.length) throw bad(`Check that the proof shows each item of the list and tick it: ${unticked.join('; ')}`)
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mimeType = detectFileType(bytes)
  if (!mimeType) throw bad('Only PDF, JPG or PNG files can be attached')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const storageKey = await saveFile({ area: 'employees', owner: [employee.employeeCode], what: `TAX_PROOF-${taxYearLabel(found.taxYearFrom)}` }, mimeType, bytes)
  try {
    await prisma.$transaction(async (tx) => {
      const placed = { claimId: line.claimId ?? null, rentClaimId: line.rentClaimId ?? null }
      await taxDeclarationsRepository.createProof({ employeeId: employee.id, taxYearFrom: found.taxYearFrom, ...placed, storageKey, fileName: cleanFileName(file.name, 'proof'), mimeType, sizeBytes: bytes.byteLength, sha256, confirmedChecklist: found.checklist }, viewer.employeeId, tx)
      // (the employee adds a proof to a line HR already looked at: it is looked at again)
      if (own && found.reviewStatus !== 'PENDING') await taxDeclarationsRepository.reviewAgain(placed, viewer.employeeId, tx)
    })
  } catch (error) {
    await deleteFile(storageKey) // no row -> no orphan file
    throw error
  }
  return own ? viewOf(employee, found.taxYearFrom, 'EMPLOYEE', true) : get(viewer, { employeeCode, taxYearFrom: found.taxYearFrom })
}

// The proof, for its owner or for Payroll over the owner's whole company - else NOT_FOUND
async function proofFor(viewer: CurrentUser, id: number) {
  const proof = await taxDeclarationsRepository.findProof(id)
  if (!proof) throw new ORPCError('NOT_FOUND', { message: 'No such proof' })
  const own = proof.employeeId === viewer.employeeId
  const employee = await employeesService.findSummaryById(proof.employeeId)
  const level = employee && levelOver(viewer, 'PAYROLL', companySlice(employee.companyId))
  if (!employee || (!own && !level)) throw new ORPCError('NOT_FOUND', { message: 'No such proof' })
  return { proof, own, level, employee }
}

// Opens a proof file: one's own (both portals), or with Payroll View over the employee's whole company
export async function downloadProof(viewer: CurrentUser, { id }: { id: number }) {
  const { proof } = await proofFor(viewer, id)
  const bytes = await readStoredFile(proof.storageKey)
  return new File([new Uint8Array(bytes)], proof.fileName, { type: proof.mimeType })
}

// Removes a proof: one's own in Employee self-service, inside the proof period, while its line is not reviewed; or HR
// with Payroll Edit over the whole company (never their own there)
export async function deleteProof(viewer: CurrentUser, { id }: { id: number }) {
  const { proof, own, level } = await proofFor(viewer, id)
  if (own) {
    assertSelfService(viewer)
    if (!proofStage(await taxDeclarationsRepository.findSetting(proof.taxYearFrom), today()).open) throw new ORPCError('FORBIDDEN', { message: 'The proof period is over - ask HR' })
    if ((proof.claim ?? proof.rentClaim)?.reviewStatus !== 'PENDING') throw new ORPCError('CONFLICT', { message: 'HR has reviewed this line - its proofs stay' })
  } else {
    assertAccess(viewer.access, 'PAYROLL', 'WRITE')
    if (level !== 'WRITE') throw new ORPCError('FORBIDDEN', { message: "Removing someone's proof needs Payroll Edit for their whole company" })
  }
  const { storageKey } = await prisma.$transaction((tx) => taxDeclarationsRepository.deleteProof(id, tx))
  await removeFiles([storageKey])
  return { id }
}

// HR's review of the lines of an employee's declaration: accepted in full, in part (the amount that counts - a rent row:
// the rent a month - with the reason), rejected (with the reason), or back to "to be reviewed". Payroll Edit over the
// employee's whole company, never one's own.
export async function review(viewer: CurrentUser, { employeeCode, taxYearFrom, claims, rents }: ReviewInput) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  if (!correctable(taxYearFrom, today())) throw bad('A declaration is reviewed for the current tax year, the next one or the one just ended')
  await prisma.$transaction(async (tx) => {
    const employee = await employeeToChange(viewer, employeeCode, tx)
    const [savedClaims, savedRents] = await Promise.all([taxDeclarationsRepository.listClaims(employee.id, taxYearFrom, tx), taxDeclarationsRepository.listRents(employee.id, taxYearFrom, tx)])
    const now = new Date()
    const decided = (declared: number, d: ReviewInput['claims'][number]): taxDeclarationsRepository.Review => {
      if (d.status === 'PENDING') return { reviewStatus: 'PENDING', acceptedAmount: null, reviewNote: null, reviewedAt: null, reviewedById: null }
      if (d.status === 'PARTLY' && d.acceptedAmount! >= declared) throw bad('Accepted in part means less than what was declared - accept the line in full instead')
      return { reviewStatus: d.status, acceptedAmount: d.status === 'ACCEPTED' ? declared : d.status === 'PARTLY' ? d.acceptedAmount! : 0, reviewNote: d.note ?? null, reviewedAt: now, reviewedById: viewer.employeeId }
    }
    for (const d of claims) {
      const line = savedClaims.find((c) => c.id === d.id)
      if (!line) throw new ORPCError('CONFLICT', { message: 'The declaration was changed meanwhile - reload and try again' })
      await taxDeclarationsRepository.reviewClaim(d.id, decided(line.amount, d), viewer.employeeId, tx)
    }
    for (const d of rents) {
      const line = savedRents.find((r) => r.id === d.id)
      if (!line) throw new ORPCError('CONFLICT', { message: 'The declaration was changed meanwhile - reload and try again' })
      await taxDeclarationsRepository.reviewRent(d.id, decided(line.monthlyRent, d), viewer.employeeId, tx)
    }
  })
  return get(viewer, { employeeCode, taxYearFrom })
}

// --- The yearly tax sheet (part 4 - approved by the user 2026-12-08) ---

// (the pay run's own reader of a year's lines, taken some people at a time: about 5 seconds for 2,400 people with 12
// approved months - 439,000 lines - measured 2026-12-08; the lines of the whole company at once would only use more memory)
const PEOPLE_AT_ONCE = 250
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const total = (amounts: number[]) => fromPaise(amounts.reduce((sum, a) => sum + toPaise(a), 0))
const WORKED_OUT = "Worked out by RashmiOne today - with today's settings and what counts of the declaration today - on what the approved pay runs have paid so far. Not a figure a pay run saved."

// One company's Excel workpapers for the tax year.
// - Salary payments: the approved run's earnings and tax for completed salary payments in the payment-date tax year.
// - People, Months: approved payroll-month amounts (including amounts awaiting payment) for this deductor,
//   and apart from it what the tax counted from other companies of the group and from the opening figures.
// - Tax worked out, Claims: worked out again today by the pay run's calculator (`yearTax`) on the approved runs alone
//   (never a draft, whatever the payroll setting says; nothing projected for months not approved yet) - so the sheet
//   says what today's settings and declarations make of the year, not what each run deducted on. Consultants' TDS is
//   typed, never worked out.
// - Quarters: the TDS deducted against the challans deposited - only with Statutory deposits over the whole company too.
// PAN in full (the user's choice, 2026-12-08). Our own plain layout for preparing and checking the yearly statements and
// certificates - not an official certificate or file (their layouts wait for the CA's samples; each sheet's name says
// "not official"); employees get nothing from it. Payroll and Salary View over the whole company; a year with a line from before the classification snapshots
// is refused.
export async function yearSheet(viewer: CurrentUser, { companyId, taxYearFrom }: YearSheetInput) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  if (!levelOver(viewer, 'PAYROLL', companySlice(companyId))) throw new ORPCError('NOT_FOUND', { message: 'No payroll company found' })
  if (!peopleService.seesSalaries(viewer, companyId)) throw new ORPCError('FORBIDDEN', { message: "The yearly tax sheet shows each person's pay and tax - it also needs Salary View over the whole company" })
  const next = nextYearOf(taxYearFrom)
  const scope = wholeCompanyScopeOf(viewer, 'PAYROLL')
  const [runs, salaryPayments] = await Promise.all([
    depositsRepository.listFinalRuns(scope, { companyId, from: taxYearFrom, before: next }),
    depositsService.companySalaryPayments(scope, companyId, { from: taxYearFrom, before: next }),
  ])
  if (!runs.length && !salaryPayments.length) throw new ORPCError('NOT_FOUND', { message: 'No approved payroll or recorded salary payments of this company in that tax year' })
  const runIds = runs.map((r) => r.id)
  const unverified = () => new ORPCError('CONFLICT', { message: peopleService.UNVERIFIED_CLASSIFICATIONS })
  if (salaryPayments.some((row) => row.unverified) || (await depositsRepository.listUnverifiedRuns(runIds)).size) throw unverified()
  const payMonthOf = new Map(runs.map((r) => [r.id, r.payMonth]))
  const [paid, settings, setting, company, quarters] = await Promise.all([
    depositsRepository.listTaxPeople(runIds),
    statutoryService.loadSettings(),
    taxDeclarationsRepository.findSetting(taxYearFrom),
    companiesService.getCompany(companyId),
    depositsService.taxYearQuarters(viewer, companyId, taxYearFrom, salaryPayments),
  ])
  const due = proofStage(setting, today()).due
  // this company's pay months of each person, from the runs' own lines
  const months = paid
    .filter((p) => p.earnings !== 0 || p.tax !== 0)
    .map((p) => ({ ...p, payMonth: payMonthOf.get(p.runId)! }))
    .sort((x, y) => x.employeeCode.localeCompare(y.employeeCode) || x.payMonth.getTime() - y.payMonth.getTime())
  const monthsOf = new Map<number, typeof months>()
  for (const m of months) (monthsOf.get(m.employeeId) ?? monthsOf.set(m.employeeId, []).get(m.employeeId)!).push(m)
  const ids = [...monthsOf.keys()]
  const reportIds = [...new Set([...ids, ...salaryPayments.map((p) => p.employeeId)])]
  const [pans, person] = await Promise.all([employeesService.listPans(reportIds), employeesService.lookupPeople(reportIds)])
  const heads = settings.claimHeads.filter((h) => h.fromTaxYear <= taxYearFrom && (h.toTaxYear === null || h.toTaxYear >= taxYearFrom))
  const yearEnd = yearEndOf(taxYearFrom)

  type Person = {
    employeeId: number
    employeeCode: string
    paidAs: 'Employee' | 'Consultant' | 'Both'
    regime: TaxRegime | null
    joined: Date | null
    left: Date | null
    months: number
    here: { earnings: number; taxable: number | null; tax: number }
    elsewhere: { taxable: number | null; tax: number }
    opening: { throughPayMonth: Date; taxableIncome: number; taxDeducted: number } | null
    sheet: deductionsService.TaxSheet | null
    notes: string[]
  }
  type Claim = { employeeId: number; employeeCode: string; head: string; inRegime: boolean; typed: number; accepted: number | null; notReviewed: number; fromPayroll: number | null; limit: number | null; counted: number | null }
  const people: Person[] = []
  const claims: Claim[] = []
  for (let i = 0; i < ids.length; i += PEOPLE_AT_ONCE) {
    const batch = ids.slice(i, i + PEOPLE_AT_ONCE)
    const [lines, facts, openings, declared] = await Promise.all([
      deductionsRepository.listEarlierTaxLines(batch, taxYearFrom, next, { finalisedOnly: true }),
      employeesService.listPayrollFacts(batch, yearEnd),
      openingsService.openingsFor(batch, taxYearFrom),
      taxDeclarationsRepository.listForEmployees(batch, taxYearFrom),
    ])
    const counted = deductionsService.earlierMonthsOf(lines)
    if (counted.unverified) throw unverified()
    const elsewhereOf = deductionsService.earlierMonthsOf(lines.filter((l) => l.companyId !== companyId)).earlierOf
    const declarations = declarationsOf(declared, due)
    const factOf = new Map(facts.map((f) => [f.id, f]))
    const openingOf = new Map(openings.map((o) => [o.employeeId, o]))
    for (const id of batch) {
      const mine = monthsOf.get(id)!
      const fact = factOf.get(id)
      const opening = openingOf.get(id) ?? null
      const elsewhere = [...(elsewhereOf.get(id)?.values() ?? [])]
      const asConsultant = mine.filter((m) => m.fees).length
      const notes: string[] = []
      if (mine.some((m) => m.taxable === null) || elsewhere.some((m) => m.taxableUnverified)) {
        notes.push('Earlier payroll lacks saved taxable classifications. Unverified taxable pay is blank.')
      }
      let sheet: deductionsService.TaxSheet | null = null
      if (!fact) notes.push('No employee record found')
      else if (asConsultant === mine.length) notes.push('A consultant: the TDS on fees is typed by HR, never worked out')
      else {
        const person = { dateOfBirth: fact.dateOfBirth, dateOfJoining: fact.dateOfJoining, dateOfLeaving: fact.dateOfLeaving, opening, earlier: counted.earlierOf.get(id) ?? new Map<string, deductionsService.EarlierMonth>(), monthlyTaxable: 0, monthlyRentAllowance: 0, monthlyRentSalary: 0, tax: declarations.get(id) ?? deductionsService.NO_DECLARATION }
        const result = deductionsService.yearTax(person, settings, taxYearFrom, null, null)
        if ('sheet' in result) sheet = result.sheet
        else notes.push(result.note)
        if (asConsultant) notes.push(`A consultant in ${asConsultant} of the pay months - every month is counted as salary here: check by hand`)
      }
      const inOpening = opening ? mine.filter((m) => m.payMonth <= opening.throughPayMonth).length : 0
      if (inOpening) notes.push(`${inOpening} pay ${inOpening === 1 ? 'month is' : 'months are'} inside the opening figures: the tax counts what was typed there, not the runs`)
      const employeeCode = mine.at(-1)!.employeeCode
      people.push({
        employeeId: id,
        employeeCode,
        paidAs: asConsultant === mine.length ? 'Consultant' : asConsultant ? 'Both' : 'Employee',
        regime: sheet?.regime ?? null,
        joined: fact?.dateOfJoining ?? null,
        left: fact?.dateOfLeaving ?? null,
        months: mine.length,
        here: { earnings: total(mine.map((m) => m.earnings)), taxable: mine.some((m) => m.taxable === null) ? null : total(mine.map((m) => m.taxable ?? 0)), tax: total(mine.map((m) => m.tax)) },
        elsewhere: { taxable: elsewhere.some((m) => m.taxableUnverified) ? null : total(elsewhere.map((m) => m.taxable)), tax: total(elsewhere.map((m) => m.tds)) },
        opening,
        sheet,
        notes,
      })
      // what they declared under each head of the tax year, what HR accepted of it and what counts
      const typedClaims = declared.claims.filter((c) => c.employeeId === id)
      const typedRents = declared.rents.filter((r) => r.employeeId === id)
      for (const head of heads) {
        const rows = head.kind === 'HOUSE_RENT' ? typedRents.map((r) => ({ typed: r.monthlyRent * monthsIn(r.fromMonth, r.toMonth), accepted: r.acceptedAmount === null ? null : r.acceptedAmount * monthsIn(r.fromMonth, r.toMonth) })) : typedClaims.filter((c) => c.headId === head.id).map((c) => ({ typed: c.amount, accepted: c.acceptedAmount }))
        const onSheet = sheet?.heads.find((h) => h.headId === head.id)
        if (!rows.length && !onSheet?.fromPayroll && !onSheet?.counted) continue
        const reviewed = rows.filter((r) => r.accepted !== null)
        claims.push({
          employeeId: id,
          employeeCode,
          head: head.name,
          inRegime: !!onSheet,
          typed: total(rows.map((r) => r.typed)),
          accepted: reviewed.length ? total(reviewed.map((r) => r.accepted!)) : null,
          notReviewed: rows.length - reviewed.length,
          fromPayroll: onSheet?.fromPayroll ?? null,
          limit: head.yearlyLimit,
          counted: sheet ? (onSheet?.counted ?? 0) : null,
        })
      }
    }
  }
  people.sort((x, y) => x.employeeCode.localeCompare(y.employeeCode))
  claims.sort((x, y) => x.employeeCode.localeCompare(y.employeeCode) || x.head.localeCompare(y.head))

  const nameOf = (employeeId: number) => person(employeeId)?.name ?? ''
  const year = taxYearLabel(taxYearFrom)
  const approved = [...new Set(runs.map((r) => r.payMonth.getTime()))].sort((x, y) => x - y)
  salaryPayments.sort((a, b) => a.paidOn.getTime() - b.paidOn.getTime() || a.employeeCode.localeCompare(b.employeeCode))
  const worked = <T,>(header: string, width: number, value: (row: T) => number | null) => ({ header, width, note: WORKED_OUT, value })
  return reportFile(
    [
      reportSheet(depositsService.notOfficial('Salary payments'), salaryPayments, [
        { header: 'Salary paid on', date: true, width: 13, value: (p) => p.paidOn },
        { header: 'Pay month', width: 11, value: (p) => MONTH.format(p.run.payMonth) },
        { header: 'Employee code', text: true, width: 14, value: (p) => p.employeeCode },
        { header: 'Name', width: 26, value: (p) => nameOf(p.employeeId) },
        { header: 'PAN', text: true, width: 13, value: (p) => pans.get(p.employeeId) ?? '' },
        { header: 'Earnings paid', width: 13, value: (p) => p.earnings },
        { header: 'Taxable pay', width: 13, note: depositsService.TAXABLE_NOTE, value: (p) => p.taxable },
        { header: 'Tax deducted', width: 13, value: (p) => p.tax },
      ]),
      reportSheet(depositsService.notOfficial('People'), people, [
        { header: 'Employee code', text: true, width: 14, value: (p) => p.employeeCode },
        { header: 'Name', width: 26, value: (p) => nameOf(p.employeeId) },
        { header: 'PAN', text: true, width: 13, value: (p) => pans.get(p.employeeId) ?? '' },
        { header: 'Paid as', width: 11, value: (p) => p.paidAs },
        { header: 'Joined', date: true, width: 12, value: (p) => p.joined },
        { header: 'Left', date: true, width: 12, value: (p) => p.left },
        { header: 'Pay months', width: 9, value: (p) => p.months },
        { header: `${company.code}: earnings paid`, width: 14, value: (p) => p.here.earnings },
        { header: `${company.code}: taxable pay`, width: 14, value: (p) => p.here.taxable },
        { header: `${company.code}: tax deducted`, width: 14, value: (p) => p.here.tax },
        { header: 'Other group companies: taxable pay', width: 16, value: (p) => p.elsewhere.taxable },
        { header: 'Other group companies: tax deducted', width: 16, value: (p) => p.elsewhere.tax },
        { header: 'Opening figures: through', width: 13, value: (p) => (p.opening ? MONTH.format(p.opening.throughPayMonth) : null) },
        { header: 'Opening figures: taxable income', width: 15, value: (p) => p.opening?.taxableIncome ?? null },
        { header: 'Opening figures: tax deducted', width: 15, value: (p) => p.opening?.taxDeducted ?? null },
        { header: 'Notes', width: 50, value: (p) => p.notes.join('\n') },
      ]),
      reportSheet(depositsService.notOfficial('Tax worked out'), people, [
        { header: 'Employee code', text: true, width: 14, value: (p) => p.employeeCode },
        { header: 'Name', width: 26, value: (p) => nameOf(p.employeeId) },
        { header: 'Regime', width: 9, value: (p) => (p.regime === 'OLD' ? 'Old' : p.regime === 'NEW' ? 'New' : '') },
        worked<Person>('Income so far', 14, (p) => p.sheet?.income ?? null),
        worked<Person>('Standard deduction', 13, (p) => p.sheet?.standardDeduction ?? null),
        worked<Person>('Claims counted', 13, (p) => p.sheet?.claimed ?? null),
        worked<Person>('Taxable income', 14, (p) => p.sheet?.taxableIncome ?? null),
        worked<Person>('Tax on the slabs', 13, (p) => p.sheet?.slabTax ?? null),
        worked<Person>('Rebate', 11, (p) => p.sheet?.rebate ?? null),
        worked<Person>('Cess', 11, (p) => p.sheet?.cess ?? null),
        worked<Person>('Tax on the income so far', 14, (p) => p.sheet?.yearTax ?? null),
        worked<Person>('Tax deducted so far', 14, (p) => p.sheet?.deducted ?? null),
        // (below zero: more was deducted than the income so far asks for)
        worked<Person>('Balance (tax less deducted)', 14, (p) => (p.sheet ? total([p.sheet.yearTax, -p.sheet.deducted]) : null)),
        { header: 'Notes', width: 50, value: (p) => p.notes.join('\n') },
      ]),
      reportSheet(depositsService.notOfficial('Months'), months, [
        { header: 'Employee code', text: true, width: 14, value: (m) => m.employeeCode },
        { header: 'Name', width: 26, value: (m) => nameOf(m.employeeId) },
        { header: 'Pay month', width: 11, value: (m) => MONTH.format(m.payMonth) },
        { header: 'Paid as', width: 11, value: (m) => (m.fees ? 'Consultant' : 'Employee') },
        { header: 'Earnings paid', width: 13, value: (m) => m.earnings },
        { header: 'Taxable pay', width: 13, note: depositsService.TAXABLE_NOTE, value: (m) => m.taxable },
        { header: 'Tax deducted', width: 13, value: (m) => m.tax },
      ]),
      reportSheet(depositsService.notOfficial('Claims'), claims, [
        { header: 'Employee code', text: true, width: 14, value: (c) => c.employeeCode },
        { header: 'Name', width: 26, value: (c) => nameOf(c.employeeId) },
        { header: 'Claim head', width: 30, value: (c) => c.head },
        { header: 'Declared', width: 13, value: (c) => c.typed },
        { header: 'Accepted by HR', width: 13, value: (c) => c.accepted },
        { header: 'Lines not reviewed', width: 10, value: (c) => c.notReviewed },
        { header: 'From the pay runs', width: 13, value: (c) => c.fromPayroll },
        { header: 'Yearly limit', width: 12, value: (c) => c.limit },
        worked<Claim>('Counted in the tax', 13, (c) => c.counted),
        { header: 'In their regime', width: 10, value: (c) => (c.counted === null ? '' : c.inRegime ? 'Yes' : 'No') },
      ]),
      ...(quarters
        ? [
            reportSheet(depositsService.notOfficial('Quarters'), quarters, [
              { header: 'Quarter', width: 9, value: (q) => `Q${q.quarter}` },
              { header: 'Months', width: 20, value: (q) => q.months },
              { header: 'Reporting basis', width: 24, value: (q) => q.basis },
              { header: 'Line', width: 28, value: (q) => q.line },
              { header: 'Months with tax', width: 10, value: (q) => q.payMonths },
              { header: 'Challans', width: 10, value: (q) => q.challans },
              { header: 'Tax deducted', width: 14, value: (q) => q.deducted },
              { header: 'Tax deposited', width: 14, value: (q) => q.deposited },
              { header: 'Still to deposit', width: 14, value: (q) => q.difference },
            ]),
          ]
        : []),
    ],
    {
      title: `Yearly tax sheet (not the official file) · ${company.code} · ${year}`,
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: `Use Salary payments for salary TDS in ${company.code} by actual payment date in the selected tax year. Quarters reconciles the same salary payment months to challans when Statutory deposits access is available. Consultant figures use payroll months and need verification against the books. People, Months, Tax worked out and Claims are payroll-month calculation workpapers and can include approved pay awaiting payment. They use current tax settings and declarations with no projection. Taxable pay uses the classifications saved on the run and the saved taxable loan benefit. A blank taxable figure needs historical reconciliation. This workbook is for checking figures for the yearly statements and certificates.`,
      filters: [
        { label: 'Company', value: `${company.code} · ${company.name}` },
        { label: 'Company PAN', value: company.pan ?? 'not entered (Organization › Companies)' },
        { label: 'Company TAN', value: company.tan ?? 'not entered (Organization › Companies)' },
        { label: 'Tax year', value: year },
        { label: 'Approved pay months', value: approved.length ? `${approved.length}: ${MONTH.format(approved[0]!)} to ${MONTH.format(approved.at(-1)!)}` : '0' },
        { label: 'Declarations', value: due ? 'The proof period is over: only what HR accepted counts' : 'Counted as typed (the proof period is not over, or none is set)' },
        ...(quarters ? [] : [{ label: 'Quarters', value: 'Left out: the challans need Statutory deposits View over the whole company' }]),
      ],
    },
    `tax-year-sheet-${company.code}-${year}`,
  )
}
