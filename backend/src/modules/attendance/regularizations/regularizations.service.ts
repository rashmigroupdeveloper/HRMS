import { hasLevelAt, SYSTEM_SCOPE } from '#core/auth/scope'
import { prisma, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { today } from '#shared/utils/dates'
import { clockOf, DAY_MS, dayKey, eachDay, localDay, MINUTE_MS, zonedInstant } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as daysService from '../days/days.service.js'
import * as locksRepository from '../locks/locks.repository.js'
import * as regularizationPoliciesService from '../regularization-policies/regularization-policies.service.js'
import * as regularizationsRepository from './regularizations.repository.js'
import { createRegularizationInput, type previewRegularizationInput } from './regularizations.schema.js'

// Regularization / on-duty requests (attendance, 2026-11-22 - the old HRMS's "attendance regularisation" and "official
// duty"; its "short permission" waits - BACKLOG). Approved through the approval service (kinds REGULARIZATION / ON_DUTY -
// seeded: the reporting manager, 48 h, then their manager).
//
// BY TIME (the user, 2026-12-16 - replaces "the whole day(s) or one half"): a request is for ONE work day and the time
// asked to count on it, from a clock time to a clock time - a late in (09:00-09:20 when the punch says 09:20), an early
// out, a missing punch, or time on official duty. Either kind may be asked whatever the day's punches are.
// - Approved, that time JOINS the day's punches: the day's in is the earlier of the real first In and the time's start,
//   its out the later of the real last Out and the time's end, and the day is judged by the attendance policy exactly as
//   a punched day - late from that in, the hours stayed from it (so 09:00-09:20 never hides leaving at 17:00). The day
//   then shows those in / out and hours; the punches themselves never change, and no punch is written.
// - ON_DUTY: a half judged present that the on-duty time covers at least half of shows as on duty.
// - Never overtime: overtime counts the machines' punches alone (daysService.overtimeFacts).
// - On a weekly off or a holiday the day stays what it is; the time shows as its in / out and hours, which a comp-off
//   claim can then use.
// - The time must lie where a real punch of that day could: inside the policy's punch window - where a limit is empty,
//   up to 4 hours before the shift's start and 8 hours after its end - and never later than the moment of asking.
// - The form shows what the day would become before sending (`previewRequest`, a dry run of the real calculation); a
//   request that gains nothing may still be sent (the user's choice).
// - One request of a day waits at a time; once it is decided another may be asked (the approved times all join).
// - Never on the same half as leave: the time may not fall inside a half that has leave (approved or waiting), and leave
//   is refused on a half a time - waiting or approved - falls inside (daysService.listAskedHalves); different halves of a
//   day are free in any order (the morning on duty, the afternoon on leave).
// Unchanged: the day must be inside its regularization window now (the policy of the day's shift opens it some time
// after that day's shift ends and closes it later; once closed, only HR's correction changes the day); no day of a locked
// month; the employee can withdraw a request still waiting.
//
// A request asked before 2026-12-16 has its `portion` (whole days or one half): approved, the working halves it covers
// are present / on duty whatever the punches say (daysService.loadCovers). Those stay as they are; one sent back is
// corrected in the new form - one day, by time.

const EVER = { from: new Date(Date.UTC(1950, 0, 1)), to: new Date(Date.UTC(2200, 0, 1)) }
const fullName = (e: { firstName: string; middleName: string | null; lastName: string | null }) => [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ')
const dateText = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })
const KIND_LABEL = { MISSED_PUNCH: 'Regularization', ON_DUTY: 'On duty' } as const
const INDIA = 'Asia/Kolkata'

// "Regularization - Mon, 01 Dec 2026, 09:00-09:20" / "On duty - Mon, 01 Dec 2026, 14:00-18:00" - the approval's summary
function describe(r: { kind: 'MISSED_PUNCH' | 'ON_DUTY'; date: Date; fromTime: string; toTime: string }) {
  return `${KIND_LABEL[r.kind]} - ${dateText(r.date)}, ${r.fromTime}-${r.toTime}`
}

