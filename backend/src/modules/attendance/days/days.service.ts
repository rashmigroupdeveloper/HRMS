import { reportFile, reportSheet, writeReport } from '#core/excel/report'
import { type DataScope, hasLevelAt, type Placement, scopeOf, SYSTEM_SCOPE } from '#core/auth/scope'
import { assertAccess } from '#core/auth/access'
import { prisma, type DayStatus, type DbClient, type PunchDirection } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesSchemas, employeesService, hodsService } from '#modules/employees'
import { today } from '#shared/utils/dates'
import { addDays, clockOf, DAY_MS, dayKey, eachDay, localDay, MINUTE_MS, zonedInstant } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import type { peopleFilterSchema } from '../attendance.schema.js'
import * as daysRepository from './days.repository.js'
import * as locksRepository from '../locks/locks.repository.js'
import type { boardInput, boardStateFilterSchema, correctDayInput, dayPunchesInput, employeeMonthInput, exportBoardInput, exportMonthInput, exportMusterInput, musterInput, removeCorrectionInput } from './days.schema.js'

// Each employee's days (attendance, 2026-11-16).
// Which shift applies on a day: a holiday of the holiday list the employee follows that day (2026-11-24 - was by company /
// work location) first - a whole day, or one half off with the other worked,
// then a published roster day (a shift, or off), then the employee's default in force that day - a fixed shift and weekly
// offs, or the day of their rotation pattern (2026-11-22) -
// else the default shift with Sunday off. The punches are given to the day whose shift they are nearest (from 4 hours
// before its start to 8 hours after its end - so a night shift's morning punch goes to the night before).
// A working day: no punch = absent; Unknown taps are retained but ignored when pairing explicit In/Out taps.
// If no complete labelled sequence remains, use missed punch (user decision, 2026-12-05).
// Timestamp-only history retains first-to-last calculation; a complete pair's time decides
// (the user, 2026-11-22: "coming 9:10, leave 18:10" - the whole time is stayed, the break inside it): at least the
// full-day hours = present, at least the half-day hours = half day, less = absent; the unpaid break only comes off the
// hours worked shown. A weekly off / holiday stays so (time worked is still recorded). HR's correction wins.
// The in / out rule (the user, 2026-12-10) then judges every day with both punches: in and out must also be inside their
// limits (the punch windows - the user, 2026-12-15: the grace in / out renamed the late-in / early-out limits; an in before
// the early-in limit or an out after the late-out limit is ignored), and late / early count from the start / end
// themselves - written at its code in `computeDay`. (It replaced "the
// time stayed alone decides" for every policy version, the ones saved before it too - the user chose it, 2026-12-10.)
// Half-day sessions (the user, 2026-11-22): each day has a first and a second half, split where the shift says (else in
// its middle). A full day = both halves present; a half day = the half where most of the time was worked present, the
// other absent. On a half-day weekday (RML's Saturday) only the first half is worked: the day ends at the split, present
// = stayed at least the half-day hours from the first in (in 9:10, out 13:10 or later - the user, 2026-11-22); the
// second half is a weekly off. HR may correct either half; an uncorrected half follows the punches.
// The rules come from the day's attendance policy (2026-11-22 - the default-shift line's, else the default one): the
// punch windows, the full day (the whole shift unless set) and half day hours; every Nth late day of an attendance
// month loses its first half. A rule's reason is kept in the day's note. ("Very late in / very early out" were settings
// of their own until 2026-12-10 - the late-in / early-out limits do that job now.)
// Leave and requests (2026-11-22): a working half covered by approved leave (the leave module) is "leave", by an approved
// missed-punch regularization BY HALVES "present", by approved official duty BY HALVES "on duty" - over what the punches
// give, under HR's correction. (Requests are by time since 2026-12-16: those cover no half - their approved time joins the
// day's punches, `AskedTime` in computeDay; only the requests by halves asked before then are covers.) A weekly off / holiday half is never covered. Days not worked out yet (to come, today before a punch) show
// what covers them (`covers`).
// Worked out when punches are uploaded, when a default shift / roster / holiday changes, and every night for yesterday;
// today only once someone has punched (or it is an off day / holiday).

// employees with no schedule given follow the default pattern from this Monday - so a 7 / 14 / 21-day pattern's first day
// is a Monday
const DEFAULT_ANCHOR = new Date(Date.UTC(2024, 0, 1))
const WINDOW_BEFORE = 4 * 60 * MINUTE_MS
const WINDOW_AFTER = 8 * 60 * MINUTE_MS
// two working shifts meeting within this time share the punches around that moment by order (punchesByDay)
const PAIR_WINDOW = 60 * MINUTE_MS
// if no policy exists at all (should not happen - "Standard" is seeded): late-in limit 10, no early-out limit, no early-in /
// late-out limit, the whole shift, half day 4h, no late penalty
const FALLBACK_POLICY: PlanPolicy = { id: null, name: 'Standard', earlyInLimitMinutes: null, lateInLimitMinutes: 10, earlyOutLimitMinutes: 0, lateOutLimitMinutes: null, fullDayMinutes: null, halfDayMinutes: 240, latesPerHalfDayCut: null }

type Person = employeesService.AttendancePerson
// a shift as one day sees it: its timing in force that day (dated shifts - 2026-11-23)
export type PlanShift = { id: number; code: string; name: string; isActive: boolean; startMinute: number; endMinute: number; breakMinutes: number; halfSplitMinute: number | null }
type PlanPolicy = { id: number | null; name: string; earlyInLimitMinutes: number | null; lateInLimitMinutes: number; earlyOutLimitMinutes: number; lateOutLimitMinutes: number | null; fullDayMinutes: number | null; halfDayMinutes: number; latesPerHalfDayCut: number | null }
// `halfDay`: a working day of the first half only (a half-day weekday of the default shift line; a roster day is whole);
// `holidayHalf`: a working day with this half a holiday (a half-day holiday - 2026-11-24), the other half worked;
// `policy`: the rules the day is judged by
// `pattern`: the schedule pattern the day comes from (the user, 2026-11-23)
export type Plan = { kind: 'WORK' | 'WEEKLY_OFF' | 'HOLIDAY'; shift: PlanShift; holiday: string | null; holidayHalf: Half | null; rostered: boolean; halfDay: boolean; policy: PlanPolicy; pattern: string }

// Whether a half of a planned day is worked: a working day, not the off half of a half-day weekday or a half-day holiday
export function isWorkingHalf(plan: Pick<Plan, 'kind' | 'halfDay' | 'holidayHalf'>, half: Half) {
  return plan.kind === 'WORK' && !(plan.halfDay && half === 'SECOND') && plan.holidayHalf !== half
}
type Correction = { firstHalf: DayStatus | null; secondHalf: DayStatus | null }

// The day overall from its two halves (the calculation and HR's corrections): the same = that; a missed punch shows; one
// present + one absent = half day; worked or absent beside an off half = that; a weekly off beside a holiday = holiday.
// On duty counts as worked (on duty + present = present); a leave half beside a worked half = half day, beside an absent
// half = absent (the absent half still needs explaining), beside an off half = leave (2026-11-22)
export function dayStatusOf(first: DayStatus, second: DayStatus): DayStatus {
  if (first === second) return first
  const pair = [first, second]
  if (pair.includes('MISSED_PUNCH')) return 'MISSED_PUNCH'
  const off = (x: DayStatus) => x === 'WEEKLY_OFF' || x === 'HOLIDAY'
  if (off(first) && off(second)) return 'HOLIDAY'
  if (off(first)) return second
  if (off(second)) return first
  const worked = (x: DayStatus) => x === 'PRESENT' || x === 'ON_DUTY'
  if (worked(first) && worked(second)) return 'PRESENT'
  if (pair.includes('ABSENT') && pair.includes('LEAVE')) return 'ABSENT'
  return 'HALF_DAY'
}

// --- what covers a half besides the punches (2026-11-22): approved leave and regularization / on-duty requests ---

export type Half = 'FIRST' | 'SECOND'
// `code`: shown on the muster (CL, OD...); `label`: on the day ("Casual leave", "On duty")
// (HOLIDAY: an on-application holiday taken - its approved leave makes the half a holiday, 2026-11-24)
// (`paid`: whether the half is paid - false only for leave of a type without pay; payroll reads it, 2026-11-27)
export type DayCover = { employeeId: number; date: Date; half: Half; status: 'LEAVE' | 'PRESENT' | 'ON_DUTY' | 'HOLIDAY'; code: string; label: string; paid: boolean }
// The leave module gives its approved leave (and, when asked, the leave still waiting for approval) as covers - it
// registers this when it loads (attendance never imports leave: leave depends on attendance)
export type LeaveCoverSource = (employeeIds: number[], from: Date, to: Date, options: { pending: boolean; excludeLeaveId?: number; db?: DbClient }) => Promise<DayCover[]>
let leaveCovers: LeaveCoverSource | null = null
export function registerLeaveCovers(source: LeaveCoverSource) {
  leaveCovers = source
}
// Loudly, never silently: a process that works out days without the leave module loaded would lose everyone's leave
function leaveSource() {
  if (!leaveCovers) throw new Error('The leave module is not loaded - import #modules/leave before working out attendance days')
  return leaveCovers
}

// What the leave module gives attendance for on-application holidays (2026-11-24) - registered when leave loads, as its
// covers are
export type HolidayLeaveHooks = {
  // the leave type an on-application holiday is taken from: there, in use and "only on its holiday dates" - throws if not
  assertLeaveType: (leaveTypeId: number) => Promise<void>
  // holidays or someone's list changed from..to (`employeeIds`: only theirs): the on-application holidays taken or asked
  // for then are checked again - those no longer theirs are cancelled, the days given back, the employee told
  recheck: (change: { from: Date; to: Date; employeeIds?: number[] }) => Promise<void>
  // how many employees took (or asked for) an on-application holiday of this leave type on this date
  takenCount: (leaveTypeId: number, date: Date) => Promise<number>
}
let holidayLeave: HolidayLeaveHooks | null = null
export function registerHolidayLeave(hooks: HolidayLeaveHooks) {
  holidayLeave = hooks
}
// Loudly, never silently: changing holidays without the leave module loaded would leave taken holidays unchecked
export function holidayLeaveHooks() {
  if (!holidayLeave) throw new Error('The leave module is not loaded - import #modules/leave before changing holidays')
  return holidayLeave
}

// The halves of the days from..to (the first day from `startHalf`, the last day to `endHalf`)
export function halvesOf(from: Date, to: Date, startHalf: Half, endHalf: Half) {
  const out: { date: Date; half: Half }[] = []
  for (const date of eachDay(from, to)) {
    if (!(date.getTime() === from.getTime() && startHalf === 'SECOND')) out.push({ date, half: 'FIRST' })
    if (!(date.getTime() === to.getTime() && endHalf === 'FIRST')) out.push({ date, half: 'SECOND' })
  }
  return out
}

const REQUEST_COVER = {
  MISSED_PUNCH: { status: 'PRESENT', code: 'P', label: 'Regularized (missed punch)', paid: true },
  ON_DUTY: { status: 'ON_DUTY', code: 'OD', label: 'On duty', paid: true },
} as const

// Approved leave and approved regularization / on-duty requests over from..to (`pending`: also those still waiting), per
// employee and day ("<id>:<day>")
export async function loadCovers(employeeIds: number[], from: Date, to: Date, { pending = false, excludeLeaveId, excludeRegularizationId, db }: { pending?: boolean; excludeLeaveId?: number; excludeRegularizationId?: number; db?: DbClient } = {}) {
  const byDay = new Map<string, DayCover[]>()
  if (!employeeIds.length) return byDay
  const [leave, requests] = await Promise.all([
    leaveSource()(employeeIds, from, to, { pending, ...(excludeLeaveId !== undefined && { excludeLeaveId }), db }),
    daysRepository.listRegularizations(employeeIds, from, to, pending, db, excludeRegularizationId),
  ])
  const covers = [...leave]
  for (const r of requests) {
    const cover = REQUEST_COVER[r.kind]
    for (const { date, half } of halvesOf(r.fromDate, r.toDate, r.portion === 'SECOND_HALF' ? 'SECOND' : 'FIRST', r.portion === 'FIRST_HALF' ? 'FIRST' : 'SECOND')) {
      if (date >= from && date <= to) covers.push({ employeeId: r.employeeId, date, half, ...cover })
    }
  }
  for (const c of covers) {
    const key = `${c.employeeId}:${dayKey(c.date)}`
    byDay.set(key, [...(byDay.get(key) ?? []), c])
  }
  return byDay
}

// A day's covers that apply: only working halves (a weekly off / holiday stays so; a half-day weekday's second half and a
// half-day holiday's half are off)
function workingCovers(plan: Plan | undefined, covers: DayCover[] | undefined) {
  if (!plan || plan.kind !== 'WORK' || !covers) return []
  return covers.filter((c) => isWorkingHalf(plan, c.half))
}

// --- the attendance month and its locks (the user, 2026-11-22) ---
// An attendance month runs from the settings' start day: with 26, "November" = 26 Oct - 25 Nov (1 = the calendar month).
// A locked month (one lock for the whole group) never changes: its days are not worked out again, and changes to them
// are refused (corrections, punches, roster days, shift changes).

export type LockState = { startDay: number; locked: Set<string> }
const monthKey = (year: number, month: number) => `${year}-${month}`

export async function loadLockState(db?: DbClient): Promise<LockState> {
  const [startDay, locks] = await Promise.all([daysRepository.findCycleStartDay(db), daysRepository.listOpenLocks(db)])
  return { startDay, locked: new Set(locks.map((l) => monthKey(l.year, l.month))) }
}

// The attendance month a day belongs to
export function cycleOf(day: Date, startDay: number) {
  let year = day.getUTCFullYear()
  let month = day.getUTCMonth() + 1
  if (startDay > 1 && day.getUTCDate() >= startDay) {
    month += 1
    if (month === 13) {
      month = 1
      year += 1
    }
  }
  return { year, month }
}

// The first and last day of an attendance month
export function cycleRange(year: number, month: number, startDay: number) {
  if (startDay <= 1) return { from: new Date(Date.UTC(year, month - 1, 1)), to: new Date(Date.UTC(year, month, 0)) }
  return { from: new Date(Date.UTC(year, month - 2, startDay)), to: new Date(Date.UTC(year, month - 1, startDay - 1)) }
}

