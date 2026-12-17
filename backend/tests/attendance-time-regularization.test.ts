import { SYSTEM_SCOPE } from '#core/auth/scope'
import { prisma } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { zonedInstant } from '#shared/utils/time'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import '#modules/leave'
import * as mailer from '#core/mail/mailer'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import * as daysService from '../src/modules/attendance/days/days.service.js'
import * as policiesService from '../src/modules/attendance/policies/policies.service.js'
import * as regularizationsService from '../src/modules/attendance/regularizations/regularizations.service.js'
import * as shiftsService from '../src/modules/attendance/shifts/shifts.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { testRegularizationPolicyId } from './helpers/regularization.js'
import { row, userWith } from './helpers/users.js'

// Regularization and on duty BY TIME (the user, 2026-12-16 - replaces "the whole day or one half"): the time asked joins
// the day's punches - the in is the earlier of the real In and the time's start, the out the later of the real Out and
// its end - and the day is judged by the attendance policy as any punched day. The user's own examples, on a 09:00-18:00
// shift with a late-in limit of 10 minutes: in 09:20, out 18:20 loses the first half; regularizing 09:00-09:20,
// 09:10-09:20, 09:00-18:00 or 09:00-18:20 makes the day present.

const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
const DAY = 24 * 60 * 60 * 1000
const hr = userWith({ id: 0, employeeCode: 'TIMEREG' }, [{ access: { ATTENDANCE: 'WRITE', ATTENDANCE_SETUP: 'WRITE', APPROVAL_CHAINS: 'WRITE' }, rows: [row(null, null, null)] }])

// Monday to Sunday of the full week before last, and the week before it (every day has passed)
function weekFrom(weeksBack: number) {
  const now = new Date()
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const monday = new Date(today.getTime() - (((today.getUTCDay() + 6) % 7) + weeksBack * 7) * DAY)
  return [0, 1, 2, 3, 4, 5, 6].map((i) => new Date(monday.getTime() + i * DAY))
}

type Person = { id: number; employeeCode: string }

