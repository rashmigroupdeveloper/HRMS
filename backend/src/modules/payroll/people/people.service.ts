import { guestHousesService } from '#modules/guest-houses'
import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { assertWholeSlice, levelOver, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma, type ActorId, type DayStatus, type DbClient, type PayClass, type PayHold, type PayrollRunKind, type PayrollRunStatus, type SalaryComponentKind } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { fromPaise, toPaise } from '#shared/utils/money'
import * as payrollRepository from '../payroll.repository.js'
import * as calculationRepository from '../calculation/calculation.repository.js'
import * as checksRepository from '../checks/checks.repository.js'
import * as daysRepository from '../days/days.repository.js'
import * as heldRepository from '../held/held.repository.js'
import type { HeldRow } from '../held/held.repository.js'
import * as outsideRepository from '../outside/outside.repository.js'
import * as paymentsRepository from '../payments/payments.repository.js'
import * as settlementsRepository from '../settlements/settlements.repository.js'
import * as peopleRepository from './people.repository.js'
import type { PersonRow, SegmentRow } from './people.repository.js'
import type { HoldPersonInput, PeopleListInput, ReleaseHoldInput } from './people.schema.js'

// Payroll stage 2 (approved 2026-11-26): who is in a pay run and the salary copy it is built from.
// A run keeps its own copy of the salary and placement in force on each day of its period (salary rows and the latest
// job-timeline row are corrected in place, so a pointer would not record what the run used). The copy is written when
// the draft is created and on "Refresh from employee records" while the run is a draft.

const DAY = 86_400_000
const addDays = (date: Date, days: number) => new Date(date.getTime() + days * DAY)
const later = (a: Date, b: Date) => (a > b ? a : b)
const earlier = (a: Date, b: Date) => (a < b ? a : b)
export const daysIn = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY) + 1

// --- The run's period ---

// The days a run pays (decided by the user, 2026-11-27: salary is for 26th to 25th, not the calendar month, and the
// start day must stay changeable - replaces "the calendar month until the cut-off is agreed"): the attendance
// cycle of its pay month, as captured on the run when it was created - with the company's start day of 26, "March" pays
// 26 Feb - 25 Mar. The start day is a setting (Attendance setup, attendance.locks.setCycleStart), never a number in code:
// changing it moves the runs created afterwards, and a run already created keeps its own dates. Every reader of a run's
// period goes through this one function, so a different rule would change only here, not the tables.
export function payPeriodOf(run: { attendanceFrom: Date; attendanceTo: Date }) {
  return { from: run.attendanceFrom, to: run.attendanceTo }
}

// --- Who is in the run, and their segments (pure - unit tested) ---

type Source = employeesService.PayrollRunSource
type JobRow = Source['jobRecords'][number]
type SalaryRow = Source['salaries'][number]

// The row in force on a day: the last one starting on or before it (rows sorted by effectiveFrom)
function inForce<T extends { effectiveFrom: Date }>(rows: T[], day: Date): T | undefined {
  let found: T | undefined
  for (const row of rows) {
    if (row.effectiveFrom <= day) found = row
    else break
  }
  return found
}

const sameSegment = (a: { job: JobRow; salary: SalaryRow | undefined }, b: { job: JobRow; salary: SalaryRow | undefined }) =>
  a.salary?.id === b.salary?.id &&
  a.job.plantId === b.job.plantId &&
  a.job.departmentId === b.job.departmentId &&
  a.job.costCenterId === b.job.costCenterId &&
  a.job.oumisPostId === b.job.oumisPostId &&
  a.job.workLocationId === b.job.workLocationId &&
  a.job.employmentType === b.job.employmentType &&
  a.job.workforceCategory === b.job.workforceCategory

// The people a company pays in [from, to] and, for each, the stretches of days with one salary and one placement.
// A person is in when the job timeline places them in the company on at least one day between their joining and leaving
// dates (both included). The days are cut at every salary change and every job-timeline change; stretches in another
// company (a transfer in the period) are left out - that company's run pays them. Next to each other with nothing copied
// changed (e.g. only the manager changed) they stay one segment.
export function buildPeople(companyId: number, from: Date, to: Date, sources: Source[]): PersonRow[] {
  const people: PersonRow[] = []
  for (const source of sources) {
    const start = later(from, source.dateOfJoining)
    const end = source.dateOfLeaving ? earlier(to, source.dateOfLeaving) : to
    if (start > end) continue
    const cuts = new Set<number>([start.getTime()])
    for (const row of [...source.jobRecords, ...source.salaries]) {
      if (row.effectiveFrom > start && row.effectiveFrom <= end) cuts.add(row.effectiveFrom.getTime())
    }
    const days = [...cuts].sort((a, b) => a - b)
    const parts: { from: Date; to: Date; job: JobRow; salary: SalaryRow | undefined }[] = []
    days.forEach((time, i) => {
      const partFrom = new Date(time)
      const next = days[i + 1]
      const partTo = next !== undefined ? addDays(new Date(next), -1) : end
      const job = inForce(source.jobRecords, partFrom)
      if (!job || job.companyId !== companyId) return
      const salary = inForce(source.salaries, partFrom)
      const last = parts.at(-1)
      if (last && addDays(last.to, 1).getTime() === partFrom.getTime() && sameSegment(last, { job, salary })) last.to = partTo
      else parts.push({ from: partFrom, to: partTo, job, salary })
    })
    if (!parts.length) continue
    const segments: SegmentRow[] = parts.map((p) => ({
      fromDate: p.from,
      toDate: p.to,
      plantId: p.job.plantId,
      departmentId: p.job.departmentId,
      costCenterId: p.job.costCenterId,
      oumisPostId: p.job.oumisPostId,
      workLocationId: p.job.workLocationId,
      employmentType: p.job.employmentType,
      workforceCategory: p.job.workforceCategory,
      employeeSalaryId: p.salary?.id ?? null,
      annualCtc: p.salary?.annualCtc ?? null,
      currency: p.salary?.currency ?? null,
      lines: p.salary?.lines.map((l) => ({ salaryComponentId: l.salaryComponentId, monthlyAmount: l.monthlyAmount })) ?? [],
    }))
    people.push({ employeeId: source.id, employeeCode: parts.at(-1)!.job.employeeCode, salesClassification: source.salesClassification, segments })
  }
  return people
}

