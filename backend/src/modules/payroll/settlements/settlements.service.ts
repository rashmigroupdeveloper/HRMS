import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { assertWholeSlice, levelOver, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma, type DbClient, type SettlementRole } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { leaveBalancesService } from '#modules/leave'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { fromPaise, toPaise } from '#shared/utils/money'
import * as payrollRepository from '../payroll.repository.js'
import * as calculationRepository from '../calculation/calculation.repository.js'
import * as checksRepository from '../checks/checks.repository.js'
import * as heldRepository from '../held/held.repository.js'
import * as inputsRepository from '../inputs/inputs.repository.js'
import * as outsideService from '../outside/outside.service.js'
import * as peopleRepository from '../people/people.repository.js'
import * as peopleService from '../people/people.service.js'
import * as settlementsRepository from './settlements.repository.js'
import type { CreateInput, LeaversInput, RunInput, UpdateInput } from './settlements.schema.js'

// Payroll stage 7, the final settlement (approved by the user 2026-11-29 - a simple settlement in payroll first; the exit
// module feeds the notice and clearance later). One leaver's own run (kind SETTLEMENT):
// - It pays the salary of the pay period that has the leaving date, up to that date, with the full statutory deductions,
//   from the leaver's days as attendance has them then (the month need not be locked - HR checks the days); that month's
//   regular run leaves the leaver out. When the month's regular run was already sent or approved with them, the settlement
//   is in the next pay month, without salary days.
// - The leaving items are the run's inputs on the components marked with a settlement role, typed by HR (gratuity, leave
//   encashment, notice pay - until HR's rules are agreed); the facts are shown beside them. The notice recovery is set
//   against the statutory deduction allowance left after other deductions; the unpaid balance is shown as owed.
// - Arrears still owed to the leaver come with it ("Work out pay"); it is approved like a pay run (the pay-run chain, the
//   preparer never approves) and sent only once clearance is recorded; then paid, put on a payslip and deposited like any
//   approved run.
// A changed leaving date is settled again: the settlement is removed and made anew.

const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const DAY = 86_400_000
const addMonths = (month: Date, n: number) => new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + n, 1))
const periodOf = (month: Date, db?: DbClient) => attendanceService.getPayrollPeriod(month.getUTCFullYear(), month.getUTCMonth() + 1, db)

// --- The rule (pure - unit tested) ---

// Completed years, months and days of service from the joining day to the leaving day, both included (for the gratuity
// facts shown beside the amount HR types)
// (a month from the 31st completes on the last day of a shorter month)
export function serviceLength(joined: Date, left: Date) {
  const end = new Date(left.getTime() + DAY)
  const after = (months: number) => {
    const y = joined.getUTCFullYear()
    const m = joined.getUTCMonth() + months
    return new Date(Date.UTC(y, m, Math.min(joined.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate())))
  }
  let months = (end.getUTCFullYear() - joined.getUTCFullYear()) * 12 + end.getUTCMonth() - joined.getUTCMonth()
  if (after(months) > end) months -= 1
  return { years: Math.floor(months / 12), months: months % 12, days: Math.round((end.getTime() - after(months).getTime()) / DAY) }
}

// --- Where a leaver is settled ---

