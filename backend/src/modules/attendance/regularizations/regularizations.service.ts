import { hasLevelAt, SYSTEM_SCOPE } from '#core/auth/scope'
import { prisma, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { today } from '#shared/utils/dates'
import { clockOf, dayKey, daySpan, eachDay, localDay } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as daysService from '../days/days.service.js'
import * as locksRepository from '../locks/locks.repository.js'
import * as regularizationPoliciesService from '../regularization-policies/regularization-policies.service.js'
import * as regularizationsRepository from './regularizations.repository.js'
import { createRegularizationInput } from './regularizations.schema.js'

// Regularization / on-duty requests (attendance, 2026-11-22 - the old HRMS's "attendance regularisation" and "official
// duty"; its "short permission" waits - BACKLOG). An employee asks:
// - MISSED_PUNCH: a day already come with a missed / forgotten punch counts as present (the whole day or one half);
// - ON_DUTY: days of work outside the office count as on duty (asked once each day's shift is over - 2026-12-11).
// Approved through the approval service (kinds REGULARIZATION / ON_DUTY - seeded: the reporting manager, 48 h, then their
// manager). Approved, the working halves it covers take that status when the days are worked out (HR's correction still
// wins); weekly offs and holidays inside stay so. Rules: each working day asked for is inside its regularization window
// now (the user, 2026-12-11 - replaces "at most 30 days back" and "a missed punch only for a day already come": the
// policy of the day's shift opens it some time after that day's shift ends and closes it later - for both kinds, so on
// duty is never asked ahead; once closed, only HR's correction changes the day); no day of a locked month; nothing
// already asked or on leave for the same half. Better than the old HRMS: the employee can withdraw a request still
// waiting.
// the longest request (the old HRMS had none - a guard against a typing slip such as a wrong year)
const MAX_DAYS = 31

const EVER = { from: new Date(Date.UTC(1950, 0, 1)), to: new Date(Date.UTC(2200, 0, 1)) }
const fullName = (e: { firstName: string; middleName: string | null; lastName: string | null }) => [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ')
const dateText = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })
const KIND_LABEL = { MISSED_PUNCH: 'Missed punch', ON_DUTY: 'On duty' } as const
const PORTION_TEXT = { FULL_DAY: '', FIRST_HALF: ' (first half)', SECOND_HALF: ' (second half)' } as const

