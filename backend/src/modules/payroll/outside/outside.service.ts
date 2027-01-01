import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { assertWholeSlice, levelOver, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma, type ActorId, type DayStatus, type DbClient, type PayrollRunKind } from '#core/db/prisma'
import { reportFile, reportSheet } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import { attendanceService } from '#modules/attendance'
import { canteenService } from '#modules/canteen'
import { employeesService } from '#modules/employees'
import { guestHousesService } from '#modules/guest-houses'
import { leaveBenefitsService } from '#modules/leave'
import { loansService } from '#modules/loans'
import { companiesService } from '#modules/organization'
import { overtimeService } from '#modules/overtime'
import { today } from '#shared/utils/dates'
import * as payrollRepository from '../payroll.repository.js'
import * as daysService from '../days/days.service.js'
import * as peopleService from '../people/people.service.js'
import * as outsideRepository from './outside.repository.js'
import type { ComeBackInput, OutsideAttendanceInput, OutsideListInput, RemoveOutsideInput, SetOutsideInput } from './outside.schema.js'

// Paid outside HRMS (approved by the user 2026-12-31): anyone may stay on HRMS for attendance, leave and everything else
// while their payroll is done outside it. HR says from which pay month; they are then in no pay run (regular, bonus or
// supplementary), have no payslip, payment, deposit, final settlement or wage deadline here. Their salary may still be
// kept (optional). They come back from a later pay month.
// - A month already sent or approved never changes: nobody is put outside in a month a run has them in, or brought back
//   into a month whose regular run went without them (that month would otherwise be paid as arrears).
// - A draft run of the months is built again at once; "Send for approval" refuses a run that still has someone outside.
// - What HRMS has not deducted or paid yet (a running loan, canteen charges...) is listed, never collected: HR recovers it
//   outside. Amounts are never shown here.
// An access area of its own (PAYROLL_OUTSIDE), over the employee's whole company; nobody changes their own.

const AREA = 'PAYROLL_OUTSIDE'
const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const addMonths = (month: Date, n: number) => new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + n, 1))
const monthName = (date: Date) => new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)
type Entry = { fromMonth: Date; toMonth: Date | null }
const covers = (e: Entry, month: Date) => e.fromMonth <= month && (!e.toMonth || e.toMonth >= month)

// The pay month a day is paid in (with a cycle from the 26th, 27 January is paid in February)
async function payMonthOf(day: Date, db?: DbClient) {
  const month = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1))
  const period = await attendanceService.getPayrollPeriod(month.getUTCFullYear(), month.getUTCMonth() + 1, db)
  return day > period.to ? addMonths(month, 1) : day < period.from ? addMonths(month, -1) : month
}

// --- For the rest of payroll ---

// Which of these people are paid outside HRMS in the pay month of the day given for each - `<employee id>:<day's time>`.
// For leavers: HRMS neither settles them nor waits to pay them. The caller found the people within its own scope.
export async function outsideOn(items: { employeeId: number; day: Date }[], db?: DbClient) {
  const result = new Set<string>()
  const entries = await outsideRepository.listOf([...new Set(items.map((i) => i.employeeId))], db)
  if (!entries.length) return result
  const months = new Map<number, Date>()
  for (const { employeeId, day } of items) {
    const own = entries.filter((e) => e.employeeId === employeeId)
    if (!own.length) continue
    const month = months.get(day.getTime()) ?? (await payMonthOf(day, db))
    months.set(day.getTime(), month)
    if (own.some((e) => covers(e, month))) result.add(`${employeeId}:${day.getTime()}`)
  }
  return result
}

type RunSlice = { kind: PayrollRunKind; companyId: number; payMonth: Date; attendanceFrom: Date; attendanceTo: Date }