// The pay month of the leaving date (the one whose pay period has it) - or the next one when that month's regular run was
// already sent or approved with the leaver in it (it pays that salary; the user, 2026-11-29) - not when HR held their whole
// salary back there (2026-12-31: nothing was paid, the settlement pays the month - and the months held before it, as
// arrears), unless a run of held salaries paid it since. With the month's regular run while it is a draft that has the leaver
// (it leaves them out once the settlement exists).
async function monthOf(companyId: number, employeeId: number, leavingDate: Date, tx: DbClient) {
  let payMonth = new Date(Date.UTC(leavingDate.getUTCFullYear(), leavingDate.getUTCMonth(), 1))
  let period = await periodOf(payMonth, tx)
  // (a cycle starting on the 26th puts the 27th into the next month's period)
  while (leavingDate > period.to) period = await periodOf((payMonth = addMonths(payMonth, 1)), tx)
  while (leavingDate < period.from) period = await periodOf((payMonth = addMonths(payMonth, -1)), tx)
  const regular = await payrollRepository.findMonth(companyId, payMonth, tx)
  const member = regular && (await peopleRepository.listMembers(regular.id, tx)).find((m) => m.employeeId === employeeId)
  const withLeaver = !!member
  const { apart } = await heldRepository.listPayers([employeeId], [], tx)
  const ofCompany = apart.filter((p) => p.run.companyId === companyId)
  const waiting = ofCompany.find((p) => p.run.status !== 'FINALISED')
  if (waiting) throw new ORPCError('CONFLICT', { message: `They are in a run of held salaries that is not approved yet (run #${waiting.run.id}) - finish it, or take them out of it, first` })
  const paidApart = ofCompany.some((p) => p.run.payMonth.getTime() === payMonth.getTime())
  if (regular && withLeaver && regular.status !== 'DRAFT' && (member.manualHoldReason === null || paidApart)) {
    payMonth = addMonths(payMonth, 1)
    return { payMonth, period: await periodOf(payMonth, tx), regularDraft: null, salaryDays: false }
  }
  return { payMonth, period, regularDraft: regular && withLeaver && regular.status === 'DRAFT' ? regular : null, salaryDays: true }
}

// --- From the API ---

// The leavers a settlement can be made for: people with a leaving date in a company the caller runs payroll for in full
// (Payroll Edit over the whole company), from the start of its first pay run here (earlier leavers were settled outside
// this system), whose leaving is not settled yet - latest leaving first. Not those paid outside HRMS when they left
// (2026-12-31): their settlement is made there too.
export async function listLeavers(viewer: CurrentUser, { companyId }: LeaversInput) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  const companies = (await companiesService.listCompanies()).filter((c) => c.isIndiaPayroll && levelOver(viewer, 'PAYROLL', companySlice(c.id)) === 'WRITE' && (!companyId || c.id === companyId))
  const starts = await settlementsRepository.listFirstRunStarts(companies.map((c) => c.id))
  const rows = await employeesService.listLeavers(wholeCompanyScopeOf(viewer, 'PAYROLL'), starts)
  const settled = new Set((await settlementsRepository.listLeavings(rows.map((r) => r.id))).map((s) => `${s.employeeId}:${s.leavingDate.getTime()}`))
  const outside = await outsideService.outsideOn(rows.flatMap((r) => (r.dateOfLeaving ? [{ employeeId: r.id, day: r.dateOfLeaving }] : [])))
  const open = rows.filter((r) => r.dateOfLeaving && !settled.has(`${r.id}:${r.dateOfLeaving.getTime()}`) && !outside.has(`${r.id}:${r.dateOfLeaving.getTime()}`))
  const person = await employeesService.lookupPeople(open.map((r) => r.id))
  const companyOf = new Map(companies.map((c) => [c.id, { id: c.id, code: c.code, name: c.name }]))
  return { items: open.map((r) => ({ employeeId: r.id, employeeCode: r.employeeCode, name: person(r.id)?.name ?? '', company: companyOf.get(r.companyId)!, dateOfLeaving: r.dateOfLeaving! })) }
}