// --- Writing the copy ---

type RunSlice = { id: number; kind: PayrollRunKind; companyId: number; payMonth: Date; attendanceFrom: Date; attendanceTo: Date }

// Who a run pays (stage 7, approved by the user 2026-11-29 - a person is in one run of a pay month): a regular run everyone
// on the company's rolls in its period except the leavers whose final settlement is in that month; a settlement run its
// leaver alone - their days up to the leaving date, or none when the settlement is in the month after (the regular run
// paid that salary): then they are in it without days, for the leaving items. Nobody paid outside HRMS in the pay month is
// in a regular, bonus or supplementary run (the user, 2026-12-31 - payroll/outside); a settlement is not made for them.
// A run of held salaries: the people picked for it (`picks`, when it is made), then whoever it has (payroll/held).
async function peopleOf(run: RunSlice, picks: number[] | undefined, tx: DbClient): Promise<PersonRow[]> {
  const { from, to } = payPeriodOf(run)
  const outside = run.kind === 'SETTLEMENT' ? new Set<number>() : (await outsideRepository.outsideIn([run.payMonth], tx)).get(run.payMonth.getTime())!
  if (run.kind === 'REGULAR') {
    const settled = (await settlementsRepository.listSettledIn(run.companyId, [run.payMonth], tx)).get(run.payMonth.getTime()) ?? new Set<number>()
    return buildPeople(run.companyId, from, to, await employeesService.listForPayrollRun(run.companyId, from, to, null, tx)).filter((p) => !settled.has(p.employeeId) && !outside.has(p.employeeId))
  }
  if (run.kind === 'HELD') {
    const ids = picks ?? (await peopleRepository.listMembers(run.id, tx)).map((m) => m.employeeId)
    return buildPeople(run.companyId, from, to, await employeesService.listForPayrollRun(run.companyId, from, to, ids, tx)).filter((p) => !outside.has(p.employeeId))
  }
  if (run.kind === 'BONUS' || run.kind === 'SUPPLEMENTARY') {
    return buildPeople(run.companyId, from, to, await employeesService.listForPayrollRun(run.companyId, from, to, null, tx)).filter((p) => !outside.has(p.employeeId))
  }
  const settlement = await settlementsRepository.findByRun(run.id, tx)
  if (!settlement) throw new ORPCError('NOT_FOUND', { message: 'No settlement found for this run' })
  const leaver = [settlement.employeeId]
  const inPeriod = buildPeople(run.companyId, from, to, await employeesService.listForPayrollRun(run.companyId, from, to, leaver, tx))
  if (inPeriod.length) return inPeriod
  // (their code in the company on the leaving date)
  const day = settlement.leavingDate
  const atLeaving = buildPeople(run.companyId, day, day, await employeesService.listForPayrollRun(run.companyId, day, day, leaver, tx))
  if (!atLeaving.length) throw new ORPCError('CONFLICT', { message: 'On the leaving date the employee is not in this company any more - remove this settlement' })
  return [{ ...atLeaving[0]!, segments: [] }]
}

// Rebuilds the run's people and salary copy from the employee records, inside the caller's transaction. People who no
// longer belong are removed - except those with inputs, who stay (with no days) so their inputs are not lost. The days
// taken from attendance and the pay worked out from them (stage 3) belong to the old stretches, so they are removed too
// and worked out again. Someone new in a regular draft who is held in the month before comes in held (`carryHolds`).
export async function rebuildCopy(run: RunSlice, actorId: ActorId, tx: DbClient, picks?: number[]) {
  const people = await peopleOf(run, picks, tx)
  const belong = new Set(people.map((p) => p.employeeId))
  const dropIds = (await peopleRepository.listMembers(run.id, tx)).filter((m) => !belong.has(m.employeeId) && m._count.inputs === 0).map((m) => m.id)
  // (a dropped person's acknowledgements go first, through Prisma - so the change history keeps them; stage 5)
  await checksRepository.deleteAcksOf(dropIds, tx)
  await peopleRepository.deletePaymentHoldsOf(dropIds, tx)
  await carryHolds(run, await peopleRepository.replaceCopy(run.id, people, dropIds, actorId, tx), actorId, tx)
  await daysRepository.clearDays(run.id, tx)
  await calculationRepository.clearLines(run.id, actorId, tx)
  await payrollRepository.markRefreshed(run.id, actorId, tx)
  return { people: people.length }
}

// A missing kind identifies pre-snapshot lines. Never classify historical amounts from mutable master data.
export const UNVERIFIED_CLASSIFICATIONS = 'Payroll classifications are unverified. Recalculate a draft with Work out pay. Final runs need historical reconciliation before new reports or payments can be prepared.'

export async function classificationsVerified(runId: number, db?: DbClient) {
  return !(await calculationRepository.hasUnclassifiedLines({ runId }, db))
}

// Call only after the owning service has found the run / every person within its whole-company access.
export async function assertClassifiedRun(runId: number, db?: DbClient) {
  if (!(await classificationsVerified(runId, db))) throw new ORPCError('CONFLICT', { message: UNVERIFIED_CLASSIFICATIONS })
}
export async function assertClassifiedPeople(personIds: number[], db?: DbClient) {
  if (await calculationRepository.hasUnclassifiedLines({ personIds }, db)) throw new ORPCError('CONFLICT', { message: UNVERIFIED_CLASSIFICATIONS })
}