// For the API: the request with where its approval stands (who has it). A request by time has `fromTime` / `toTime`
// ("09:00", the employee's work-location clock) and no portion; one by halves (before 2026-12-16) the other way round.
async function toRequests(rows: regularizationsRepository.RequestRow[]) {
  const approvals = await approvalsService.statusOf(rows.map((r) => r.approvalRequestId))
  const copied = await approvalsService.ccOf(rows.map((r) => r.approvalRequestId))
  const byTime = rows.filter((r) => r.portion === null)
  const people = byTime.length ? await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [...new Set(byTime.map((r) => r.employeeId))], ...EVER }) : []
  const zoneOf = new Map(people.map((p) => [p.id, p.timezone]))
  return rows.map((r) => {
    const zone = zoneOf.get(r.employeeId) ?? INDIA
    const timed = r.portion === null
    return {
      id: r.id,
      employee: { employeeCode: r.employee.employeeCode, name: fullName(r.employee) },
      kind: r.kind,
      fromDate: r.fromDate,
      toDate: r.toDate,
      portion: r.portion,
      fromAt: timed ? r.fromAt : null,
      toAt: timed ? r.toAt : null,
      fromTime: timed ? clockOf(r.fromAt, zone) : null,
      toTime: timed ? clockOf(r.toAt, zone) : null,
      reason: r.reason,
      status: r.status,
      approvalRequestId: r.approvalRequestId,
      approval: approvals.get(r.approvalRequestId) ?? null,
      // the colleagues copied on its first e-mail (2026-12-17)
      cc: copied.get(r.approvalRequestId) ?? [],
      createdAt: r.createdAt,
    }
  })
}

// "Sat, 05 Dec 2026 04:00" on the employee's clock
const momentText = (instant: Date, timeZone: string) => `${dateText(localDay(instant, timeZone))} ${clockOf(instant, timeZone)}`

type Person = Awaited<ReturnType<typeof employeesService.listAttendancePeople>>[number]
type Plans = Map<string, daysService.Plan>
type Machines = NonNullable<Awaited<ReturnType<typeof daysService.machineDay>>>

const employedOn = (person: Person, date: Date) => date >= person.dateOfJoining && (!person.dateOfLeaving || date <= person.dateOfLeaving)

// Each day's regularization window from..to (a day not employed has none): opened from the end of that day's own planned
// shift by the shift's policy (2026-12-11) - a weekly off and a holiday too, from the end of the shift the day would
// have (work on them can be asked since 2026-12-16)
async function windowsOf(person: Person, plans: Plans, from: Date, to: Date) {
  const days = eachDay(from, to).flatMap((date) => {
    const plan = plans.get(dayKey(date))
    return plan && employedOn(person, date) ? [{ date, plan }] : []
  })
  const policies = await regularizationPoliciesService.policiesOfShifts(days.map((d) => d.plan.shift.id))
  return new Map(
    days.map(({ date, plan }) => [
      dayKey(date),
      { ...regularizationPoliciesService.windowOf(policies.get(plan.shift.id)!, daysService.shiftEndOf(date, plan, person.timezone), person.timezone), working: plan.kind === 'WORK' },
    ]),
  )
}