// Makes a leaver's settlement: its run (in the pay month above), the settlement and the leaver's copy; that month's regular
// draft leaves them out now (its pay is worked out again). By someone with Payroll Edit over the leaver's whole company.
export async function createSettlement(viewer: CurrentUser, { employeeId }: CreateInput) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  const created = await prisma.$transaction(
    async (tx) => {
      const leaver = await employeesService.findLeaverFacts(employeeId, tx)
      // (outside the caller's Payroll scope: as if there were nobody)
      if (!leaver || !levelOver(viewer, 'PAYROLL', companySlice(leaver.companyId))) throw new ORPCError('NOT_FOUND', { message: 'No employee found' })
      assertWholeSlice(viewer, 'PAYROLL', companySlice(leaver.companyId), 'Making a final settlement')
      if (!leaver.dateOfLeaving) throw new ORPCError('BAD_REQUEST', { message: 'Record the leaving date first (the employee\'s job details)' })
      const company = await companiesService.getCompany(leaver.companyId, tx)
      if (!company.isActive || !company.isIndiaPayroll) throw new ORPCError('BAD_REQUEST', { message: 'The employee\'s company is not active for India payroll' })
      if ((await outsideService.outsideOn([{ employeeId, day: leaver.dateOfLeaving }], tx)).size) throw new ORPCError('CONFLICT', { message: 'This employee was paid outside HRMS when they left - their settlement is made there' })
      if (await settlementsRepository.findByLeaving(employeeId, leaver.dateOfLeaving, tx)) throw new ORPCError('CONFLICT', { message: 'This leaving is settled already - open it from Payroll runs' })
      if (await settlementsRepository.findOpen(employeeId, tx)) throw new ORPCError('CONFLICT', { message: 'A settlement of this employee for another leaving date is not approved yet - remove it first' })
      const { payMonth, period, regularDraft, salaryDays } = await monthOf(company.id, employeeId, leaver.dateOfLeaving, tx)
      const run = await payrollRepository.create({ companyId: company.id, kind: 'SETTLEMENT', payMonth, attendanceFrom: period.from, attendanceTo: period.to }, viewer.employeeId, tx)
      await settlementsRepository.create({ payrollRunId: run.id, employeeId, leavingDate: leaver.dateOfLeaving }, viewer.employeeId, tx)
      await peopleService.rebuildCopy({ id: run.id, kind: 'SETTLEMENT', companyId: company.id, payMonth, attendanceFrom: period.from, attendanceTo: period.to }, viewer.employeeId, tx)
      if (regularDraft) await peopleService.rebuildCopy({ id: regularDraft.id, kind: 'REGULAR', companyId: company.id, payMonth, attendanceFrom: regularDraft.attendanceFrom, attendanceTo: regularDraft.attendanceTo }, viewer.employeeId, tx)
      return { id: run.id, periodFrom: period.from, leavingDate: leaver.dateOfLeaving, salaryDays }
    },
    { timeout: 120_000 },
  )
  if (created.salaryDays) await attendanceService.syncSettlementDays(employeeId, created.periodFrom, created.leavingDate)
  return { id: created.id }
}

// Before computing or sending a settlement draft, ensure any open unlocked attendance days in the pay period up to
// min(leavingDate, yesterday) are settled (never overwriting locked months or pre-joining days).
export async function syncOpenAttendanceBeforeRun(viewer: CurrentUser, runId: number) {
  const run = await peopleService.runFor(viewer, runId)
  if (run.kind !== 'SETTLEMENT' || run.status !== 'DRAFT') return
  const settlement = await settlementsRepository.findByRun(run.id)
  if (!settlement) return
  const period = peopleService.payPeriodOf(run)
  const targetEnd = settlement.leavingDate < period.to ? settlement.leavingDate : period.to
  await attendanceService.syncSettlementDays(settlement.employeeId, period.from, targetEnd)
}

// The settlement found with the run (whole-company Payroll scope), or NOT_FOUND
async function settlementFor(viewer: CurrentUser, runId: number, db?: DbClient) {
  const run = await peopleService.runFor(viewer, runId, db)
  const settlement = run.kind === 'SETTLEMENT' ? await settlementsRepository.findByRun(run.id, db) : null
  if (!settlement) throw new ORPCError('NOT_FOUND', { message: 'No settlement found' })
  return { run, settlement }
}

const ROLES: SettlementRole[] = ['GRATUITY', 'LEAVE_ENCASHMENT', 'NOTICE_PAY', 'NOTICE_RECOVERY']

