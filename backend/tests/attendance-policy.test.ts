import { prisma } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { SYSTEM_SCOPE } from '#core/auth/scope'
import { zonedInstant } from '#shared/utils/time'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import * as daysService from '../src/modules/attendance/days/days.service.js'
import * as policiesService from '../src/modules/attendance/policies/policies.service.js'
import * as shiftsService from '../src/modules/attendance/shifts/shifts.service.js'
import { followList, holidaySetup } from './helpers/holidays.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'
import { testRegularizationPolicyId } from './helpers/regularization.js'

// The attendance policy (the user, 2026-11-22): the rules apart from the shift. The in / out rule (the user, 2026-12-10):
// a session is present only when one came in and left inside its grace and stayed the hours; late and early count from
// the start and the end themselves; every Nth late day of a month loses its first half; the reason is kept in the day's
// note. Only someone with Attendance Edit for all companies changes a policy.

const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
const DAY = 24 * 60 * 60 * 1000
const hr = userWith({ id: 0, employeeCode: 'HRPOL' }, [{ access: { ATTENDANCE: 'WRITE', ATTENDANCE_SETUP: 'WRITE' }, rows: [row(null, null, null)] }])

// the Monday to Friday of the full week before last (every day has passed); all in one calendar month when possible
function lastWeek() {
  const now = new Date()
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const monday = new Date(today.getTime() - (((today.getUTCDay() + 6) % 7) + 14) * DAY)
  return [0, 1, 2, 3, 4].map((i) => new Date(monday.getTime() + i * DAY))
}

type Person = { id: number; employeeCode: string }