// The people a run would have but for being paid outside HRMS - named on the run, so nobody is missed unnoticed (someone
// it has all the same, e.g. a bonus run sent before they went outside, is not named). The caller found the run with
// whole-company Payroll scope.
export async function leftOutOf(run: RunSlice & { id: number }) {
  if (run.kind === 'SETTLEMENT' || run.kind === 'HELD') return []
  const ids = [...(await outsideRepository.outsideIn([run.payMonth])).get(run.payMonth.getTime())!]
  if (!ids.length) return []
  const { from, to } = peopleService.payPeriodOf(run)
  const [has, facts] = await Promise.all([outsideRepository.whoIsIn(run.id, ids), employeesService.listForPayrollRun(run.companyId, from, to, ids)])
  const people = peopleService.buildPeople(run.companyId, from, to, facts).filter((p) => !has.has(p.employeeId))
  const person = await employeesService.lookupPeople(people.map((p) => p.employeeId))
  return people.map((p) => ({ employeeCode: p.employeeCode, name: person(p.employeeId)?.name ?? '' })).sort((a, b) => a.employeeCode.localeCompare(b.employeeCode))
}

// How many people of a run are paid outside HRMS (put outside in the same moment it was made): it is refreshed before it is sent
export function countStillIn(run: { id: number; kind: PayrollRunKind; payMonth: Date }, db?: DbClient) {
  return run.kind === 'SETTLEMENT' ? Promise.resolve(0) : outsideRepository.countInRun(run.id, run.payMonth, db)
}

// --- What HRMS has not deducted or paid yet ---

export type LeftOver = 'LOAN_RUNNING' | 'LOAN_TO_PAY_OUT' | 'CANTEEN' | 'GUEST_HOUSE' | 'OVERTIME' | 'LEAVE_ENCASHMENT'

// By employee, what is still open in HRMS - kinds only, never amounts. The caller checked the people.
async function leftOversOf(employeeIds: number[]) {
  const [loans, canteen, guestHouse, overtime, encashment] = await Promise.all([
    loansService.openForEmployees(employeeIds),
    canteenService.notDeductedFor(employeeIds),
    guestHousesService.notDeductedFor(employeeIds),
    overtimeService.notPaidFor(employeeIds),
    leaveBenefitsService.notPaidFor(employeeIds),
  ])
  return (employeeId: number): LeftOver[] => [
    ...(loans.running.has(employeeId) ? (['LOAN_RUNNING'] as const) : []),
    ...(loans.toPayOut.has(employeeId) ? (['LOAN_TO_PAY_OUT'] as const) : []),
    ...(canteen.has(employeeId) ? (['CANTEEN'] as const) : []),
    ...(guestHouse.has(employeeId) ? (['GUEST_HOUSE'] as const) : []),
    ...(overtime.has(employeeId) ? (['OVERTIME'] as const) : []),
    ...(encashment.has(employeeId) ? (['LEAVE_ENCASHMENT'] as const) : []),
  ]
}

// --- Reading, from the API ---

type Row = Awaited<ReturnType<typeof outsideRepository.listOf>>[number]

// OUTSIDE: this pay month is outside; LATER: from a later one; BACK: HRMS pays them again
const stateOf = (e: Entry, now: Date) => (covers(e, now) ? ('OUTSIDE' as const) : e.fromMonth > now ? ('LATER' as const) : ('BACK' as const))

const entryView = (r: Row, now: Date, person: Awaited<ReturnType<typeof employeesService.lookupPeople>>) => ({
  id: r.id,
  fromMonth: r.fromMonth,
  // the first pay month HRMS pays them again (null: not planned)
  backFrom: r.toMonth && addMonths(r.toMonth, 1),
  state: stateOf(r, now),
  reason: r.reason,
  setBy: person(r.createdById),
  setAt: r.createdAt,
  updatedAt: r.updatedAt,
})