// A settlement for its page: the leaver and the facts HR types the leaving items from (service, notice, PF wages, leave
// balances at the leaving date), the notice days short and the clearance, and each leaving item - its component (or none set
// up yet), the amounts typed and, for the notice recovery, what the settlement takes and what stays owed. Amounts are salary
// figures: only with Salary View over the whole company (null otherwise).
export async function getSettlement(viewer: CurrentUser, { runId }: RunInput) {
  const { run, settlement } = await settlementFor(viewer, runId)
  const sees = peopleService.seesSalaries(viewer, run.company.id)
  const leavingDate = settlement.leavingDate
  const [leaver, facts, components, leave, members] = await Promise.all([
    employeesService.findLeaverFacts(settlement.employeeId),
    employeesService.listPayrollFacts([settlement.employeeId], leavingDate),
    salaryComponentsService.listSalaryComponents(true),
    leaveBalancesService.periodLeaveOf([settlement.employeeId], leavingDate, leavingDate),
    peopleRepository.listMembers(run.id),
  ])
  const member = members.find((m) => m.employeeId === settlement.employeeId)
  const [person, inputs, lines, copy] = await Promise.all([
    employeesService.lookupPeople([settlement.employeeId, settlement.clearedById]),
    member ? inputsRepository.list(run.id, { personId: member.id }) : [],
    member && run.computedAt ? calculationRepository.listPersonLines(member.id) : null,
    member ? peopleRepository.findPerson(run.id, member.id) : null,
  ])
  const pfWage = new Set(components.filter((c) => c.pfWage).map((c) => c.id))
  const salary = facts[0]?.salaries.at(-1)
  const confirmed = !!leaver?.confirmationDate && leaver.confirmationDate <= leavingDate
  const amount = (value: number | null) => (sees ? value : null)
  const items = ROLES.map((role) => {
    const component = components.find((c) => c.settlementRole === role) ?? null
    const typed = component ? inputs.filter((i) => i.salaryComponent.id === component.id) : []
    const typedTotal = fromPaise(typed.reduce((sum, i) => sum + toPaise(i.amount), 0))
    const line = component && lines ? lines.find((l) => l.component.id === component.id && !l.arrears) : undefined
    return {
      role,
      component: component && { id: component.id, name: component.name, isActive: component.isActive },
      inputs: typed.map((i) => ({ id: i.id, amount: amount(i.amount), note: i.note })),
      typed: amount(typedTotal),
      // What the worked-out settlement pays or takes for this item, or null before calculation.
      worked: lines ? amount(line?.amount ?? 0) : null,
      owed: role === 'NOTICE_RECOVERY' && lines ? amount(fromPaise(toPaise(typedTotal) - toPaise(line?.amount ?? 0))) : null,
    }
  })
  return {
    runId: run.id,
    employee: person(settlement.employeeId),
    leavingDate,
    // the employee's leaving date now - a different one is settled again (remove this settlement, make a new one)
    leavingDateNow: leaver?.dateOfLeaving ?? null,
    leavingDateChanged: leaver?.dateOfLeaving?.getTime() !== leavingDate.getTime(),
    dateOfJoining: leaver?.dateOfJoining ?? null,
    service: leaver ? serviceLength(leaver.dateOfJoining, leavingDate) : null,
    notice: {
      // the notice in the appointment (offer letter 4.1 / 4.2) - after confirmation or during probation: "1M" / "30D"
      // (months or days since 2026-12-22; a bare number is months)
      period: (confirmed ? leaver?.noticeMonthsConfirmed : leaver?.noticeMonthsProbation) ?? null,
      confirmed,
      daysShort: settlement.noticeDaysShort,
    },
    // the PF wages of a month in the salary in force on the leaving date (Basic, DA - the gratuity "wages" are HR's to say)
    pfWagesMonthly: amount(salary ? fromPaise(salary.lines.reduce((sum, l) => (pfWage.has(l.salaryComponentId) ? sum + toPaise(l.monthlyAmount) : sum), 0)) : null),
    // each paid leave type's balance at the end of the leaving date
    leaveBalances: (leave.get(settlement.employeeId) ?? []).map((l) => ({ code: l.code, name: l.name, days: l.closing })),
    // the salary days it pays (none when the regular run of the leaving month paid that salary)
    salaryDays: copy ? copy.segments.reduce((sum, s) => sum + peopleService.daysIn(s.fromDate, s.toDate), 0) : 0,
    personId: member?.id ?? null,
    clearance: settlement.clearedAt ? { at: settlement.clearedAt, by: person(settlement.clearedById), note: settlement.clearanceNote } : null,
    items,
    seesAmounts: sees,
    canChange: run.status === 'DRAFT' && levelOver(viewer, 'PAYROLL', companySlice(run.company.id)) === 'WRITE',
    updatedAt: settlement.updatedAt,
  }
}