// Narrow the nullable historical kind at the service boundary, without a fallback to today's component.
export function classifiedLines<T extends { component: { kind: SalaryComponentKind | null } }>(lines: T[]) {
  return lines.map((line) => {
    const kind = line.component.kind
    if (kind === null) throw new ORPCError('CONFLICT', { message: UNVERIFIED_CLASSIFICATIONS })
    return { ...line, component: { ...line.component, kind } }
  })
}

// --- Reading, from the API ---

const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })

// The run as the viewer may see it (whole-company Payroll scope), or NOT_FOUND
export async function runFor(viewer: CurrentUser, runId: number, db?: DbClient) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const run = await payrollRepository.find(runId, wholeCompanyScopeOf(viewer, 'PAYROLL'), db)
  if (!run) throw new ORPCError('NOT_FOUND', { message: 'No payroll run found' })
  return run
}

// The run as the viewer may change it: found in scope, Payroll Edit over the whole company, and still a draft
export async function draftRunFor(viewer: CurrentUser, runId: number, what: string, db?: DbClient) {
  const visible = await runFor(viewer, runId, db)
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  assertWholeSlice(viewer, 'PAYROLL', companySlice(visible.company.id), what)
  // Authorize before taking a lock; re-read after waiting so a concurrent send cannot leave a stale draft.
  if (db) await payrollRepository.lockRun(runId, db)
  const run = db ? await runFor(viewer, runId, db) : visible
  if (run.status !== 'DRAFT') throw new ORPCError('CONFLICT', { message: 'This payroll run is no longer a draft - it cannot be changed' })
  return run
}

// Salary figures inside a run need Salary View covering the whole company as well as Payroll (the user, 2026-11-26)
export function seesSalaries(viewer: CurrentUser, companyId: number) {
  return levelOver(viewer, 'SALARY', companySlice(companyId)) !== undefined
}

// amounts added up in whole paise (a missing one counts as nothing)
const total = (amounts: (number | null)[]) => fromPaise(amounts.reduce<number>((sum, a) => sum + toPaise(a ?? 0), 0))

const grossOf = (lines: { kind: string; monthlyAmount: number }[]) =>
  fromPaise(lines.filter((l) => l.kind === 'EARNING').reduce((sum, l) => sum + toPaise(l.monthlyAmount), 0))

// --- The days of each person (stage 3, 2026-11-27): added up from the run's day rows ---

type HalfGroup = { firstHalf: PayClass; secondHalf: PayClass; firstStatus: DayStatus | null; secondStatus: DayStatus | null; days: number }
// a half that shows the person was there or accounted for
const ATTENDED = new Set<DayStatus>(['PRESENT', 'ON_DUTY', 'LEAVE', 'MISSED_PUNCH'])

// A person's days in the run, in days (a half counts 0.5), from their day rows grouped by class and status.
// `allAbsent`: absent on every working half and never present, on duty, on leave or with a single punch - most likely
// someone who does not punch at all. Until attendance can mark such people (BACKLOG item 31), payroll lists them to be
// checked rather than paying nothing unnoticed (the user, 2026-11-27).
export function totalsOf(groups: HalfGroup[]) {
  let paid = 0
  let unpaid = 0
  let unclear = 0
  let absent = 0
  let attended = 0
  for (const group of groups) {
    for (const [payClass, status] of [[group.firstHalf, group.firstStatus], [group.secondHalf, group.secondStatus]] as const) {
      if (payClass === 'PAID') paid += group.days
      else if (payClass === 'UNPAID') unpaid += group.days
      else unclear += group.days
      if (status === 'ABSENT') absent += group.days
      else if (status && ATTENDED.has(status)) attended += group.days
    }
  }
  return { paidDays: paid / 2, unpaidDays: unpaid / 2, unclearDays: unclear / 2, allAbsent: absent > 0 && attended === 0 }
}
export type DayTotals = ReturnType<typeof totalsOf>

// Every person's totals in a run (by the person's id in the run) - nobody has any until the days are worked out (also
// the payslips and the register, stage 6)
export async function dayTotalsOf(runId: number, db?: DbClient) {
  const byPerson = new Map<number, HalfGroup[]>()
  for (const group of await daysRepository.groupHalves(runId, db)) {
    byPerson.set(group.payrollRunEmployeeId, [...(byPerson.get(group.payrollRunEmployeeId) ?? []), group])
  }
  return new Map([...byPerson].map(([id, groups]) => [id, totalsOf(groups)]))
}

// --- Whether a person's pay can be worked out (stages 3 and 4, 2026-11-27) ---

// Why stage 3 holds a person's pay - never guessed, listed for HR (pure - unit tested; stage 4 adds its own reasons):
// - NOT_IN_PERIOD: no days in the pay period any more (kept in the run only for their inputs);
// - NO_SALARY: days with no salary in force;
// - OTHER_CURRENCY: a salary in another currency than INR - an India run does not pay it;
// - DAYS_MISSING: days attendance has no answer for ("unclear" halves - only when records change after the lock, e.g.
//   a joiner added later with a joining date in a locked month; locking the month again works their days out).
// "Work out pay" stores the reasons on the person (PayrollRunEmployee.heldFor / heldNote); the lists read them back.
export function holdReasonsOf(segments: { annualCtc: number | null; currency: string | null }[], unclearDays: number): PayHold[] {
  const reasons: PayHold[] = []
  if (!segments.length) reasons.push('NOT_IN_PERIOD')
  if (segments.some((s) => s.annualCtc === null)) reasons.push('NO_SALARY')
  if (segments.some((s) => s.currency !== null && s.currency !== 'INR')) reasons.push('OTHER_CURRENCY')
  if (unclearDays > 0) reasons.push('DAYS_MISSING')
  return reasons
}

