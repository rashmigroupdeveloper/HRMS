import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { ALL_OF_GROUP, assertGroupWide, levelOver } from '#core/auth/scope'
import { prisma, type DbClient, type Gender, type StatutoryParameter, type StatutoryRole, type StatutoryScheme, type TaxRegime } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { salaryComponentsService } from '#modules/organization'
import { formatDate, today, yearsOld } from '#shared/utils/dates'
import { fromPaise, toPaise } from '#shared/utils/money'
import type { z } from 'zod'
import * as statutoryRepository from './statutory.repository.js'
import type { PtSlabRow, TaxSlabRow } from './statutory.repository.js'
import type { ComponentInfo } from '../deductions/deductions.service.js'
import type { SaveClaimHeadInput, SavePtSlabsInput, SaveTaxSlabsInput, saveDueDateInput, saveLwfInput, saveRateInput, saveSettingsInput, wageCheckInput } from './statutory.schema.js'

// Payroll stage 4 (approved by the user 2026-11-27): the statutory settings - every rate, ceiling and slab payroll works
// with is a dated row entered here from the official notification (the CA checks them); nothing is seeded or written in
// code. One list for the whole group: reading needs Payroll View, changing needs Payroll Edit for every company
// (assertGroupWide). A pay run reads them when its pay is worked out; a missing row holds the person, never a zero.

const WHAT = 'The statutory rates and slabs'

// Rates in percent (at most 100); the others are rupees (a month or a year) or years
const PERCENT = new Set<StatutoryParameter>([
  'PF_EMPLOYEE_RATE',
  'PF_EMPLOYER_RATE',
  'EPS_RATE',
  'EDLI_RATE',
  'ESIC_EMPLOYEE_RATE',
  'ESIC_EMPLOYER_RATE',
  'TAX_CESS_RATE',
  'LOAN_BENCHMARK_RATE',
  'TAX_RENT_LISTED_CITY_PERCENT',
  'TAX_RENT_OTHER_CITY_PERCENT',
  'TAX_RENT_OVER_SALARY_PERCENT',
  'WAGES_MIN_SHARE',
  'TAX_NO_PAN_MIN_RATE',
])

// --- The payroll settings (stage 5, approved by the user 2026-11-27: "nothing should be hardcoded") ---

// Until the row is saved these apply: TDS counts finalised runs only, a 20% change of net pay is a warning, the EPS age
// limit is warned of 2 months ahead, regular wages are due 7 days after the pay period, deposit reminders start 3 days ahead,
// arrears are looked for 6 months back (stage 7)
export const DEFAULT_SETTINGS = { tdsCountsDraftRuns: false, bigChangePercent: 20, epsAgeSoonMonths: 2, paymentDueDays: 7, depositReminderDays: 3, arrearsMonths: 6 }

export async function runSettings(db?: DbClient) {
  const row = await statutoryRepository.findPayrollSetting(db)
  return row
    ? {
        tdsCountsDraftRuns: row.tdsCountsDraftRuns,
        bigChangePercent: row.bigChangePercent,
        epsAgeSoonMonths: row.epsAgeSoonMonths,
        paymentDueDays: row.paymentDueDays,
        depositReminderDays: row.depositReminderDays,
        arrearsMonths: row.arrearsMonths,
      }
    : DEFAULT_SETTINGS
}

export async function saveSettings(viewer: CurrentUser, input: z.infer<typeof saveSettingsInput>) {
  assertCanChange(viewer)
  await prisma.$transaction((tx) => statutoryRepository.savePayrollSetting(input, viewer.employeeId, tx))
  return runSettings()
}

// --- Reading ---