// When the last regularization window of the days from..to closes (the user, 2026-12-17: an attendance month is locked
// only once every day of it has had its whole window - a day still inside its window could still be regularized). Each
// window follows that day's planned shift by its shift's policy, as `windowsOf`, for everyone employed then - so a night
// shift (its window opens the next morning) or a longer window moves it by itself. Null when every window has surely
// closed by `now` (nothing is read then - a month long past costs nothing). Only the period's last days are read: a day
// earlier than `reach` before its end closes its window before the period ends, when the lock is not allowed anyway.
export async function windowsCloseAt(from: Date, to: Date, now = new Date(), db?: DbClient): Promise<Date | null> {
  // the longest a window can stay open after its day starts, plus a day for the employees' clocks (a work location west
  // or east of India starts its day hours apart)
  const reachMs = (await regularizationPoliciesService.longestReachMinutes()) * MINUTE_MS + DAY_MS
  if (now.getTime() >= to.getTime() + reachMs) return null
  const start = new Date(Math.max(from.getTime(), to.getTime() - reachMs))
  const tail = { from: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate())), to }
  // data access: the lock is for the whole group - everyone employed on the period's last days, worked out by the system
  const people = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, from: tail.from, to: tail.to }, db)
  if (!people.length) return null
  // the plans some people at a time (as the day calculation reads them - never everyone's ids in one query), the shifts,
  // patterns and holidays they share read once
  const shared = await daysService.loadSharedPlanData(tail.from, tail.to, db)
  let latest: Date | null = null
  for (let i = 0; i < people.length; i += WINDOW_BATCH) {
    const batch = people.slice(i, i + WINDOW_BATCH)
    const plans = await daysService.loadPlans(batch, tail.from, tail.to, { shared, db })
    const days = batch.flatMap((person) =>
      eachDay(tail.from, tail.to).flatMap((date) => {
        const plan = plans.get(person.id)?.get(dayKey(date))
        return plan && employedOn(person, date) ? [{ person, date, plan }] : []
      }),
    )
    const policies = await regularizationPoliciesService.policiesOfShifts(days.map((d) => d.plan.shift.id))
    for (const { person, date, plan } of days) {
      const { closesAt } = regularizationPoliciesService.windowOf(policies.get(plan.shift.id)!, daysService.shiftEndOf(date, plan, person.timezone), person.timezone)
      if (!latest || closesAt > latest) latest = closesAt
    }
  }
  return latest
}
const WINDOW_BATCH = 500

// The two clock times as instants of the work day: each where a real punch of that day could lie (`machines.earliest` to
// `latest`) - a night shift's morning time is the next calendar day; when a clock time fits twice, the one nearer the
// shift.
function timesOf(input: { date: Date; fromTime: string; toTime: string }, machines: Machines, timeZone: string) {
  const away = (t: Date) => (t < machines.wholeStart ? machines.wholeStart.getTime() - t.getTime() : t > machines.wholeEnd ? t.getTime() - machines.wholeEnd.getTime() : 0)
  const at = (clock: string) => {
    const [hours, minutes] = clock.split(':').map(Number) as [number, number]
    return (
      [-1440, 0, 1440]
        .map((shift) => zonedInstant(input.date, hours * 60 + minutes + shift, timeZone))
        .filter((t) => t >= machines.earliest && t <= machines.latest)
        .sort((a, b) => away(a) - away(b))[0] ?? null
    )
  }
  const range = `${momentText(machines.earliest, timeZone)} to ${momentText(machines.latest, timeZone)}`
  const fromAt = at(input.fromTime)
  if (!fromAt) throw new ORPCError('BAD_REQUEST', { message: `${input.fromTime} cannot count for ${dateText(input.date)} - its time runs from ${range}` })
  const toAt = at(input.toTime)
  if (!toAt) throw new ORPCError('BAD_REQUEST', { message: `${input.toTime} cannot count for ${dateText(input.date)} - its time runs from ${range}` })
  if (toAt <= fromAt) throw new ORPCError('BAD_REQUEST', { message: `The time must end after it starts (${momentText(fromAt, timeZone)} to ${momentText(toAt, timeZone)})` })
  return { fromAt, toAt }
}

// (checked after the day's window, so a day to come is told when it opens)
function assertNotAhead(toAt: Date) {
  if (toAt > new Date()) throw new ORPCError('BAD_REQUEST', { message: 'The time asked cannot be later than now' })
}

// The employee and what the machines have on the day
async function dayOf(employeeId: number, date: Date, db?: DbClient) {
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [employeeId], ...EVER }, db)
  if (!person || !employedOn(person, date)) throw new ORPCError('BAD_REQUEST', { message: 'You are not employed on that day' })
  const machines = await daysService.machineDay(person, date, db)
  if (!machines) throw new ORPCError('BAD_REQUEST', { message: `No shift is planned on ${dateText(date)} - contact HR` })
  return { person, machines }
}