// WORKED_OUT: pay worked out; HELD: it could not be (the stored reasons) - their earnings are still shown when they
// could be worked out (a stage 4 hold: the user, 2026-11-27), never deductions or net; AGAIN: their inputs changed after
// the pay was worked out (the change removed their lines and reasons) - press "Work out pay" again
export type PayStatus = 'WORKED_OUT' | 'HELD' | 'AGAIN'
type PayState = { status: PayStatus; heldFor: PayHold[]; heldNote: string | null; earned: number | null; deducted: number | null; net: number | null; employer: number | null }

const isOffCycle = (kind: PayrollRunKind | undefined) => kind === 'BONUS' || kind === 'SUPPLEMENTARY'

const stateOf = (
  heldFor: PayHold[],
  heldNote: string | null,
  totals: { lines: number; earned: number; deducted: number; employer: number } | undefined,
  options: { offCycle?: boolean; hasInputs?: boolean } = {},
): PayState | null => {
  if (!heldFor.length && !totals?.lines && options.offCycle && !options.hasInputs) return null
  const status: PayStatus = heldFor.length ? 'HELD' : totals?.lines ? 'WORKED_OUT' : 'AGAIN'
  if (status === 'HELD') return { status, heldFor, heldNote, earned: totals?.lines ? totals.earned : null, deducted: null, net: null, employer: null }
  if (status === 'AGAIN') return { status, heldFor, heldNote, earned: null, deducted: null, net: null, employer: null }
  return { status, heldFor, heldNote, earned: totals!.earned, deducted: totals!.deducted, net: fromPaise(toPaise(totals!.earned) - toPaise(totals!.deducted)), employer: totals!.employer }
}

// Every person's pay state in a worked-out run, from their stored reasons and their lines
async function payStatesOf(
  runId: number,
  people: { id: number; heldFor: PayHold[]; heldNote: string | null; _count?: { inputs: number } }[],
  offCycle = false,
  db?: DbClient,
) {
  await assertClassifiedRun(runId, db)
  const totals = await calculationRepository.totalsByPerson(runId, db)
  return new Map<number, PayState | null>(
    people.map((p) => [p.id, stateOf(p.heldFor, p.heldNote, totals.get(p.id), { offCycle, hasInputs: (p._count?.inputs ?? 0) > 0 })]),
  )
}

// Each person's pay status and "absent throughout" in a worked-out run (the run's checks, stage 5)
export async function payPeopleOf(runId: number, offCycle = false, db?: DbClient) {
  const [dayTotals, people] = await Promise.all([dayTotalsOf(runId, db), peopleRepository.listPeople(runId, db)])
  const pay = await payStatesOf(runId, people, offCycle, db)
  return new Map(people.map((p) => [p.id, { status: (pay.get(p.id)?.status ?? null) as PayStatus | null, allAbsent: dayTotals.get(p.id)?.allAbsent ?? false }]))
}

// For the run's header: how many people have unpaid days (everyone's, whoever HR holds too - as the list it opens counts
// them), how many need a look (unclear days, absent throughout, or
// pay not worked out), how many have their pay held or to work out again, how many HR left out of it (their whole salary
// held back - the user, 2026-12-31: they need nothing here, the run goes on without them), and the totals - earned gross, deductions,
// net pay, employer contributions (null when the viewer may not see salaries) - null as a whole until worked out
export async function runCountsOf(run: { id: number; kind?: PayrollRunKind; computedAt: Date | null }, showSalary: boolean, db?: DbClient) {
  if (!run.computedAt) return null
  const offCycle = isOffCycle(run.kind)
  const [dayTotals, people, inPf] = await Promise.all([dayTotalsOf(run.id, db), peopleRepository.listPeople(run.id, db), calculationRepository.peopleWithRole(run.id, 'PF_EMPLOYEE', db)])
  const pay = await payStatesOf(run.id, people, offCycle, db)
  const zero = { paidDays: 0, unpaidDays: 0, unclearDays: 0, allAbsent: false }
  const states = people.filter((p) => p.manualHoldReason === null).map((p) => ({ days: dayTotals.get(p.id) ?? zero, pay: pay.get(p.id) ?? null }))
  return {
    unpaidDays: people.filter((p) => (dayTotals.get(p.id)?.unpaidDays ?? 0) > 0).length,
    toCheck: states.filter((s) => s.days.unclearDays > 0 || s.days.allAbsent || (s.pay !== null && s.pay.status !== 'WORKED_OUT')).length,
    workedOut: states.filter((s) => s.pay?.status === 'WORKED_OUT').length,
    held: states.filter((s) => s.pay?.status === 'HELD').length,
    leftOut: people.length - states.length,
    again: states.filter((s) => s.pay?.status === 'AGAIN').length,
    earnedGross: showSalary ? total(states.map((s) => s.pay?.earned ?? null)) : null,
    deductions: showSalary ? total(states.map((s) => s.pay?.deducted ?? null)) : null,
    netPay: showSalary ? total(states.map((s) => s.pay?.net ?? null)) : null,
    employerContributions: showSalary ? total(states.map((s) => s.pay?.employer ?? null)) : null,
    // stage 4: PF is worked out only for people whose statutory details say "PF applicable" - off-cycle runs skip PF
    withoutPf: offCycle ? 0 : people.filter((p) => pay.get(p.id)?.status === 'WORKED_OUT' && !inPf.has(p.id)).length,
  }
}

// How HR holds someone in a run (never both at once): their whole salary, or only the payment
function holdOf(
  row: { manualHoldReason: string | null; manualHeldById: number | null; manualHeldAt: Date | null; paymentHolds: { reason: string; createdById: number; createdAt: Date }[] },
  person: Awaited<ReturnType<typeof employeesService.lookupPeople>>,
) {
  if (row.manualHoldReason) return { what: 'SALARY' as const, reason: row.manualHoldReason, by: person(row.manualHeldById), at: row.manualHeldAt }
  const payment = row.paymentHolds[0]
  return payment ? { what: 'PAYMENT' as const, reason: payment.reason, by: person(payment.createdById), at: payment.createdAt } : null
}