export async function listSettings(viewer: CurrentUser) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const [rates, ptSlabs, lwf, taxSlabs, dueDates, setting, claimHeads] = await Promise.all([
    statutoryRepository.listRates(),
    statutoryRepository.listPtSlabs(),
    statutoryRepository.listLwf(),
    statutoryRepository.listTaxSlabs(),
    statutoryRepository.listDueDates(),
    statutoryRepository.findPayrollSetting(),
    statutoryRepository.listClaimHeads(),
  ])
  const person = await employeesService.lookupPeople([...rates, ...ptSlabs, ...lwf, ...taxSlabs, ...dueDates, ...claimHeads, ...(setting ? [setting] : [])].map((r) => r.updatedById))
  const by = <T extends { createdById: number; updatedById: number }>({ createdById: _c, updatedById, ...row }: T) => ({ ...row, updatedBy: person(updatedById) })
  // the slabs as sets: one State from one day, one regime for one tax year
  const ptSets = new Map<string, { stateCode: string; effectiveFrom: Date; reference: string; updatedAt: Date; slabs: PtSlabRow[] }>()
  for (const s of ptSlabs) {
    const key = `${s.stateCode}:${s.effectiveFrom.getTime()}`
    const set = ptSets.get(key) ?? { stateCode: s.stateCode, effectiveFrom: s.effectiveFrom, reference: s.reference, updatedAt: s.updatedAt, slabs: [] }
    set.slabs.push({ gender: s.gender, wagesFrom: s.wagesFrom, wagesTo: s.wagesTo, amount: s.amount, specialMonth: s.specialMonth, specialAmount: s.specialAmount })
    if (s.updatedAt > set.updatedAt) set.updatedAt = s.updatedAt
    ptSets.set(key, set)
  }
  const taxSets = new Map<string, { regime: TaxRegime; taxYearFrom: Date; ageFrom: number; reference: string; updatedAt: Date; slabs: TaxSlabRow[] }>()
  for (const s of taxSlabs) {
    const key = `${s.regime}:${s.taxYearFrom.getTime()}:${s.ageFrom}`
    const set = taxSets.get(key) ?? { regime: s.regime, taxYearFrom: s.taxYearFrom, ageFrom: s.ageFrom, reference: s.reference, updatedAt: s.updatedAt, slabs: [] }
    set.slabs.push({ incomeFrom: s.incomeFrom, incomeTo: s.incomeTo, ratePercent: s.ratePercent })
    if (s.updatedAt > set.updatedAt) set.updatedAt = s.updatedAt
    taxSets.set(key, set)
  }
  return {
    rates: rates.map(by),
    ptSets: [...ptSets.values()],
    lwf: lwf.map(by),
    taxSets: [...taxSets.values()],
    // when the statutory deposits are due (stage 6 slice 3)
    dueDates: dueDates.map(by),
    // what an employee may claim against income tax (stage 7, the tax year)
    claimHeads: claimHeads.map(by),
    // the payroll settings (stage 5): saved, or the defaults
    settings: setting
      ? {
          tdsCountsDraftRuns: setting.tdsCountsDraftRuns,
          bigChangePercent: setting.bigChangePercent,
          epsAgeSoonMonths: setting.epsAgeSoonMonths,
          paymentDueDays: setting.paymentDueDays,
          depositReminderDays: setting.depositReminderDays,
          arrearsMonths: setting.arrearsMonths,
          saved: true,
          updatedAt: setting.updatedAt,
          updatedBy: person(setting.updatedById),
        }
      : { ...DEFAULT_SETTINGS, saved: false, updatedAt: null, updatedBy: null },
    canChange: levelOver(viewer, 'PAYROLL', ALL_OF_GROUP) === 'WRITE',
  }
}

// Every setting, for working out a pay run (system read: the run was found with whole-company Payroll scope first)
export async function loadSettings(db?: DbClient) {
  const [rates, ptSlabs, lwf, taxSlabs, claimHeads] = await Promise.all([
    statutoryRepository.listRates(db),
    statutoryRepository.listPtSlabs(db),
    statutoryRepository.listLwf(db),
    statutoryRepository.listTaxSlabs(db),
    statutoryRepository.listClaimHeads(db),
  ])
  return { rates, ptSlabs, lwf, taxSlabs, claimHeads }
}

// The claim heads that apply in a tax year - for the declaration forms (a list shared by every company)
export async function claimHeadsOf(taxYearFrom: Date, db?: DbClient) {
  return (await statutoryRepository.listClaimHeads(db)).filter((h) => h.fromTaxYear <= taxYearFrom && (h.toTaxYear === null || h.toTaxYear >= taxYearFrom))
}
export type Settings = Awaited<ReturnType<typeof loadSettings>>

// --- Looking a value up (pure - unit tested) ---