export async function listOutside(viewer: CurrentUser, input: OutsideListInput) {
  assertAccess(viewer.access, AREA, 'READ')
  const now = await payMonthOf(today())
  const [{ items, total }, companies] = await Promise.all([
    outsideRepository.list(
      wholeCompanyScopeOf(viewer, AREA),
      { companyId: input.companyId, notBackBefore: input.show === 'CURRENT' ? now : undefined },
      { skip: (input.page - 1) * input.pageSize, take: input.pageSize },
    ),
    companiesService.listCompanies(),
  ])
  const [person, leftOvers] = await Promise.all([
    employeesService.lookupPeople(items.flatMap((r) => [r.employeeId, r.createdById])),
    leftOversOf([...new Set(items.map((r) => r.employeeId))]),
  ])
  const covered = companies.filter((c) => c.isIndiaPayroll && levelOver(viewer, AREA, companySlice(c.id)))
  return {
    items: items.map((r) => ({
      ...entryView(r, now, person),
      employee: person(r.employeeId)!,
      company: r.employee.company,
      // (someone HRMS pays again: what is open is deducted by its pay runs)
      left: stateOf(r, now) === 'BACK' ? [] : leftOvers(r.employeeId),
      canChange: r.employeeId !== viewer.employeeId && levelOver(viewer, AREA, companySlice(r.employee.company.id)) === 'WRITE',
    })),
    total,
    companies: covered.map((c) => ({ id: c.id, code: c.code, name: c.name })),
    // the pay month running now
    payMonth: now,
    canAdd: covered.some((c) => levelOver(viewer, AREA, companySlice(c.id)) === 'WRITE'),
  }
}

// An employee of a company the viewer covers in full, or NOT_FOUND
async function employeeFor(viewer: CurrentUser, employeeCode: string, db?: DbClient) {
  const employee = await employeesService.findSummaryByCode(employeeCode, db)
  if (!employee || !levelOver(viewer, AREA, companySlice(employee.companyId))) throw new ORPCError('NOT_FOUND', { message: 'No employee found' })
  return employee
}

function assertMayChange(viewer: CurrentUser, employee: { id: number; companyId: number }) {
  assertAccess(viewer.access, AREA, 'WRITE')
  assertWholeSlice(viewer, AREA, companySlice(employee.companyId), 'Who is paid outside HRMS')
  if (employee.id === viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'You cannot change your own payroll - someone else does it' })
}

export async function getPerson(viewer: CurrentUser, { employeeCode }: { employeeCode: string }) {
  assertAccess(viewer.access, AREA, 'READ')
  const employee = await employeeFor(viewer, employeeCode)
  const [now, rows, company, leftOvers] = await Promise.all([
    payMonthOf(today()),
    outsideRepository.listOf([employee.id]),
    companiesService.getCompany(employee.companyId),
    leftOversOf([employee.id]),
  ])
  const person = await employeesService.lookupPeople([employee.id, ...rows.map((r) => r.createdById)])
  return {
    employee: person(employee.id)!,
    company: { id: company.id, code: company.code, name: company.name },
    // a company outside India payroll has no pay runs here at all
    isIndiaPayroll: company.isIndiaPayroll,
    payMonth: now,
    entries: rows.map((r) => entryView(r, now, person)),
    left: leftOvers(employee.id),
    canChange: employee.id !== viewer.employeeId && levelOver(viewer, AREA, companySlice(employee.companyId)) === 'WRITE',
  }
}

// --- Changing it ---

const rebuild = (run: RunSlice & { id: number }, actorId: ActorId, tx: DbClient) =>
  peopleService.rebuildCopy({ id: run.id, kind: run.kind, companyId: run.companyId, payMonth: run.payMonth, attendanceFrom: run.attendanceFrom, attendanceTo: run.attendanceTo }, actorId, tx)