export async function listPeople(viewer: CurrentUser, input: PeopleListInput) {
  const run = await runFor(viewer, input.runId)
  const offCycle = isOffCycle(run.kind)
  const showSalary = seesSalaries(viewer, run.company.id)
  const computed = run.computedAt !== null
  const [rows, dayTotals] = await Promise.all([peopleRepository.listPeople(run.id), computed ? dayTotalsOf(run.id) : null])
  const [person, pay, inPf] = await Promise.all([
    employeesService.lookupPeople(rows.flatMap((r) => [r.employeeId, r.manualHeldById, r.paymentHolds[0]?.createdById])),
    dayTotals ? payStatesOf(run.id, rows, offCycle) : null,
    dayTotals ? calculationRepository.peopleWithRole(run.id, 'PF_EMPLOYEE') : null,
  ])
  const all = rows.map((row) => {
    const latest = row.segments.at(-1)
    // (worked out, but someone with no days in the period has no rows: zeros)
    const days = dayTotals ? (dayTotals.get(row.id) ?? { paidDays: 0, unpaidDays: 0, unclearDays: 0, allAbsent: false }) : null
    const state = pay?.get(row.id) ?? null
    const hold = holdOf(row, person)
    const flags = {
      noSalary: row.segments.some((s) => s.annualCtc === null),
      changed: row.segments.length > 1,
      hasInputs: row._count.inputs > 0,
      notInPeriod: row.segments.length === 0,
      unpaidDays: !!days && days.unpaidDays > 0,
      unclearDays: !!days && days.unclearDays > 0,
      allAbsent: !!days && days.allAbsent,
      // stage 3: pay worked out but not for this person (held, or their inputs changed since) - not someone HR left out
      payNotWorkedOut: !!state && state.status !== 'WORKED_OUT' && hold?.what !== 'SALARY',
      // HR holds their whole salary or their payment (2026-12-31)
      manualHold: hold !== null,
      // stage 4: pay worked out with no PF (off-cycle BONUS / SUPPLEMENTARY never computes PF)
      noPf: !offCycle && !!state && state.status === 'WORKED_OUT' && !inPf?.has(row.id),
    }
    return {
      id: row.id,
      employeeCode: row.employeeCode,
      name: person(row.employeeId)?.name ?? '',
      days: row.segments.reduce((sum, s) => sum + daysIn(s.fromDate, s.toDate), 0),
      // from the locked attendance (stage 3) - null until the pay is worked out
      paidDays: days?.paidDays ?? null,
      unpaidDays: days?.unpaidDays ?? null,
      unclearDays: days?.unclearDays ?? null,
      from: row.segments[0]?.fromDate ?? null,
      to: latest?.toDate ?? null,
      segments: row.segments.length,
      inputs: row._count.inputs,
      annualCtc: showSalary ? (latest?.annualCtc ?? null) : null,
      monthlyGross: showSalary && latest && latest.annualCtc !== null ? grossOf(latest.lines) : null,
      hold,
      // stages 3-4: whether the pay is worked out (null until "Work out pay"), why it is held, what they earned in the
      // period and their net pay (salary figures: null when hidden or not worked out)
      payStatus: state?.status ?? (row.manualHoldReason ? ('HELD' as const) : null),
      heldFor: state?.heldFor ?? (row.manualHoldReason ? (['MANUAL_HOLD'] as PayHold[]) : []),
      heldNote: state?.heldNote ?? row.manualHoldReason ?? null,
      earnedGross: showSalary ? (state?.earned ?? null) : null,
      deductions: showSalary ? (state?.deducted ?? null) : null,
      netPay: showSalary ? (state?.net ?? null) : null,
      flags,
    }
  })
  const counts = {
    all: all.length,
    noSalary: all.filter((p) => p.flags.noSalary).length,
    changed: all.filter((p) => p.flags.changed).length,
    hasInputs: all.filter((p) => p.flags.hasInputs).length,
    notInPeriod: all.filter((p) => p.flags.notInPeriod).length,
    unpaidDays: all.filter((p) => p.flags.unpaidDays).length,
    unclearDays: all.filter((p) => p.flags.unclearDays).length,
    allAbsent: all.filter((p) => p.flags.allAbsent).length,
    payNotWorkedOut: all.filter((p) => p.flags.payNotWorkedOut).length,
    manualHold: all.filter((p) => p.flags.manualHold).length,
    noPf: all.filter((p) => p.flags.noPf).length,
  }
  const flagKey = { NO_SALARY: 'noSalary', CHANGED: 'changed', HAS_INPUTS: 'hasInputs', NOT_IN_PERIOD: 'notInPeriod', UNPAID_DAYS: 'unpaidDays', UNCLEAR_DAYS: 'unclearDays', ALL_ABSENT: 'allAbsent', PAY_NOT_WORKED_OUT: 'payNotWorkedOut', MANUAL_HOLD: 'manualHold', NO_PF: 'noPf' } as const
  const text = input.search?.toLowerCase()
  const matching = all.filter(
    (p) => (!input.flag || p.flags[flagKey[input.flag]]) && (!text || p.employeeCode.toLowerCase().includes(text) || p.name.toLowerCase().includes(text)),
  )
  const items = matching.slice((input.page - 1) * input.pageSize, input.page * input.pageSize)
  return { items, total: matching.length, counts, salaryHidden: !showSalary, daysWorkedOut: computed }
}