const DAY = 86_400_000
const daysIn = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY) + 1
type Rate = { parameter: StatutoryParameter; effectiveFrom: Date; value: number }

// The value in force on a day (the row with the latest start on or before it), or null
export function valueOn(rates: Rate[], parameter: StatutoryParameter, day: Date): number | null {
  let found: Rate | undefined
  for (const r of rates) if (r.parameter === parameter && r.effectiveFrom <= day && (!found || r.effectiveFrom > found.effectiveFrom)) found = r
  return found ? found.value : null
}

// The value over from..to, weighted by days: a change inside the period splits it at its day (the PF ceiling of 17 Sep
// 2026 - 16 days at the old ceiling, 14 at the new, as the EPFO splits that month). Null when a day has no value.
export function valueOver(rates: Rate[], parameter: StatutoryParameter, from: Date, to: Date): number | null {
  const changes = rates.filter((r) => r.parameter === parameter && r.effectiveFrom > from && r.effectiveFrom <= to).map((r) => r.effectiveFrom.getTime())
  const cuts = [from.getTime(), ...[...new Set(changes)].sort((a, b) => a - b)]
  let total = 0
  for (let i = 0; i < cuts.length; i++) {
    const start = new Date(cuts[i]!)
    const end = i + 1 < cuts.length ? new Date(cuts[i + 1]! - DAY) : to
    const v = valueOn(rates, parameter, start)
    if (v === null) return null
    total += v * daysIn(start, end)
  }
  return total / daysIn(from, to)
}

// The professional-tax slabs of a State in force on a day (its latest set starting on or before it), or null
// --- EPS membership on joining PF (the user, 2026-12-12 - a trainee's move into probation, and every joining) ---
// The EPS scheme's rule (para 6A, GSR 609(E) of 22 Aug 2014), as the old HRMS worked it out; the CA to confirm. In order:
// at the EPS age limit or older - no EPS; a PF member since before 1 Sep 2014 (Form 11) - EPS; an earlier PF member - not
// when Form 11 says they were not in EPS, else by their PF wages at first enrolment against the ceiling then (Form 11), else
// EPS as they had it; a new PF member - EPS only when the PF wages they join on are within the PF wage ceiling. The ceiling
// and the age limit are the dated Statutory settings; none in force - the rule cannot say (HR chooses).
const EPS_CUTOFF = new Date(Date.UTC(2014, 8, 1))
export type EpsFacts = {
  onDate: Date
  dateOfBirth: Date | null
  wasEpfMember: boolean | null
  wasEpsMember: boolean | null
  firstEpfEnrolledOn: Date | null
  // Form 11: a PF member before 1 Sep 2014, and the PF wages (whole rupees a month) at first enrolment
  memberBeforeSep2014: boolean | null
  firstEpfWages: number | null
  // the PF wage ceiling in force on the first enrolment (null: not known - today's is used)
  firstCeiling: number | null
  // a UAN already known (an earlier PF membership)
  hasUan: boolean
  // the monthly PF wages of the salary they join PF on
  pfWagesMonthly: number
  ceiling: number | null
  ageLimit: number | null
}
export function epsMembership(f: EpsFacts): { member: boolean; reason: string } | null {
  if (f.dateOfBirth && f.ageLimit !== null && yearsOld(f.dateOfBirth, f.onDate) >= f.ageLimit) return { member: false, reason: `${f.ageLimit} or older` }
  if (f.memberBeforeSep2014 || (f.firstEpfEnrolledOn && f.firstEpfEnrolledOn < EPS_CUTOFF)) return { member: true, reason: 'a PF member since before 1 Sep 2014' }
  if (f.wasEpfMember || (f.wasEpfMember === null && f.hasUan)) {
    if (f.wasEpsMember === false) return { member: false, reason: 'not an EPS member in the earlier PF membership' }
    const ceilingThen = f.firstCeiling ?? f.ceiling
    if (f.firstEpfWages !== null && ceilingThen !== null) {
      return f.firstEpfWages > ceilingThen
        ? { member: false, reason: 'PF wages at first PF enrolment above the ceiling then' }
        : { member: true, reason: 'PF wages at first PF enrolment within the ceiling then' }
    }
    return { member: true, reason: 'an EPS member in the earlier PF membership' }
  }
  if (f.ceiling === null) return null
  return f.pfWagesMonthly > f.ceiling
    ? { member: false, reason: 'a new PF member with PF wages above the PF wage ceiling' }
    : { member: true, reason: 'a new PF member with PF wages within the PF wage ceiling' }
}