// These months become outside: refused when a run of them already sent or approved has the person, or their final
// settlement is in them, or a draft has amounts typed for them; the drafts are built again without them. (A bonus or
// supplementary run holds everyone, paid or not: one already sent counts only with an amount for them; a monthly run they were
// held out of whole did not pay them - 2026-12-31.) Returns the drafts built again.
async function goOut(employeeId: number, from: Date, to: Date | null, actorId: ActorId, tx: DbClient) {
  for (const { run } of await outsideRepository.listRunsWith(employeeId, from, to, tx)) await payrollRepository.lockRun(run.id, tx)
  // (read again: a run may have been sent while we waited)
  const members = await outsideRepository.listRunsWith(employeeId, from, to, tx)
  const settlement = members.find((m) => m.run.kind === 'SETTLEMENT')
  if (settlement) throw new ORPCError('CONFLICT', { message: `Their final settlement is in ${monthName(settlement.run.payMonth)} - remove it first, or start from a later month` })
  const heldSalaries = members.find((m) => m.run.kind === 'HELD' && m.run.status === 'DRAFT')
  if (heldSalaries) throw new ORPCError('CONFLICT', { message: `They are in the held-salaries run of ${monthName(heldSalaries.run.payMonth)} - take them out of it first` })
  const sent = members.filter((m) => m.run.status !== 'DRAFT' && (m.run.kind === 'HELD' || (m.manualHoldReason === null && (m.run.kind === 'REGULAR' || m._count.inputs > 0)))).sort((a, b) => b.run.payMonth.getTime() - a.run.payMonth.getTime())[0]
  if (sent) throw new ORPCError('CONFLICT', { message: `The ${monthName(sent.run.payMonth)} pay run (${sent.run.company.code}) is already sent or approved with them - start from ${monthName(addMonths(sent.run.payMonth, 1))} or later` })
  const drafts = members.filter((m) => m.run.status === 'DRAFT')
  const typed = drafts.find((m) => m._count.inputs > 0)
  if (typed) throw new ORPCError('CONFLICT', { message: `The ${monthName(typed.run.payMonth)} draft run (${typed.run.company.code}) has monthly inputs typed for them - remove those first (the run's Inputs tab)` })
  for (const { run } of drafts) await rebuild(run, actorId, tx)
  return drafts.length
}

// These months are paid by HRMS (again): refused when a regular run of them was already sent or approved without the
// person (the next run would pay that month as arrears); the drafts are built again with them. Returns those drafts.
async function comeIn(employeeId: number, from: Date, to: Date | null, actorId: ActorId, tx: DbClient) {
  for (const run of await outsideRepository.listRuns(from, to, tx)) if (run.status === 'DRAFT') await payrollRepository.lockRun(run.id, tx)
  let refreshed = 0
  for (const run of (await outsideRepository.listRuns(from, to, tx)).reverse()) {
    const open = run.status === 'DRAFT'
    if (!open && run.kind !== 'REGULAR') continue
    const period = peopleService.payPeriodOf(run)
    const belongs = peopleService.buildPeople(run.companyId, period.from, period.to, await employeesService.listForPayrollRun(run.companyId, period.from, period.to, [employeeId], tx)).length > 0
    if (!belongs) continue
    if (!open) throw new ORPCError('CONFLICT', { message: `The ${monthName(run.payMonth)} pay run (${run.company.code}) is already sent or approved without them - HRMS can pay them from a later month` })
    await rebuild(run, actorId, tx)
    refreshed += 1
  }
  return refreshed
}

const TX = { timeout: 120_000 }

export async function setOutside(viewer: CurrentUser, input: SetOutsideInput) {
  assertAccess(viewer.access, AREA, 'WRITE')
  return prisma.$transaction(async (tx) => {
    const employee = await employeeFor(viewer, input.employeeCode, tx)
    assertMayChange(viewer, employee)
    const company = await companiesService.getCompany(employee.companyId, tx)
    if (!company.isIndiaPayroll) throw new ORPCError('BAD_REQUEST', { message: `${company.name} is not on India payroll, so HRMS pays nobody there` })
    await outsideRepository.lock(employee.id, tx)
    const clash = (await outsideRepository.listOf([employee.id], tx)).find((e) => !e.toMonth || e.toMonth >= input.fromMonth)
    if (clash) {
      const until = clash.toMonth ? ` to ${monthName(clash.toMonth)}` : ''
      throw new ORPCError('CONFLICT', { message: `They are already paid outside HRMS from ${monthName(clash.fromMonth)}${until}` })
    }
    const { id } = await outsideRepository.create({ employeeId: employee.id, fromMonth: input.fromMonth, reason: input.reason }, viewer.employeeId, tx)
    return { id, draftsRefreshed: await goOut(employee.id, input.fromMonth, null, viewer.employeeId, tx) }
  }, TX)
}