// The notice days short and the clearance (a draft settlement, Payroll Edit over the whole company). Recording clearance
// keeps who recorded it and when; changing only its remarks keeps those; clearing it empties all three. The pay does not
// change with it - "Send for approval" waits for it.
export async function updateSettlement(viewer: CurrentUser, input: UpdateInput) {
  await prisma.$transaction(async (tx) => {
    const run = await peopleService.draftRunFor(viewer, input.runId, 'Changing a final settlement', tx)
    const settlement = run.kind === 'SETTLEMENT' ? await settlementsRepository.findByRun(run.id, tx) : null
    if (!settlement) throw new ORPCError('NOT_FOUND', { message: 'No settlement found' })
    const cleared = input.clearance
      ? { clearedAt: settlement.clearedAt ?? new Date(), clearedById: settlement.clearedById ?? viewer.employeeId, clearanceNote: input.clearance.note }
      : { clearedAt: null, clearedById: null, clearanceNote: null }
    if (!(await settlementsRepository.update(run.id, input.expectedUpdatedAt, { noticeDaysShort: input.noticeDaysShort, ...cleared }, viewer.employeeId, tx))) {
      throw new ORPCError('CONFLICT', { message: 'Someone changed this settlement in the meantime - reload it' })
    }
  })
  return getSettlement(viewer, { runId: input.runId })
}

// Removes a draft settlement made by mistake (or for a leaving date that changed): its inputs, acknowledgements, the
// settlement and its run; that month's regular draft takes the leaver back (its pay is worked out again).
export async function removeSettlement(viewer: CurrentUser, { runId }: RunInput) {
  return prisma.$transaction(
    async (tx) => {
      const run = await peopleService.draftRunFor(viewer, runId, 'Removing a final settlement', tx)
      if (run.kind !== 'SETTLEMENT') throw new ORPCError('BAD_REQUEST', { message: 'Only a settlement can be removed - a regular run stays' })
      const members = await peopleRepository.listMembers(run.id, tx)
      await inputsRepository.deleteOfRun(run.id, tx)
      await checksRepository.deleteAcksOf(members.map((m) => m.id), tx)
      await peopleRepository.deletePaymentHoldsOf(members.map((m) => m.id), tx)
      const linked = await settlementsRepository.findByRun(run.id, tx)
      if (linked) {
        if (!exitLifecycle) throw new ORPCError('INTERNAL_SERVER_ERROR', { message: 'Exit lifecycle is not registered' })
        await exitLifecycle.detach(linked.employeeId, linked.leavingDate, run.id, viewer.employeeId, tx)
      }
      await settlementsRepository.deleteOf(run.id, tx)
      if (!(await payrollRepository.deleteDraft(run.id, tx)).count) throw new ORPCError('CONFLICT', { message: 'This settlement was sent a moment ago - reload it' })
      const regular = await payrollRepository.findMonth(run.company.id, run.payMonth, tx)
      if (regular?.status === 'DRAFT') {
        await peopleService.rebuildCopy({ id: regular.id, kind: 'REGULAR', companyId: run.company.id, payMonth: run.payMonth, attendanceFrom: regular.attendanceFrom, attendanceTo: regular.attendanceTo }, viewer.employeeId, tx)
      }
      return { removed: true, regularRunRefreshed: regular?.status === 'DRAFT' }
    },
    { timeout: 120_000 },
  )
}