describe('regularization and on duty by time', () => {
  let timezone: string
  let patternId: number
  let companyId: number
  let plantId: number
  let policyId: number
  let reviewer: ReturnType<typeof userWith>
  const week = weekFrom(2)
  const earlier = weekFrom(3)

  // someone on the test's shift (09:00-18:00, no break, the first half to 13:30; Sunday off) with this attendance policy
  async function personOn(policy = policyId) {
    const person = await createEmployee({ companyId, plantId })
    await shiftsService.assignShift({ employeeCodes: [person.employeeCode], patternId, startWeek: 1, policyId: policy, effectiveFrom: new Date(earlier[0]!.getTime() - 7 * DAY) }, hr)
    return { person: person as Person, self: userWith(person, []) }
  }
  // punches at "09:05" - with a direction when given ("IN 09:05")
  const tap = (person: Person, day: Date, ...taps: string[]) =>
    prisma.punch.createMany({
      data: taps.map((t) => {
        const [direction, clock] = t.includes(' ') ? (t.split(' ') as ['IN' | 'OUT', string]) : [null, t]
        const [h, m] = clock.split(':').map(Number) as [number, number]
        return { employeeId: person.id, employeeCode: person.employeeCode, punchedAt: zonedInstant(day, h * 60 + m, timezone), direction, source: 'UPLOAD' as const, createdById: 0, updatedById: 0 }
      }),
    })
  const dayOf = (person: Person, date: Date) =>
    prisma.attendanceDay.findUniqueOrThrow({
      where: { employeeId_date: { employeeId: person.id, date } },
      select: { status: true, firstHalf: true, secondHalf: true, note: true, lateMinutes: true, earlyMinutes: true, firstIn: true, lastOut: true, workedMinutes: true, punchCount: true },
    })
  const at = (day: Date, clock: string) => {
    const [h, m] = clock.split(':').map(Number) as [number, number]
    return zonedInstant(day, h * 60 + m, timezone)
  }
  const ask = (self: ReturnType<typeof userWith>, date: Date, fromTime: string, toTime: string, kind: 'MISSED_PUNCH' | 'ON_DUTY' = 'MISSED_PUNCH') =>
    regularizationsService.createRequest(self, { kind, date, fromTime, toTime, reason: 'Held up at the gate' })
  const approve = (request: { approvalRequestId: number }) => approvalsService.decide(reviewer, { id: request.approvalRequestId, approve: true })
  // the halves the month view marks "regularized" on a day
  const regularizedOn = async (self: ReturnType<typeof userWith>, date: Date) =>
    (await daysService.getMyMonth(self, daysService.cycleOf(date, (await daysService.loadLockState()).startDay))).days.find((d) => d.date.getTime() === date.getTime())?.regularized
  const preview = (self: ReturnType<typeof userWith>, date: Date, fromTime?: string, toTime?: string, kind: 'MISSED_PUNCH' | 'ON_DUTY' = 'MISSED_PUNCH') =>
    regularizationsService.previewRequest(self, fromTime && toTime ? { date, kind, fromTime, toTime } : { date })

  beforeAll(async () => {
    companyId = (await createCompany()).id
    plantId = (await createPlant(companyId)).id
    const role = await createRole()
    const reviewerEmployee = await createEmployee({ companyId, plantId })
    await giveLogin(reviewerEmployee.id, [{ roleId: role.id, companyId }])
    reviewer = { ...userWith(reviewerEmployee, [{ access: {}, rows: [row(companyId, null, null)] }]), activeRoleId: role.id }
    for (const kind of ['REGULARIZATION', 'ON_DUTY'] as const) await chainsService.saveChain(hr, { kind, companyId, steps: [{ approverType: 'ROLE', roleId: role.id, seesConfidential: false }] })
    const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [reviewerEmployee.id], from: week[0]!, to: week[6]! })
    timezone = person!.timezone
    const shift = await shiftsService.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `T${tag}`, name: `Time ${tag}`, start: 540, end: 1080, breakMinutes: 0, halfSplit: 810 }, hr)
    patternId = (await shiftsService.createPattern({ name: `Time ${tag}`, days: [shift.id, shift.id, shift.id, shift.id, shift.id, shift.id, 0], halfDays: [] }, hr)).id
    // the user's rule: in up to 10 minutes late, out not before the end, no punch-window limits, no late count
    policyId = (await policiesService.createPolicy({ name: `Time ${tag}`, fullDayMinutes: null, halfDayMinutes: 240, latesPerHalfDayCut: null, lateInLimitMinutes: 10, earlyOutLimitMinutes: 0 }, hr)).id
  })
  afterAll(() => prisma.$disconnect())

  it("the user's example: in 09:20, out 18:20 - regularizing 09:00-09:20 makes the day present, judged from 09:00", async () => {
    const { person, self } = await personOn()
    const [mon] = week as [Date]
    await tap(person, mon, '09:20', '18:20')
    await daysService.recompute([person.id], mon, mon)
    expect(await dayOf(person, mon)).toMatchObject({ status: 'HALF_DAY', firstHalf: 'ABSENT', secondHalf: 'PRESENT', lateMinutes: 20 })

    // before asking: what the machines have, the time first offered, the day now
    const before = await preview(self, mon)
    expect(before).toMatchObject({ planned: 'WORK', shift: { start: '09:00', end: '18:00' }, punched: { inAt: '09:20', outAt: '18:20', punchCount: 2 }, suggested: { fromTime: '09:00', toTime: '09:20' }, result: null })
    expect(before.now).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', inAt: '09:20' })
    // every time the user named makes the day present - a dry run, nothing saved
    for (const [from, to] of [['09:00', '09:20'], ['09:10', '09:20'], ['09:00', '18:00'], ['09:00', '18:20']] as const) {
      expect((await preview(self, mon, from, to)).result, `${from}-${to}`).toMatchObject({ status: 'PRESENT', firstHalf: 'PRESENT', secondHalf: 'PRESENT', inAt: from, outAt: '18:20' })
    }
    expect((await preview(self, mon, '09:10', '09:20')).result).toMatchObject({ lateMinutes: 10 })
    expect(await dayOf(person, mon)).toMatchObject({ status: 'HALF_DAY' })

    const asked = await ask(self, mon, '09:00', '09:20')
    expect(asked).toMatchObject({ status: 'PENDING', kind: 'MISSED_PUNCH', fromDate: mon, toDate: mon, portion: null, fromTime: '09:00', toTime: '09:20' })
    expect((await approvalsService.getRequest(self, asked.approvalRequestId)).summary).toContain('09:00-09:20')
    // waiting changes nothing; the approver sees the punches and what approving would do
    expect(await dayOf(person, mon)).toMatchObject({ status: 'HALF_DAY', firstHalf: 'ABSENT' })
    const forApprover = await regularizationsService.getForApproval(reviewer, asked.approvalRequestId)
    expect(forApprover.effect).toMatchObject({ punched: { inAt: '09:20', outAt: '18:20' }, now: { firstHalf: 'ABSENT' }, result: { status: 'PRESENT', inAt: '09:00' } })

    await approve(asked)
    const day = await dayOf(person, mon)
    expect(day).toMatchObject({ status: 'PRESENT', firstHalf: 'PRESENT', secondHalf: 'PRESENT', lateMinutes: 0, earlyMinutes: 0, workedMinutes: 560, punchCount: 2, note: 'Regularized 09:00-09:20 (punched 09:20-18:20)' })
    expect(day.firstIn).toEqual(at(mon, '09:00'))
    expect(day.lastOut).toEqual(at(mon, '18:20'))
    // no punch is ever written for a request
    expect(await prisma.punch.count({ where: { employeeId: person.id } })).toBe(2)
    // the month view says which half is present by the regularization, not by the punches: the first (the calendar's colour)
    expect(await regularizedOn(self, mon)).toEqual(['FIRST'])
    expect((await regularizationsService.getForApproval(reviewer, asked.approvalRequestId)).effect).toBeNull()
  })

  it('regularized from 09:10 the day is present and 10 minutes late; a late in regularized never hides leaving early', async () => {
    const { person, self } = await personOn()
    const [mon, tue] = week as [Date, Date]
    await tap(person, mon, '09:20', '18:20')
    await tap(person, tue, '09:20', '17:00')
    await daysService.recompute([person.id], mon, tue)
    await approve(await ask(self, mon, '09:10', '09:20'))
    expect(await dayOf(person, mon)).toMatchObject({ status: 'PRESENT', lateMinutes: 10 })
    expect(await regularizedOn(self, mon)).toEqual(['FIRST'])
    // out 17:00: an hour before the end
    expect((await preview(self, tue, '09:00', '09:20')).result).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'ABSENT', inAt: '09:00', outAt: '17:00' })
    await approve(await ask(self, tue, '09:00', '09:20'))
    expect(await dayOf(person, tue)).toMatchObject({ status: 'HALF_DAY', firstHalf: 'PRESENT', secondHalf: 'ABSENT', earlyMinutes: 60 })
  })

  it('a missing punch is regularized by time; a time that gains nothing may still be asked, and the form says what it gives', async () => {
    const { person, self } = await personOn()
    const [mon, tue, wed] = week as [Date, Date, Date]
    await tap(person, mon, 'IN 09:05') // no out
    await tap(person, tue, 'IN 09:20') // no out
    await daysService.recompute([person.id], mon, wed)
    expect(await dayOf(person, mon)).toMatchObject({ status: 'MISSED_PUNCH' })
    // what the day lacks: the shift's start to its end
    expect(await preview(self, mon)).toMatchObject({ punched: { inAt: '09:05', outAt: null }, suggested: { fromTime: '09:00', toTime: '18:00' } })
    // the policy's own rule still holds on the time asked: in 09:05 needs out 18:05, so 09:05-18:00 is 5 minutes short
    expect((await preview(self, mon, '09:05', '18:00')).result).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', note: 'Regularized 09:05-18:00 (punched in 09:05, no out); Stayed 8h 55m of 9h 00m: in 0h 05m late, not made up - first half absent' })
    await approve(await ask(self, mon, '09:00', '18:00'))
    expect(await dayOf(person, mon)).toMatchObject({ status: 'PRESENT', lateMinutes: 0, workedMinutes: 540, note: 'Regularized 09:00-18:00 (punched in 09:05, no out)' })

    // only the late in asked, the out still missing: 20 minutes stayed - the dry run says so, and it may be sent
    expect((await preview(self, tue, '09:00', '09:20')).result).toMatchObject({ status: 'ABSENT', firstHalf: 'ABSENT', secondHalf: 'ABSENT', inAt: '09:00', outAt: '09:20' })
    const gainsNothing = await ask(self, tue, '09:00', '09:20')
    expect(gainsNothing.status).toBe('PENDING')
    // one request of a day waits at a time
    await expect(ask(self, tue, '09:00', '18:00')).rejects.toMatchObject({ code: 'CONFLICT' })
    await regularizationsService.cancelRequest(self, gainsNothing.id)
    expect(await dayOf(person, tue)).toMatchObject({ status: 'MISSED_PUNCH' })
    // withdrawn: the day may be asked again; a day with no punch at all too (wed: both times)
    await approve(await ask(self, tue, '09:00', '18:00'))
    expect(await dayOf(person, tue)).toMatchObject({ status: 'PRESENT', lateMinutes: 0 })
    expect(await preview(self, wed)).toMatchObject({ punched: { inAt: null, outAt: null, punchCount: 0 }, suggested: { fromTime: '09:00', toTime: '18:00' } })
    await approve(await ask(self, wed, '09:00', '18:00'))
    expect(await dayOf(person, wed)).toMatchObject({ status: 'PRESENT', punchCount: 0, note: 'Regularized 09:00-18:00 (no punch)' })
    // with no punch both halves are the regularization's; a day present by its own punches has none
    expect(await regularizedOn(self, wed)).toEqual(['FIRST', 'SECOND'])
    const thu = week[3]!
    await tap(person, thu, '09:00', '18:00')
    await daysService.recompute([person.id], thu, thu)
    expect(await regularizedOn(self, thu)).toEqual([])
  })

  it('on duty by time: always allowed; a half the on-duty time mostly covers shows OD, and an absent half stays absent', async () => {
    const { person, self } = await personOn()
    const [mon, tue, wed, thu] = week as [Date, Date, Date, Date]
    await tap(person, tue, 'IN 09:00') // went to a client after lunch, never punched out
    await tap(person, wed, '09:00', '18:00') // both punches - on duty may still be asked
    await tap(person, thu, 'IN 09:00')
    await daysService.recompute([person.id], mon, thu)
    // no punch at all, on duty the whole shift
    await approve(await ask(self, mon, '09:00', '18:00', 'ON_DUTY'))
    expect(await dayOf(person, mon)).toMatchObject({ status: 'ON_DUTY', firstHalf: 'ON_DUTY', secondHalf: 'ON_DUTY', note: 'On duty 09:00-18:00 (no punch)' })
    // in 09:00, on duty 14:00-18:00: the morning present, the afternoon (13:30-18:00) on duty
    const asked = await ask(self, tue, '14:00', '18:00', 'ON_DUTY')
    expect((await approvalsService.getRequest(self, asked.approvalRequestId)).summary).toBe(`On duty - ${tue.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}, 14:00-18:00`)
    await approve(asked)
    expect(await dayOf(person, tue)).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'ON_DUTY' })
    await approve(await ask(self, wed, '14:00', '18:00', 'ON_DUTY'))
    expect(await dayOf(person, wed)).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'ON_DUTY', workedMinutes: 540 })
    // on duty is its own status (and colour), never "regularized"
    expect(await regularizedOn(self, wed)).toEqual([])
    // on duty only till 16:00: left 2 hours before the end - that half is absent, never on duty
    await approve(await ask(self, thu, '14:00', '16:00', 'ON_DUTY'))
    expect(await dayOf(person, thu)).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'ABSENT' })
    // a regularization and an on duty of one day: once the first is decided, their times join
    await approve(await ask(self, thu, '16:00', '18:00'))
    expect(await dayOf(person, thu)).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'PRESENT', note: 'On duty 14:00-16:00, Regularized 16:00-18:00 (punched in 09:00, no out)' })
  })

  it('time asked beyond the shift shows on the day but is never overtime', async () => {
    const { person, self } = await personOn()
    const [mon] = week as [Date]
    await tap(person, mon, '09:00', '18:00')
    await daysService.recompute([person.id], mon, mon)
    expect(await daysService.overtimeFacts(person.id, mon)).toMatchObject({ workedMinutes: 540, plannedMinutes: 540 })
    await approve(await ask(self, mon, '18:00', '19:30'))
    const day = await dayOf(person, mon)
    expect(day).toMatchObject({ status: 'PRESENT', workedMinutes: 630 })
    expect(day.lastOut).toEqual(at(mon, '19:30'))
    // overtime counts the machines' punches alone
    expect(await daysService.overtimeFacts(person.id, mon)).toMatchObject({ workedMinutes: 540, plannedMinutes: 540 })
  })

  it('on a weekly off the day stays a weekly off and the time shows as its hours', async () => {
    const { person, self } = await personOn()
    const sunday = week[6]!
    await daysService.recompute([person.id], sunday, sunday)
    expect(await preview(self, sunday)).toMatchObject({ planned: 'WEEKLY_OFF', suggested: { fromTime: '09:00', toTime: '18:00' } })
    await approve(await ask(self, sunday, '09:00', '18:00', 'ON_DUTY'))
    const day = await dayOf(person, sunday)
    expect(day).toMatchObject({ status: 'WEEKLY_OFF', firstHalf: 'WEEKLY_OFF', secondHalf: 'WEEKLY_OFF', workedMinutes: 540 })
    expect(day.firstIn).toEqual(at(sunday, '09:00'))
  })

  it('the time must lie where a punch of the day could, and end after it starts', async () => {
    const { self } = await personOn()
    const [mon] = week as [Date]
    // no punch-window limits: 4 hours before the start (05:00) to 8 hours after the end (02:00 the next day)
    expect(await preview(self, mon)).toMatchObject({ earliest: '05:00', latest: '02:00' })
    await expect(ask(self, mon, '03:00', '09:00')).rejects.toThrow('03:00 cannot count')
    await expect(ask(self, mon, '18:00', '09:00')).rejects.toThrow('must end after it starts')
    await expect(ask(self, mon, '09:00', '09:00')).rejects.toThrow('must end after it starts')
    // 01:00 is the night after the shift
    const late = await ask(self, mon, '18:00', '01:00')
    expect(late.toAt).toEqual(new Date(at(mon, '01:00').getTime() + DAY))
    await regularizationsService.cancelRequest(self, late.id)
    // a policy with limits: in from 08:30, out until 19:00
    const limited = await personOn((await policiesService.createPolicy({ name: `Time limits ${tag}`, fullDayMinutes: null, halfDayMinutes: 240, latesPerHalfDayCut: null, earlyInLimitMinutes: 30, lateInLimitMinutes: 10, earlyOutLimitMinutes: 0, lateOutLimitMinutes: 60 }, hr)).id)
    expect(await preview(limited.self, mon)).toMatchObject({ earliest: '08:30', latest: '19:00' })
    await expect(ask(limited.self, mon, '08:00', '09:00')).rejects.toThrow('08:00 cannot count')
    await expect(ask(limited.self, mon, '18:00', '19:30')).rejects.toThrow('19:30 cannot count')
  })

  it('late counts from the regularized in: a regularized day leaves the "every Nth late" count', async () => {
    const [mon, tue, wed] = earlier as [Date, Date, Date]
    if (new Set([mon, wed].map((d) => daysService.cycleOf(d, 26).month)).size !== 1) return // the count goes by the attendance month
    const { person, self } = await personOn((await policiesService.createPolicy({ name: `Time lates ${tag}`, fullDayMinutes: null, halfDayMinutes: 240, latesPerHalfDayCut: 3, lateInLimitMinutes: 10, earlyOutLimitMinutes: 0 }, hr)).id)
    for (const day of [mon, tue, wed]) await tap(person, day, '09:05', '18:05')
    await daysService.recompute([person.id], mon, wed)
    expect(await dayOf(person, wed)).toMatchObject({ firstHalf: 'ABSENT', note: '3rd late this month - first half absent' })
    // the first late day regularized from 09:00: no longer late, so Wednesday is only the 2nd
    await approve(await ask(self, mon, '09:00', '09:05'))
    expect(await dayOf(person, mon)).toMatchObject({ status: 'PRESENT', lateMinutes: 0 })
    expect(await dayOf(person, wed)).toMatchObject({ status: 'PRESENT', firstHalf: 'PRESENT', note: null })
  })

  it('a real punch is never dropped: an Out punched with no In still closes the day whose in was regularized', async () => {
    const { person, self } = await personOn()
    const [mon, tue] = week as [Date, Date]
    await tap(person, mon, 'OUT 18:20') // the machines say Out, no In
    await tap(person, tue, '18:20') // one plain tap
    await daysService.recompute([person.id], mon, tue)
    expect(await dayOf(person, mon)).toMatchObject({ status: 'MISSED_PUNCH' })
    // the Out is shown as punched, and the time first offered is the whole shift
    expect(await preview(self, mon)).toMatchObject({ punched: { inAt: null, outAt: '18:20', punchCount: 1 }, suggested: { fromTime: '09:00', toTime: '18:00' } })
    for (const day of [mon, tue]) expect((await preview(self, day, '09:00', '09:20')).result, day.toISOString()).toMatchObject({ status: 'PRESENT', inAt: '09:00', outAt: '18:20' })
    await approve(await ask(self, mon, '09:00', '09:20'))
    const day = await dayOf(person, mon)
    expect(day).toMatchObject({ status: 'PRESENT', lateMinutes: 0, workedMinutes: 560, punchCount: 1, note: 'Regularized 09:00-09:20 (punched out 18:20, no in)' })
    expect(day.lastOut).toEqual(at(mon, '18:20'))
    await approve(await ask(self, tue, '09:00', '09:20'))
    expect(await dayOf(person, tue)).toMatchObject({ status: 'PRESENT', workedMinutes: 560 })
    // a time too short to be an out (the same tap repeated) leaves the day a missed punch, never "absent"
    const { person: other, self: otherSelf } = await personOn()
    await tap(other, mon, 'IN 09:03')
    await daysService.recompute([other.id], mon, mon)
    expect((await preview(otherSelf, mon, '09:00', '09:03')).result).toMatchObject({ status: 'MISSED_PUNCH' })
  })

  it('says which OTHER days a time would change: a day regularized to "late but present" joins the month\'s late count', async () => {
    const [mon, tue, wed] = earlier as [Date, Date, Date]
    if (new Set([mon, wed].map((d) => daysService.cycleOf(d, 26).month)).size !== 1) return // the count goes by the attendance month
    const { person, self } = await personOn((await policiesService.createPolicy({ name: `Time moves ${tag}`, fullDayMinutes: null, halfDayMinutes: 240, latesPerHalfDayCut: 3, lateInLimitMinutes: 10, earlyOutLimitMinutes: 0 }, hr)).id)
    await tap(person, mon, '09:20', '18:30') // past the late-in limit: the first half absent - not a counted late day
    await tap(person, tue, '09:05', '18:05') // the 1st late
    await tap(person, wed, '09:05', '18:05') // the 2nd late
    await daysService.recompute([person.id], mon, wed)
    expect(await dayOf(person, wed)).toMatchObject({ status: 'PRESENT' })
    // from 09:00 Monday is not late: nothing else changes
    expect(await preview(self, mon, '09:00', '09:20')).toMatchObject({ result: { status: 'PRESENT', lateMinutes: 0 }, alsoChanges: [] })
    // from 09:05 Monday is present but late - the 1st of three, so Wednesday becomes the 3rd and loses its first half
    const moved = await preview(self, mon, '09:05', '09:20')
    expect(moved.result).toMatchObject({ status: 'PRESENT', lateMinutes: 5 })
    expect(moved.alsoChanges).toEqual([{ date: wed, from: { firstHalf: 'PRESENT', secondHalf: 'PRESENT' }, to: { firstHalf: 'ABSENT', secondHalf: 'PRESENT' }, note: '3rd late this month - first half absent' }])
    // the approver is told the same, and approving does exactly that
    const asked = await ask(self, mon, '09:05', '09:20')
    expect((await regularizationsService.getForApproval(reviewer, asked.approvalRequestId)).effect?.alsoChanges).toHaveLength(1)
    await approve(asked)
    expect(await dayOf(person, mon)).toMatchObject({ status: 'PRESENT', lateMinutes: 5 })
    expect(await dayOf(person, wed)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', note: '3rd late this month - first half absent' })
  })

  it('a night shift: a morning time is the next calendar day; a half-day weekday is judged on its own half', async () => {
    // 22:00 to 06:00 the next morning
    const night = await shiftsService.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `N${tag}`, name: `Night ${tag}`, start: 1320, end: 360, breakMinutes: 0 }, hr)
    const nights = await shiftsService.createPattern({ name: `Night ${tag}`, days: Array(7).fill(night.id), halfDays: [] }, hr)
    const worker = await createEmployee({ companyId, plantId })
    await shiftsService.assignShift({ employeeCodes: [worker.employeeCode], patternId: nights.id, startWeek: 1, policyId, effectiveFrom: new Date(earlier[0]!.getTime() - 7 * DAY) }, hr)
    const self = userWith(worker, [])
    const [mon] = week as [Date]
    await prisma.punch.createMany({
      data: [
        { punchedAt: zonedInstant(mon, 22 * 60 + 30, timezone), direction: 'IN' as const },
        { punchedAt: zonedInstant(mon, 1440 + 6 * 60 + 10, timezone), direction: 'OUT' as const },
      ].map((r) => ({ ...r, employeeId: worker.id, employeeCode: worker.employeeCode, source: 'UPLOAD' as const, createdById: 0, updatedById: 0 })),
    })
    await daysService.recompute([worker.id], mon, mon)
    expect(await dayOf(worker, mon)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', lateMinutes: 30 })
    expect(await preview(self, mon)).toMatchObject({ shift: { start: '22:00', end: '06:00' }, punched: { inAt: '22:30', outAt: '06:10' }, suggested: { fromTime: '22:00', toTime: '22:30' } })
    const asked = await ask(self, mon, '22:00', '06:00')
    // 06:00 is the morning after the work day
    expect(asked).toMatchObject({ fromDate: mon, fromTime: '22:00', toTime: '06:00' })
    expect(asked.fromAt).toEqual(zonedInstant(mon, 22 * 60, timezone))
    expect(asked.toAt).toEqual(zonedInstant(mon, 1440 + 6 * 60, timezone))
    await approve(asked)
    const day = await dayOf(worker, mon)
    expect(day).toMatchObject({ status: 'PRESENT', lateMinutes: 0, workedMinutes: 490 })
    expect(day.firstIn).toEqual(zonedInstant(mon, 22 * 60, timezone))

    // a Saturday of the first half only (09:00 to 13:30): in 09:20 loses it; regularized from 09:00 it is present
    const halfShift = await shiftsService.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `H${tag}`, name: `Half ${tag}`, start: 540, end: 1080, breakMinutes: 0, halfSplit: 810 }, hr)
    const halves = await shiftsService.createPattern({ name: `Half ${tag}`, days: [halfShift.id, halfShift.id, halfShift.id, halfShift.id, halfShift.id, halfShift.id, 0], halfDays: [6] }, hr)
    const clerk = await createEmployee({ companyId, plantId })
    await shiftsService.assignShift({ employeeCodes: [clerk.employeeCode], patternId: halves.id, startWeek: 1, policyId, effectiveFrom: new Date(earlier[0]!.getTime() - 7 * DAY) }, hr)
    const saturday = week[5]!
    await tap(clerk, saturday, '09:20', '13:30')
    await daysService.recompute([clerk.id], saturday, saturday)
    expect(await dayOf(clerk, saturday)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'WEEKLY_OFF' })
    const clerkSelf = userWith(clerk, [])
    expect(await preview(clerkSelf, saturday)).toMatchObject({ shift: { start: '09:00', end: '13:30' }, suggested: { fromTime: '09:00', toTime: '09:20' } })
    await approve(await ask(clerkSelf, saturday, '09:00', '09:20'))
    expect(await dayOf(clerk, saturday)).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'WEEKLY_OFF', lateMinutes: 0 })
  })

  // the user, 2026-12-17 (as greytHR): the form says who will approve before sending, and the employee may copy
  // colleagues on the e-mail that goes to the first approver - that e-mail only
  it('says who will approve before sending, and copies the named colleagues on the first e-mail only', async () => {
    // a company of its own: reporting manager first, then a role
    const company = (await createCompany()).id
    const plant = (await createPlant(company)).id
    const role = await createRole()
    const mailOf = (who: { employeeCode: string }) => `${who.employeeCode.toLowerCase()}.${tag.toLowerCase()}@example.test`
    const withMail = async (who: { id: number; employeeCode: string }) => {
      await prisma.employee.update({ where: { id: who.id }, data: { workEmail: mailOf(who), updatedById: 0 } })
      return who
    }
    const manager = await withMail(await createEmployee({ companyId: company, plantId: plant }))
    const hrPerson = await withMail(await createEmployee({ companyId: company, plantId: plant }))
    const colleague = await withMail(await createEmployee({ companyId: company, plantId: plant }))
    const noMail = await createEmployee({ companyId: company, plantId: plant })
    await giveLogin(manager.id, [])
    await giveLogin(hrPerson.id, [{ roleId: role.id, companyId: company }])
    for (const kind of ['REGULARIZATION', 'ON_DUTY'] as const) {
      await chainsService.saveChain(hr, { kind, companyId: company, steps: kind === 'REGULARIZATION' ? [{ approverType: 'REPORTING_MANAGER', seesConfidential: false }, { approverType: 'ROLE', roleId: role.id, seesConfidential: false }] : [{ approverType: 'ROLE', roleId: role.id, seesConfidential: false }] })
    }
    const employee = await createEmployee({ companyId: company, plantId: plant })
    await prisma.employee.update({ where: { id: employee.id }, data: { reportingManagerId: manager.id, updatedById: 0 } })
    await shiftsService.assignShift({ employeeCodes: [employee.employeeCode], patternId, startWeek: 1, policyId, effectiveFrom: new Date(earlier[0]!.getTime() - 7 * DAY) }, hr)
    const self = userWith(employee, [])
    const [mon, tue] = week as [Date, Date]

    // before sending: the reporting manager by name, then the role; on duty goes to the role alone
    const before = await preview(self, mon)
    expect(before.approvers.MISSED_PUNCH).toEqual([
      { who: 'Reporting manager', approver: expect.objectContaining({ employeeCode: manager.employeeCode }), delegatedFrom: null },
      { who: role.name, approver: null, delegatedFrom: null },
    ])
    expect(before.approvers.ON_DUTY).toEqual([{ who: role.name, approver: null, delegatedFrom: null }])
    // nobody to decide the manager's step (no reporting manager): it is left out, as raising skips it
    const alone = await createEmployee({ companyId: company, plantId: plant })
    await shiftsService.assignShift({ employeeCodes: [alone.employeeCode], patternId, startWeek: 1, policyId, effectiveFrom: new Date(earlier[0]!.getTime() - 7 * DAY) }, hr)
    expect((await preview(userWith(alone, []), mon)).approvers.MISSED_PUNCH).toEqual([{ who: role.name, approver: null, delegatedFrom: null }])

    // who cannot be copied: oneself, someone without an e-mail address, an unknown code
    const asking = (cc: string[], date = mon) => regularizationsService.createRequest(self, { kind: 'MISSED_PUNCH', date, fromTime: '09:00', toTime: '18:00', reason: 'Held up at the gate', cc })
    await expect(asking([employee.employeeCode])).rejects.toThrow('need not copy yourself')
    await expect(asking([noMail.employeeCode])).rejects.toThrow('cannot be copied')
    await expect(asking(['NOSUCH999'])).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await prisma.regularizationRequest.count({ where: { employeeId: employee.id } })).toBe(0)

    const sent = vi.spyOn(mailer, 'sendMail')
    try {
      const asked = await asking([colleague.employeeCode])
      expect(asked.cc).toEqual([expect.objectContaining({ employeeCode: colleague.employeeCode })])
      // the approver and the employee see who is copied
      expect((await approvalsService.getRequest(self, asked.approvalRequestId)).cc).toEqual([expect.objectContaining({ employeeCode: colleague.employeeCode })])
      // the first e-mail - to the reporting manager - carries the copy, and says so
      await vi.waitFor(() => expect(sent.mock.calls.some(([m]) => m.to === mailOf(manager))).toBe(true), { timeout: 10_000 })
      const first = sent.mock.calls.map(([m]) => m).find((m) => m.to === mailOf(manager))!
      expect(first.cc).toEqual([mailOf(colleague)])
      expect(first.text).toContain('Copied for information')
      // the next step's e-mail (to the role's holder) is not copied
      sent.mockClear()
      const managerUser = userWith(manager, [])
      await approvalsService.decide(managerUser, { id: asked.approvalRequestId, approve: true })
      await vi.waitFor(() => expect(sent.mock.calls.some(([m]) => m.to === mailOf(hrPerson))).toBe(true), { timeout: 10_000 })
      expect(sent.mock.calls.map(([m]) => m).every((m) => !m.cc?.length)).toBe(true)
      // a request without copies sends none
      sent.mockClear()
      await regularizationsService.createRequest(self, { kind: 'ON_DUTY', date: tue, fromTime: '09:00', toTime: '18:00', reason: 'Client visit in Pune' })
      await vi.waitFor(() => expect(sent.mock.calls.some(([m]) => m.to === mailOf(hrPerson))).toBe(true), { timeout: 10_000 })
      expect(sent.mock.calls.map(([m]) => m).every((m) => !m.cc?.length)).toBe(true)
    } finally {
      sent.mockRestore()
    }
  })

  it("HR's correction still wins; a request by halves asked before 2026-12-16 still covers its half whatever the punches say", async () => {
    const { person, self } = await personOn()
    const [mon, tue] = week as [Date, Date]
    await tap(person, mon, '09:20', '18:20')
    await tap(person, tue, '11:00', '18:00')
    await daysService.recompute([person.id], mon, tue)
    await approve(await ask(self, mon, '09:00', '09:20'))
    expect(await dayOf(person, mon)).toMatchObject({ status: 'PRESENT' })
    await daysService.correctDay({ employeeCode: person.employeeCode, date: mon, firstHalf: 'ABSENT', secondHalf: null, reason: 'Was not on the premises that morning' }, hr)
    expect(await dayOf(person, mon)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT' })

    // as the old form saved it: a first half, approved - its two times are only the period it covers
    const approval = await prisma.approvalRequest.create({ data: { feature: 'REGULARIZATION', kinds: ['REGULARIZATION'], employeeId: person.id, requestedById: person.id, summary: 'Missed punch - by halves', status: 'APPROVED', createdById: 0, updatedById: 0 }, select: { id: true } })
    await prisma.regularizationRequest.create({ data: { employeeId: person.id, kind: 'MISSED_PUNCH', fromDate: tue, toDate: tue, portion: 'FIRST_HALF', fromAt: zonedInstant(tue, 0, timezone), toAt: zonedInstant(tue, 1440, timezone), reason: 'Forgot my card', status: 'APPROVED', approvalRequestId: approval.id, createdById: 0, updatedById: 0 } })
    await daysService.recompute([person.id], tue, tue)
    const day = await dayOf(person, tue)
    // the first half present by the cover; the in / out stay the punches' (its filler times never join them)
    expect(day).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'PRESENT', workedMinutes: 420 })
    // the month view: the half the request by halves covers is "regularized"; a half HR corrected never is
    expect(await regularizedOn(self, tue)).toEqual(['FIRST'])
    expect(await regularizedOn(self, mon)).toEqual([])
    expect(day.firstIn).toEqual(at(tue, '11:00'))
    expect((await regularizationsService.listMine(self)).find((r) => r.fromDate.getTime() === tue.getTime())).toMatchObject({ portion: 'FIRST_HALF', fromTime: null, toTime: null, fromAt: null })
  })
})