// An entry the viewer may change, under the person's lock and as the screen saw it
async function entryToChange(viewer: CurrentUser, input: { id: number; expectedUpdatedAt: Date }, tx: DbClient) {
  const seen = await outsideRepository.find(input.id, tx)
  if (!seen) throw new ORPCError('NOT_FOUND', { message: 'No entry found' })
  const employee = await employeeFor(viewer, seen.employee.employeeCode, tx)
  assertMayChange(viewer, employee)
  await outsideRepository.lock(employee.id, tx)
  const entry = await outsideRepository.find(input.id, tx)
  if (!entry || entry.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) throw new ORPCError('CONFLICT', { message: 'Someone changed this in the meantime - reload it' })
  return entry
}

export async function comeBack(viewer: CurrentUser, input: ComeBackInput) {
  assertAccess(viewer.access, AREA, 'WRITE')
  return prisma.$transaction(async (tx) => {
    const entry = await entryToChange(viewer, input, tx)
    const last = input.backFrom && addMonths(input.backFrom, -1)
    if (last && last < entry.fromMonth) throw new ORPCError('BAD_REQUEST', { message: `Choose a month after ${monthName(entry.fromMonth)}, or remove the entry if it was a mistake` })
    if (last?.getTime() === entry.toMonth?.getTime()) return { id: entry.id, draftsRefreshed: 0 }
    const later = (await outsideRepository.listOf([entry.employeeId], tx)).filter((e) => e.fromMonth > entry.fromMonth).at(-1)
    if (later && (!last || last >= later.fromMonth)) throw new ORPCError('CONFLICT', { message: `They are paid outside HRMS again from ${monthName(later.fromMonth)} - come back before it` })
    await outsideRepository.setLastMonth(entry.id, last, viewer.employeeId, tx)
    // back earlier than before: those months are HRMS's again; later than before: they are outside too
    const earlier = last !== null && (!entry.toMonth || last < entry.toMonth)
    const draftsRefreshed = earlier
      ? await comeIn(entry.employeeId, addMonths(last, 1), entry.toMonth, viewer.employeeId, tx)
      : await goOut(entry.employeeId, addMonths(entry.toMonth!, 1), last, viewer.employeeId, tx)
    return { id: entry.id, draftsRefreshed }
  }, TX)
}

export async function removeOutside(viewer: CurrentUser, input: RemoveOutsideInput) {
  assertAccess(viewer.access, AREA, 'WRITE')
  return prisma.$transaction(async (tx) => {
    const entry = await entryToChange(viewer, input, tx)
    await outsideRepository.remove(entry.id, tx)
    return { draftsRefreshed: await comeIn(entry.employeeId, entry.fromMonth, entry.toMonth, viewer.employeeId, tx) }
  }, TX)
}

// --- The attendance sheet, for whoever runs the payroll outside ---

const PRESENT = new Set<DayStatus>(['PRESENT', 'ON_DUTY'])
const OFF = new Set<DayStatus>(['WEEKLY_OFF', 'HOLIDAY'])