// --- For "Work out pay" and "Send for approval" ---

// What working out a settlement needs, inside the caller's transaction (the caller found the run as a draft it may change):
// the leaver, refused when their leaving date changed since the settlement was made; the components of the leaving items;
// the leaver's placement on the leaving date (a settlement without salary days still needs their State and employment type)
export async function forWorkOut(run: { id: number; company: { id: number } }, tx: DbClient) {
  const settlement = await settlementsRepository.findByRun(run.id, tx)
  if (!settlement) throw new ORPCError('NOT_FOUND', { message: 'No settlement found for this run' })
  const leaver = await employeesService.findLeaverFacts(settlement.employeeId, tx)
  if (leaver?.dateOfLeaving?.getTime() !== settlement.leavingDate.getTime()) {
    throw new ORPCError('CONFLICT', { message: 'The leaving date changed after this settlement was made - remove it and make it again' })
  }
  const day = settlement.leavingDate
  const atLeaving = peopleService.buildPeople(run.company.id, day, day, await employeesService.listForPayrollRun(run.company.id, day, day, [settlement.employeeId], tx))
  const components = await salaryComponentsService.listSalaryComponents(true)
  const roleOf = (role: SettlementRole) => components.find((c) => c.settlementRole === role)?.id ?? null
  return {
    employeeId: settlement.employeeId,
    cleared: settlement.clearedAt !== null,
    placement: atLeaving[0]?.segments.at(-1) ?? null,
    gratuityComponentId: roleOf('GRATUITY'),
    noticeRecoveryComponentId: roleOf('NOTICE_RECOVERY'),
  }
}
export type ForWorkOut = Awaited<ReturnType<typeof forWorkOut>>

type ExitLifecycle = { detach: (employeeId: number, lwd: Date, runId: number, actorId: number, tx: DbClient) => Promise<void>; handoff: (employeeId: number, lwd: Date, runId: number, actorId: number, tx: DbClient) => Promise<{ finalisedAt: Date; finalisedById: number; noticeDaysShort: number | null; note: string } | null> }
let exitLifecycle: ExitLifecycle | undefined
export function registerExitLifecycle(provider: ExitLifecycle) { exitLifecycle = provider }
export async function enforceExitClearance(employeeId: number, lwd: Date, runId: number, actorId: number, tx: DbClient) {
  if (!exitLifecycle) throw new ORPCError('INTERNAL_SERVER_ERROR', { message: 'Exit lifecycle is not registered' })
  const exit = await exitLifecycle.handoff(employeeId, lwd, runId, actorId, tx)
  if (!exit) return
  const s = await settlementsRepository.findByRun(runId, tx)
  if (!s || !await settlementsRepository.update(runId, s.updatedAt, { noticeDaysShort: exit.noticeDaysShort, clearedAt: exit.finalisedAt, clearedById: exit.finalisedById, clearanceNote: exit.note }, actorId, tx)) throw new ORPCError('CONFLICT', { message: 'The settlement changed while handing off exit clearance' })
}
export async function exitStatus(employeeId: number, lwd: Date, db?: DbClient) {
  const s = await settlementsRepository.exitStatus(employeeId, lwd, db)
  if (!s) return { runId: null, status: (await outsideService.outsideOn([{ employeeId, day: lwd }], db)).size ? ('PAID_OUTSIDE' as const) : ('NOT_PREPARED' as const) }
  const payments = s.run.employees.flatMap(p => p.payments)
  return { runId: s.payrollRunId, status: payments.some(p => p.status === 'PAID') ? 'PAID' as const : payments.some(p => p.status === 'IN_BATCH') ? 'PAYMENT_IN_PROGRESS' as const : s.run.status === 'FINALISED' ? 'APPROVED_AWAITING_PAYMENT' as const : s.run.status }
}