export function isLockedDay(day: Date, state: LockState) {
  const { year, month } = cycleOf(day, state.startDay)
  return state.locked.has(monthKey(year, month))
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
export const monthName = (year: number, month: number) => `${MONTH_NAMES[month - 1]} ${year}`

// Refuses a change to a day of a locked attendance month
export async function assertOpenDays(days: Date[], state?: LockState) {
  const lock = state ?? (await loadLockState())
  const locked = days.find((d) => isLockedDay(d, lock))
  if (locked) {
    const { year, month } = cycleOf(locked, lock.startDay)
    throw new ORPCError('CONFLICT', { message: `${dayKey(locked)} is in ${monthName(year, month)}, a locked attendance month - open it again first` })
  }
}

// Refuses a change that reaches every day from `from` on (a schedule from a date) when a locked attendance month lies in
// that stretch - its planned days would change under the lock (2026-11-23)
export async function assertNothingLockedFrom(from: Date) {
  const lock = await loadLockState()
  const lockedAfter = [...lock.locked]
    .map((key) => key.split('-').map(Number) as [number, number])
    .filter(([year, month]) => cycleRange(year, month, lock.startDay).to >= from)
    .sort(([y1, m1], [y2, m2]) => y1 - y2 || m1 - m2)[0]
  if (lockedAfter) {
    throw new ORPCError('CONFLICT', { message: `${monthName(lockedAfter[0], lockedAfter[1])} is a locked attendance month - start the change after it, or open it again first` })
  }
}

// Refuses a change to every day from `from` to `to` (null: with no end) when a locked attendance month lies in that
// stretch - its days would change under the lock (the "attendance not tracked" marker, 2026-11-27). By months, so a
// stretch of years is checked without walking its days.
export async function assertNothingLockedIn(from: Date, to: Date | null) {
  const lock = await loadLockState()
  const locked = [...lock.locked]
    .map((key) => key.split('-').map(Number) as [number, number])
    .map(([year, month]) => ({ year, month, ...cycleRange(year, month, lock.startDay) }))
    .filter((m) => m.to >= from && (to === null || m.from <= to))
    .sort((a, b) => a.from.getTime() - b.from.getTime())[0]
  if (locked) {
    throw new ORPCError('CONFLICT', { message: `${monthName(locked.year, locked.month)} is a locked attendance month - keep the change outside it, or open it again first` })
  }
}

// The first day from `from` on that a change reaching every later day may start on: the day after the last locked
// attendance month on or after `from` (none: `from` itself) - giving the plants' default holiday lists (2026-11-24)
export async function firstOpenDayFrom(from: Date) {
  const lock = await loadLockState()
  const lastLockedEnd = [...lock.locked]
    .map((key) => key.split('-').map(Number) as [number, number])
    .map(([year, month]) => cycleRange(year, month, lock.startDay).to)
    .filter((to) => to >= from)
    .sort((a, b) => b.getTime() - a.getTime())[0]
  return lastLockedEnd ? addDays(lastLockedEnd, 1) : from
}

// --- for payroll (stage 3, 2026-11-27) ---

// The days of these employees from..to as they are worked out: each half's status and, for a half on leave, the leave
// type's code and whether it is paid (null: the day says "leave" but no approved leave covers that half). A day that was
// never worked out has no entry - payroll lists it, it never guesses. Meant for a locked attendance month.
export type PayrollHalf = { status: DayStatus; leave: { code: string; paid: boolean } | null }
export type PayrollDay = { employeeId: number; date: Date; first: PayrollHalf; second: PayrollHalf }
export async function listForPayroll(employeeIds: number[], from: Date, to: Date): Promise<PayrollDay[]> {
  const out: PayrollDay[] = []
  // in batches: the leave source reads a limited number of applications at a time
  for (let i = 0; i < employeeIds.length; i += 100) {
    const ids = employeeIds.slice(i, i + 100)
    const [rows, covers] = await Promise.all([daysRepository.listHalves(ids, from, to), loadCovers(ids, from, to)])
    for (const row of rows) {
      const dayCovers = covers.get(`${row.employeeId}:${dayKey(row.date)}`) ?? []
      const halfOf = (status: DayStatus, half: Half): PayrollHalf => {
        const cover = status === 'LEAVE' ? dayCovers.find((c) => c.half === half && c.status === 'LEAVE') : undefined
        return { status, leave: cover ? { code: cover.code, paid: cover.paid } : null }
      }
      out.push({ employeeId: row.employeeId, date: row.date, first: halfOf(row.firstHalf, 'FIRST'), second: halfOf(row.secondHalf, 'SECOND') })
    }
  }
  return out
}

// --- who may see whom ---

type PeopleFilter = z.infer<typeof peopleFilterSchema>

// The employees a list shows: the viewer's reporting tree (TEAM), the employees whose HOD they are (DEPARTMENT), or
// everyone (ALL - Attendance: View); employed at some point from..to
export async function peopleInScope(viewer: CurrentUser, filter: PeopleFilter, from: Date, to: Date) {
  if (filter.scope === 'ALL') assertAccess(viewer.access, 'ATTENDANCE', 'READ')
  // (every list but ALL is limited to these ids - never everyone)
  const ids =
    filter.scope === 'ALL'
      ? undefined
      : filter.scope === 'DIRECT'
        ? await employeesService.listDirectReportIds(viewer.employeeId)
        : filter.scope === 'TEAM'
          ? await employeesService.listReportingTreeIds(viewer.employeeId)
          : await hodsService.listDepartmentIds(viewer.employeeId)
  if (ids && !ids.length) return []
  return employeesService.listAttendancePeople({
    // everyone: inside the viewer's Attendance View data access; the team / department: the reporting tree / the HOD
    // relationship (relationships, not rows)
    scope: filter.scope === 'ALL' ? scopeOf(viewer, 'ATTENDANCE', 'READ') : SYSTEM_SCOPE,
    ids,
    salesGroup: filter.salesGroup,
    companyIds: filter.companyIds,
    plantIds: filter.plantIds,
    workLocationIds: filter.workLocationIds,
    departmentIds: filter.departmentIds,
    search: filter.search,
    from,
    to,
  })
}

const EVER = { from: new Date(Date.UTC(1950, 0, 1)), to: new Date(Date.UTC(2200, 0, 1)) }

// Where an attendance person is (data access)
export const placementOf = (p: { companyId: number; plantId: number; departmentId: number | null }): Placement => ({
  companyId: p.companyId,
  plantId: p.plantId,
  departmentId: p.departmentId,
})

// The employee, if the viewer may see their attendance: their own, someone in their reporting tree or whose HOD they are
// ("My department"), or Attendance: View covering where they are (data access) - else "not found"
export async function getVisiblePerson(viewer: CurrentUser, employeeCode: string) {
  const notFound = new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  const id = (await employeesService.mapCodesToIds([employeeCode])).get(employeeCode)
  if (!id) throw notFound
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [id], ...EVER })
  if (!person) throw notFound
  if (id !== viewer.employeeId && !hasLevelAt(viewer, 'ATTENDANCE', placementOf(person), 'READ')) {
    const [tree, department] = await Promise.all([employeesService.listReportingTreeIds(viewer.employeeId), hodsService.listDepartmentIds(viewer.employeeId)])
    if (!tree.includes(id) && !department.includes(id)) throw notFound
  }
  return person
}