// Each person's paid and unpaid days of a pay month, by the pay run's own rule (days.service) - the people outside in it,
// in the companies the viewer covers in full. No salary. Attendance not locked yet may still change: the sheet says so.
export async function attendanceSheet(viewer: CurrentUser, input: OutsideAttendanceInput) {
  assertAccess(viewer.access, AREA, 'READ')
  const companies = (await companiesService.listCompanies()).filter((c) => levelOver(viewer, AREA, companySlice(c.id)) && (!input.companyId || c.id === input.companyId))
  if (!companies.length) throw new ORPCError('NOT_FOUND', { message: 'No company found' })
  const { from, to } = await attendanceService.getPayrollPeriod(input.payMonth.getUTCFullYear(), input.payMonth.getUTCMonth() + 1)
  const ids = [...(await outsideRepository.outsideIn([input.payMonth])).get(input.payMonth.getTime())!]
  const found: { company: { code: string; name: string }; employeeId: number; employeeCode: string; segments: { fromDate: Date; toDate: Date }[] }[] = []
  for (const company of ids.length ? companies : []) {
    const people = peopleService.buildPeople(company.id, from, to, await employeesService.listForPayrollRun(company.id, from, to, ids))
    found.push(...people.map((p) => ({ company, employeeId: p.employeeId, employeeCode: p.employeeCode, segments: p.segments })))
  }
  if (!found.length) throw new ORPCError('BAD_REQUEST', { message: `Nobody is paid outside HRMS in ${monthName(input.payMonth)}` })
  const [person, lock, attendance] = await Promise.all([
    employeesService.lookupPeople(found.map((p) => p.employeeId)),
    attendanceService.payrollLockOf(from, to),
    attendanceService.listPayrollDays([...new Set(found.map((p) => p.employeeId))], from, to),
  ])
  const days = daysService.buildDays(found.map((p, id) => ({ id, employeeId: p.employeeId, segments: p.segments })), attendance)
  const rows = found.map((p, id) => {
    const halves = days.filter((d) => d.payrollRunEmployeeId === id).flatMap((d) => [{ payClass: d.firstHalf, status: d.firstStatus }, { payClass: d.secondHalf, status: d.secondStatus }])
    const count = (fits: (h: (typeof halves)[number]) => boolean) => halves.filter(fits).length / 2
    return {
      ...p,
      name: person(p.employeeId)?.name ?? '',
      from: p.segments[0]!.fromDate,
      to: p.segments.at(-1)!.toDate,
      days: halves.length / 2,
      paid: count((h) => h.payClass === 'PAID'),
      unpaid: count((h) => h.payClass === 'UNPAID'),
      unclear: count((h) => h.payClass === 'UNCLEAR'),
      present: count((h) => h.status !== null && PRESENT.has(h.status)),
      off: count((h) => h.status !== null && OFF.has(h.status)),
      paidLeave: count((h) => h.status === 'LEAVE' && h.payClass === 'PAID'),
      unpaidLeave: count((h) => h.status === 'LEAVE' && h.payClass === 'UNPAID'),
      absent: count((h) => h.status === 'ABSENT'),
      missed: count((h) => h.status === 'MISSED_PUNCH'),
    }
  }).sort((a, b) => a.employeeCode.localeCompare(b.employeeCode))
  const number = (header: string, value: (r: (typeof rows)[number]) => number) => ({ header, width: 14, value })
  return reportFile(
    [
      reportSheet('Attendance', rows, [
        { header: 'Employee code', width: 16, text: true, value: (r) => r.employeeCode },
        { header: 'Name', width: 28, value: (r) => r.name },
        { header: 'Company', width: 12, value: (r) => r.company.code },
        { header: 'From', width: 14, date: true, value: (r) => r.from },
        { header: 'To', width: 14, date: true, value: (r) => r.to },
        number('Days', (r) => r.days),
        number('Paid days', (r) => r.paid),
        number('Unpaid days', (r) => r.unpaid),
        number('Days to check', (r) => r.unclear),
        number('Present / on duty', (r) => r.present),
        number('Weekly off / holiday', (r) => r.off),
        number('Paid leave', (r) => r.paidLeave),
        number('Unpaid leave', (r) => r.unpaidLeave),
        number('Absent', (r) => r.absent),
        number('Missed punch', (r) => r.missed),
      ]),
    ],
    {
      title: `Paid outside HRMS - attendance of ${monthName(input.payMonth)}`,
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: companies.map((c) => c.code).join(', '),
      filters: [
        { label: 'Pay month', value: monthName(input.payMonth) },
        { label: 'Attendance', value: lock.locked ? 'Locked' : 'NOT locked yet - these days may still change' },
      ],
    },
    `paid-outside-attendance-${input.payMonth.toISOString().slice(0, 7)}`,
  )
}