describe('the attendance policy', () => {
  let timezone: string
  let patternId: number
  let companyId: number
  let plantId: number
  const week = lastWeek() as [Date, Date, Date, Date, Date]
  const weekBefore = week.map((d) => new Date(d.getTime() - 7 * DAY)) as [Date, Date, Date, Date, Date]

  // a policy of the test: the whole shift for a full day, 4h for a half day, no late penalty - and the rules given
  const policyOf = (name: string, rules: { earlyInLimitMinutes?: number; lateInLimitMinutes: number; earlyOutLimitMinutes: number; lateOutLimitMinutes?: number; latesPerHalfDayCut?: number }) =>
    policiesService.createPolicy({ name: `${name} ${tag}`, fullDayMinutes: null, halfDayMinutes: 240, latesPerHalfDayCut: null, ...rules }, hr)
  // someone on the test's shift (09:00-18:00, the first half to 13:00) with this policy
  async function personOn(policyId: number): Promise<Person> {
    const person = await createEmployee({ companyId, plantId })
    await shiftsService.assignShift({ employeeCodes: [person.employeeCode], patternId, startWeek: 1, policyId, effectiveFrom: new Date(weekBefore[0].getTime() - 7 * DAY) }, hr)
    return person
  }
  // punches at "09:05" - or, with seconds, "09:05:50"
  const tap = (person: Person, day: Date, ...clocks: string[]) =>
    prisma.punch.createMany({
      data: clocks.map((c) => {
        const [h, m, s = 0] = c.split(':').map(Number) as [number, number, number?]
        return { employeeId: person.id, employeeCode: person.employeeCode, punchedAt: new Date(zonedInstant(day, h * 60 + m, timezone).getTime() + s * 1000), source: 'UPLOAD' as const, createdById: 0, updatedById: 0 }
      }),
    })
  const dayOf = (person: Person, date: Date) =>
    prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: person.id, date } }, select: { status: true, firstHalf: true, secondHalf: true, note: true, lateMinutes: true, earlyMinutes: true } })
  // lates count per attendance month (the 26th to the 25th): the late-penalty checks need the days in one month
  const oneMonth = (...days: Date[]) => new Set(days.map((d) => daysService.cycleOf(d, 26).month)).size === 1

  beforeAll(async () => {
    companyId = (await createCompany()).id
    plantId = (await createPlant(companyId)).id
    const first = await createEmployee({ companyId, plantId })
    const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [first.id], from: week[0], to: week[4] })
    timezone = person!.timezone
    const shift = await shiftsService.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `P${tag}`, name: `Policy ${tag}`, start: 540, end: 1080, breakMinutes: 30, halfSplit: 780 }, hr)
    patternId = (await shiftsService.createPattern({ name: `Policy ${tag}`, days: [shift.id, shift.id, shift.id, shift.id, shift.id, shift.id, 0], halfDays: [] }, hr)).id
  })
  afterAll(() => prisma.$disconnect())

  // the user's own rule and examples (2026-12-10): grace in 10 minutes, grace out none, on a 09:00-18:00 shift
  it('the in / out rule: in and out inside their grace, and the hours stayed', async () => {
    const person = await personOn((await policyOf('In out', { lateInLimitMinutes: 10, earlyOutLimitMinutes: 0 })).id)
    const [mon, tue, wed, thu, fri] = week
    const [mon0, tue0, wed0, thu0] = weekBefore
    await tap(person, mon, '09:02', '18:05') // in the grace, the 9 hours stayed
    await tap(person, tue, '09:09', '18:05') // in the grace, but 4 minutes short: the late coming in was not made up
    await tap(person, wed, '08:45', '17:55') // the hours stayed, but out before the end
    await tap(person, thu, '09:30', '18:30') // the hours stayed, but in after the grace
    await tap(person, fri, '09:30', '17:30') // in after the grace and out before the end
    await tap(person, mon0, '09:05', '17:55') // in the grace, out before the end: only the second half is lost (the user)
    await tap(person, tue0, '09:05:50', '18:05:10') // judged by the minute shown: 09:05 to 18:05 is the 9 hours
    await tap(person, wed0, '09:10:40', '18:10:00') // reads 09:10 - still inside a grace of 10
    await tap(person, thu0, '09:00', '10:00') // left early, and less than the half-day hours stayed
    await daysService.recompute([person.id], mon0, fri)
    expect(await dayOf(person, mon)).toMatchObject({ status: 'PRESENT', lateMinutes: 2, earlyMinutes: 0, note: null })
    expect(await dayOf(person, tue)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', lateMinutes: 9, note: 'Stayed 8h 56m of 9h 00m: in 0h 09m late, not made up - first half absent' })
    expect(await dayOf(person, wed)).toMatchObject({ firstHalf: 'PRESENT', secondHalf: 'ABSENT', lateMinutes: 0, earlyMinutes: 5, note: 'Out 0h 05m early (early-out limit 0m) - second half absent' })
    expect(await dayOf(person, thu)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', lateMinutes: 30, note: 'In 0h 30m late (late-in limit 10m) - first half absent' })
    expect(await dayOf(person, fri)).toMatchObject({ status: 'ABSENT', firstHalf: 'ABSENT', secondHalf: 'ABSENT', note: 'In 0h 30m late (late-in limit 10m) and out 0h 30m early (early-out limit 0m) - absent' })
    expect(await dayOf(person, mon0)).toMatchObject({ status: 'HALF_DAY', firstHalf: 'PRESENT', secondHalf: 'ABSENT', lateMinutes: 5, earlyMinutes: 5 })
    expect(await dayOf(person, tue0)).toMatchObject({ status: 'PRESENT', lateMinutes: 5, note: null })
    expect(await dayOf(person, wed0)).toMatchObject({ status: 'PRESENT', lateMinutes: 10, note: null })
    expect(await dayOf(person, thu0)).toMatchObject({ status: 'ABSENT', firstHalf: 'ABSENT', secondHalf: 'ABSENT' })
  })

  // the punch windows (the user, 2026-12-15): an in earlier than the early-in limit or an out later than the late-out limit
  // is ignored; a wide late-in limit is a flexi shift - the full-day hours owed from the in, and the day late
  it('the punch windows: punches outside are ignored, and a wide in window is flexi', async () => {
    // the late-out limit never leaves a late arrival without the time to stay the hours
    await expect(policyOf('Too short', { lateInLimitMinutes: 120, earlyOutLimitMinutes: 0, lateOutLimitMinutes: 60 })).rejects.toThrow('late-out limit')
    const person = await personOn((await policyOf('Windows', { earlyInLimitMinutes: 60, lateInLimitMinutes: 120, earlyOutLimitMinutes: 0, lateOutLimitMinutes: 180 })).id)
    const [mon, tue, wed, thu, fri] = week
    await tap(person, mon, '07:40', '09:00', '18:00') // 07:40 before the window (from 08:00): ignored
    await tap(person, tue, '10:45', '19:45') // inside the in window, the 9 hours stayed from the in
    await tap(person, wed, '10:45', '18:30') // inside the in window, but the hours not stayed
    await tap(person, thu, '11:05', '20:05') // after the in window (until 11:00)
    await tap(person, fri, '09:00', '21:30') // out after the window (until 21:00): ignored - no out left
    await daysService.recompute([person.id], mon, fri)
    expect(await dayOf(person, mon)).toMatchObject({ status: 'PRESENT', lateMinutes: 0, note: 'Ignored 07:40 - outside the punch window (in from 08:00, out until 21:00)' })
    expect(await dayOf(person, tue)).toMatchObject({ status: 'PRESENT', lateMinutes: 105, note: null })
    expect(await dayOf(person, wed)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', note: 'Stayed 7h 45m of 9h 00m: in 1h 45m late, not made up - first half absent' })
    expect(await dayOf(person, thu)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', note: 'In 2h 05m late (late-in limit 120m) - first half absent' })
    expect(await dayOf(person, fri)).toMatchObject({ firstHalf: 'MISSED_PUNCH', secondHalf: 'MISSED_PUNCH', note: 'Ignored 21:30 - outside the punch window (in from 08:00, out until 21:00)' })
    // a half day (09:00-13:00 of the 09:00-18:00 shift) is measured from the whole shift (the user, 2026-12-15): out 16:30
    // is inside (until 21:00), never a missed punch; out 21:30 is not the day's out (past the day's own punch sorting too)
    const shift = await prisma.shift.findFirstOrThrow({ where: { code: `P${tag}` }, select: { id: true } })
    const halves = await shiftsService.createPattern({ name: `Half days ${tag}`, days: Array(7).fill(shift.id), halfDays: [1, 2, 3, 4, 5, 6, 7] }, hr)
    const halfPerson = await createEmployee({ companyId, plantId })
    const windows = (await policiesService.listPolicies(hr)).find((p) => p.name === `Windows ${tag}`)!
    await shiftsService.assignShift({ employeeCodes: [halfPerson.employeeCode], patternId: halves.id, startWeek: 1, policyId: windows.id, effectiveFrom: new Date(weekBefore[0].getTime() - 7 * DAY) }, hr)
    await tap(halfPerson, mon, '09:00', '16:30')
    await tap(halfPerson, tue, '09:00', '21:30')
    await daysService.recompute([halfPerson.id], mon, tue)
    expect(await dayOf(halfPerson, mon)).toMatchObject({ firstHalf: 'PRESENT', note: null })
    expect(await dayOf(halfPerson, tue)).toMatchObject({ firstHalf: 'MISSED_PUNCH' })
  })

  // the user, 2026-12-10 ("for now"): in and out inside their grace but the hours short - left at the end or later = the
  // first half absent; left before the end, inside the grace out = both halves absent
  it('with a grace out: leaving inside it needs the hours all the same', async () => {
    const person = await personOn((await policyOf('Grace out', { lateInLimitMinutes: 10, earlyOutLimitMinutes: 5 })).id)
    const [mon, tue, wed] = week
    await tap(person, mon, '09:05', '17:58') // 7 minutes short, 2 of them leaving early
    await tap(person, tue, '08:50', '17:56') // out 4 minutes early, inside the grace, and the 9 hours stayed
    await tap(person, wed, '09:05', '18:00') // 5 minutes short, lost coming in
    await daysService.recompute([person.id], mon, wed)
    expect(await dayOf(person, mon)).toMatchObject({ status: 'ABSENT', firstHalf: 'ABSENT', secondHalf: 'ABSENT', note: 'Stayed 8h 53m of 9h 00m: out 0h 02m early - absent' })
    expect(await dayOf(person, tue)).toMatchObject({ status: 'PRESENT', earlyMinutes: 4, note: null })
    expect(await dayOf(person, wed)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT' })
  })

  // the user, 2026-12-10: the late days counted are those in after the start but inside the grace - later than the grace
  // already loses the half, and is not counted
  it('every 2nd late day of the month loses its first half - a late inside the grace', async () => {
    const person = await personOn((await policyOf('Lates', { lateInLimitMinutes: 10, earlyOutLimitMinutes: 0, latesPerHalfDayCut: 2 })).id)
    const [mon, tue, wed, thu, fri] = week
    await tap(person, mon, '09:05', '18:05') // the 1st late
    await tap(person, tue, '09:00', '18:00') // not late
    await tap(person, wed, '09:08', '18:08') // the 2nd late - the penalty
    await tap(person, thu, '09:30', '18:30') // after the grace: the first half absent by the rule - not counted
    await tap(person, fri, '09:03', '18:03') // the 3rd late (the 4th if Thursday had counted)
    await daysService.recompute([person.id], mon, fri)
    expect(await dayOf(person, mon)).toMatchObject({ status: 'PRESENT', lateMinutes: 5, note: null })
    expect(await dayOf(person, tue)).toMatchObject({ status: 'PRESENT', lateMinutes: 0 })
    expect(await dayOf(person, thu)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', note: 'In 0h 30m late (late-in limit 10m) - first half absent' })
    if (oneMonth(mon, fri)) {
      expect(await dayOf(person, wed)).toMatchObject({ firstHalf: 'ABSENT', secondHalf: 'PRESENT', status: 'HALF_DAY', note: '2nd late this month - first half absent' })
      expect(await dayOf(person, fri)).toMatchObject({ status: 'PRESENT', lateMinutes: 3, note: null })
    }
  })

  // a first-half holiday (Holi morning off): arriving late for the second half counts as a late day, and when it is the
  // Nth it is the second half - the half worked - that is absent (the user, 2026-11-25). Since 2026-12-10 late inside the
  // grace: later than the grace after the afternoon's start already loses it
  it('counts a late arrival after a morning holiday, and the penalty takes that afternoon', async () => {
    const [mon, tue, wed] = weekBefore
    const person = await personOn((await policyOf('Holi', { lateInLimitMinutes: 10, earlyOutLimitMinutes: 0, latesPerHalfDayCut: 2 })).id)
    const lists = await holidaySetup(companyId)
    await followList([person.id], lists.holidayListId)
    for (const date of [tue, wed]) {
      await prisma.holiday.create({
        data: { date, name: `Holi ${tag} ${date.getUTCDate()}`, portion: 'FIRST_HALF', categoryId: lists.categoryId, createdById: 0, updatedById: 0, lists: { create: { holidayListId: lists.holidayListId, createdById: 0, updatedById: 0 } } },
      })
    }
    await tap(person, mon, '09:05', '18:05') // the 1st late
    await tap(person, tue, '13:05', '18:05') // the afternoon's start is 13:00: 5 minutes late, inside the grace - the 2nd
    await tap(person, wed, '13:40', '18:40') // 40 minutes after the afternoon's start: after the grace
    await daysService.recompute([person.id], mon, wed)
    expect((await dayOf(person, tue)).lateMinutes).toBe(5)
    expect(await dayOf(person, wed)).toMatchObject({ firstHalf: 'HOLIDAY', secondHalf: 'ABSENT', lateMinutes: 40, note: 'In 0h 40m late (late-in limit 10m) - second half absent' })
    if (oneMonth(mon, tue)) expect(await dayOf(person, tue)).toMatchObject({ firstHalf: 'HOLIDAY', secondHalf: 'ABSENT', note: '2nd late this month - second half absent' })
  })

  it('only Attendance Edit for all companies changes a policy; the default cannot be retired', async () => {
    const companyHr = userWith({ id: 0, employeeCode: 'HRCO' }, [{ access: { ATTENDANCE: 'WRITE', ATTENDANCE_SETUP: 'WRITE' }, rows: [row((await createCompany()).id, null, null)] }])
    await expect(
      policiesService.createPolicy({ name: `Co ${tag}`, lateInLimitMinutes: 0, earlyOutLimitMinutes: 0, fullDayMinutes: null, halfDayMinutes: 240, latesPerHalfDayCut: null }, companyHr),
    ).rejects.toThrow('shared by every company')
    const standard = (await policiesService.listPolicies(hr)).find((p) => p.isDefault)!
    await expect(policiesService.updatePolicy({ id: standard.id, isActive: false }, hr)).rejects.toThrow('cannot be retired')
  })

  // dated policy changes (the user, 2026-11-23): a change from a date reworks the days from then; the days before keep the
  // rules they had, even when worked out again later
  it('applies a change from its date only, and keeps the old rules for the days before', async () => {
    const [mon, , wed] = week
    const policy = await policyOf('Dated', { lateInLimitMinutes: 10, earlyOutLimitMinutes: 0 })
    const person = await personOn(policy.id)
    // in 09:15, out 18:15: the 9 hours stayed, 15 minutes late - after a grace in of 10 (the first half lost), inside 20
    for (const day of [mon, wed]) await tap(person, day, '09:15', '18:15')
    const both = async () => [await dayOf(person, mon), await dayOf(person, wed)].map((d) => ({ status: d.status, late: d.lateMinutes }))
    await daysService.recompute([person.id], mon, wed)
    expect(await both()).toEqual([{ status: 'HALF_DAY', late: 15 }, { status: 'HALF_DAY', late: 15 }])
    // a change of the rules needs its date
    await expect(policiesService.updatePolicy({ id: policy.id, lateInLimitMinutes: 20 }, hr)).rejects.toThrow()
    // a grace in of 20 from Wednesday: the change reworks Wednesday at once; Monday keeps the old rules
    const changed = await policiesService.updatePolicy({ id: policy.id, lateInLimitMinutes: 20, effectiveFrom: wed }, hr)
    expect(changed.versions.map((v) => [v.lateInLimitMinutes, v.earlyOutLimitMinutes])).toEqual([[10, 0], [20, 0]])
    expect(await both()).toEqual([{ status: 'HALF_DAY', late: 15 }, { status: 'PRESENT', late: 15 }])
    // worked out again later: still the rules of each day
    await daysService.recompute([person.id], mon, wed)
    expect(await both()).toEqual([{ status: 'HALF_DAY', late: 15 }, { status: 'PRESENT', late: 15 }])
  })
})