export function ptSlabsOn<T extends PtSlabRow & { stateCode: string; effectiveFrom: Date }>(slabs: T[], stateCode: string, day: Date): T[] | null {
  let start: number | undefined
  for (const s of slabs) if (s.stateCode === stateCode && s.effectiveFrom <= day && (start === undefined || s.effectiveFrom.getTime() > start)) start = s.effectiveFrom.getTime()
  return start === undefined ? null : slabs.filter((s) => s.stateCode === stateCode && s.effectiveFrom.getTime() === start)
}

// The labour welfare fund row of a State in force on a day, or null
export function lwfOn<T extends { stateCode: string; effectiveFrom: Date }>(rows: T[], stateCode: string, day: Date): T | null {
  let found: T | undefined
  for (const r of rows) if (r.stateCode === stateCode && r.effectiveFrom <= day && (!found || r.effectiveFrom > found.effectiveFrom)) found = r
  return found ?? null
}

// The due date of a scheme's deposit for a pay month (the first day of the month): the day of the following month in the
// row in force on the pay month's first day (professional tax and LWF: the State's row) - a day past that month's end is
// its last day. A pay month the row gives a day of its own (March's income tax) takes that day. Null when no row is in
// force ("no due date set" - never guessed).
export function dueOn<T extends { scheme: StatutoryScheme; stateCode: string | null; effectiveFrom: Date; day: number; specialMonth?: number | null; specialDay?: number | null }>(rows: T[], scheme: StatutoryScheme, stateCode: string | null, payMonth: Date): Date | null {
  let found: T | undefined
  for (const r of rows) if (r.scheme === scheme && r.stateCode === stateCode && r.effectiveFrom <= payMonth && (!found || r.effectiveFrom > found.effectiveFrom)) found = r
  if (!found) return null
  const year = payMonth.getUTCFullYear()
  const month = payMonth.getUTCMonth() + 1
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const day = found.specialMonth === month && found.specialDay ? found.specialDay : found.day
  return new Date(Date.UTC(year, month, Math.min(day, lastDay)))
}

// Every due date, for the deposits (system read: a list shared by every company)
export function loadDueDates(db?: DbClient) {
  return statutoryRepository.listDueDates(db)
}

// The income-tax slabs of a regime for a tax year, or null - for someone who reaches `age` in that tax year: the set with
// the highest starting age they have reached (senior citizens' slabs in the old regime; a set from 0 is everyone's)
export function taxSlabsFor<T extends TaxSlabRow & { regime: TaxRegime; taxYearFrom: Date; ageFrom: number }>(slabs: T[], regime: TaxRegime, taxYearFrom: Date, age = 0): T[] | null {
  const reached = slabs.filter((s) => s.regime === regime && s.taxYearFrom.getTime() === taxYearFrom.getTime() && s.ageFrom <= age)
  if (!reached.length) return null
  const ageFrom = Math.max(...reached.map((s) => s.ageFrom))
  return reached.filter((s) => s.ageFrom === ageFrom).sort((a, b) => a.incomeFrom - b.incomeFrom)
}

// --- Checking a set of slabs ---

const bad = (message: string) => new ORPCError('BAD_REQUEST', { message })

// Professional-tax slabs: for each gender (and for everyone) they start at 0, follow on without gaps or overlaps (the
// next starts one rupee after the last ends) and the last has no upper limit - so every gross finds exactly one slab
function checkPtSlabs(slabs: PtSlabRow[]) {
  const groups = new Map<Gender | null, PtSlabRow[]>()
  for (const s of slabs) groups.set(s.gender, [...(groups.get(s.gender) ?? []), s])
  for (const [gender, group] of groups) {
    const who = gender ? `the ${gender.toLowerCase()} slabs` : 'the slabs'
    const sorted = [...group].sort((a, b) => a.wagesFrom - b.wagesFrom)
    if (sorted[0]!.wagesFrom !== 0) throw bad(`${who} must start at 0`)
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1]!
      if (prev.wagesTo === null || sorted[i]!.wagesFrom !== prev.wagesTo + 1) throw bad(`In ${who}, each slab starts one rupee after the one before ends (no gaps or overlaps)`)
    }
    if (sorted.at(-1)!.wagesTo !== null) throw bad(`In ${who}, the last slab has no upper limit`)
  }
}