// HR's changes to someone's attendance: Attendance Edit covering where they are ("not found" outside the View range) -
// or Attendance setup Edit for the setup's per-person steps (default shifts, linking punches - 2026-11-22)
export function assertAttendanceEdit(viewer: CurrentUser, person: { employeeCode: string; companyId: number; plantId: number; departmentId: number | null }, area: 'ATTENDANCE' | 'ATTENDANCE_SETUP' = 'ATTENDANCE') {
  const at = placementOf(person)
  if (!hasLevelAt(viewer, area, at, 'READ')) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${person.employeeCode}` })
  if (!hasLevelAt(viewer, area, at, 'WRITE')) throw new ORPCError('FORBIDDEN', { message: "You do not have access to change this employee's attendance" })
}

// --- the plan of each day ---

// the version in force on a day: the latest that started by then (the first one runs from 2000-01-01)
const inForce = <T extends { effectiveFrom: Date }>(versions: T[], day: Date) => versions.filter((v) => v.effectiveFrom <= day).at(-1) ?? versions[0]!

// A shift's timing on a day, and a pattern's days on a day (dated - 2026-11-23: an edit from a date never reworks the days
// before it)
export function shiftOn({ versions, ...shift }: daysRepository.DatedShift, day: Date): PlanShift {
  const { startMinute, endMinute, breakMinutes, halfSplitMinute } = inForce(versions, day)
  return { ...shift, startMinute, endMinute, breakMinutes, halfSplitMinute }
}
export function patternOn(pattern: daysRepository.DatedPattern, day: Date) {
  const { days, halfDays } = inForce(pattern.versions, day)
  return { name: pattern.name, days, halfDays }
}

// Every shift, retired ones too (a day may still use one): the shift with this id as that day sees it
export async function loadShifts() {
  const byId = new Map((await daysRepository.listAllShifts()).map((s) => [s.id, s]))
  return (id: number, day: Date) => {
    const shift = byId.get(id)
    return shift ? shiftOn(shift, day) : undefined
  }
}

export async function loadSharedPlanData(from: Date, to: Date, db?: DbClient) {
  const [shifts, policies, defaults, holidays] = await Promise.all([
    daysRepository.listAllShifts(db),
    daysRepository.listPolicies(db),
    daysRepository.listDefaultPatterns(db),
    daysRepository.listHolidays(from, to, db),
  ])
  return { shifts, policies, defaults, holidays }
}
export type SharedPlanData = Awaited<ReturnType<typeof loadSharedPlanData>>

// `roster: false` - what the days are by default, without the roster (a roster day the same as the default is not kept -
// 2026-11-22)
export async function loadPlans(people: Pick<Person, 'id'>[], from: Date, to: Date, { roster: withRoster = true, shared, db }: { roster?: boolean; shared?: SharedPlanData; db?: DbClient } = {}) {
  const ids = people.map((p) => p.id)
  const [baseData, assignments, roster, holidayLists] = await Promise.all([
    shared ? Promise.resolve(shared) : loadSharedPlanData(from, to, db),
    daysRepository.listAssignments(ids, to, db),
    withRoster ? daysRepository.listPublishedRoster(ids, from, to, db) : Promise.resolve([]),
    daysRepository.listEmployeeHolidayLists(ids, db),
  ])
  const { shifts, policies, defaults, holidays } = baseData
  // no schedule is built into the code (the user, 2026-11-23): employees with none given follow the default pattern -
  // there is always one (the default cannot be retired, only moved to another pattern); which one is dated (2026-11-23):
  // a day follows the default in force on it
  if (!defaults.length) throw new ORPCError('INTERNAL_SERVER_ERROR', { message: 'No default schedule pattern is set up - star a pattern on Attendance setup > Schedule patterns' })
  const shiftById = new Map(shifts.map((s) => [s.id, s]))
  const shiftCache = new Map<string, PlanShift>()
  const shiftAt = (id: number, day: Date) => {
    const cacheKey = `${id}:${day.getTime()}`
    const hit = shiftCache.get(cacheKey)
    if (hit) return hit
    const shift = shiftById.get(id)
    if (!shift) return undefined
    const computed = shiftOn(shift, day)
    shiftCache.set(cacheKey, computed)
    return computed
  }
  const policyById = new Map(policies.map((p) => [p.id, p]))
  const defaultPolicy = policies.find((p) => p.isDefault && p.isActive)
  // a policy's rules on a day: the version in force then (dated policy changes - the user, 2026-11-23)
  const policyCache = new Map<string, PlanPolicy>()
  const rulesOn = (p: (typeof policies)[number] | undefined, day: Date): PlanPolicy => {
    if (!p) return FALLBACK_POLICY
    const cacheKey = `${p.id}:${day.getTime()}`
    const hit = policyCache.get(cacheKey)
    if (hit) return hit
    const v = p.versions.filter((x) => x.effectiveFrom <= day).at(-1) ?? p.versions[0]
    const res = v ? { id: p.id, name: p.name, earlyInLimitMinutes: v.earlyInLimitMinutes, lateInLimitMinutes: v.lateInLimitMinutes, earlyOutLimitMinutes: v.earlyOutLimitMinutes, lateOutLimitMinutes: v.lateOutLimitMinutes, fullDayMinutes: v.fullDayMinutes, halfDayMinutes: v.halfDayMinutes, latesPerHalfDayCut: v.latesPerHalfDayCut } : FALLBACK_POLICY
    policyCache.set(cacheKey, res)
    return res
  }
  const assignmentsByEmp = new Map<number, typeof assignments>()
  for (const a of assignments) {
    const list = assignmentsByEmp.get(a.employeeId)
    if (list) list.push(a)
    else assignmentsByEmp.set(a.employeeId, [a])
  }
  const rosterByEmp = new Map<number, Map<string, (typeof roster)[number]>>()
  for (const r of roster) {
    const map = rosterByEmp.get(r.employeeId) ?? new Map<string, (typeof roster)[number]>()
    map.set(dayKey(r.date), r)
    rosterByEmp.set(r.employeeId, map)
  }
  const listsByEmp = new Map<number, typeof holidayLists>()
  for (const l of holidayLists) {
    const list = listsByEmp.get(l.employeeId)
    if (list) list.push(l)
    else listsByEmp.set(l.employeeId, [l])
  }
  const holidaysByDay = new Map<string, typeof holidays>()
  for (const h of holidays) holidaysByDay.set(dayKey(h.date), [...(holidaysByDay.get(dayKey(h.date)) ?? []), h])
  const allDays = eachDay(from, to)
  const plans = new Map<number, Map<string, Plan>>()
  for (const person of people) {
    const own = assignmentsByEmp.get(person.id) ?? []
    const rostered = rosterByEmp.get(person.id) ?? new Map<string, (typeof roster)[number]>()
    // the holiday list they follow, from each date (no row: no list - no holidays - 2026-11-24)
    const lists = listsByEmp.get(person.id) ?? []
    const days = new Map<string, Plan>()
    for (const day of allDays) {
      const key = dayKey(day)
      // the schedule in force: the latest that started by that day, else the default pattern
      const assignment = own.filter((a) => a.effectiveFrom <= day).at(-1)
      // the pattern's days in force that day (dated patterns - 2026-11-23); the cycle counts from the schedule's start
      const pattern = patternOn(assignment?.pattern ?? inForce(defaults, day).pattern, day)
      const anchor = assignment ? assignment.effectiveFrom : DEFAULT_ANCHOR
      const startDay = assignment ? assignment.patternDay : 1
      const policy = rulesOn((assignment?.policyId && policyById.get(assignment.policyId)) || defaultPolicy, day)
      // the pattern's day - counted from the schedule's start: a shift, its first half only, or off (0)
      const length = pattern.days.length
      const index = (((Math.round((day.getTime() - anchor.getTime()) / DAY_MS) + startDay - 1) % length) + length) % length
      const turn = pattern.days[index]!
      const half = pattern.halfDays.includes(index + 1)
      // an off day still has a shift - its punches (worked on a day off) are placed by it: the pattern's first shift
      const usual = shiftAt(pattern.days.find((d) => d !== 0)!, day)!
      const patternShift = turn ? (shiftAt(turn, day) ?? usual) : usual
      const listId = lists.filter((l) => l.effectiveFrom <= day).at(-1)?.holidayListId
      const holiday = listId === undefined ? undefined : holidaysByDay.get(key)?.find((h) => h.lists.some((l) => l.holidayListId === listId))
      // a published roster change (rare, one day) wins over the pattern
      const entry = rostered.get(key)
      const rosterShift = entry?.shiftId ? (shiftAt(entry.shiftId, day) ?? patternShift) : patternShift
      const base = { holiday: null, holidayHalf: null, rostered: false, halfDay: false, policy, pattern: pattern.name }
      // the day without a holiday: the roster's, else the pattern's
      const plain: Plan = entry
        ? { ...base, kind: entry.shiftId ? 'WORK' : 'WEEKLY_OFF', shift: rosterShift, rostered: true }
        : { ...base, kind: turn ? 'WORK' : 'WEEKLY_OFF', shift: patternShift, halfDay: !!turn && half }
      days.set(key, withHoliday(plain, holiday))
    }
    plans.set(person.id, days)
  }
  return plans
}

// A day with its holiday (2026-11-24): a whole-day holiday makes any day a holiday (one on a weekly off is simply lost); a
// half-day holiday makes that half off on a working day - on a half-day weekday its first half makes the whole day off
// and its second half (off anyway) changes nothing; on a weekly off it changes nothing
function withHoliday(plain: Plan, holiday: { name: string; portion: 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF' } | undefined): Plan {
  if (!holiday) return plain
  if (holiday.portion === 'FULL_DAY') return { ...plain, kind: 'HOLIDAY', halfDay: false, holiday: holiday.name }
  if (plain.kind !== 'WORK') return plain
  const off: Half = holiday.portion === 'FIRST_HALF' ? 'FIRST' : 'SECOND'
  if (plain.halfDay) return off === 'FIRST' ? { ...plain, kind: 'HOLIDAY', halfDay: false, holiday: holiday.name } : plain
  return { ...plain, holiday: holiday.name, holidayHalf: off }
}

// Which part of the shift is worked: the whole, its first half only (a half-day weekday, a second-half holiday) or its
// second half only (a first-half holiday)
type Part = 'WHOLE' | 'FIRST' | 'SECOND'
const partOf = (plan: Plan): Part => (plan.halfDay || plan.holidayHalf === 'SECOND' ? 'FIRST' : plan.holidayHalf === 'FIRST' ? 'SECOND' : 'WHOLE')

// When the day's shift runs (a night shift ends the next day), and where its first half ends - a day of its first half
// only ends there, a day of its second half only starts there
function spanOf(day: Date, s: PlanShift, timeZone: string, part: Part = 'WHOLE') {
  const end = s.endMinute > s.startMinute ? s.endMinute : s.endMinute + 1440
  const split = s.halfSplitMinute === null ? Math.round((s.startMinute + end) / 2) : s.halfSplitMinute > s.startMinute ? s.halfSplitMinute : s.halfSplitMinute + 1440
  const at = (minute: number) => zonedInstant(day, minute, timeZone)
  return { start: at(part === 'SECOND' ? split : s.startMinute), end: at(part === 'FIRST' ? split : end), split: at(split), shiftMinutes: end - s.startMinute }
}

// When a day's planned shift ends - a night shift the next morning, a half-day weekday at its first half's end (the
// regularization window opens from it - 2026-12-11)
export function shiftEndOf(day: Date, plan: Plan, timeZone: string) {
  return spanOf(day, plan.shift, timeZone, partOf(plan)).end
}

// The In / Out said at each moment. Two machines at one gate may read one tap at the same time (both kept - the user,
// 2026-12-15), and one may say In and the other Out, so a moment can say both.
type Directions = Map<number, Set<PunchDirection | null>>
function directionsOf(rows: { punchedAt: Date; direction: PunchDirection | null }[]): Directions {
  const map: Directions = new Map()
  for (const r of rows) { const said = map.get(r.punchedAt.getTime()); if (said) said.add(r.direction); else map.set(r.punchedAt.getTime(), new Set([r.direction])) }
  return map
}
const says = (directions: Directions, p: Date, direction: PunchDirection) => directions.get(p.getTime())?.has(direction) ?? false
// a tap with a direction - In, Out or Unknown (null: timestamp-only history)
const labelledAt = (directions: Directions, p: Date) => [...(directions.get(p.getTime()) ?? [])].some(d => d !== null)

// Each punch goes to the day whose shift it is nearest
function punchesByDay(punches: Date[], days: Date[], plans: Map<string, Plan>, timeZone: string, directions: Directions = new Map()) {
  const spans = days.flatMap((day) => {
    const plan = plans.get(dayKey(day))
    return plan ? [{ key: dayKey(day), working: plan.kind === 'WORK', ...spanOf(day, plan.shift, timeZone, partOf(plan)) }] : []
  })
  const byDay = new Map<string, Date[]>()
  for (const punch of punches) {
    let best: { key: string; distance: number } | null = null
    for (const span of spans) {
      const t = punch.getTime()
      if (t < span.start.getTime() - WINDOW_BEFORE || t > span.end.getTime() + WINDOW_AFTER) continue
      const distance = t < span.start.getTime() ? span.start.getTime() - t : t > span.end.getTime() ? t - span.end.getTime() : 0
      if (!best || distance < best.distance) best = { key: span.key, distance }
    }
    if (best) byDay.set(best.key, [...(byDay.get(best.key) ?? []), punch])
  }
  // a shift ending where the next working day's starts (a night shift then a morning one - 2026-11-23, the review): the
  // labelled Outs close the earlier shift and Ins open the next; timestamp-only history uses the biggest gap
  // (nearest alone put a late out and an early in both on one day, so one day lost its out and the other its in)
  for (let i = 0; i + 1 < spans.length; i++) {
    const [a, b] = [spans[i]!, spans[i + 1]!]
    if (!a.working || !b.working || Math.abs(b.start.getTime() - a.end.getTime()) > PAIR_WINDOW) continue
    const from = Math.min(a.end.getTime(), b.start.getTime()) - PAIR_WINDOW
    const to = Math.max(a.end.getTime(), b.start.getTime()) + PAIR_WINDOW
    const near = (key: string) => (byDay.get(key) ?? []).filter((p) => p.getTime() >= from && p.getTime() <= to)
    const rawZone = [...near(a.key), ...near(b.key)].sort((x, y) => x.getTime() - y.getTime())
    const labelled = rawZone.some(p => labelledAt(directions, p))
    // Unknown taps keep their nearest-shift ownership as raw evidence; they cannot change the labelled hand-over.
    const zone = labelled ? rawZone.filter(p => says(directions, p, 'IN') || says(directions, p, 'OUT')) : rawZone
    if (!zone.length) continue
    let cut = 1
    if (labelled) {
      // At hand-over, labelled Outs close the earlier shift and Ins open the next, repeated taps included. Interleaved
      // labels (or a moment saying both) cannot justify a cut: the taps keep their nearest shift, and each day takes
      // its first In and last Out from what it got.
      const firstIn = zone.findIndex(p => says(directions, p, 'IN'))
      cut = firstIn < 0 ? zone.length : firstIn
      if (!zone.every((p, i) => i < cut ? !says(directions, p, 'IN') : !says(directions, p, 'OUT'))) continue
    } else {
      // Timestamp-only history retains the original largest-gap rule.
      if (zone.length < 2) continue
      for (let j = 2; j < zone.length; j++) if (zone[j]!.getTime() - zone[j - 1]!.getTime() > zone[cut]!.getTime() - zone[cut - 1]!.getTime()) cut = j
    }
    const inZone = new Set(zone.map((p) => p.getTime()))
    const keep = (key: string) => (byDay.get(key) ?? []).filter((p) => !inZone.has(p.getTime()))
    byDay.set(a.key, [...keep(a.key), ...zone.slice(0, cut)].sort((x, y) => x.getTime() - y.getTime()))
    byDay.set(b.key, [...zone.slice(cut), ...keep(b.key)].sort((x, y) => x.getTime() - y.getTime()))
  }
  return byDay
}

// A regularization / on-duty request by time, approved (the user, 2026-12-16): the time asked to count on its work day
export type AskedTime = { kind: 'MISSED_PUNCH' | 'ON_DUTY'; fromAt: Date; toAt: Date }

// What each moment says with the approved times added as taps: on a day whose punches say In / Out, a time's start says
// In and its end Out; a day of plain taps (or none) stays plain, so its first and last tap are still its in and out
function withAsked(directions: Directions, inside: Date[], asked: AskedTime[]): Directions {
  if (!inside.some((p) => labelledAt(directions, p))) return directions
  const said: Directions = new Map(inside.map((p) => [p.getTime(), new Set(directions.get(p.getTime()) ?? [])]))
  const say = (at: Date, direction: PunchDirection) => {
    const set = said.get(at.getTime())
    if (set) set.add(direction)
    else said.set(at.getTime(), new Set([direction]))
  }
  for (const a of asked) {
    say(a.fromAt, 'IN')
    say(a.toAt, 'OUT')
  }
  return said
}

// The halves of a day a time falls inside (the user, 2026-12-16): what lies before the first half's end is the first
// half's, what lies after it the second's - a time across it is in both. Leave and a regularization / on duty may share a
// day on different halves (the morning on duty, the afternoon on leave), never the same half.
export function halvesTouched(split: Date, time: { fromAt: Date; toAt: Date }): Half[] {
  return [...(time.fromAt < split ? (['FIRST'] as const) : []), ...(time.toAt > split ? (['SECOND'] as const) : [])]
}

// The working halves that this employee's regularization / on-duty requests BY TIME - waiting or approved - fall inside,
// from..to: leave cannot be applied on such a half (the leave module asks; requests by halves are among loadCovers').
// Except a half an APPROVED time left absent or a missed punch (the user, 2026-12-16: on duty 14:00-16:00 approved, left
// two hours early - the afternoon is still absent): the time did not carry it, so leave may - the employee need not wait
// for HR's correction. A half whose request still waits stays held, whatever the day shows now.
export async function listAskedHalves(employeeId: number, from: Date, to: Date, db?: DbClient) {
  const requests = await daysRepository.listTimeRegularizations([employeeId], from, to, db, true)
  if (!requests.length) return []
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [employeeId], from, to }, db)
  if (!person) return []
  const [plans, saved] = await Promise.all([loadPlans([person], from, to, { db }), daysRepository.listDays([employeeId], from, to, db)])
  const savedOf = new Map(saved.map((r) => [dayKey(r.date), r]))
  const lost = (status: DayStatus | undefined) => status === 'ABSENT' || status === 'MISSED_PUNCH'
  return requests.flatMap((r) => {
    const plan = plans.get(person.id)?.get(dayKey(r.date))
    if (!plan || plan.kind !== 'WORK') return []
    const { split } = spanOf(r.date, plan.shift, person.timezone, 'WHOLE')
    const day = savedOf.get(dayKey(r.date))
    const label = `${r.kind === 'ON_DUTY' ? 'on duty' : 'a regularization'} ${clockOf(r.fromAt, person.timezone)}-${clockOf(r.toAt, person.timezone)}, ${r.status === 'PENDING' ? 'waiting for approval' : 'approved'}`
    return halvesTouched(split, r)
      .filter((half) => isWorkingHalf(plan, half))
      .filter((half) => !(r.status === 'APPROVED' && lost(half === 'FIRST' ? day?.firstHalf : day?.secondHalf)))
      .map((half) => ({ date: r.date, half, label }))
  })
}

// The halves of each day from..to that are present BY AN APPROVED REGULARIZATION, not by the punches (the user,
// 2026-12-16 - the month calendar colours them apart from a day present by its own punches), by day key:
// - a request by time: a half that is present on the day as kept, though the machines' punches alone - the day worked out
//   again without the approved times - do not give it present (09:20-18:20 with 09:00-09:20 approved: the first half;
//   with 09:00-18:00 approved: still only the first half, the afternoon was the punches');
// - a request by halves (asked before 2026-12-16): the half its cover makes present.
// A half HR corrected is HR's, never "regularized". On duty is not here: its halves say ON_DUTY themselves.
async function regularizedHalves(person: Person, from: Date, to: Date, rows: DayResult[], corrections: { date: Date; firstHalf: DayStatus | null; secondHalf: DayStatus | null }[], covers: Map<string, DayCover[]>) {
  const out = new Map<string, Half[]>()
  const rowOf = new Map(rows.map((r) => [dayKey(r.date), r]))
  const correctionOf = new Map(corrections.map((c) => [dayKey(c.date), c]))
  const presentAndOwn = (key: string, half: Half) => {
    const row = rowOf.get(key)
    const correction = correctionOf.get(key)
    return (half === 'FIRST' ? row?.firstHalf : row?.secondHalf) === 'PRESENT' && (half === 'FIRST' ? correction?.firstHalf : correction?.secondHalf) == null
  }
  const add = (key: string, half: Half) => {
    if (!presentAndOwn(key, half)) return
    const list = out.get(key)
    if (!list) out.set(key, [half])
    else if (!list.includes(half)) list.push(half)
  }
  // requests by halves: their covers
  for (const day of eachDay(from, to)) for (const c of covers.get(`${person.id}:${dayKey(day)}`) ?? []) if (c.status === 'PRESENT') add(dayKey(day), c.half)
  // requests by time: against the machines' punches alone
  const asked = (await daysRepository.listTimeRegularizations([person.id], from, to)).filter((r) => r.kind === 'MISSED_PUNCH')
  if (!asked.length) return out
  const days = [...new Map(asked.map((r) => [dayKey(r.date), r.date])).values()].sort((a, b) => a.getTime() - b.getTime())
  const [first, last] = [days[0]!, days.at(-1)!]
  const [plans, punches] = await Promise.all([loadPlans([person], addDays(first, -1), addDays(last, 1)), daysRepository.listPunches([person.id], new Date(first.getTime() - 2 * DAY_MS), new Date(last.getTime() + 3 * DAY_MS))])
  const plan = plans.get(person.id)
  if (!plan) return out
  const own = punches.filter((p) => p.employeeId === person.id)
  const directions = directionsOf(own)
  const byDay = punchesByDay(own.map((p) => p.punchedAt), eachDay(addDays(first, -1), addDays(last, 1)), plan, person.timezone, directions)
  for (const day of days) {
    const key = dayKey(day)
    const dayPlan = plan.get(key)
    if (!dayPlan) continue
    const machines = computeDay(day, dayPlan, byDay.get(key) ?? [], person.timezone, directions, workingCovers(dayPlan, covers.get(`${person.id}:${key}`)))
    if (machines.auto.first !== 'PRESENT') add(key, 'FIRST')
    if (machines.auto.second !== 'PRESENT') add(key, 'SECOND')
  }
  return out
}

// How much of from..to the spans cover together (overlapping spans counted once)
function coveredMs(spans: { fromAt: Date; toAt: Date }[], from: Date, to: Date) {
  const parts = spans
    .map((x) => [Math.max(x.fromAt.getTime(), from.getTime()), Math.min(x.toAt.getTime(), to.getTime())] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0])
  let total = 0
  let reached = -Infinity
  for (const [a, b] of parts) {
    if (b <= reached) continue
    total += b - Math.max(a, reached)
    reached = b
  }
  return total
}

// One day's result from its plan and punches: each half as the punches and the policy give it (`auto`), with the reasons
// of any rule (`notes`) - the late penalty of the month and HR's corrections are added by `finish`
// punches this close to the first one are the same tap repeated
const SAME_TAP_MINUTES = 5

// The day's in and out (the user, 2026-12-15 - replaces "the In / Out taps must alternate" of 2026-12-05): the first In
// and the last Out after it, whatever taps lie between or around them (an In after the last Out, an Out before the first
// In); Unknown taps are ignored. No In, or no Out more than SAME_TAP_MINUTES after it, = `unclear` (a missed punch, to
// regularize). Timestamp-only history (no direction at all): the first and the last tap, as before. Every tap stays in
// the raw history and the counts.
function punchBoundaries(punches: Date[], directions: Directions) {
  const sorted = [...punches].sort((a, b) => a.getTime() - b.getTime())
  const labelled = sorted.some(p => labelledAt(directions, p))
  const firstIn = labelled ? sorted.find(p => says(directions, p, 'IN')) ?? null : sorted[0] ?? null
  const ends = labelled ? sorted.filter(p => says(directions, p, 'OUT')) : sorted
  const end = ends.at(-1)
  const lastOut = firstIn && end && end.getTime() - firstIn.getTime() > SAME_TAP_MINUTES * MINUTE_MS ? end : null
  return { sorted, firstIn, lastOut, unclear: labelled && !(firstIn && lastOut) }
}

// The punch windows (the user, 2026-12-15): on a working day an in earlier than the policy's early-in limit before the
// day's start, or an out later than its late-out limit after the day's end, is ignored - kept in the raw history and named
// in the day's note, never its in / out (a day left without one is a missed punch, to regularize; overtime from such
// punches waits - BACKLOG). Measured from the whole shift's start / end, also on a half-day weekday or a half holiday (the
// user, 2026-12-15: staying on after a half day never makes it a missed punch; leave never narrows it either), judged by
// the minute shown. No limit set: nothing is ignored.
export function punchWindowOf(plan: Plan, day: Date, timeZone: string) {
  const { start, end } = spanOf(day, plan.shift, timeZone, 'WHOLE')
  const from = plan.kind === 'WORK' && plan.policy.earlyInLimitMinutes !== null ? start.getTime() - plan.policy.earlyInLimitMinutes * MINUTE_MS : null
  const to = plan.kind === 'WORK' && plan.policy.lateOutLimitMinutes !== null ? end.getTime() + plan.policy.lateOutLimitMinutes * MINUTE_MS : null
  const shown = (p: Date) => Math.floor(p.getTime() / MINUTE_MS) * MINUTE_MS
  return { from, to, fits: (p: Date) => (from === null || shown(p) >= from) && (to === null || shown(p) <= to) }
}

function computeDay(day: Date, plan: Plan, punches: Date[], timeZone: string, directions: Directions = new Map(), covers: DayCover[] = [], asked: AskedTime[] = []) {
  const s = plan.shift
  const policy = plan.policy
  const part = partOf(plan)
  const { start, end, split, shiftMinutes } = spanOf(day, plan.shift, timeZone, part)
  const window = punchWindowOf(plan, day, timeZone)
  const ignored = punches.filter((p) => !window.fits(p)).sort((a, b) => a.getTime() - b.getTime())
  const inside = ignored.length ? punches.filter(window.fits) : punches
  const real = punchBoundaries(inside, directions)
  // an Out the machines have though no In came before it (a missing in) - it is no pair, but it is a real punch
  const outTap = real.lastOut ?? ([...inside].sort((a, b) => b.getTime() - a.getTime()).find((p) => says(directions, p, 'OUT')) ?? null)
  // Approved time (a regularization / on duty by time - the user, 2026-12-16) joins the punches AS TAPS, so every real
  // punch still counts: on a day whose punches say In / Out the time's start is an In and its end an Out; on a day of
  // plain taps (or none) they are plain taps. The day's in / out are then found as ever (the first In and the last Out
  // after it; the first and the last tap) - so the in is the earlier of the real In and the time's start, the out the
  // later of the real Out and its end, and an Out punched with no In (18:20) still closes a day whose in was regularized
  // (09:00-09:20). Then the day is judged below exactly as a punched day (late from that in; the hours stayed from it).
  // The punches themselves never change: the raw history and the punch count stay the machines'.
  const joined = asked.length ? punchBoundaries([...inside, ...asked.flatMap((a) => [a.fromAt, a.toAt])], withAsked(directions, inside, asked)) : real
  const { firstIn, lastOut, unclear } = joined
  // every tap is still counted (the raw history)
  const sorted = [...punches].sort((a, b) => a.getTime() - b.getTime())
  // an in or out lost to the window is a missed punch (to regularize), never an absence
  const windowMiss = !asked.length && ignored.length > 0 && !(firstIn && lastOut)
  // (with approved time a day still without its in / out pair lacks a punch the time did not give - a missed punch)
  const minutes = (ms: number) => Math.max(0, Math.round(ms / MINUTE_MS))
  const span = firstIn && lastOut ? minutes(lastOut.getTime() - firstIn.getTime()) : 0
  // the hours worked shown: the time stayed less the unpaid break (none on a half day - it is the lunch of a full day);
  // the day's status goes by the time stayed (`span`)
  const worked = part !== 'WHOLE' ? span : Math.max(0, span - s.breakMinutes)
  // how much of a half the punches cover
  const covered = (from: Date, to: Date) => (firstIn && lastOut ? Math.max(0, Math.min(lastOut.getTime(), to.getTime()) - Math.max(firstIn.getTime(), from.getTime())) : 0)
  let first: DayStatus
  let second: DayStatus
  if (plan.kind === 'HOLIDAY') first = second = 'HOLIDAY'
  else if (plan.kind === 'WEEKLY_OFF') first = second = 'WEEKLY_OFF'
  else if (part !== 'WHOLE') {
    // one half worked: present = stayed at least the half-day hours; the other half off - the weekly off of a half-day
    // weekday, or the holiday half
    const worked = unclear || windowMiss ? 'MISSED_PUNCH' : !firstIn ? 'ABSENT' : !lastOut ? 'MISSED_PUNCH' : span >= policy.halfDayMinutes ? 'PRESENT' : 'ABSENT'
    first = part === 'FIRST' ? worked : 'HOLIDAY'
    second = part === 'SECOND' ? worked : plan.halfDay ? 'WEEKLY_OFF' : 'HOLIDAY'
  } else if (unclear || windowMiss) first = second = 'MISSED_PUNCH'
  else if (!firstIn) first = second = 'ABSENT'
  else if (!lastOut) first = second = 'MISSED_PUNCH'
  else if (span >= (policy.fullDayMinutes ?? shiftMinutes)) first = second = 'PRESENT'
  else if (span >= policy.halfDayMinutes) {
    const morning = covered(start, split) >= covered(split, end)
    first = morning ? 'PRESENT' : 'ABSENT'
    second = morning ? 'ABSENT' : 'PRESENT'
  } else first = second = 'ABSENT'
  const working = plan.kind === 'WORK'
  const firstCovered = covers.some(c => c.half === 'FIRST')
  const secondCovered = covers.some(c => c.half === 'SECOND')
  const reportStart = firstCovered ? split : start
  const reportEnd = secondCovered ? split : end
  const notes: string[] = []
  if (ignored.length) {
    const limits = [window.from !== null && `in from ${clockOf(new Date(window.from), timeZone)}`, window.to !== null && `out until ${clockOf(new Date(window.to), timeZone)}`].filter(Boolean).join(', ')
    notes.push(`Ignored ${ignored.map((p) => clockOf(p, timeZone)).join(', ')} - outside the punch window (${limits})`)
  }
  if (unclear) notes.push('No In, or no Out after the first In. Unknown direction taps are ignored; review the raw punches and request a missed-punch regularization.')
  if (asked.length) {
    // what was approved, and what the machines have - the in / out shown are the joined ones
    const timeText = (a: { fromAt: Date; toAt: Date }) => `${clockOf(a.fromAt, timeZone)}-${clockOf(a.toAt, timeZone)}`
    const punched =
      real.firstIn && real.lastOut
        ? `punched ${clockOf(real.firstIn, timeZone)}-${clockOf(real.lastOut, timeZone)}`
        : real.firstIn
          ? `punched in ${clockOf(real.firstIn, timeZone)}, no out`
          : outTap
            ? `punched out ${clockOf(outTap, timeZone)}, no in`
            : sorted.length
              ? 'no in and out from the punches'
              : 'no punch'
    notes.push(`${asked.map((a) => `${a.kind === 'ON_DUTY' ? 'On duty' : 'Regularized'} ${timeText(a)}`).join(', ')} (${punched})`)
  }
  const clock = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
  // late / early minutes only with both punches (a single punch may be the way out - the simulation of 2026-11-22: "+230m"
  // on a missed punch), and none with both halves covered
  let lateMinutes = 0
  let earlyMinutes = 0
  // The in / out rule (the user, 2026-12-10 - replaces "the hours alone decide" of 2026-11-22; its grace in / out are the
  // late-in / early-out limits since 2026-12-15). A session is present only when one came in and left inside its limits
  // and stayed the hours:
  //  - in later than the start + late-in limit = the first half absent; out earlier than the end - early-out limit = the
  //    second half absent; both = the day absent. With one half lost this way the other still needs the half-day hours
  //  - in and out inside their limits but the full-day hours not stayed: left at the end or later, so the time was lost
  //    coming in = the first half absent (09:05 in needs 18:05 out); left before the end, inside the early-out limit =
  //    both halves absent (the user: "for now", to be looked at again). So a wide late-in limit is a flexi shift (the
  //    user, 2026-12-15): in 10:45 under a 120-minute limit needs the full-day hours from then, out 19:45, and is late
  //  - a day of one session by its plan (a half-day weekday, a half holiday): that session's own start and end, and the
  //    half-day hours
  //  - the other half on approved leave / a request: judged as on a day where that half is lost - the half-day hours, and
  //    the limit at the day's own end of it (in at the start when the afternoon is covered, out at the end when the
  //    morning is). No limit at the split: approved leave must never leave someone worse off than no leave at all
  //    (in 14:00 of an afternoon from 13:30 is present without leave, so it is with it) - to confirm with the user
  // "Late" and "early" are counted from the start and the end themselves, the limit not taken off: 09:05 reads 5m late
  // though it costs nothing (a late day for "every Nth late" - flexi too, the user 2026-12-15). Judged by the minute the
  // screens show (09:10:40 reads 09:10 - inside a late-in limit of 10).
  if (working && firstIn && lastOut) {
    const shown = (at: Date) => Math.floor(at.getTime() / MINUTE_MS)
    const stayed = shown(lastOut) - shown(firstIn)
    const late = Math.max(0, shown(firstIn) - shown(reportStart))
    const early = Math.max(0, shown(reportEnd) - shown(lastOut))
    const inLate = late > policy.lateInLimitMinutes
    const outEarly = early > policy.earlyOutLimitMinutes
    // the halves the punches decide: not a half that is off, nor one covered by leave / a request (`finish` puts that on top)
    const judgeFirst = part !== 'SECOND' && !firstCovered
    const judgeSecond = part !== 'FIRST' && !secondCovered
    const halfDone: DayStatus = stayed >= policy.halfDayMinutes ? 'PRESENT' : 'ABSENT'
    const lateNote = `In ${clock(late)} late (late-in limit ${policy.lateInLimitMinutes}m)`
    const earlyNote = `Out ${clock(early)} early (early-out limit ${policy.earlyOutLimitMinutes}m)`
    if (judgeFirst && judgeSecond) {
      const need = policy.fullDayMinutes ?? shiftMinutes
      if (inLate && outEarly) {
        first = second = 'ABSENT'
        notes.push(`${lateNote} and ${earlyNote.toLowerCase()} - absent`)
      } else if (inLate) {
        first = 'ABSENT'
        second = halfDone
        notes.push(`${lateNote} - first half absent`)
      } else if (outEarly) {
        first = halfDone
        second = 'ABSENT'
        notes.push(`${earlyNote} - second half absent`)
      } else if (stayed >= need) first = second = 'PRESENT'
      else if (early === 0) {
        first = 'ABSENT'
        second = 'PRESENT'
        notes.push(`Stayed ${clock(stayed)} of ${clock(need)}: in ${clock(late)} late, not made up - first half absent`)
      } else {
        first = second = 'ABSENT'
        notes.push(`Stayed ${clock(stayed)} of ${clock(need)}: out ${clock(early)} early - absent`)
      }
    } else if (judgeFirst || judgeSecond) {
      // one session by the plan: both its ends; the other half covered: only the day's own end of this one
      const planned = part !== 'WHOLE'
      const lateIn = inLate && (planned || judgeFirst)
      const earlyOut = outEarly && (planned || judgeSecond)
      const present = !lateIn && !earlyOut && stayed >= policy.halfDayMinutes
      const half = judgeFirst ? 'first' : 'second'
      if (judgeFirst) first = present ? 'PRESENT' : 'ABSENT'
      else second = present ? 'PRESENT' : 'ABSENT'
      if (!present) notes.push(`${lateIn ? lateNote : earlyOut ? earlyNote : `Stayed ${clock(stayed)} of ${clock(policy.halfDayMinutes)}`} - ${half} half absent`)
    }
    if (!(firstCovered && secondCovered)) {
      lateMinutes = late
      earlyMinutes = early
    }
  }
  // On duty by time (the user, 2026-12-16): a half the rules above judge present shows as on duty when the on-duty time
  // covers at least half of it (in 09:00, on duty 14:00-18:00: the morning present, the afternoon on duty); a half they
  // judge absent stays absent. Both are worked halves, paid the same.
  const duty = asked.filter((a) => a.kind === 'ON_DUTY')
  if (duty.length && working) {
    const whole = spanOf(day, plan.shift, timeZone, 'WHOLE')
    const mostly = (from: Date, to: Date) => coveredMs(duty, from, to) * 2 >= to.getTime() - from.getTime()
    if (first === 'PRESENT' && mostly(whole.start, whole.split)) first = 'ON_DUTY'
    if (second === 'PRESENT' && mostly(whole.split, whole.end)) second = 'ON_DUTY'
  }
  return {
    date: day,
    shiftId: plan.shift?.id ?? null,
    auto: { first, second },
    notes,
    firstIn,
    lastOut,
    punchCount: sorted.length,
    workedMinutes: Math.min(worked, 32_000),
    lateMinutes,
    earlyMinutes,
  }
}
type Computed = ReturnType<typeof computeDay>

// Internal import projection: callers have already applied Attendance setup Edit to these finite source employees.
// Uses the same work-date ownership and boundary/calculation functions, without saving attendance or applying pay.
export async function previewPunchDays(
  people: Person[],
  source: { employeeId: number | null; punchedAt: Date; rowNumber: number; conflict: boolean }[],
  additions: { employeeId: number | null; punchedAt: Date; direction: PunchDirection; device: string | null }[],
  lock: LockState,
  db?: DbClient,
) {
  const results: { employeeCode: string; employee: string; date: string; timezone: string; shift: string; inAt: string | null; outAt: string | null; outNextDay: boolean; workedMinutes: number | null; punchCount: number; status: 'READY' | 'REVIEW'; reason: string | null; locked: boolean; punches: { time: string; direction: PunchDirection | null; device: string | null }[]; evidenceKey: string }[] = []
  // Each person's rows grouped once: a file of 100,000 rows from a few thousand people must not be scanned per person.
  const byPerson = <T extends { employeeId: number | null }>(rows: T[]) => {
    const map = new Map<number, T[]>()
    for (const r of rows) if (r.employeeId !== null) { const list = map.get(r.employeeId); if (list) list.push(r); else map.set(r.employeeId, [r]) }
    return map
  }
  const sourceOf = byPerson(source), additionsOf = byPerson(additions)
  const matched = people.filter(p => sourceOf.has(p.id))
  for (let i = 0; i < matched.length; i += 50) {
    const batch = matched.slice(i, i + 50), ids = new Set(batch.map(p => p.id))
    let first = Infinity, last = -Infinity
    for (const person of batch) for (const r of sourceOf.get(person.id)!) {
      const day = localDay(r.punchedAt, person.timezone).getTime()
      if (day < first) first = day
      if (day > last) last = day
    }
    const from = addDays(new Date(first), -1), to = addDays(new Date(last), 1)
    const plans = await loadPlans(batch, from, to)
    const storedOf = byPerson(await daysRepository.listPunches([...ids], addDays(from, -1), addDays(to, 2), db))
    for (const person of batch) {
      const plan = plans.get(person.id)!
      const sourceRows = sourceOf.get(person.id)!
      // one row per punch (time + machine - two machines may read one tap at the same time, 2026-12-15): the saved ones,
      // then the file's new ones
      const machineKey = (r: { punchedAt: Date; device: string | null }) => `${r.punchedAt.getTime()}|${r.device === null ? '-' : `=${r.device}`}`
      const evidence = new Map((storedOf.get(person.id) ?? []).map(r => [machineKey(r), { punchedAt: r.punchedAt, direction: r.direction, device: r.device }]))
      for (const r of additionsOf.get(person.id) ?? []) if (!evidence.has(machineKey(r))) evidence.set(machineKey(r), r)
      const rows = [...evidence.values()]
      // each row's own time object, so a day's times lead back to their rows (punchesByDay keeps the objects it is given)
      const rowOf = new Map<Date, (typeof rows)[number]>(rows.map(r => [r.punchedAt, r]))
      const atTime = new Map<number, typeof rows>()
      for (const r of rows) { const list = atTime.get(r.punchedAt.getTime()); if (list) list.push(r); else atTime.set(r.punchedAt.getTime(), [r]) }
      const shown = (r: (typeof rows)[number] | undefined, t: Date) => ({ time: clockOf(t, person.timezone), direction: r?.direction ?? null, device: r?.device ?? null })
      const directions = directionsOf(rows)
      const days = eachDay(from, to)
      const byDay = punchesByDay(rows.map(r => r.punchedAt), days, plan, person.timezone, directions)
      const sourceDays = punchesByDay([...new Set(sourceRows.map(r => r.punchedAt.getTime()))].map(t => new Date(t)), days, plan, person.timezone, directions)
      for (const [key, sourceTimes] of sourceDays) {
        const day = new Date(`${key}T00:00:00Z`), ownPlan = plan.get(key)!
        const times = byDay.get(key) ?? []
        // the policy's punch window (2026-12-15): punches outside it are listed but never the day's in / out
        const window = punchWindowOf(ownPlan, day, person.timezone)
        const sorted = [...times].sort((a, b) => a.getTime() - b.getTime())
        const inside = sorted.filter(window.fits)
        const bounds = punchBoundaries(inside, directions)
        const conflict = sourceRows.some(r => r.conflict && sourceTimes.some(t => t.getTime() === r.punchedAt.getTime()))
        const first = inside.find(t => says(directions, t, 'IN'))
        const last = [...inside].reverse().find(t => says(directions, t, 'OUT'))
        const uncertain = conflict || bounds.unclear || !first || !last || !bounds.lastOut
        const reason = conflict ? 'Conflicting source rows' : !uncertain ? null : inside.length < sorted.length ? 'Punches outside the policy punch window are ignored' : sorted.some(t => says(directions, t, 'UNKNOWN')) ? 'No In or no Out after ignoring Unknown taps' : 'No In, or no Out after the first In'
        const computed = computeDay(day, ownPlan, times, person.timezone, directions)
        results.push({ employeeCode: person.employeeCode, employee: person.name, date: key, timezone: person.timezone, shift: ownPlan.shift.code, inAt: first ? clockOf(first, person.timezone) : null, outAt: last ? clockOf(last, person.timezone) : null, outNextDay: !!last && localDay(last, person.timezone).getTime() > day.getTime(), workedMinutes: uncertain ? null : computed.workedMinutes, punchCount: sorted.length, status: uncertain ? 'REVIEW' : 'READY', reason, locked: isLockedDay(day, lock), punches: sorted.slice(0, 100).map(t => shown(rowOf.get(t), t)), evidenceKey: sorted.map(t => `${t.getTime()}:${rowOf.get(t)?.direction}:${rowOf.get(t)?.device ?? ''}`).join('|') })
      }
      // Retain a visible review row for source punches outside every configured shift window; never lose them in preview.
      const owned = new Set([...sourceDays.values()].flat().map(t => t.getTime()))
      const outside = new Map<string, Date[]>()
      for (const r of sourceRows) if (!owned.has(r.punchedAt.getTime())) {
        const key = dayKey(localDay(r.punchedAt, person.timezone)), group = outside.get(key)
        if (group) { if (!group.some(t => t.getTime() === r.punchedAt.getTime())) group.push(r.punchedAt) } else outside.set(key, [r.punchedAt])
      }
      for (const [key, values] of outside) {
        const times = values.sort((a, b) => a.getTime() - b.getTime())
        const first = times.find(t => says(directions, t, 'IN')), last = [...times].reverse().find(t => says(directions, t, 'OUT'))
        const reads = times.flatMap(t => (atTime.get(t.getTime()) ?? [undefined]).map(r => ({ t, r })))
        results.push({ employeeCode: person.employeeCode, employee: person.name, date: key, timezone: person.timezone, shift: 'Unassigned', inAt: first ? clockOf(first, person.timezone) : null, outAt: last ? clockOf(last, person.timezone) : null, outNextDay: false, workedMinutes: null, punchCount: reads.length, status: 'REVIEW', reason: 'Outside configured shift window', locked: isLockedDay(new Date(`${key}T00:00:00Z`), lock), punches: reads.slice(0, 100).map(({ t, r }) => shown(r, t)), evidenceKey: reads.map(({ t, r }) => `${t.getTime()}:${r?.direction}:${r?.device ?? ''}`).join('|') })
      }

    }
  }
  return results.sort((a, b) => a.date.localeCompare(b.date) || a.employeeCode.localeCompare(b.employeeCode))
}


// "Attendance not tracked" (the user, 2026-11-27): someone who does not punch. On a day of theirs the working halves
// count present whatever the punches say - no punch is not absent, one punch is not a missed punch, and nothing is late
// or early (so the late rule never cuts them). A weekly off, a holiday and the off half of a half day stay what they
// are; approved leave / on duty and HR's correction of the day are put on top by `finish`, as on any day.
// (the month view shows this note calmly, not as a penalty: the same text is NOT_TRACKED_DAY_NOTE in the frontend's
// attendance labels.ts - change both together)
export const NOT_TRACKED_NOTE = 'Attendance not tracked - counted present'
function countPresent(c: Computed, plan: Plan) {
  if (plan.kind !== 'WORK') return
  if (isWorkingHalf(plan, 'FIRST')) c.auto.first = 'PRESENT'
  if (isWorkingHalf(plan, 'SECOND')) c.auto.second = 'PRESENT'
  c.lateMinutes = 0
  c.earlyMinutes = 0
  c.notes.length = 0
  c.notes.push(NOT_TRACKED_NOTE)
}

// The day as kept: HR's correction of a half wins over approved leave / requests, which win over the punches and the
// rules; the day overall from the two halves
function finish(employeeId: number, c: Computed, correction: Correction | undefined, covers: DayCover[]): daysRepository.DayRow {
  const { auto, notes, ...rest } = c
  const cover = (half: Half) => covers.find((x) => x.half === half)?.status
  const firstHalf = correction?.firstHalf ?? cover('FIRST') ?? auto.first
  const secondHalf = correction?.secondHalf ?? cover('SECOND') ?? auto.second
  return { employeeId, ...rest, status: dayStatusOf(firstHalf, secondHalf), firstHalf, secondHalf, autoStatus: dayStatusOf(auto.first, auto.second), note: notes.length ? notes.join('; ') : null }
}

// The late penalty: every Nth late day of an attendance month (late, its first half present) loses its first half -
// counted in date order, each day by its own policy's N. A late day is one in after the start but inside the late-in limit -
// later already loses the half by the in / out rule (the user, 2026-12-10)
// (a day whose first half is covered by leave or a request is not counted late - 2026-11-22)
// A day with its first half a holiday (worked from the second half) counts too - late after the second half's start - and
// loses its second half (the user, 2026-11-25: Holi morning off, in at 13:40 as the 3rd late = that afternoon absent)
function applyLatePenalty(days: { date: Date; plan: Plan; computed: Computed; covers: DayCover[] }[], startDay: number) {
  const counts = new Map<string, number>()
  for (const { date, plan, computed, covers } of days) {
    const half: 'first' | 'second' = plan.holidayHalf === 'FIRST' ? 'second' : 'first'
    if (computed.lateMinutes <= 0 || computed.auto[half] !== 'PRESENT' || covers.some((c) => c.half === (half === 'first' ? 'FIRST' : 'SECOND'))) continue
    const cycle = cycleOf(date, startDay)
    const month = monthKey(cycle.year, cycle.month)
    const n = (counts.get(month) ?? 0) + 1
    counts.set(month, n)
    const every = plan.policy.latesPerHalfDayCut
    if (every && n % every === 0) {
      computed.auto[half] = 'ABSENT'
      computed.notes.push(`${ordinal(n)} late this month - ${half} half absent`)
    }
  }
}
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`

// Works out again the days from..to (up to today) of these employees and keeps the results - whole attendance months,
// as the late penalty counts the month's lates in order (a day changed early in a month can move the later ones). The
// days of a locked month are left as they are.
export async function recompute(employeeIds: number[], fromDay: Date, toDay: Date, options?: { settleUntil?: Date; db?: DbClient; localToday?: Date }) {
  // The month locker uses its exclusive transaction for the final calculation + lock. Ordinary batches share
  // the state gate, so unrelated employees can still calculate concurrently. Never reuse a pre-lock snapshot.
  const ids = [...new Set(employeeIds)].sort((a, b) => a - b)
  const run = async (tx: DbClient, batch: number[]) => {
    await locksRepository.holdState(tx)
    const now = options?.localToday ?? today()
    const state = await loadLockState(tx)
    const firstCycle = cycleOf(fromDay, state.startDay)
    const lastCycle = cycleOf(toDay, state.startDay)
    const from = cycleRange(firstCycle.year, firstCycle.month, state.startDay).from
    const monthEnd = cycleRange(lastCycle.year, lastCycle.month, state.startDay).to
    const last = monthEnd < now ? monthEnd : now
    if (from > last || !openRanges(from, last, state).length) return
    const shared = await loadSharedPlanData(addDays(from, -1), addDays(last, 1), tx)
    await recomputeBatch(tx, batch, from, last, now, options?.settleUntil ?? addDays(now, -1), state, shared)
  }
  for (let i = 0; i < ids.length; i += RECOMPUTE_BATCH) {
    const batch = ids.slice(i, i + RECOMPUTE_BATCH)
    if (options?.db) await run(options.db, batch)
    else await prisma.$transaction(tx => run(tx, batch), { timeout: 120_000 })
  }
}

const RECOMPUTE_BATCH = 500

// Works out again the attendance months of these dates (up to today) for the employees whose days of that month are
// already worked out (`employeeIds`: only among them) - when a holiday or someone's holiday list changes (2026-11-24).
// Months never worked out (before attendance started) stay so - a past holiday never fills them with absent days.
export async function reworkWorkedOut(dates: Date[], employeeIds?: number[]) {
  const now = today()
  const state = await loadLockState()
  const months = new Map<string, { from: Date; to: Date }>()
  for (const date of dates.filter((d) => d <= now)) {
    const cycle = cycleOf(date, state.startDay)
    months.set(monthKey(cycle.year, cycle.month), cycleRange(cycle.year, cycle.month, state.startDay))
  }
  for (const { from, to } of months.values()) {
    if (employeeIds && !employeeIds.length) return
    const ids = await daysRepository.listEmployeeIdsWithDays(from, to, employeeIds)
    await recompute(ids, from, to)
  }
}

// After someone's holiday list changed from a date: the holidays' dates since then are worked out again for them
export async function reworkHolidayDates(employeeIds: number[], from: Date) {
  if (!employeeIds.length || from > today()) return
  const holidays = await daysRepository.listHolidays(from, today())
  await reworkWorkedOut(
    holidays.map((h) => h.date),
    employeeIds,
  )
}

// A time asked for that is not approved (yet): a dry run counts it with the approved ones - what a request would do to
// its day, shown before it is sent and to its approver (2026-12-16)
export type TrialTime = AskedTime & { employeeId: number; date: Date }

// The days from..last of these employees worked out - not saved. One calculation for the real run (recomputeBatch saves
// its rows) and for a dry run (`trial`: a time not approved yet, counted as if it were).
async function workOutBatch(tx: DbClient, batch: number[], from: Date, last: Date, now: Date, settleUntil: Date, state: LockState, shared: SharedPlanData, trial?: TrialTime) {
  {
    const people = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: batch, from, to: last }, tx)
    if (!people.length) return null
    const ids = people.map((p) => p.id)
    const plans = await loadPlans(people, addDays(from, -1), addDays(last, 1), { shared, db: tx })
    const yesterday = addDays(now, -1)
    const existingWindowFrom = from > addDays(settleUntil, 1) ? from : addDays(settleUntil, 1)
    const loadExisting = settleUntil < yesterday && existingWindowFrom <= yesterday
    const [punches, corrections, covers, exemptions, snapshots, timeRequests] = await Promise.all([
      daysRepository.listPunches(ids, new Date(from.getTime() - 2 * DAY_MS), new Date(last.getTime() + 3 * DAY_MS), tx),
      daysRepository.listCorrections(ids, from, last, tx),
      loadCovers(ids, from, last, { db: tx }),
      // whose attendance is not tracked on which days (2026-11-27)
      daysRepository.listExemptions(ids, from, last, tx),
      daysRepository.listDaySnapshots(ids, from, last, tx),
      // the approved time of regularization / on-duty requests by time - it joins each day's punches (2026-12-16)
      daysRepository.listTimeRegularizations(ids, from, last, tx),
    ])
    const askedByDay = new Map<string, AskedTime[]>()
    for (const r of trial ? [...timeRequests, trial] : timeRequests) {
      const key = `${r.employeeId}:${dayKey(r.date)}`
      const list = askedByDay.get(key)
      const time = { kind: r.kind, fromAt: r.fromAt, toAt: r.toAt }
      if (list) list.push(time)
      else askedByDay.set(key, [time])
    }
    const existingSet = new Set(loadExisting ? snapshots.filter((k) => k.date >= existingWindowFrom && k.date <= yesterday).map((k) => `${k.employeeId}:${dayKey(k.date)}`) : [])
    const punchesByEmp = new Map<number, typeof punches>()
    for (const p of punches) {
      if (p.employeeId === null) continue
      const list = punchesByEmp.get(p.employeeId)
      if (list) list.push(p)
      else punchesByEmp.set(p.employeeId, [p])
    }
    const correctionsByEmp = new Map<number, Map<string, Correction>>()
    for (const c of corrections) {
      const map = correctionsByEmp.get(c.employeeId) ?? new Map<string, Correction>()
      map.set(dayKey(c.date), { firstHalf: c.firstHalf, secondHalf: c.secondHalf })
      correctionsByEmp.set(c.employeeId, map)
    }
    const exemptionsByEmp = new Map<number, typeof exemptions>()
    for (const e of exemptions) {
      const list = exemptionsByEmp.get(e.employeeId)
      if (list) list.push(e)
      else exemptionsByEmp.set(e.employeeId, [e])
    }
    const batchRows: daysRepository.DayRow[] = []
    for (const person of people) {
      const start = person.dateOfJoining > from ? person.dateOfJoining : from
      const end = person.dateOfLeaving && person.dateOfLeaving < last ? person.dateOfLeaving : last
      if (start <= end) {
        const plan = plans.get(person.id)!
        const ownRows = punchesByEmp.get(person.id) ?? []
        const own = ownRows.map(p => p.punchedAt)
        const directions = directionsOf(ownRows)
        const byDay = punchesByDay(own, eachDay(addDays(start, -1), addDays(end, 1)), plan, person.timezone, directions)
        const correctionOf = correctionsByEmp.get(person.id) ?? new Map<string, Correction>()
        const untracked = exemptionsByEmp.get(person.id) ?? []
        const notTracked = (day: Date) => untracked.some((e) => e.fromDate <= day && (!e.toDate || e.toDate >= day))
        const computed: { date: Date; plan: Plan; computed: Computed; covers: DayCover[] }[] = []
        for (const day of eachDay(start, end)) {
          const key = dayKey(day)
          const dayPlan = plan.get(key)!
          const dayPunches = byDay.get(key) ?? []
          const dayCovers = workingCovers(dayPlan, covers.get(`${person.id}:${key}`))
          const dayAsked = askedByDay.get(`${person.id}:${key}`) ?? []
          const free = notTracked(day)
          // today: only once someone has punched (or off day / holiday / correction / cover / approved time / exemption).
          // before 04:00 IST during intraday refresh: never settle an unpunched yesterday as absent prematurely.
          const unsettledWindow = day.getTime() === now.getTime() || (day > settleUntil && !existingSet.has(`${person.id}:${key}`))
          if (unsettledWindow && !dayPunches.length && dayPlan.kind === 'WORK' && !correctionOf.has(key) && !dayCovers.length && !dayAsked.length && !free) continue
          const result = computeDay(day, dayPlan, dayPunches, person.timezone, directions, dayCovers, dayAsked)
          if (free) countPresent(result, dayPlan)
          computed.push({ date: day, plan: dayPlan, computed: result, covers: dayCovers })
        }
        applyLatePenalty(computed, state.startDay)
        for (const c of computed) if (!isLockedDay(c.date, state)) batchRows.push(finish(person.id, c.computed, correctionOf.get(dayKey(c.date)), c.covers))
      }
    }
    return { ids, batchRows, snapshots }
  }
}