async function prepareRegularization(employeeId: number, input: z.infer<typeof createRegularizationInput>, existing: { id: number; fromDate: Date; toDate: Date } | undefined, db: DbClient) {
  await daysService.assertOpenDays([input.date], await daysService.loadLockState(db))
  const { person, machines } = await dayOf(employeeId, input.date, db)
  const times = timesOf(input, machines, person.timezone)
  // the day is inside its regularization window now - a request sent back keeps its day after the window closed (the
  // user, 2026-12-11)
  const hadDay = !!existing && input.date >= existing.fromDate && input.date <= existing.toDate
  if (!hadDay) {
    const window = (await windowsOf(person, new Map([[dayKey(input.date), machines.plan]]), input.date, input.date)).get(dayKey(input.date))!
    const now = new Date()
    if (now < window.opensAt) throw new ORPCError('BAD_REQUEST', { message: `${dateText(input.date)} can be regularized or asked on duty from ${momentText(window.opensAt, person.timezone)}, after its shift ends` })
    if (now >= window.closesAt) throw new ORPCError('BAD_REQUEST', { message: `The time to regularize ${dateText(input.date)} ended on ${momentText(window.closesAt, person.timezone)} - contact HR` })
  }
  assertNotAhead(times.toAt)
  // one request of a day waits at a time (the user, 2026-12-16)
  if (await regularizationsRepository.findWaitingOnDay(employeeId, input.date, existing?.id, db)) {
    throw new ORPCError('CONFLICT', { message: `${dateText(input.date)} already has a request waiting for approval - withdraw it, or ask again once it is decided` })
  }
  // never on the same half as leave (the user, 2026-12-16): the time may not fall inside a working half that has leave -
  // or a request by halves - approved or waiting. Another half of the day is free (the morning on duty, the afternoon on
  // leave): what lies before the first half's end is the first half's, after it the second's.
  if (machines.plan.kind === 'WORK') {
    const taken = (await daysService.loadCovers([person.id], input.date, input.date, { pending: true, ...(existing && { excludeRegularizationId: existing.id }), db })).get(`${person.id}:${dayKey(input.date)}`) ?? []
    const clash = daysService
      .halvesTouched(machines.split, times)
      .filter((half) => daysService.isWorkingHalf(machines.plan, half))
      .flatMap((half) => taken.filter((c) => c.half === half))[0]
    if (clash) {
      const split = clockOf(machines.split, person.timezone)
      throw new ORPCError('CONFLICT', {
        message: `${dateText(input.date)}: the ${clash.half === 'FIRST' ? 'first' : 'second'} half already has ${clash.status === 'LEAVE' ? 'leave' : 'a request'} (${clash.label}) - ${clash.half === 'FIRST' ? `start the time at ${split} or later` : `end the time by ${split}`}`,
      })
    }
  }
  const approvalKind = (input.kind === 'ON_DUTY' ? 'ON_DUTY' : 'REGULARIZATION') as 'ON_DUTY' | 'REGULARIZATION'
  return { summary: describe(input), approvalKind, ...times }
}

export async function createRequest(viewer: CurrentUser, input: z.infer<typeof createRegularizationInput>) {
  const created = await prisma.$transaction(async (tx) => {
    await locksRepository.holdState(tx)
    await regularizationsRepository.lockEmployee(viewer.employeeId, tx)
    const prep = await prepareRegularization(viewer.employeeId, input, undefined, tx)
    // the colleagues to copy on the first approver's e-mail (the approval service checks them: at most 5, employed, with
    // an e-mail address, not oneself)
    const cc = input.cc?.length ? await ccIds(input.cc, tx) : []
    const approval = await approvalsService.raiseRequest(
      { feature: 'REGULARIZATION', kinds: [prep.approvalKind], employeeId: viewer.employeeId, requestedById: viewer.employeeId, summary: prep.summary, cc },
      tx,
    )
    const request = await regularizationsRepository.create(
      { employeeId: viewer.employeeId, kind: input.kind, fromDate: input.date, toDate: input.date, portion: null, fromAt: prep.fromAt, toAt: prep.toAt, reason: input.reason, status: 'PENDING', approvalRequestId: approval.id },
      viewer.employeeId,
      tx,
    )
    return { approval, request }
  })
  await approvalsService.finishAndNotify(created.approval.id, created.approval.outcome, { raised: true })
  return (await toRequests([(await regularizationsRepository.find(created.request.id))!]))[0]!
}