// Income-tax slabs: start at 0, each starts where the one before ends, the last has no upper limit
function checkTaxSlabs(slabs: TaxSlabRow[]) {
  const sorted = [...slabs].sort((a, b) => a.incomeFrom - b.incomeFrom)
  if (sorted[0]!.incomeFrom !== 0) throw bad('The slabs must start at 0')
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i - 1]!.incomeTo !== sorted[i]!.incomeFrom) throw bad('Each slab starts where the one before ends (no gaps or overlaps)')
  }
  if (sorted.at(-1)!.incomeTo !== null) throw bad('The last slab has no upper limit')
}

// --- Changing, from the API (Payroll Edit for every company) ---

function assertCanChange(viewer: CurrentUser) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  assertGroupWide(viewer, 'PAYROLL', WHAT)
}

export async function saveRate(viewer: CurrentUser, { id, ...data }: z.infer<typeof saveRateInput>) {
  assertCanChange(viewer)
  if (PERCENT.has(data.parameter) && data.value > 100) throw bad('A rate is a percentage - at most 100')
  if (data.parameter === 'EPS_AGE_LIMIT' && !Number.isInteger(data.value)) throw bad('The age limit is in whole years')
  if (data.parameter.startsWith('TAX_') && !(data.effectiveFrom.getUTCMonth() === 3 && data.effectiveFrom.getUTCDate() === 1)) {
    throw bad('Income-tax values go by tax year - start them on 1 April')
  }
  // (the same rate twice from one day: CONFLICT, mapped centrally)
  return prisma.$transaction((tx) => (id ? statutoryRepository.updateRate(id, data, viewer.employeeId, tx) : statutoryRepository.createRate(data, viewer.employeeId, tx)))
}

export async function deleteRate(viewer: CurrentUser, { id }: { id: number }) {
  assertCanChange(viewer)
  return statutoryRepository.deleteRate(id)
}

export async function savePtSlabs(viewer: CurrentUser, input: SavePtSlabsInput) {
  assertCanChange(viewer)
  checkPtSlabs(input.slabs)
  return prisma.$transaction(async (tx) => {
    if (input.replaces) await statutoryRepository.deletePtSet(input.replaces.stateCode, input.replaces.effectiveFrom, tx)
    await statutoryRepository.deletePtSet(input.stateCode, input.effectiveFrom, tx)
    await statutoryRepository.createPtSet(input.stateCode, input.effectiveFrom, input.reference, input.slabs, viewer.employeeId, tx)
    return { stateCode: input.stateCode, effectiveFrom: input.effectiveFrom }
  })
}

export async function deletePtSlabs(viewer: CurrentUser, { stateCode, effectiveFrom }: { stateCode: string; effectiveFrom: Date }) {
  assertCanChange(viewer)
  const { count } = await prisma.$transaction((tx) => statutoryRepository.deletePtSet(stateCode, effectiveFrom, tx))
  if (!count) throw new ORPCError('NOT_FOUND', { message: `No professional-tax slabs for ${stateCode} from ${formatDate(effectiveFrom)}` })
  return { count }
}

export async function saveLwf(viewer: CurrentUser, { id, ...data }: z.infer<typeof saveLwfInput>) {
  assertCanChange(viewer)
  const months = [...new Set(data.months)].sort((a, b) => a - b)
  return prisma.$transaction((tx) => (id ? statutoryRepository.updateLwf(id, { ...data, months }, viewer.employeeId, tx) : statutoryRepository.createLwf({ ...data, months }, viewer.employeeId, tx)))
}

export async function deleteLwf(viewer: CurrentUser, { id }: { id: number }) {
  assertCanChange(viewer)
  return statutoryRepository.deleteLwf(id)
}