async function recomputeBatch(tx: DbClient, batch: number[], from: Date, last: Date, now: Date, settleUntil: Date, state: LockState, shared: SharedPlanData) {
  {
    await daysRepository.lockEmployees(batch, tx)
    const worked = await workOutBatch(tx, batch, from, last, now, settleUntil, state, shared)
    if (!worked) return
    const { ids, batchRows, snapshots } = worked
    const snapshotsByEmp = new Map<number, daysRepository.DayRow[]>()
    for (const s of snapshots) {
      const list = snapshotsByEmp.get(s.employeeId)
      if (list) list.push(s)
      else snapshotsByEmp.set(s.employeeId, [s])
    }
    const batchByEmp = new Map<number, daysRepository.DayRow[]>()
    for (const r of batchRows) {
      const list = batchByEmp.get(r.employeeId)
      if (list) list.push(r)
      else batchByEmp.set(r.employeeId, [r])
    }
    // only replace employees whose computed days in the open range actually changed (avoids bulk WAL/lock churn)
    for (const range of openRanges(from, last, state)) {
      const changedIds: number[] = []
      const changedSet = new Set<number>()
      for (const id of ids) {
        const stored = (snapshotsByEmp.get(id) ?? []).filter((r) => r.date >= range.from && r.date <= range.to)
        const next = (batchByEmp.get(id) ?? []).filter((r) => r.date >= range.from && r.date <= range.to)
        if (!sameDayRows(stored, next)) {
          changedIds.push(id)
          changedSet.add(id)
        }
      }
      if (changedIds.length) {
        await daysRepository.replaceBatchDays(
          changedIds,
          range.from,
          range.to,
          batchRows.filter((r) => changedSet.has(r.employeeId) && r.date >= range.from && r.date <= range.to),
          tx,
        )
      }
    }
  }
}