export async function getPerson(viewer: CurrentUser, { runId, personId }: { runId: number; personId: number }) {
  const run = await runFor(viewer, runId)
  const offCycle = isOffCycle(run.kind)
  const showSalary = seesSalaries(viewer, run.company.id)
  const row = await peopleRepository.findPerson(run.id, personId)
  if (!row) throw new ORPCError('NOT_FOUND', { message: 'This person is not in the payroll run' })
  const [person, days, rawLines, canteenComponents, guestHouseComponents, inputsCount] = await Promise.all([
    employeesService.lookupPeople([row.employeeId, row.manualHeldById, row.paymentHolds[0]?.createdById]),
    run.computedAt ? daysRepository.listPersonDays(row.id) : null,
    run.computedAt ? calculationRepository.listPersonLines(row.id) : null,
    run.computedAt && showSalary ? peopleRepository.canteenDeductionComponents(row.id) : null,
    run.computedAt && showSalary ? guestHousesService.componentsForPerson(row.id) : null,
    offCycle ? prisma.payrollInput.count({ where: { payrollRunEmployeeId: row.id } }) : 0,
  ])
  const lines = rawLines === null ? null : classifiedLines(rawLines)
  const dayTotals = days ? totalsOf(days.map((d) => ({ ...d, days: 1 }))) : null
  // stages 3-4: the pay worked out for them - null until "Work out pay"; the amounts are salary figures (hidden without
  // Salary View over the whole company), whether it is worked out and why not is shown to every Payroll viewer
  const sumOf = (kind: string) => fromPaise((lines ?? []).filter((l) => l.component.kind === kind).reduce((sum, l) => sum + toPaise(l.amount), 0))
  const state = lines && dayTotals ? stateOf(row.heldFor, row.heldNote, { lines: lines.filter((l) => l.component.kind === 'EARNING').length, earned: sumOf('EARNING'), deducted: sumOf('DEDUCTION'), employer: sumOf('EMPLOYER_CONTRIBUTION') }, { offCycle, hasInputs: inputsCount > 0 }) : null
  const pay = state
    ? {
        status: state.status,
        heldFor: state.heldFor,
        heldNote: state.heldNote,
        periodDays: daysIn(payPeriodOf(run).from, payPeriodOf(run).to),
        lines: showSalary ? lines!.map((l) => {
          const fromCanteen = l.arrears === null && l.component.kind === 'DEDUCTION' && (canteenComponents?.has(l.component.id) ?? false)
          const fromGuestHouse = l.arrears === null && l.component.kind === 'DEDUCTION' && (guestHouseComponents?.has(l.component.id) ?? false)
          return { ...l, fromCanteen, fromGuestHouse, fromInput: !fromCanteen && !fromGuestHouse && l.component.enteredMonthly }
        }) : null,
        earnedGross: showSalary ? state.earned : null,
        deductions: showSalary ? state.deducted : null,
        netPay: showSalary ? state.net : null,
        employerContributions: showSalary ? state.employer : null,
      }
    : null
  return {
    id: row.id,
    employeeCode: row.employeeCode,
    name: person(row.employeeId)?.name ?? '',
    own: row.employeeId === viewer.employeeId,
    salaryHidden: !showSalary,
    hold: holdOf(row, person),
    // stage 3: each day as the run took it from the locked attendance, and the totals - null until worked out
    days,
    dayTotals,
    pay,
    segments: row.segments.map(({ employeeSalary, lines, annualCtc, currency, employeeSalaryId, ...segment }) => ({
      ...segment,
      days: daysIn(segment.fromDate, segment.toDate),
      hasSalary: annualCtc !== null,
      salary: showSalary && annualCtc !== null
        ? {
            annualCtc,
            currency,
            effectiveFrom: employeeSalary?.effectiveFrom ?? null,
            reason: employeeSalary?.reason ?? null,
            monthlyGross: grossOf(lines.map((l) => ({ kind: l.salaryComponent.kind, monthlyAmount: l.monthlyAmount }))),
            lines: lines.map((l) => ({ component: l.salaryComponent, monthlyAmount: l.monthlyAmount })),
          }
        : null,
      employeeSalaryId: showSalary ? employeeSalaryId : null,
    })),
  }
}

// --- Refreshing, from the API ---

export async function refresh(viewer: CurrentUser, { runId, expectedRefreshedAt }: { runId: number; expectedRefreshedAt: Date | null }) {
  return prisma.$transaction(
    async (tx) => {
      const run = await draftRunFor(viewer, runId, 'Refreshing a payroll run', tx)
      const seen = expectedRefreshedAt?.getTime() ?? null
      if ((run.peopleRefreshedAt?.getTime() ?? null) !== seen) {
        throw new ORPCError('CONFLICT', { message: 'Someone refreshed this run in the meantime - reload it to see the latest people' })
      }
      const { people } = await rebuildCopy({ id: run.id, kind: run.kind, companyId: run.company.id, payMonth: run.payMonth, attendanceFrom: run.attendanceFrom, attendanceTo: run.attendanceTo }, viewer.employeeId, tx)
      return { people }
    },
    { timeout: 120_000 },
  )
}

// --- Holding a salary back (the user, 2026-12-31) ---
// HR picks each time what is held, in a draft run, and the rest of the company goes on:
// - PAYMENT: worked out and approved with everyone, so PF, ESIC and tax are on time - only the money waits (the same hold
//   as on Salary payments, where it is released once the run is approved);
// - SALARY: left out of the run - nothing worked out, deducted or paid. Released, the next regular run pays the months it
//   missed (payroll/arrears), or a run of its own pays the month (payroll/held). Only a regular run has it: from the others
//   the person's amounts, or the person, are taken out.
// Someone held stays held until HR releases them: a hold goes on into the later drafts of the company, and into the next
// month's draft when it is made - and its release takes it from those drafts too.

const salaryHoldOf = (m: { manualHoldReason: string | null; manualHeldById: number | null; manualHeldAt: Date | null }) =>
  m.manualHoldReason ? { reason: m.manualHoldReason, heldById: m.manualHeldById!, heldAt: m.manualHeldAt! } : null

// These people in the company's later regular drafts - each draft locked once, in the order of their ids, then read again (one
// may have been sent meanwhile)
async function laterDraftsWith(run: { companyId: number; payMonth: Date }, employeeIds: number[], tx: DbClient) {
  const found = await heldRepository.listInLaterDrafts(run.companyId, run.payMonth, employeeIds, tx)
  for (const runId of new Set(found.map((m) => m.run.id))) await payrollRepository.lockRun(runId, tx)
  return found.length ? heldRepository.listInLaterDrafts(run.companyId, run.payMonth, employeeIds, tx) : []
}