export async function saveDueDate(viewer: CurrentUser, { id, ...input }: z.infer<typeof saveDueDateInput>) {
  assertCanChange(viewer)
  // (no special pay month given = none)
  const data = { ...input, specialMonth: input.specialMonth ?? null, specialDay: input.specialDay ?? null }
  if ((data.specialMonth === null) !== (data.specialDay === null)) throw bad('Give both the special pay month and its due day, or neither')
  // (the same scheme and State twice from one day: CONFLICT, mapped centrally)
  return prisma.$transaction((tx) => (id ? statutoryRepository.updateDueDate(id, data, viewer.employeeId, tx) : statutoryRepository.createDueDate(data, viewer.employeeId, tx)))
}

export async function deleteDueDate(viewer: CurrentUser, { id }: { id: number }) {
  assertCanChange(viewer)
  return statutoryRepository.deleteDueDate(id)
}

export async function saveTaxSlabs(viewer: CurrentUser, input: SaveTaxSlabsInput) {
  assertCanChange(viewer)
  checkTaxSlabs(input.slabs)
  return prisma.$transaction(async (tx) => {
    if (input.replaces) await statutoryRepository.deleteTaxSet(input.replaces.regime, input.replaces.taxYearFrom, input.replaces.ageFrom, tx)
    await statutoryRepository.deleteTaxSet(input.regime, input.taxYearFrom, input.ageFrom, tx)
    await statutoryRepository.createTaxSet(input.regime, input.taxYearFrom, input.ageFrom, input.reference, input.slabs, viewer.employeeId, tx)
    return { regime: input.regime, taxYearFrom: input.taxYearFrom, ageFrom: input.ageFrom }
  })
}

export async function deleteTaxSlabs(viewer: CurrentUser, { regime, taxYearFrom, ageFrom }: { regime: TaxRegime; taxYearFrom: Date; ageFrom: number }) {
  assertCanChange(viewer)
  const { count } = await prisma.$transaction((tx) => statutoryRepository.deleteTaxSet(regime, taxYearFrom, ageFrom, tx))
  if (!count) throw new ORPCError('NOT_FOUND', { message: 'No income-tax slabs for that regime, tax year and age' })
  return { count }
}

// --- Claim heads (stage 7, the tax year - approved by the user 2026-12-04) ---

// What a head may take from the pay runs by itself: a deduction from the employee's own pay other than the income tax
const HEAD_ROLES = new Set<StatutoryRole>(['PF_EMPLOYEE', 'ESIC_EMPLOYEE', 'PROFESSIONAL_TAX', 'LWF_EMPLOYEE'])
const taxYearLabel = (from: Date) => `${from.getUTCFullYear()}-${String((from.getUTCFullYear() + 1) % 100).padStart(2, '0')}`