function sameDayRows(a: daysRepository.DayRow[], b: daysRepository.DayRow[]) {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!
    const y = b[i]!
    if (
      x.date.getTime() !== y.date.getTime() ||
      x.shiftId !== y.shiftId ||
      x.status !== y.status ||
      x.firstHalf !== y.firstHalf ||
      x.secondHalf !== y.secondHalf ||
      x.autoStatus !== y.autoStatus ||
      (x.firstIn?.getTime() ?? null) !== (y.firstIn?.getTime() ?? null) ||
      (x.lastOut?.getTime() ?? null) !== (y.lastOut?.getTime() ?? null) ||
      x.punchCount !== y.punchCount ||
      x.workedMinutes !== y.workedMinutes ||
      x.lateMinutes !== y.lateMinutes ||
      x.earlyMinutes !== y.earlyMinutes ||
      x.note !== y.note
    ) {
      return false
    }
  }
  return true
}

// The parts of from..to outside locked months
function openRanges(from: Date, to: Date, state: LockState) {
  const ranges: { from: Date; to: Date }[] = []
  let day = from
  while (day <= to) {
    const cycle = cycleOf(day, state.startDay)
    const end = cycleRange(cycle.year, cycle.month, state.startDay).to
    const until = end < to ? end : to
    if (!state.locked.has(monthKey(cycle.year, cycle.month))) {
      const previous = ranges.at(-1)
      if (previous && addDays(previous.to, 1).getTime() === day.getTime()) previous.to = until
      else ranges.push({ from: day, to: until })
    }
    day = addDays(until, 1)
  }
  return ranges
}