// "Missed punch - Mon, 01 Dec 2026 (first half)" / "On duty - Mon, 01 Dec 2026 to Wed, 03 Dec 2026" - the approval's summary
function describe(r: { kind: 'MISSED_PUNCH' | 'ON_DUTY'; fromDate: Date; toDate: Date; portion: 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF' }) {
  const days = r.fromDate.getTime() === r.toDate.getTime() ? dateText(r.fromDate) : `${dateText(r.fromDate)} to ${dateText(r.toDate)}`
  return `${KIND_LABEL[r.kind]} - ${days}${PORTION_TEXT[r.portion]}`
}

// For the API: the request with where its approval stands (who has it)
async function toRequests(rows: regularizationsRepository.RequestRow[]) {
  const approvals = await approvalsService.statusOf(rows.map((r) => r.approvalRequestId))
  return rows.map((r) => ({
    id: r.id,
    employee: { employeeCode: r.employee.employeeCode, name: fullName(r.employee) },
    kind: r.kind,
    fromDate: r.fromDate,
    toDate: r.toDate,
    portion: r.portion,
    reason: r.reason,
    status: r.status,
    approvalRequestId: r.approvalRequestId,
    approval: approvals.get(r.approvalRequestId) ?? null,
    createdAt: r.createdAt,
  }))
}

// "Sat, 05 Dec 2026 04:00" on the employee's clock
const momentText = (instant: Date, timeZone: string) => `${dateText(localDay(instant, timeZone))} ${clockOf(instant, timeZone)}`

type Person = Awaited<ReturnType<typeof employeesService.listAttendancePeople>>[number]
type Plans = Map<string, daysService.Plan>

// Each working day's regularization window from..to (a weekly off, a holiday or a day not employed has none): opened from
// the end of that day's own planned shift by the shift's policy (2026-12-11)
async function windowsOf(person: Person, plans: Plans, from: Date, to: Date) {
  const days = eachDay(from, to).flatMap((date) => {
    const plan = plans.get(dayKey(date))
    const employed = date >= person.dateOfJoining && (!person.dateOfLeaving || date <= person.dateOfLeaving)
    return plan && employed && (daysService.isWorkingHalf(plan, 'FIRST') || daysService.isWorkingHalf(plan, 'SECOND')) ? [{ date, plan }] : []
  })
  const policies = await regularizationPoliciesService.policiesOfShifts(days.map((d) => d.plan.shift.id))
  return new Map(
    days.map(({ date, plan }) => [dayKey(date), regularizationPoliciesService.windowOf(policies.get(plan.shift.id)!, daysService.shiftEndOf(date, plan, person.timezone), person.timezone)]),
  )
}

// The halves a request asks for
const halvesAsked = (input: { fromDate: Date; toDate: Date; portion: 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF' }) =>
  daysService.halvesOf(input.fromDate, input.toDate, input.portion === 'SECOND_HALF' ? 'SECOND' : 'FIRST', input.portion === 'FIRST_HALF' ? 'FIRST' : 'SECOND')

async function prepareRegularization(
  employeeId: number,
  input: z.infer<typeof createRegularizationInput>,
  existing: { id: number; kind: 'MISSED_PUNCH' | 'ON_DUTY'; fromDate: Date; toDate: Date } | undefined,
  db: DbClient,
) {
  // a request sent back keeps its dates even when their windows have closed meanwhile (the user, 2026-12-11) - it may also
  // drop some; a day it did not have must be inside its own window
  const hadDay = (date: Date) => !!existing && date >= existing.fromDate && date <= existing.toDate
  // counted without making the days: a far-off last day sent to the API would build millions
  if (daySpan(input.fromDate, input.toDate) > MAX_DAYS) throw new ORPCError('BAD_REQUEST', { message: `A request is for at most ${MAX_DAYS} days` })
  await daysService.assertOpenDays(eachDay(input.fromDate, input.toDate), await daysService.loadLockState(db))
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [employeeId], ...EVER }, db)
  if (!person || input.fromDate < person.dateOfJoining || (person.dateOfLeaving && input.toDate > person.dateOfLeaving)) {
    throw new ORPCError('BAD_REQUEST', { message: 'You are not employed on every one of those days' })
  }
  // only working halves are changed - at least one must be asked for
  const plans = (await daysService.loadPlans([person], input.fromDate, input.toDate, { db })).get(person.id)!
  const halves = halvesAsked(input)
  const working = halves.filter(({ date, half }) => {
    const plan = plans.get(dayKey(date))
    return !!plan && daysService.isWorkingHalf(plan, half)
  })
  if (!working.length) throw new ORPCError('BAD_REQUEST', { message: 'Those are weekly offs or holidays - there is nothing to regularize' })
  // every working day newly asked for: inside its regularization window now
  const added = [...new Map(working.map((w) => [dayKey(w.date), w.date])).values()].filter((date) => !hadDay(date))
  if (added.length) {
    const windows = await windowsOf(person, plans, input.fromDate, input.toDate)
    const now = new Date()
    for (const date of added) {
      const window = windows.get(dayKey(date))!
      if (now < window.opensAt) throw new ORPCError('BAD_REQUEST', { message: `${dateText(date)} can be regularized or asked on duty from ${momentText(window.opensAt, person.timezone)}, after its shift ends` })
      if (now >= window.closesAt) throw new ORPCError('BAD_REQUEST', { message: `The time to regularize ${dateText(date)} ended on ${momentText(window.closesAt, person.timezone)} - contact HR` })
    }
  }
  // nothing asked twice for the same half: leave (approved or waiting) or another request (approved or waiting)
  const taken = await daysService.loadCovers([person.id], input.fromDate, input.toDate, { pending: true, ...(existing && { excludeRegularizationId: existing.id }), db })
  const clash = working.find(({ date, half }) => taken.get(`${person.id}:${dayKey(date)}`)?.some((c) => c.half === half))
  if (clash) {
    const what = taken.get(`${person.id}:${dayKey(clash.date)}`)!.find((c) => c.half === clash.half)!
    throw new ORPCError('CONFLICT', { message: `${dateText(clash.date)} already has ${what.status === 'LEAVE' ? 'leave' : 'a request'} (${what.label}) - withdraw that first` })
  }
  const approvalKind = (input.kind === 'ON_DUTY' ? 'ON_DUTY' : 'REGULARIZATION') as 'ON_DUTY' | 'REGULARIZATION'
  return { summary: describe(input), approvalKind }
}

export async function createRequest(viewer: CurrentUser, input: z.infer<typeof createRegularizationInput>) {
  const created = await prisma.$transaction(async (tx) => {
    await locksRepository.holdState(tx)
    await regularizationsRepository.lockEmployee(viewer.employeeId, tx)
    const prep = await prepareRegularization(viewer.employeeId, input, undefined, tx)
    const approval = await approvalsService.raiseRequest(
      { feature: 'REGULARIZATION', kinds: [prep.approvalKind], employeeId: viewer.employeeId, requestedById: viewer.employeeId, summary: prep.summary },
      tx,
    )
    const request = await regularizationsRepository.create(
      { employeeId: viewer.employeeId, kind: input.kind, fromDate: input.fromDate, toDate: input.toDate, portion: input.portion, reason: input.reason, status: 'PENDING', approvalRequestId: approval.id },
      viewer.employeeId,
      tx,
    )
    return { approval, request }
  })
  await approvalsService.finishAndNotify(created.approval.id, created.approval.outcome)
  return (await toRequests([(await regularizationsRepository.find(created.request.id))!]))[0]!
}

// The employee withdraws a request still waiting (its approval is cancelled too)
export async function cancelRequest(viewer: CurrentUser, id: number) {
  const request = await regularizationsRepository.find(id)
  if (!request || request.employeeId !== viewer.employeeId) throw new ORPCError('NOT_FOUND', { message: `No request with id ${id}` })
  if (request.status !== 'PENDING') throw new ORPCError('CONFLICT', { message: 'This request is already decided' })
  await approvalsService.cancel(viewer, { id: request.approvalRequestId })
  return (await toRequests([(await regularizationsRepository.find(id))!]))[0]!
}

export async function getForApproval(viewer: CurrentUser, approvalRequestId: number) {
  const request = await regularizationsRepository.findByApprovalRequestId(approvalRequestId)
  if (!request || !(request.employeeId === viewer.employeeId || hasLevelAt(viewer, 'ATTENDANCE', request.employee, 'READ') || (await approvalsService.canSeeRequest(viewer, approvalRequestId)))) {
    throw new ORPCError('NOT_FOUND', { message: `No regularization request found for approval ${approvalRequestId}` })
  }
  return (await toRequests([request]))[0]!
}

// The regularization window of each of one's own working days from..to (when it opens and closes) - the screens offer
// "Regularize" only while it is open (2026-12-11). Days without one (weekly off, holiday, not employed) are left out.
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
      return { kind: r.kind, fromDate: r.fromDate, toDate: r.toDate, portion: r.portion, reason: r.reason }
    },
    correct: async (requestId, viewer, input, tx) => {
      const r = await recordOf(requestId, tx)
      if (r.employeeId !== viewer.employeeId) throw new ORPCError('FORBIDDEN')
      if (r.status !== 'PENDING') throw new ORPCError('CONFLICT', { message: 'This request is already decided' })
      const parsed = createRegularizationInput.parse(input)
      const prep = await prepareRegularization(r.employeeId, parsed, { id: r.id, kind: r.kind, fromDate: r.fromDate, toDate: r.toDate }, tx)
      await regularizationsRepository.update(
        r.id,
        { kind: parsed.kind, fromDate: parsed.fromDate, toDate: parsed.toDate, portion: parsed.portion, reason: parsed.reason },
        viewer.employeeId,
        tx,
      )
      return { summary: prep.summary, kinds: [prep.approvalKind] }
    },
  },
})