// A head HR or the CA sets up from the law. A head takes typed amounts (AMOUNT), the rent paid (HOUSE_RENT - one in a tax
// year, as the rent is declared once) or only what the pay runs give it (PAYROLL_ONLY). Once someone declared under it,
// its kind stays and its tax years go on covering theirs - a changed limit is a new head from that tax year.
export async function saveClaimHead(viewer: CurrentUser, { id, ...data }: SaveClaimHeadInput) {
  assertCanChange(viewer)
  if (data.kind === 'PAYROLL_ONLY' && !data.payrollRole) throw bad('Say which deduction of the pay runs this head takes (e.g. professional tax)')
  if (data.kind === 'HOUSE_RENT' && data.payrollRole) throw bad('The house-rent head takes nothing from the pay runs by itself')
  if (data.payrollRole && !HEAD_ROLES.has(data.payrollRole)) throw bad("A head can take in only what is deducted from the employee's own pay: PF, ESIC, professional tax or LWF")
  if (data.kind !== 'AMOUNT' && data.fields?.length) throw bad('Only a head with typed lines asks for details on each line')
  if (data.kind === 'PAYROLL_ONLY' && data.proofChecklist?.length) throw bad('Nothing is typed under a head taken from the pay runs - it needs no proof checklist')
  return prisma.$transaction(async (tx) => {
    if (id) {
      const current = await statutoryRepository.findClaimHead(id, tx)
      if (!current) throw new ORPCError('NOT_FOUND', { message: 'No claim head found' })
      const used = await statutoryRepository.claimYearsOf(id, tx)
      if (used) {
        if (current.kind !== data.kind) throw new ORPCError('CONFLICT', { message: 'Employees have declared under this head - its kind stays. End it and add a new head instead' })
        if (data.fromTaxYear > used.from || (data.toTaxYear !== null && data.toTaxYear < used.to)) {
          throw new ORPCError('CONFLICT', { message: `Employees have declared under this head for ${taxYearLabel(used.from)}${used.to > used.from ? ` to ${taxYearLabel(used.to)}` : ''} - its tax years must go on covering them` })
        }
      }
    }
    if (data.kind === 'HOUSE_RENT') {
      const clash = (await statutoryRepository.listClaimHeads(tx)).find(
        (h) => h.kind === 'HOUSE_RENT' && h.id !== id && (h.toTaxYear === null || h.toTaxYear >= data.fromTaxYear) && (data.toTaxYear === null || data.toTaxYear >= h.fromTaxYear),
      )
      if (clash) throw new ORPCError('CONFLICT', { message: `"${clash.name}" is already the house-rent head for those tax years - end it first (one a tax year)` })
    }
    // (the same name twice from one tax year: CONFLICT, mapped centrally)
    const { fields = [], proofChecklist = [], ...rest } = data
    const head = { ...rest, proofChecklist }
    const saved = id ? await statutoryRepository.updateClaimHead(id, head, viewer.employeeId, tx) : await statutoryRepository.createClaimHead(head, viewer.employeeId, tx)
    await saveClaimFields(saved.id, fields, viewer.employeeId, tx)
    return saved
  })
}

// The details a head's lines ask for (the user, 2026-12-22): a field employees answered keeps its type and stays (it can be
// renamed or made optional); one nobody answered can be changed or removed freely. Old answers to a removed choice stay
// as they were typed.
async function saveClaimFields(headId: number, fields: NonNullable<SaveClaimHeadInput['fields']>, actorId: number, tx: DbClient) {
  const saved = await statutoryRepository.listFieldsInUse(headId, tx)
  const savedOf = new Map(saved.map((f) => [f.id, f]))
  const kept = new Set(fields.flatMap((f) => (f.id ? [f.id] : [])))
  for (const f of saved) {
    if (kept.has(f.id)) continue
    if (f.answers) throw new ORPCError('CONFLICT', { message: `Employees have answered "${f.label}" on their lines - it stays. Make it optional instead, or end the head and add a new one from the next tax year` })
    await statutoryRepository.deleteClaimField(f.id, tx)
  }
  for (const [position, { id, ...f }] of fields.entries()) {
    const data = { ...f, choices: f.type === 'CHOICE' ? (f.choices ?? []) : [], position }
    if (!id) {
      await statutoryRepository.createClaimField(headId, data, actorId, tx)
      continue
    }
    const before = savedOf.get(id)
    if (!before) throw new ORPCError('CONFLICT', { message: 'The head was changed meanwhile - reload and try again' })
    if (before.answers && before.type !== f.type) throw new ORPCError('CONFLICT', { message: `Employees have answered "${before.label}" - its kind of answer stays` })
    await statutoryRepository.updateClaimField(id, data, actorId, tx)
  }
}

// Only a head nobody declared under can be deleted (otherwise end it with its last tax year)
export async function deleteClaimHead(viewer: CurrentUser, { id }: { id: number }) {
  assertCanChange(viewer)
  return prisma.$transaction(async (tx) => {
    if (await statutoryRepository.claimYearsOf(id, tx)) throw new ORPCError('CONFLICT', { message: 'Employees have declared under this head - give it a last tax year instead of deleting it' })
    return statutoryRepository.deleteClaimHead(id, tx)
  })
}

// --- The Labour Codes' wage rule (B1) ---