function istHourNow(at = new Date()) {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(at))
}

// The worker, every night: everyone's yesterday (an absent day is written once the day is over)
export async function closeDay(day: Date) {
  const people = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, from: day, to: day })
  await recompute(
    people.map((p) => p.id),
    day,
    day,
  )
  return `${people.length} employees' ${dayKey(day)} worked out`
}

// At 04:00 IST (and on catch-up after worker downtime): settle yesterday plus any missed open days since the last
// successful close (capped at 62 days so ancient pre-HRMS empty months are never backfilled).
// `scope`: whose days - everyone for the worker. Only a test passes another (its own company): the test database is never
// wiped, so "everyone" there is tens of thousands of made-up employees and a group-wide run outlasts any test's time
// limit (2026-12-17 - 22,000 people, 45 batches, over a minute even with nothing to change).
export async function closeOpenDays(scope: DataScope = SYSTEM_SCOPE) {
  const now = today()
  const yesterday = addDays(now, -1)
  const state = await loadLockState()
  const lastOk = await daysRepository.findLastSuccessfulJobRun('attendance.closeYesterday')
  const floor = addDays(yesterday, -62)
  let fromDay = yesterday
  if (lastOk) {
    const lastClosedDay = addDays(localDay(lastOk, 'Asia/Kolkata'), -1)
    fromDay = lastClosedDay < yesterday ? addDays(lastClosedDay, 1) : yesterday
    if (fromDay < floor) fromDay = floor
  }
  const firstCycle = cycleOf(fromDay, state.startDay)
  const cycleFrom = cycleRange(firstCycle.year, firstCycle.month, state.startDay).from
  const people = await employeesService.listAttendancePeople({ scope, from: cycleFrom, to: yesterday })
  await recompute(
    people.map((p) => p.id),
    fromDay,
    yesterday,
  )
  return `${people.length} employees' ${dayKey(fromDay)}..${dayKey(yesterday)} worked out`
}

// Every 2 hours: refresh intraday punch, leave, and correction data while keeping today "Not in yet" and
// respecting the 04:00 IST cutoff for yesterday before settling unpunched employees absent.
// `scope`: whose days - everyone for the worker; a test passes its own company (see closeOpenDays).
export async function refreshRecentOpenDays(referenceAt = new Date(), scope: DataScope = SYSTEM_SCOPE) {
  const now = today()
  const yesterday = addDays(now, -1)
  const beforeCutoff = istHourNow(referenceAt) < 4
  const settleUntil = beforeCutoff ? addDays(now, -2) : yesterday
  let people: Person[]
  if (beforeCutoff) {
    const candidateIds = await daysRepository.listIntradayCandidateIds(yesterday, now)
    people = candidateIds.length ? await employeesService.listAttendancePeople({ scope, ids: candidateIds, from: yesterday, to: now }) : []
  } else {
    people = await employeesService.listAttendancePeople({ scope, from: yesterday, to: now })
  }
  await recompute(
    people.map((p) => p.id),
    yesterday,
    now,
    { settleUntil },
  )
  return `${people.length} employees' open days refreshed`
}

// Sync newly added, onboarded, imported, or date-updated employees across open unlocked cycles without backfilling
// historical pre-HRMS empty months.
export async function syncEmployeeEmploymentBatch(entries: { id: number; dateOfJoining: Date; dateOfLeaving?: Date | null }[]) {
  const now = today()
  if (!entries.length) return
  const state = await loadLockState()
  const cur = cycleOf(now, state.startDay)
  const curRange = cycleRange(cur.year, cur.month, state.startDay)
  const prev = cycleOf(addDays(curRange.from, -1), state.startDay)
  const prevRange = cycleRange(prev.year, prev.month, state.startDay)
  const prevUnlocked = !state.locked.has(monthKey(prev.year, prev.month))
  const prevIds = new Set<number>()
  const curIds = new Set<number>()
  for (const entry of entries) {
    if (entry.dateOfJoining > now) continue
    const touchedPrev =
      prevUnlocked &&
      ((entry.dateOfJoining >= prevRange.from && entry.dateOfJoining < curRange.from) ||
        (entry.dateOfLeaving != null && entry.dateOfLeaving >= prevRange.from && entry.dateOfLeaving < curRange.from))
    if (touchedPrev) {
      prevIds.add(entry.id)
    } else if (!entry.dateOfLeaving || entry.dateOfLeaving >= curRange.from) {
      curIds.add(entry.id)
    }
  }
  if (prevIds.size) await recompute([...prevIds], prevRange.from, now)
  if (curIds.size) await recompute([...curIds], curRange.from, now)
}

export async function syncEmployeeEmployment(employeeIds: number[], fromDate: Date, toDate?: Date | null) {
  await syncEmployeeEmploymentBatch([...new Set(employeeIds)].map((id) => ({ id, dateOfJoining: fromDate, dateOfLeaving: toDate ?? null })))
}

// Ensure open unlocked attendance days in a settlement's pay period up to min(leavingDate, yesterday) are computed.
export async function syncSettlementDays(employeeId: number, periodFrom: Date, leavingDate: Date) {
  const yesterday = addDays(today(), -1)
  const targetEnd = leavingDate < yesterday ? leavingDate : yesterday
  if (periodFrom > targetEnd) return
  await recompute([employeeId], periodFrom, targetEnd)
}

// --- reading ---

const STATUS_CODE: Record<DayStatus, string> = { PRESENT: 'P', HALF_DAY: 'HD', ABSENT: 'A', WEEKLY_OFF: 'WO', HOLIDAY: 'H', MISSED_PUNCH: 'MP', LEAVE: 'L', ON_DUTY: 'OD' }

// An attendance month's days (26th to 25th with RML's start day) and whether it is locked
export async function monthRange(year: number, month: number) {
  const state = await loadLockState()
  return { ...cycleRange(year, month, state.startDay), locked: state.locked.has(monthKey(year, month)) }
}

type DayResult = Awaited<ReturnType<typeof daysRepository.listDays>>[number]

// One day for the API: the result if worked out, else what is planned (a future day, today before the first punch)
function dayView(
  day: Date,
  person: Person,
  plan: Plan | undefined,
  row: DayResult | undefined,
  correction: { firstHalf: DayStatus | null; secondHalf: DayStatus | null; reason: string; updatedAt: Date; updatedById: number } | undefined,
  dayCovers?: DayCover[],
  regularized?: Half[],
) {
  const employed = day >= person.dateOfJoining && (!person.dateOfLeaving || day <= person.dateOfLeaving)
  const shift = row?.shift ?? (plan?.shift ? { id: plan.shift.id, code: plan.shift.code, name: plan.shift.name } : null)
  return {
    date: day,
    employed,
    status: row?.status ?? null,
    // each half (2026-11-22)
    firstHalf: row?.firstHalf ?? null,
    secondHalf: row?.secondHalf ?? null,
    autoStatus: row?.autoStatus ?? null,
    // what the day is meant to be: a working day, a weekly off or a holiday (and whether the roster set it)
    planned: plan?.kind ?? null,
    holiday: plan?.holiday ?? null,
    rostered: plan?.rostered ?? false,
    // the schedule pattern the day comes from (2026-11-23)
    pattern: plan?.pattern ?? null,
    // only the first half is worked that day (e.g. Saturday)
    halfDay: plan?.halfDay ?? false,
    // the half that is a holiday on a half-day holiday (2026-11-24) - `holiday` names it
    holidayHalf: plan?.holidayHalf ?? null,
    // the rules the day is judged by, and why a rule made a half absent (2026-11-22)
    policy: plan ? { id: plan.policy.id, name: plan.policy.name, earlyInLimitMinutes: plan.policy.earlyInLimitMinutes, lateInLimitMinutes: plan.policy.lateInLimitMinutes, earlyOutLimitMinutes: plan.policy.earlyOutLimitMinutes, lateOutLimitMinutes: plan.policy.lateOutLimitMinutes } : null,
    note: row?.note ?? null,
    shift,
    inAt: row?.firstIn ? clockOf(row.firstIn, person.timezone) : null,
    outAt: row?.lastOut ? clockOf(row.lastOut, person.timezone) : null,
    punchCount: row?.punchCount ?? 0,
    workedMinutes: row?.workedMinutes ?? 0,
    lateMinutes: row?.lateMinutes ?? 0,
    earlyMinutes: row?.earlyMinutes ?? 0,
    correction: correction ? { firstHalf: correction.firstHalf, secondHalf: correction.secondHalf, reason: correction.reason, at: correction.updatedAt, byId: correction.updatedById } : null,
    // approved leave / regularization / on duty on its working halves (2026-11-22) - also for days to come
    covers: employed ? workingCovers(plan, dayCovers).map((c) => ({ half: c.half, status: c.status, code: c.code, label: c.label })) : [],
    // the halves present by an approved regularization, not by the punches (2026-12-16 - the month views; else empty)
    regularized: employed ? (regularized ?? []) : [],
  }
}
type DayView = ReturnType<typeof dayView>

// The totals count in halves (2026-11-22): a Saturday present + off is 0.5 present and 0.5 weekly off
function totalsOf(days: DayView[]) {
  const halves = days.flatMap((d) => (d.firstHalf && d.secondHalf ? [d.firstHalf, d.secondHalf] : []))
  const count = (status: DayStatus) => halves.filter((h) => h === status).length / 2
  return {
    present: count('PRESENT'),
    // the days with one half present and the other absent
    halfDay: days.filter((d) => d.status === 'HALF_DAY').length,
    absent: count('ABSENT'),
    missedPunch: count('MISSED_PUNCH'),
    // in days, halves counting 0.5 (2026-11-22)
    leave: count('LEAVE'),
    onDuty: count('ON_DUTY'),
    weeklyOff: count('WEEKLY_OFF'),
    holiday: count('HOLIDAY'),
    late: days.filter((d) => d.lateMinutes > 0 && (d.status === 'PRESENT' || d.status === 'HALF_DAY')).length,
    workedMinutes: days.reduce((t, d) => t + d.workedMinutes, 0),
  }
}

// One employee's month: every day (worked out, or planned), the totals and who corrected which day
async function monthOf(person: Person, year: number, month: number) {
  const { from, to, locked } = await monthRange(year, month)
  const [rows, corrections, plans, covers] = await Promise.all([
    daysRepository.listDays([person.id], from, to),
    daysRepository.listCorrections([person.id], from, to),
    loadPlans([person], from, to),
    loadCovers([person.id], from, to),
  ])
  const rowOf = new Map(rows.map((r) => [dayKey(r.date), r]))
  const correctionOf = new Map(corrections.map((c) => [dayKey(c.date), c]))
  const regularized = await regularizedHalves(person, from, to, rows, corrections, covers)
  const days = eachDay(from, to).map((day) =>
    dayView(day, person, plans.get(person.id)?.get(dayKey(day)), rowOf.get(dayKey(day)), correctionOf.get(dayKey(day)), covers.get(`${person.id}:${dayKey(day)}`), regularized.get(dayKey(day))),
  )
  const people = await employeesService.lookupPeople(days.map((d) => d.correction?.byId))
  return {
    employee: { employeeCode: person.employeeCode, name: person.name, department: person.department?.name ?? null, designation: person.designation?.name ?? null, company: person.company.code },
    year,
    month,
    // the attendance month's first and last day, and whether it is locked (2026-11-22)
    from,
    to,
    locked,
    days: days.map(({ correction, ...d }) => ({ ...d, correction: correction && { firstHalf: correction.firstHalf, secondHalf: correction.secondHalf, reason: correction.reason, at: correction.at, by: people(correction.byId) } })),
    totals: totalsOf(days.filter((d) => d.employed)),
  }
}