async function holdSalaryOf(personId: number, hold: { reason: string; heldById: number; heldAt: Date }, actorId: ActorId, tx: DbClient) {
  await peopleRepository.setManualHold(personId, hold, actorId, tx)
  await checksRepository.deleteAcksOf([personId], tx)
}
async function releaseSalariesOf(personIds: number[], actorId: ActorId, tx: DbClient) {
  if (!personIds.length) return
  await peopleRepository.clearManualHolds(personIds, actorId, tx)
  await checksRepository.deleteAcksOf(personIds, tx)
}

// A whole-salary hold of this month, put in the later drafts too. Also when a run of held salaries gives its people back
// (payroll/held).
export async function holdSalaryLater(run: { companyId: number; payMonth: Date }, employeeId: number, hold: { reason: string; heldById: number; heldAt: Date }, actorId: ActorId, tx: DbClient) {
  for (const m of await laterDraftsWith(run, [employeeId], tx)) if (!m.manualHoldReason && !m.paymentHolds.length) await holdSalaryOf(m.id, hold, actorId, tx)
}
// The same for a hold on the payment only - also from Salary payments
export async function holdPaymentLater(run: { companyId: number; payMonth: Date }, employeeId: number, reason: string, actorId: ActorId, tx: DbClient) {
  for (const m of await laterDraftsWith(run, [employeeId], tx)) if (!m.manualHoldReason && !m.paymentHolds.length) await paymentsRepository.createHold(m.id, reason, actorId, tx)
}
// Holds that ended in this month end in the later drafts too - the same hold there: a whole salary held at the same moment,
// a payment held for the same reason. Everyone at once; also for a month paid in a run of its own (payroll/held) and a
// payment released on Salary payments.
export async function releaseLater(run: { companyId: number; payMonth: Date }, ended: { employeeId: number; salaryHeldAt?: Date; paymentReason?: string }[], actorId: ActorId, tx: DbClient) {
  const endedOf = new Map(ended.map((e) => [e.employeeId, e]))
  const later = await laterDraftsWith(run, [...endedOf.keys()], tx)
  const salaries = later.filter((m) => m.manualHeldAt && m.manualHeldAt.getTime() === endedOf.get(m.employeeId)!.salaryHeldAt?.getTime())
  const payments = later.filter((m) => m.paymentHolds[0] && m.paymentHolds[0].reason === endedOf.get(m.employeeId)!.paymentReason)
  await releaseSalariesOf(salaries.map((m) => m.id), actorId, tx)
  if (payments.length) await paymentsRepository.releaseHolds(payments.map((m) => m.paymentHolds[0]!.id), null, actorId, tx)
}

// People new in a regular draft who are held in their latest month before it come in held the same way - unless that month
// is already paid, or being paid, in another run
async function carryHolds(run: RunSlice, added: { id: number; employeeId: number }[], actorId: ActorId, tx: DbClient) {
  if (run.kind !== 'REGULAR' || !added.length) return
  const memberOf = new Map(added.map((m) => [m.employeeId, m.id]))
  const held = (await heldRepository.listHeldBefore(run.companyId, run.payMonth, tx)).filter((e) => memberOf.has(e))
  if (!held.length) return
  const waiting = new Set((await heldMonthsOf(await heldRepository.listOf({ companyId: run.companyId, beforeMonth: run.payMonth }, tx), tx)).filter((m) => m.state === 'WAITING').map((m) => m.id))
  for (const latest of await heldRepository.listLatestBefore(run.companyId, run.payMonth, held, tx)) {
    const personId = memberOf.get(latest.employeeId)!
    const salary = salaryHoldOf(latest)
    if (salary && (latest.run.status !== 'FINALISED' || waiting.has(latest.id))) await peopleRepository.setManualHold(personId, salary, actorId, tx)
    else if (!salary && latest.paymentHolds.length) await paymentsRepository.createHold(personId, latest.paymentHolds[0]!.reason, actorId, tx)
  }
}

// What became of a month someone was held out of: WAITING - nobody pays it yet; APART - a run of held salaries has it;
// LATER - another run pays it as arrears; SETTLED - their final settlement is in that month; OUTSIDE - paid outside HRMS.
// `paidBy`: that run, whatever its status - the month is paid only once it is approved.
export type HeldMonth = HeldRow & {
  state: 'WAITING' | 'APART' | 'LATER' | 'SETTLED' | 'OUTSIDE'
  paidBy: { id: number; kind: PayrollRunKind; status: PayrollRunStatus; payMonth: Date } | null
}
// no approved run has paid it yet
export const stillToPay = (m: HeldMonth) => m.state === 'WAITING' || (m.paidBy !== null && m.paidBy.status !== 'FINALISED')
export async function heldMonthsOf(rows: HeldRow[], db?: DbClient): Promise<HeldMonth[]> {
  if (!rows.length) return []
  const [payers, outside] = await Promise.all([
    heldRepository.listPayers([...new Set(rows.map((r) => r.employeeId))], [...new Set(rows.map((r) => r.run.id))], db),
    outsideRepository.outsideIn([...new Set(rows.map((r) => r.run.payMonth.getTime()))].map((t) => new Date(t)), db),
  ])
  return rows.map((row) => {
    const same = (p: { employeeId: number; run: { companyId: number; payMonth: Date } }) => p.employeeId === row.employeeId && p.run.companyId === row.run.companyId && p.run.payMonth.getTime() === row.run.payMonth.getTime()
    const by = (state: HeldMonth['state'], run: { id: number; kind: PayrollRunKind; status: PayrollRunStatus; payMonth: Date } | undefined) => run && { ...row, state, paidBy: { id: run.id, kind: run.kind, status: run.status, payMonth: run.payMonth } }
    return (
      by('APART', payers.apart.find(same)?.run) ??
      by('LATER', payers.later.find((p) => p.employeeId === row.employeeId && p.forRunId === row.run.id)?.run) ??
      by('SETTLED', payers.settled.find(same)?.run) ?? { ...row, state: outside.get(row.run.payMonth.getTime())!.has(row.employeeId) ? 'OUTSIDE' : 'WAITING', paidBy: null }
    )
  })
}