// The Labour Codes' wage rule - section 2(y) of the Code on Wages, its proviso (B1, approved by the user 2026-12-10; ONE
// copy: the half-of-wages deduction limit, the pay-run warning and the salary forms' check all use it). Wages are the
// earnings classified WAGE; the earnings classified ADD_BACK and the employer's PF / pension count towards the whole
// remuneration with them. When the wages are below `sharePercent` (StatutoryParameter WAGES_MIN_SHARE, dated - never in
// code) of that whole, the shortfall is added back: the wages are that share. EXCLUDED earnings, gratuity and a loan paid
// out stay outside both. Amounts in paise; `codeWagesMicro` keeps the exact wages in millionths of a paisa until the
// caller rounds. `missing`: an earning without a classification (or a component unknown) - nothing can be said then.
export function codeWagesOf(lines: { salaryComponentId: number; amount: number }[], components: Map<number, ComponentInfo>, sharePercent: number) {
  const paid = new Map<number, number>()
  for (const line of lines) {
    paid.set(line.salaryComponentId, (paid.get(line.salaryComponentId) ?? 0) + toPaise(line.amount))
  }
  let directWages = 0
  let addBackPay = 0
  let availablePay = 0
  let missing = false
  for (const [id, amount] of paid) {
    if (amount === 0) continue
    const component = components.get(id)
    if (!component) {
      missing = true
      continue
    }
    if (component.statutoryRole === 'PF_EMPLOYER' || component.statutoryRole === 'EPS') addBackPay += amount
    if (component.kind !== 'EARNING' || component.settlementRole === 'GRATUITY' || component.loanRole === 'DISBURSAL') continue
    availablePay += amount
    if (component.wageClassification === 'WAGE') directWages += amount
    else if (component.wageClassification === 'ADD_BACK') addBackPay += amount
    else if (component.wageClassification !== 'EXCLUDED') missing = true
  }
  const whole = directWages + addBackPay
  const codeWagesMicro = Math.max(directWages * 1_000_000, whole * Math.round(sharePercent * 10_000))
  return { wages: directWages, outside: addBackPay, whole, available: availablePay, codeWagesMicro, addedBack: codeWagesMicro > directWages * 1_000_000, missing }
}

// The wage rule for salary breakups, with the figures and components loaded once: (day, monthly lines) -> what it makes of
// them. `share` null: no figure in force that day (nothing is said); `unclassified`: earnings HR has not classified yet.
async function wageRule() {
  const [rates, components] = await Promise.all([statutoryRepository.listRates(), salaryComponentsService.listSalaryComponents(true)])
  const info = new Map(components.map((c) => [c.id, c]))
  return (on: Date, monthly: { salaryComponentId: number; monthlyAmount: number }[]) => {
    const lines = monthly.map((l) => ({ salaryComponentId: l.salaryComponentId, amount: l.monthlyAmount }))
    const unclassified = [...new Set(lines.flatMap((l) => {
      const c = info.get(l.salaryComponentId)
      return c && l.amount > 0 && c.kind === 'EARNING' && c.wageClassification === null && c.settlementRole !== 'GRATUITY' && c.loanRole !== 'DISBURSAL' ? [c.name] : []
    }))]
    const share = valueOn(rates, 'WAGES_MIN_SHARE', on)
    if (share === null) return { on, share: null, above: false, wages: null, outside: null, whole: null, codeWages: null, unclassified }
    const w = codeWagesOf(lines, info, share)
    // (the wages the rule makes, to the paisa - rounded up: a fraction of a paisa above the wages is above them)
    const codeWages = Math.ceil(w.codeWagesMicro / 1_000_000)
    return { on, share, above: !w.missing && w.addedBack, wages: fromPaise(w.wages), outside: fromPaise(w.outside), whole: fromPaise(w.whole), codeWages: fromPaise(codeWages), unclassified }
  }
}

// The wage rule for a salary breakup a screen shows - an offer's, a job change's, a probation confirmation's, the salary in
// force (B1, approved by the user 2026-12-10: a warning, never a block, until the CA confirms how the rule is read). The
// caller sends the amounts; what comes back is the figure in force on the day and what it makes of them - no one's records.
export async function checkWages(input: z.infer<typeof wageCheckInput>) {
  return (await wageRule())(input.on ?? today(), input.lines)
}

// The same for many breakups at once (registered into the employees module for the opening salaries sheet - payroll.service)
export async function checkWagesMany(breakups: { on: Date; lines: { salaryComponentId: number; monthlyAmount: number }[] }[]) {
  if (!breakups.length) return []
  const rule = await wageRule()
  return breakups.map((b) => rule(b.on, b.lines))
}