// One employee's day (the home page's "today")
export async function getDayOf(person: Person, date: Date) {
  const [rows, corrections, plans, covers, exemptions] = await Promise.all([
    daysRepository.listDays([person.id], date, date),
    daysRepository.listCorrections([person.id], date, date),
    loadPlans([person], date, date),
    loadCovers([person.id], date, date),
    daysRepository.listExemptions([person.id], date, date),
  ])
  const plan = plans.get(person.id)?.get(dayKey(date))
  const { correction, ...view } = dayView(date, person, plan, rows[0], corrections[0], covers.get(`${person.id}:${dayKey(date)}`))
  // when the day's working part runs (the home page's day card, 2026-11-27): a night shift ends the next day, a day of one
  // half only runs to / from its split - as the punches are judged (spanOf); null on a weekly off or holiday
  const span = plan?.kind === 'WORK' ? spanOf(date, plan.shift, person.timezone, partOf(plan)) : null
  const shiftHours = span && { start: clockOf(span.start, person.timezone), end: clockOf(span.end, person.timezone), startsAt: span.start, endsAt: span.end }
  // their attendance is not tracked on this day (2026-11-27) - known before the day is worked out, so the day card never
  // tells someone who does not punch that no punch has arrived
  return { ...view, corrected: !!correction, shiftHours, notTracked: exemptions.length > 0 }
}

export async function getMyMonth(viewer: CurrentUser, { year, month }: { year: number; month: number }) {
  return monthOf(await getVisiblePerson(viewer, viewer.employeeCode), year, month)
}

// `canCorrect`: the viewer's Attendance Edit covers the employee (the day correction - 2026-11-23, the review: the button
// showed for anyone with Attendance Edit somewhere, and saving failed)
export async function getEmployeeMonth(viewer: CurrentUser, { employeeCode, year, month }: z.infer<typeof employeeMonthInput>) {
  const person = await getVisiblePerson(viewer, employeeCode)
  return { ...(await monthOf(person, year, month)), canCorrect: hasLevelAt(viewer, 'ATTENDANCE', placementOf(person), 'WRITE') }
}

// The day's board: everyone in the scope on that date - in / late / not in yet / absent / off - with the counts
// One page of the people when both are given (the day board, the muster - 2026-11-27); everyone otherwise
function pageOf<T>(all: T[], page: number | undefined, pageSize: number | undefined) {
  if (page === undefined || pageSize === undefined) return all
  return all.slice((page - 1) * pageSize, page * pageSize)
}