// Who HR holds back in a run, named on it so nobody is missed: everyone with Payroll View over the company sees why, never an
// amount. Once it is approved: what became of each whole salary, and the payments held only for someone who may see the
// company's salary payments. The caller found the run.
export async function heldPeopleOf(viewer: CurrentUser, run: { id: number; kind: PayrollRunKind; status: PayrollRunStatus; companyId: number }) {
  const final = run.status === 'FINALISED'
  const seesPayments = !final || levelOver(viewer, 'PAYROLL_PAYMENTS', companySlice(run.companyId)) !== undefined
  const rows = (await peopleRepository.listHolds(run.id)).filter((r) => r.manualHoldReason !== null || seesPayments)
  if (!rows.length) return []
  const [person, months] = await Promise.all([
    employeesService.lookupPeople(rows.flatMap((r) => [r.employeeId, r.manualHeldById, r.paymentHolds[0]?.createdById])),
    final ? heldRepository.listOf({ runId: run.id }).then((held) => heldMonthsOf(held)) : [],
  ])
  const monthOf = new Map(months.map((m) => [m.id, m]))
  return rows.map((r) => {
    const month = monthOf.get(r.id)
    return {
      personId: r.id,
      employeeCode: r.employeeCode,
      name: person(r.employeeId)?.name ?? '',
      own: r.employeeId === viewer.employeeId,
      ...holdOf(r, person)!,
      month: month ? { state: month.state, paidBy: month.paidBy } : null,
    }
  })
}

const OWN_HOLD = 'Nobody holds or releases their own salary - ask a colleague with Payroll access'

// A person of a draft run the viewer may hold - never themselves
async function personToHold(viewer: CurrentUser, run: { id: number }, personId: number, tx: DbClient) {
  const row = await peopleRepository.findPerson(run.id, personId, tx)
  if (!row) throw new ORPCError('NOT_FOUND', { message: 'This person is not in the payroll run' })
  if (row.employeeId === viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: OWN_HOLD })
  return row
}

export async function holdPerson(viewer: CurrentUser, { runId, personId, what, reason }: HoldPersonInput) {
  return prisma.$transaction(async (tx) => {
    const run = await draftRunFor(viewer, runId, 'Holding a salary', tx)
    const row = await personToHold(viewer, run, personId, tx)
    if (row.manualHoldReason || row.paymentHolds.length) throw new ORPCError('CONFLICT', { message: 'This salary is already held - release it first to hold it another way' })
    const slice = { companyId: run.company.id, payMonth: run.payMonth }
    if (what === 'SALARY') {
      if (run.kind !== 'REGULAR') throw new ORPCError('BAD_REQUEST', { message: 'The whole salary is held back only in the monthly run - here, hold the payment or take the person or their amounts out' })
      const hold = { reason, heldById: viewer.employeeId, heldAt: new Date() }
      await holdSalaryOf(row.id, hold, viewer.employeeId, tx)
      await holdSalaryLater(slice, row.employeeId, hold, viewer.employeeId, tx)
    } else {
      await paymentsRepository.createHold(row.id, reason, viewer.employeeId, tx)
      if (run.kind === 'REGULAR') await holdPaymentLater(slice, row.employeeId, reason, viewer.employeeId, tx)
    }
    return { held: true }
  })
}

// Ends the hold of one or several people of a draft run, all or none (several: the user, 2027-01-02) - whatever is held of
// each, in the company's later drafts too. Worked through as one set, so a hundred cost what one does.
export async function releaseHolds(viewer: CurrentUser, { runId, personIds }: ReleaseHoldInput) {
  return prisma.$transaction(async (tx) => {
    const run = await draftRunFor(viewer, runId, 'Releasing a held salary', tx)
    const people = await peopleRepository.listWithHolds(run.id, personIds, tx)
    if (people.length < personIds.length) throw new ORPCError('NOT_FOUND', { message: personIds.length > 1 ? 'Someone picked is not in the payroll run any more - nobody was released' : 'This person is not in the payroll run' })
    if (people.some((p) => p.employeeId === viewer.employeeId)) throw new ORPCError('FORBIDDEN', { message: OWN_HOLD })
    const free = people.filter((p) => !p.manualHoldReason && !p.paymentHolds.length)
    if (free.length) {
      const first = (await employeesService.lookupPeople([free[0]!.employeeId], tx))(free[0]!.employeeId)?.name || free[0]!.employeeCode
      throw new ORPCError('CONFLICT', { message: personIds.length === 1 ? 'This salary is not held' : `${first}${free.length > 1 ? ` and ${free.length - 1} more are` : ' is'} not held any more - nobody was released` })
    }
    const salaries = people.filter((p) => p.manualHoldReason)
    const payments = people.filter((p) => !p.manualHoldReason)
    await releaseSalariesOf(salaries.map((p) => p.id), viewer.employeeId, tx)
    if (payments.length) await paymentsRepository.releaseHolds(payments.map((p) => p.paymentHolds[0]!.id), null, viewer.employeeId, tx)
    if (run.kind === 'REGULAR') {
      const ended = [...salaries.map((p) => ({ employeeId: p.employeeId, salaryHeldAt: p.manualHeldAt! })), ...payments.map((p) => ({ employeeId: p.employeeId, paymentReason: p.paymentHolds[0]!.reason }))]
      await releaseLater({ companyId: run.company.id, payMonth: run.payMonth }, ended, viewer.employeeId, tx)
    }
    return { released: people.length }
  })
}