// The employees of the codes to copy - an unknown code is refused by name
async function ccIds(codes: string[], db: DbClient) {
  const ids = await employeesService.mapCodesToIds(codes, db)
  const unknown = codes.filter((code) => !ids.has(code))
  if (unknown.length) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${unknown.join(', ')}` })
  return codes.map((code) => ids.get(code)!)
}

// The employee withdraws a request still waiting (its approval is cancelled too)
export async function cancelRequest(viewer: CurrentUser, id: number) {
  const request = await regularizationsRepository.find(id)
  if (!request || request.employeeId !== viewer.employeeId) throw new ORPCError('NOT_FOUND', { message: `No request with id ${id}` })
  if (request.status !== 'PENDING') throw new ORPCError('CONFLICT', { message: 'This request is already decided' })
  await approvalsService.cancel(viewer, { id: request.approvalRequestId })
  return (await toRequests([(await regularizationsRepository.find(id))!]))[0]!
}

// A day as the screens show it: each half, the in / out on the work-location clock, the hours and the reason of any rule
function dayView(row: Awaited<ReturnType<typeof daysService.dryRunDay>> | undefined, timeZone: string) {
  if (!row) return null
  return {
    status: row.status,
    firstHalf: row.firstHalf,
    secondHalf: row.secondHalf,
    inAt: row.firstIn ? clockOf(row.firstIn, timeZone) : null,
    outAt: row.lastOut ? clockOf(row.lastOut, timeZone) : null,
    workedMinutes: row.workedMinutes,
    lateMinutes: row.lateMinutes,
    earlyMinutes: row.earlyMinutes,
    note: row.note,
  }
}

// What the machines have on a day and what the day is now (`now` - null: not worked out yet), and - with a time asked -
// what it would become were that time approved (`result`): a dry run of the real calculation, the month's late count,
// leave and HR's corrections included. Nothing is saved. `alsoChanges`: the OTHER days of the attendance month whose
// halves the time would change - a day regularized to "late but present" joins the month's late count, which can move
// the "every Nth late" cut onto a later day (or take it off one); the employee and the approver must see that too.
async function effectOf(person: Person, machines: Machines, date: Date, asked?: daysService.AskedTime) {
  const zone = person.timezone
  const clock = (t: Date | null) => (t ? clockOf(t, zone) : null)
  const at = (rows: Awaited<ReturnType<typeof daysService.dryRunMonth>>, day: Date) => rows.find((r) => r.date.getTime() === day.getTime())
  const nowRows = await daysService.dryRunMonth(person.id, date)
  const withRows = asked ? await daysService.dryRunMonth(person.id, date, asked) : []
  const alsoChanges = withRows.flatMap((after) => {
    if (after.date.getTime() === date.getTime()) return []
    const before = at(nowRows, after.date)
    if (!before || (before.firstHalf === after.firstHalf && before.secondHalf === after.secondHalf)) return []
    return [{ date: after.date, from: { firstHalf: before.firstHalf, secondHalf: before.secondHalf }, to: { firstHalf: after.firstHalf, secondHalf: after.secondHalf }, note: after.note }]
  })
  return {
    planned: machines.plan.kind,
    holiday: machines.plan.holiday,
    shift: { name: machines.plan.shift.name, start: clockOf(machines.start, zone), end: clockOf(machines.end, zone) },
    // the machines' own first In and last Out (an Out also when no In came before it) - never the approved time of
    // another request
    punched: { inAt: clock(machines.firstIn), outAt: clock(machines.lastOut ?? machines.outTap), punchCount: machines.punchCount },
    now: dayView(at(nowRows, date), zone),
    result: asked ? dayView(at(withRows, date), zone) : null,
    alsoChanges,
  }
}

// One's own day before asking (2026-12-16): its shift, what the machines have, its regularization window, the time the
// form starts with, the day as it is now and - with `kind`, `fromTime` and `toTime` - what it would become (`result`).
// The time first offered is what the day lacks: from the shift's start to the real In when one came late, from the real
// Out to the shift's end when one left early or has no Out, the whole shift when both (or with no punch at all).
export async function previewRequest(viewer: CurrentUser, input: z.infer<typeof previewRegularizationInput>) {
  await daysService.assertOpenDays([input.date])
  const { person, machines } = await dayOf(viewer.employeeId, input.date)
  const zone = person.timezone
  const window = (await windowsOf(person, new Map([[dayKey(input.date), machines.plan]]), input.date, input.date)).get(dayKey(input.date))!
  const { start, end, firstIn } = machines
  const lastOut = machines.lastOut ?? machines.outTap
  const lateIn = !firstIn || firstIn > start
  const earlyOut = !lastOut || lastOut < end
  const from = lateIn ? start : earlyOut && lastOut ? lastOut : start
  const to = earlyOut ? end : lateIn && firstIn ? firstIn : end
  const asked = input.kind && input.fromTime && input.toTime ? { kind: input.kind, ...timesOf({ date: input.date, fromTime: input.fromTime, toTime: input.toTime }, machines, zone) } : undefined
  if (asked) assertNotAhead(asked.toAt)
  // who each kind would go to (the user, 2026-12-17 - the form names the approver before sending); null: switched off
  const [regularization, onDuty] = await Promise.all([
    approvalsService.previewRoute({ kinds: ['REGULARIZATION'], employeeId: person.id }),
    approvalsService.previewRoute({ kinds: ['ON_DUTY'], employeeId: person.id }),
  ])
  return {
    date: input.date,
    approvers: { MISSED_PUNCH: regularization, ON_DUTY: onDuty },
    window: { opensAt: window.opensAt, closesAt: window.closesAt },
    // the time that may be asked: where a real punch of the day could lie
    earliest: clockOf(machines.earliest, zone),
    latest: clockOf(machines.latest, zone),
    suggested: { fromTime: clockOf(from, zone), toTime: clockOf(to, zone) },
    ...(await effectOf(person, machines, input.date, asked)),
  }
}

// The request behind an approval. While a request by time waits, also `effect`: what the machines have on its day, the
// day as it is now and what approving it would make of it - the approver decides with the real punches in view.
export async function getForApproval(viewer: CurrentUser, approvalRequestId: number) {
  const request = await regularizationsRepository.findByApprovalRequestId(approvalRequestId)
  if (!request || !(request.employeeId === viewer.employeeId || hasLevelAt(viewer, 'ATTENDANCE', request.employee, 'READ') || (await approvalsService.canSeeRequest(viewer, approvalRequestId)))) {
    throw new ORPCError('NOT_FOUND', { message: `No regularization request found for approval ${approvalRequestId}` })
  }
  const view = (await toRequests([request]))[0]!
  if (request.status !== 'PENDING' || request.portion !== null) return { ...view, effect: null }
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [request.employeeId], ...EVER })
  const machines = person ? await daysService.machineDay(person, request.fromDate) : null
  return { ...view, effect: person && machines ? await effectOf(person, machines, request.fromDate, { kind: request.kind, fromAt: request.fromAt, toAt: request.toAt }) : null }
}

// The regularization window of each of one's own days from..to (when it opens and closes; `working`: a working day, not
// a weekly off or holiday) - the screens offer "Regularize" only while it is open (2026-12-11). Days not employed are
// left out.
export async function listWindows(viewer: CurrentUser, from: Date, to: Date) {
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [viewer.employeeId], from, to })
  if (!person) return []
  const plans = (await daysService.loadPlans([person], from, to)).get(person.id)!
  return [...(await windowsOf(person, plans, from, to)).entries()].map(([day, window]) => ({ date: new Date(`${day}T00:00:00Z`), ...window }))
}

export async function listMine(viewer: CurrentUser) {
  return toRequests(await regularizationsRepository.listByEmployee(viewer.employeeId, 50))
}

// --- The approval's decision (the approval service calls these) ---

async function recordOf(requestId: number, db?: DbClient) {
  const record = await regularizationsRepository.findByApprovalRequestId(requestId, db)
  if (!record) throw new Error(`No regularization request for approval request ${requestId}`)
  return record
}

approvalsService.registerFeature('REGULARIZATION', {
  label: 'Regularization / on duty',
  lockSubject: async (employeeId, tx) => {
    await locksRepository.holdState(tx)
    await regularizationsRepository.lockEmployee(employeeId, tx)
  },
  onApproved: async (requestId, actorId, tx) => {
    const request = await recordOf(requestId, tx)
    // a month locked meanwhile: the approval is refused (nothing changes)
    await locksRepository.holdState(tx)
    await daysService.assertOpenDays(eachDay(request.fromDate, request.toDate), await daysService.loadLockState(tx))
    await regularizationsRepository.update(request.id, { status: 'APPROVED' }, actorId, tx)
  },
  onRejected: async (requestId, actorId, tx) => {
    await regularizationsRepository.update((await recordOf(requestId, tx)).id, { status: 'REJECTED' }, actorId, tx)
  },
  onCancelled: async (requestId, actorId, tx) => {
    await regularizationsRepository.update((await recordOf(requestId, tx)).id, { status: 'CANCELLED' }, actorId, tx)
  },
  // after it is saved: the days already come are worked out again (days to come show it as they are read)
  afterClosed: async (requestId, status) => {
    if (status !== 'APPROVED') return
    const request = await recordOf(requestId)
    if (request.fromDate <= today()) await daysService.recompute([request.employeeId], request.fromDate, request.toDate)
  },
  // HR's view: Attendance View covering the employee sees it, Attendance Edit may cancel it
  canView: (viewer, placement) => hasLevelAt(viewer, 'ATTENDANCE', placement, 'READ'),
  canCancel: (viewer, placement) => hasLevelAt(viewer, 'ATTENDANCE', placement, 'WRITE'),
  link: () => '/attendance',
  revision: {
    snapshot: async (requestId, tx) => {
      const r = await recordOf(requestId, tx)
      return { kind: r.kind, fromDate: r.fromDate, toDate: r.toDate, portion: r.portion, fromAt: r.fromAt, toAt: r.toAt, reason: r.reason }
    },
    // a request sent back is corrected by time, for one day - one asked by halves before 2026-12-16 too (it becomes a
    // request by time; the day may be any of its own, kept after their windows closed)
    correct: async (requestId, viewer, input, tx) => {
      const r = await recordOf(requestId, tx)
      if (r.employeeId !== viewer.employeeId) throw new ORPCError('FORBIDDEN')
      if (r.status !== 'PENDING') throw new ORPCError('CONFLICT', { message: 'This request is already decided' })
      const parsed = createRegularizationInput.parse(input)
      const prep = await prepareRegularization(r.employeeId, parsed, { id: r.id, fromDate: r.fromDate, toDate: r.toDate }, tx)
      await regularizationsRepository.update(
        r.id,
        { kind: parsed.kind, fromDate: parsed.date, toDate: parsed.date, portion: null, fromAt: prep.fromAt, toAt: prep.toAt, reason: parsed.reason },
        viewer.employeeId,
        tx,
      )
      return { summary: prep.summary, kinds: [prep.approvalKind] }
    },
  },
})