function optionsOf(people: Person[]) {
  return {
    companies: [...new Map(people.map((p) => [p.companyId, { id: p.companyId, name: p.company.code }])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    plants: [...new Map(people.map((p) => [p.plantId, { id: p.plantId, companyId: p.companyId, name: p.plant.name }])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    departments: [...new Map(people.filter((p) => p.departmentId !== null).map((p) => [p.departmentId!, { id: p.departmentId!, name: p.department?.name ?? 'Department' }])).values()].sort((a, b) => a.name.localeCompare(b.name)),
  }
}

function hasOrgFilter(filter: Omit<PeopleFilter, 'scope'>) {
  return Boolean(
    filter.salesGroup ||
      filter.companyIds?.length ||
      filter.plantIds?.length ||
      filter.workLocationIds?.length ||
      filter.departmentIds?.length ||
      filter.search?.trim(),
  )
}

type BoardStateFilter = z.infer<typeof boardStateFilterSchema>

function summarizeBoardItems<T extends { planned: string | null; punchCount: number; inAt: string | null; outAt: string | null; lateMinutes: number; state: string; firstHalf: DayStatus | null; secondHalf: DayStatus | null; status: DayStatus | null; covers: { status: string }[]; correction: unknown }>(
  list: T[],
  isToday: boolean,
) {
  const count = (fn: (i: T) => boolean) => list.filter(fn).length
  return {
    total: list.length,
    in: count((i) => i.punchCount > 0 && i.planned === 'WORK'),
    atWork: count((i) => isToday && i.planned === 'WORK' && !!i.inAt && !i.outAt),
    late: count((i) => i.lateMinutes > 0),
    notIn: count((i) => i.state === 'NOT_IN'),
    absent: count((i) => i.state === 'ABSENT'),
    missedPunch: count((i) => i.state === 'MISSED_PUNCH'),
    halfDay: count((i) => i.state === 'HALF_DAY'),
    off: count((i) => i.state === 'WEEKLY_OFF' || i.state === 'HOLIDAY'),
    // on leave / on duty for a half or the whole day (2026-11-22)
    leave: count((i) => i.firstHalf === 'LEAVE' || i.secondHalf === 'LEAVE' || (!i.status && i.covers.some((c) => c.status === 'LEAVE'))),
    onDuty: count((i) => i.firstHalf === 'ON_DUTY' || i.secondHalf === 'ON_DUTY' || (!i.status && i.covers.some((c) => c.status === 'ON_DUTY'))),
    corrected: count((i) => !!i.correction),
  }
}

function matchesBoardState(
  i: { planned: string | null; punchCount: number; inAt: string | null; outAt: string | null; lateMinutes: number; state: string; firstHalf: DayStatus | null; secondHalf: DayStatus | null; status: DayStatus | null; covers: { status: string }[]; correction: unknown },
  state: BoardStateFilter,
  isToday: boolean,
) {
  switch (state) {
    case 'IN': return i.punchCount > 0 && i.planned === 'WORK'
    case 'AT_WORK': return isToday && i.planned === 'WORK' && !!i.inAt && !i.outAt
    case 'LATE': return i.lateMinutes > 0
    case 'NOT_IN': return i.state === 'NOT_IN'
    case 'ABSENT': return i.state === 'ABSENT'
    case 'MISSED_PUNCH': return i.state === 'MISSED_PUNCH'
    case 'HALF_DAY': return i.state === 'HALF_DAY'
    case 'OFF': return i.state === 'WEEKLY_OFF' || i.state === 'HOLIDAY'
    case 'LEAVE': return i.firstHalf === 'LEAVE' || i.secondHalf === 'LEAVE' || (!i.status && i.covers.some((c) => c.status === 'LEAVE'))
    case 'ON_DUTY': return i.firstHalf === 'ON_DUTY' || i.secondHalf === 'ON_DUTY' || (!i.status && i.covers.some((c) => c.status === 'ON_DUTY'))
    case 'CORRECTED': return !!i.correction
  }
}

// The day board. The summary and breakdown always count everyone matching the org/search filters; `items` is filtered by
// optional `state` and paged when `page` / `pageSize` are given (`total`: matching `state` if given, else everyone).
export async function getBoard(viewer: CurrentUser, { date, page, pageSize, state, ...filter }: z.infer<typeof boardInput>) {
  const [people, scopedPeople] = await Promise.all([
    peopleInScope(viewer, filter, date, date),
    hasOrgFilter(filter) ? peopleInScope(viewer, { scope: filter.scope }, date, date) : Promise.resolve(null),
  ])
  const ids = people.map((p) => p.id)
  const [rows, corrections, plans, covers] = await Promise.all([
    daysRepository.listDays(ids, date, date),
    daysRepository.listCorrections(ids, date, date),
    loadPlans(people, date, date),
    loadCovers(ids, date, date),
  ])
  const isToday = date.getTime() === today().getTime()
  const items = people.map((person) => {
    const plan = plans.get(person.id)?.get(dayKey(date))
    const view = dayView(
      date,
      person,
      plan,
      rows.find((r) => r.employeeId === person.id),
      corrections.find((c) => c.employeeId === person.id),
      covers.get(`${person.id}:${dayKey(date)}`),
    )
    // today (or a day to come - 2026-11-23: shown as absent before), a working day with no punch yet is "not in yet" -
    // unless leave / on duty covers it (2026-11-22)
    const covered = view.covers.find((c) => c.status !== 'PRESENT')?.status
    const dayState = view.status ?? (view.planned === 'WORK' ? (covered ?? (date >= today() ? 'NOT_IN' : 'ABSENT')) : view.planned === 'HOLIDAY' ? 'HOLIDAY' : 'WEEKLY_OFF')
    return {
      employeeCode: person.employeeCode,
      name: person.name,
      salesClassification: employeesSchemas.SALES_CLASSIFICATION_LABEL[person.salesClassification ?? 'NONE'],
      companyId: person.companyId,
      company: person.company.code,
      plantId: person.plantId,
      plant: person.plant.name,
      departmentId: person.departmentId,
      department: person.department?.name ?? null,
      designation: person.designation?.name ?? null,
      shiftWindow: plan?.shift ? { startMinute: plan.shift.startMinute, endMinute: plan.shift.endMinute, breakMinutes: plan.shift.breakMinutes } : null,
      state: dayState,
      ...view,
      correction: view.correction ? { firstHalf: view.correction.firstHalf, secondHalf: view.correction.secondHalf, reason: view.correction.reason } : null,
    }
  })
  const groupItems = <K extends string | number>(keyOf: (i: (typeof items)[number]) => K | null, build: (i: (typeof items)[number], list: typeof items) => Record<string, unknown>) => {
    const buckets = new Map<K, typeof items>()
    for (const item of items) {
      const k = keyOf(item)
      if (k === null) continue
      const list = buckets.get(k)
      if (list) list.push(item)
      else buckets.set(k, [item])
    }
    return [...buckets.values()].map((list) => ({ ...build(list[0]!, list), ...summarizeBoardItems(list, isToday) })).sort((a, b) => b.total - a.total)
  }
  const summary = summarizeBoardItems(items, isToday)
  const breakdown = {
    companies: groupItems((i) => i.companyId, (first) => ({ id: first.companyId, name: first.company })) as ({ id: number; name: string } & typeof summary)[],
    plants: groupItems((i) => i.plantId, (first) => ({ id: first.plantId, companyId: first.companyId, companyName: first.company, name: first.plant })) as ({ id: number; companyId: number; companyName: string; name: string } & typeof summary)[],
    departments: groupItems((i) => i.departmentId ?? -1, (first) => ({ id: first.departmentId, name: first.department ?? 'No department' })) as ({ id: number | null; name: string } & typeof summary)[],
  }
  const filteredItems = state ? items.filter((i) => matchesBoardState(i, state, isToday)) : items
  return {
    date,
    isToday,
    items: pageOf(filteredItems, page, pageSize),
    total: filteredItems.length,
    summary,
    breakdown,
    options: optionsOf(scopedPeople ?? people),
  }
}

// The monthly muster: every employee in the scope x every day of the month (a code per day), with the totals
// (one page of the people when `page` / `pageSize` are given - only their days are worked out; `total`: everyone)
export async function getMuster(viewer: CurrentUser, { year, month, page, pageSize, ...filter }: z.infer<typeof musterInput>) {
  const { from, to, locked } = await monthRange(year, month)
  const [everyone, scopedPeople] = await Promise.all([
    peopleInScope(viewer, filter, from, to),
    hasOrgFilter(filter) ? peopleInScope(viewer, { scope: filter.scope }, from, to) : Promise.resolve(null),
  ])
  return musterOfPeople({ year, month, from, to, locked, everyone, optionsPeople: scopedPeople ?? everyone, page, pageSize })
}

// The lock review (the user, 2026-12-18): who in a month has a mark on a day (missed punch, absent, late, leave, on duty,
// HR's correction) - matched against the people the review lists; and the month's sessions counted by status
export const employeeIdsWith = (mark: daysRepository.MonthMark, from: Date, to: Date) => daysRepository.listEmployeeIdsWith(mark, from, to)
export const countHalvesByEmployee = (from: Date, to: Date) => daysRepository.countHalvesByEmployee(from, to)

// The month muster of these people (`everyone` - already limited by whoever asks: the muster's scope, or the lock review's
// Payroll month lock - 2026-12-18), one page of them worked out; `optionsPeople`: whom the filter lists offer. ONE copy of
// the muster's rows and cells - the registers read the same codes.
export async function musterOfPeople({ year, month, from, to, locked, everyone, optionsPeople, page, pageSize }: {
  year: number; month: number; from: Date; to: Date; locked: boolean; everyone: Person[]; optionsPeople: Person[]; page?: number; pageSize?: number
}) {
  const people = pageOf(everyone, page, pageSize)
  const ids = people.map((p) => p.id)
  const [rows, corrections, plans, covers] = await Promise.all([
    daysRepository.listDays(ids, from, to),
    daysRepository.listCorrections(ids, from, to),
    loadPlans(people, from, to),
    loadCovers(ids, from, to),
  ])
  const rowOf = new Map(rows.map((r) => [`${r.employeeId}:${dayKey(r.date)}`, r]))
  const correctionOf = new Map(corrections.map((c) => [`${c.employeeId}:${dayKey(c.date)}`, c]))
  const days = eachDay(from, to)
  const now = today()
  return {
    year,
    month,
    from,
    to,
    locked,
    days,
    total: everyone.length,
    options: optionsOf(optionsPeople),
    rows: people.map((person) => {
      const views = days.map((day) => {
        const key = `${person.id}:${dayKey(day)}`
        return dayView(day, person, plans.get(person.id)?.get(dayKey(day)), rowOf.get(key), correctionOf.get(key), covers.get(key))
      })
      return {
        employeeCode: person.employeeCode,
        name: person.name,
        salesClassification: employeesSchemas.SALES_CLASSIFICATION_LABEL[person.salesClassification ?? 'NONE'],
        company: person.company.code,
        plant: person.plant.name,
        department: person.department?.name ?? null,
        // one code per day: P, A, MP, WO, H, OD, a leave type's code (CL) - or the two halves when they differ ("P/WO" a
        // Saturday, "P/A" a half day, "CL/P"); '' = not worked out yet / not employed (a day to come on leave / duty shows
        // it). `unsettled` marks past employed working days with no computed result or leave/OD cover.
        cells: views.map((v) => {
          const shown = v.employed && v.firstHalf && v.secondHalf
          const codeOf = (status: DayStatus, half: Half) => (status === 'LEAVE' ? (v.covers.find((c) => c.half === half && c.status === 'LEAVE')?.code ?? 'L') : STATUS_CODE[status])
          const ahead = (half: Half) => v.covers.find((c) => c.half === half && c.status !== 'PRESENT')?.code ?? ''
          const first = shown ? codeOf(v.firstHalf!, 'FIRST') : ahead('FIRST')
          const second = shown ? codeOf(v.secondHalf!, 'SECOND') : ahead('SECOND')
          const code = first === second ? first : `${first}/${second}`
          const unsettled = v.employed && !shown && !code && v.date < now && v.planned === 'WORK'
          return { code, first, second, late: v.lateMinutes > 0, corrected: !!v.correction, unsettled }
        }),
        totals: totalsOf(views.filter((v) => v.employed)),
      }
    }),
  }
}

// The muster's codes, explained on its Excel's "Codes" sheet (the lock review's sheet too - 2026-12-18)
export const MUSTER_CODES = [
  { code: 'P', means: 'Present' },
  { code: 'P/A', means: 'Two halves that differ: first half / second half (e.g. P/A a half day, P/WO a Saturday half day)' },
  { code: 'A', means: 'Absent' },
  { code: 'MP', means: 'Missed punch (only one punch)' },
  { code: 'WO', means: 'Weekly off' },
  { code: 'H', means: 'Holiday' },
  { code: 'OD', means: 'On duty (official work outside the office)' },
  { code: 'CL, SL, EL…', means: 'On leave - the leave type (L: a leave half whose type is not found)' },
  { code: 'NS', means: 'Not settled yet (past working day without stored attendance)' },
  { code: '*', means: 'Late that day' },
]

// The muster as an Excel file
export async function exportMuster(viewer: CurrentUser, input: z.infer<typeof exportMusterInput>) {
  const muster = await getMuster(viewer, input)
  const dayColumns = muster.days.map((d, i) => ({ header: String(d.getUTCDate()), key: `d${i}`, width: 5 }))
  const bytes = await writeReport([
    {
      name: 'Muster',
      columns: [
        { header: 'Employee code', key: 'code', width: 14 },
        { header: 'Name', key: 'name', width: 26 },
        { header: 'Sales classification (current)', key: 'salesClassification', width: 26 },
        { header: 'Company', key: 'company', width: 10 },
        { header: 'Department', key: 'department', width: 18 },
        ...dayColumns,
        { header: 'Present', key: 'present', width: 9 },
        { header: 'Half days (P/A)', key: 'halfDay', width: 13 },
        { header: 'Absent', key: 'absent', width: 8 },
        { header: 'Missed punch', key: 'missedPunch', width: 12 },
        { header: 'Leave', key: 'leave', width: 8 },
        { header: 'On duty', key: 'onDuty', width: 8 },
        { header: 'Weekly off', key: 'weeklyOff', width: 10 },
        { header: 'Holiday', key: 'holiday', width: 9 },
        { header: 'Late', key: 'late', width: 7 },
        { header: 'Hours worked', key: 'hours', width: 12 },
      ],
      rows: muster.rows.map((r) => ({
        code: r.employeeCode,
        name: r.name,
        salesClassification: r.salesClassification,
        company: r.company,
        department: r.department,
        ...Object.fromEntries(r.cells.map((c, i) => [`d${i}`, c.code ? c.code + (c.late ? '*' : '') : c.unsettled ? 'NS' : ''])),
        ...r.totals,
        hours: Math.round((r.totals.workedMinutes / 60) * 10) / 10,
      })),
    },
    {
      name: 'Codes',
      columns: [
        { header: 'Code', key: 'code', width: 8 },
        { header: 'Means', key: 'means', width: 50 },
      ],
      rows: MUSTER_CODES,
    },
  ], { title: 'Attendance muster', preparedBy: `${viewer.name} (${viewer.employeeCode})`, coverage: 'Attendance for the selected month, people view, current Sales classification and placement filters.', filters: [{ label: 'Period', value: `${muster.from.toISOString().slice(0, 10)} to ${muster.to.toISOString().slice(0, 10)}` }, { label: 'View', value: input.scope }, { label: 'Sales classification (current)', value: input.salesGroup ? employeesSchemas.SALES_CLASSIFICATION_LABEL[input.salesGroup] : 'All employees' }, { label: 'Search', value: input.search ?? 'Everyone' }] })
  return new File([new Uint8Array(bytes)], `muster-${input.year}-${String(input.month).padStart(2, '0')}.xlsx`, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

// The punches of one day (the day's details)
export async function getDayPunches(viewer: CurrentUser, { employeeCode, date }: z.infer<typeof dayPunchesInput>) {
  const person = await getVisiblePerson(viewer, employeeCode)
  const plans = await loadPlans([person], addDays(date, -1), addDays(date, 1))
  const punches = await daysRepository.listPunches([person.id], new Date(date.getTime() - DAY_MS), new Date(date.getTime() + 2 * DAY_MS))
  const byDay = punchesByDay(
    punches.map((p) => p.punchedAt),
    [addDays(date, -1), date, addDays(date, 1)],
    plans.get(person.id)!,
    person.timezone,
    directionsOf(punches),
  )
  const mine = new Set((byDay.get(dayKey(date)) ?? []).map((p) => p.getTime()))
  return punches.filter((p) => mine.has(p.punchedAt.getTime())).map((p) => ({ id: p.id, employeeCode: p.employeeCode, at: p.punchedAt, time: clockOf(p.punchedAt, person.timezone), timezone: person.timezone, device: p.device, direction: p.direction, source: p.source, uploadId: p.uploadId, uploadFile: p.upload?.fileName ?? null, storedAt: p.createdAt }))
}

// HR sets one half or both with a reason (an empty half keeps following the punches); the day is worked out again
export async function correctDay({ employeeCode, date, firstHalf, secondHalf, reason }: z.infer<typeof correctDayInput>, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  if (firstHalf === undefined && secondHalf === undefined) throw new ORPCError('BAD_REQUEST', { message: 'Set the first half, the second half or both' })
  if (date > today()) throw new ORPCError('BAD_REQUEST', { message: 'A day can be corrected once it has come' })
  await assertOpenDays([date])
  const id = (await employeesService.mapCodesToIds([employeeCode])).get(employeeCode)
  if (!id) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  const [anyDay] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [id], ...EVER })
  if (!anyDay) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  assertAttendanceEdit(viewer, anyDay)
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [id], from: date, to: date })
  if (!person) throw new ORPCError('BAD_REQUEST', { message: `${employeeCode} was not employed on that day` })
  await prisma.$transaction(async tx => {
    await locksRepository.holdState(tx)
    await daysRepository.lockEmployees([id], tx)
    await assertOpenDays([date], await loadLockState(tx))
    const saved = await daysRepository.upsertCorrection({ employeeId: id, date, firstHalf, secondHalf, reason }, actorId, tx)
    // both halves back to the punches: no correction is left
    if (saved.firstHalf === null && saved.secondHalf === null) await daysRepository.deleteCorrection(id, date, tx)
  })
  await recompute([id], date, date)
  return { corrected: true }
}

export async function removeCorrection({ employeeCode, date }: z.infer<typeof removeCorrectionInput>, viewer: CurrentUser) {
  const id = (await employeesService.mapCodesToIds([employeeCode])).get(employeeCode)
  if (!id) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [id], ...EVER })
  if (!person) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${employeeCode}` })
  assertAttendanceEdit(viewer, person)
  await assertOpenDays([date])
  await prisma.$transaction(async tx => {
    await locksRepository.holdState(tx)
    await daysRepository.lockEmployees([id], tx)
    await assertOpenDays([date], await loadLockState(tx))
    const removed = await daysRepository.deleteCorrection(id, date, tx)
    if (!removed.count) throw new ORPCError('NOT_FOUND', { message: 'That day has no correction' })
  })
  await recompute([id], date, date)
  return { removed: true }
}

export async function exportMonth(viewer: CurrentUser, input: z.infer<typeof exportMonthInput>) {
  const data = input.employeeCode ? await getEmployeeMonth(viewer, { ...input, employeeCode: input.employeeCode }) : await getMyMonth(viewer, input)
  return reportFile([reportSheet('Attendance days', data.days, [
    { header: 'Date', value: r => r.date, date: true }, { header: 'Status', value: r => r.status ?? (r.employed ? 'Scheduled' : 'Outside employment'), width: 22 },
    { header: 'First half', value: r => r.firstHalf }, { header: 'Second half', value: r => r.secondHalf },
    { header: 'Shift', value: r => r.shift?.code }, { header: 'Holiday', value: r => r.holiday, width: 25 },
    { header: 'First in', value: r => r.inAt }, { header: 'Last out', value: r => r.outAt },
    { header: 'Worked minutes', value: r => r.workedMinutes }, { header: 'Late minutes', value: r => r.lateMinutes },
    { header: 'Early-out minutes', value: r => r.earlyMinutes }, { header: 'Correction reason', value: r => r.correction?.reason, width: 40 },
  ])], { title: `Attendance · ${data.employee.name}`, preparedBy: `${viewer.name} (${viewer.employeeCode})`, coverage: 'The visible employee and selected attendance cycle, using the same access and relationship checks as the month page.', filters: [{ label: 'Employee code', value: data.employee.employeeCode }, { label: 'Period', value: `${data.from.toISOString().slice(0, 10)} to ${data.to.toISOString().slice(0, 10)}` }, { label: 'Month locked', value: data.locked ? 'Yes' : 'No' }] }, `attendance-${data.employee.employeeCode}-${data.year}-${String(data.month).padStart(2, '0')}`)
}

export async function exportBoard(viewer: CurrentUser, input: z.infer<typeof exportBoardInput>) {
  const data = await getBoard(viewer, input)
  return reportFile([reportSheet('Day board', data.items, [
    { header: 'Employee code', value: r => r.employeeCode, text: true }, { header: 'Employee', value: r => r.name, width: 30 },
    { header: 'Sales classification (current)', value: r => r.salesClassification, width: 26 },
    { header: 'Company', value: r => r.company }, { header: 'Plant', value: r => r.plant, width: 22 }, { header: 'Department', value: r => r.department, width: 25 },
    { header: 'Status', value: r => r.state }, { header: 'Shift', value: r => r.shift?.code },
    { header: 'First in', value: r => r.inAt }, { header: 'Last out', value: r => r.outAt },
    { header: 'Worked minutes', value: r => r.workedMinutes }, { header: 'Late minutes', value: r => r.lateMinutes },
    { header: 'Correction reason', value: r => r.correction?.reason, width: 40 },
  ])], { title: 'Attendance day board', preparedBy: `${viewer.name} (${viewer.employeeCode})`, coverage: 'The selected date, current Sales classification, placement and status filters, inside the same attendance scope as the board.', filters: [{ label: 'Date', value: input.date.toISOString().slice(0, 10) }, { label: 'View', value: input.scope }, { label: 'Status filter', value: input.state ?? 'All statuses' }, { label: 'Sales classification (current)', value: input.salesGroup ? employeesSchemas.SALES_CLASSIFICATION_LABEL[input.salesGroup] : 'All employees' }, { label: 'Search', value: input.search ?? 'None' }] }, `attendance-board-${input.date.toISOString().slice(0, 10)}`)
}

// What the machines alone have on a day, and the time a request by time may ask on it (the user, 2026-12-16) - never
// counting any approved time. `earliest` / `latest`: where a time asked may lie, exactly as a real punch must - inside the
// policy's punch window; where a limit is empty (or on a weekly off / holiday), as far as a real punch is still matched
// to the day (WINDOW_BEFORE the shift's start, WINDOW_AFTER its end). `start` / `end`: the part of the shift worked.
export async function machineDay(person: Person, date: Date, db?: DbClient) {
  const plans = (await loadPlans([person], addDays(date, -1), addDays(date, 1), { db })).get(person.id)
  const plan = plans?.get(dayKey(date))
  if (!plans || !plan) return null
  const rows = (await daysRepository.listPunches([person.id], new Date(date.getTime() - 2 * DAY_MS), new Date(date.getTime() + 3 * DAY_MS), db)).filter((r) => r.employeeId === person.id)
  const directions = directionsOf(rows)
  const own = punchesByDay(rows.map((r) => r.punchedAt), eachDay(addDays(date, -1), addDays(date, 1)), plans, person.timezone, directions).get(dayKey(date)) ?? []
  const real = computeDay(date, plan, own, person.timezone, directions)
  // an Out the machines have though no In came before it: shown as punched, never a pair
  const fits = punchWindowOf(plan, date, person.timezone).fits
  const outTap = real.lastOut ?? ([...own].filter(fits).sort((a, b) => b.getTime() - a.getTime()).find((p) => says(directions, p, 'OUT')) ?? null)
  const whole = spanOf(date, plan.shift, person.timezone, 'WHOLE')
  const worked = spanOf(date, plan.shift, person.timezone, partOf(plan))
  const working = plan.kind === 'WORK'
  const before = working && plan.policy.earlyInLimitMinutes !== null ? plan.policy.earlyInLimitMinutes * MINUTE_MS : WINDOW_BEFORE
  const after = working && plan.policy.lateOutLimitMinutes !== null ? plan.policy.lateOutLimitMinutes * MINUTE_MS : WINDOW_AFTER
  return {
    plan,
    start: worked.start,
    end: worked.end,
    wholeStart: whole.start,
    wholeEnd: whole.end,
    // where the first half ends
    split: whole.split,
    earliest: new Date(whole.start.getTime() - before),
    latest: new Date(whole.end.getTime() + after),
    // the machines' in / out pair (an out only with an in before it), and their last Out whatever came before
    firstIn: real.firstIn,
    lastOut: real.lastOut,
    outTap,
    workedMinutes: real.workedMinutes,
    punchCount: real.punchCount,
  }
}

// One day worked out as a dry run - nothing saved (2026-12-16): the same calculation as the real run over the day's
// whole attendance month (the late count goes by the month), with HR's corrections, leave and the approved times; with
// `trial`, a time not approved yet counted as if it were - what a request would make of its day. Null: the day is not
// worked out (to come, today before anything, a locked month).
export async function dryRunDay(employeeId: number, date: Date, trial?: AskedTime, db: DbClient = prisma) {
  return (await dryRunMonth(employeeId, date, trial, db)).find((r) => r.date.getTime() === date.getTime()) ?? null
}

// The same dry run, every day of the month it worked out: a time asked on one day can move the month's late count, and
// with it the "every Nth late" cut of another day - a request's effect is the whole month's
export async function dryRunMonth(employeeId: number, date: Date, trial?: AskedTime, db: DbClient = prisma) {
  const now = today()
  const state = await loadLockState(db)
  const cycle = cycleOf(date, state.startDay)
  const range = cycleRange(cycle.year, cycle.month, state.startDay)
  const last = range.to < now ? range.to : now
  if (date > last) return []
  const shared = await loadSharedPlanData(addDays(range.from, -1), addDays(last, 1), db)
  const worked = await workOutBatch(db, [employeeId], range.from, last, now, addDays(now, -1), state, shared, trial && { ...trial, employeeId, date })
  return worked?.batchRows ?? []
}

// Internal overtime facts: real punch calculation and the same planned shift span used by attendance.
// The caller has authorized the employee; weekly-off/holiday claims stay in the existing comp-off workflow.
// Time approved on a regularization / on-duty request never counts as overtime (the user, 2026-12-16): the saved day
// shows it in its in / out and hours, so a day that has any is counted again here from the machines' punches alone.
export async function overtimeFacts(employeeId:number,date:Date) {
  const [person]=await employeesService.listAttendancePeople({scope:SYSTEM_SCOPE,ids:[employeeId],from:date,to:date})
  if(!person) return null
  const plan=(await loadPlans([person],date,date)).get(employeeId)?.get(dayKey(date))
  const [record]=await daysRepository.listDays([employeeId],date,date)
  if(!plan||!record||!record.firstIn||!record.lastOut) return null
  let workedMinutes=record.workedMinutes
  if((await daysRepository.listTimeRegularizations([employeeId],date,date)).length) {
    const machines=await machineDay(person,date)
    if(!machines||!machines.firstIn||!machines.lastOut) return null
    workedMinutes=machines.workedMinutes
  }
  const part=partOf(plan)
  const span=spanOf(date,plan.shift,person.timezone,part)
  const shiftMinutes=Math.round((span.end.getTime()-span.start.getTime())/MINUTE_MS)
  return {kind:plan.kind,workedMinutes,plannedMinutes:Math.max(0,shiftMinutes-(part==='WHOLE'?plan.shift.breakMinutes:0)),status:record.status}
}
