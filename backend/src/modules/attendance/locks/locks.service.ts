import { ALL_OF_GROUP, assertGroupWide, levelOver, SYSTEM_SCOPE } from '#core/auth/scope'
import { prisma } from '#core/db/prisma'
import { reportFile, reportSheet } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { today } from '#shared/utils/dates'
import { addDays, clockOf, eachDay, localDay } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as daysService from '../days/days.service.js'
import * as recalculationsService from '../recalculations/recalculations.service.js'
import * as regularizationsService from '../regularizations/regularizations.service.js'
import * as locksRepository from './locks.repository.js'
import type { cycleStartInput, monthLockInput, unlockMonthInput } from './locks.schema.js'

// The attendance month lock (the user, 2026-11-22 - for payroll): one lock for the whole group. Since 2026-12-17 (the
// user) it is a payroll step with an area of its own, Payroll month lock, for all companies - View sees the months and
// what is still open, Edit locks and opens again; it was Attendance setup Edit before (the month's start day stays there).
// Before locking, a checklist shows what is still open (missed punches, shift changes waiting, punches of unknown codes) -
// it warns, it does not block; a month is locked only once it is over AND every day of it has had its whole
// regularization window (the user, 2026-12-17 - `lockableFrom`); the month's days are worked out once more, then locked:
// nothing in it changes until it is opened again, with a reason (days.service refuses the changes). The attendance month
// runs from the settings' start day (RML: the 26th - "November" = 26 Oct - 25 Nov).

const WHAT = 'The attendance month lock'
const AREA = 'PAYROLL_MONTH_LOCK'

// Seeing the lock needs Payroll month lock (View or Edit) for every company - it covers them all
function assertSeesLock(viewer: CurrentUser) {
  if (!levelOver(viewer, AREA, ALL_OF_GROUP)) {
    throw new ORPCError('FORBIDDEN', { message: `${WHAT} is shared by every company - it needs Payroll month lock for all companies` })
  }
}

// When a month that is over may be locked: once every day of it has had its whole regularization window (the user,
// 2026-12-17 - the 25th's closes at 04:00 on the 27th with the Standard window; a night shift's a day later; each person on
// their own work location's clock). Null when nothing waits any more, or the month is not over yet (it is refused for that
// first - and a month running now is never worked out, so the home's card costs nothing then).
// The screens' answer (months, checklist) is kept a few minutes: in the days after a month ends it is worked out for
// everyone employed on its last week - about 3 seconds for the whole group (measured on a copy of the real data,
// 2026-12-17) - and the role home's month card reads it on every load, twice. `fresh`: the lock itself always works it out.
const KEEP_MS = 5 * 60_000
const kept = new Map<string, { at: number; closes: Promise<Date | null> }>()
async function lockableFromOf(from: Date, to: Date, { fresh = false } = {}) {
  if (to >= today()) return null
  const now = new Date()
  const key = `${from.toISOString()}|${to.toISOString()}`
  let answer = kept.get(key)
  if (fresh || !answer || now.getTime() - answer.at > KEEP_MS) {
    answer = { at: now.getTime(), closes: regularizationsService.windowsCloseAt(from, to, now) }
    kept.set(key, answer)
    const mine = answer
    answer.closes.catch(() => { if (kept.get(key) === mine) kept.delete(key) })
  }
  const closes = await answer.closes
  return closes && closes > now ? closes : null
}

// "Sun, 27 Dec 2026 04:00 (India time)" - when a month can be locked, in a refusal
const INDIA = 'Asia/Kolkata'
const indiaMoment = (at: Date) =>
  `${localDay(at, INDIA).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })} ${clockOf(at, INDIA)} (India time)`

function rangeOf(year: number, month: number, startDay: number) {
  return daysService.cycleRange(year, month, startDay)
}

// A year's attendance months: their days, whether locked (who, when) and earlier openings
export async function listMonths(viewer: CurrentUser, year: number) {
  assertSeesLock(viewer)
  const [startDay, locks] = await Promise.all([locksRepository.findCycleStartDay(), locksRepository.listLocks(year)])
  const person = await employeesService.lookupPeople(locks.flatMap((l) => [l.lockedById, l.unlockedById]))
  const now = today()
  return {
    cycleStartDay: startDay,
    months: await Promise.all(Array.from({ length: 12 }, async (_, i) => {
      const month = i + 1
      const { from, to } = rangeOf(year, month, startDay)
      const own = locks.filter((l) => l.month === month)
      const open = own.find((l) => l.unlockedAt === null)
      return {
        year,
        month,
        name: daysService.monthName(year, month),
        from,
        to,
        // a month can be locked once it is over
        ended: to < now,
        // ...and every day of it has had its whole regularization window: until when it waits (null: it does not)
        lockableFrom: open ? null : await lockableFromOf(from, to),
        locked: open ? { at: open.lockedAt, by: person(open.lockedById) } : null,
        // the times it was opened again
        reopened: own.filter((l) => l.unlockedAt).map((l) => ({ lockedAt: l.lockedAt, lockedBy: person(l.lockedById), unlockedAt: l.unlockedAt, unlockedBy: person(l.unlockedById), reason: l.unlockReason })),
      }
    })),
  }
}

// The year's months as an Excel file (the lock's export - moved from Attendance setup's, 2026-12-17)
export async function exportMonths(viewer: CurrentUser, year: number) {
  const { months } = await listMonths(viewer, year)
  const details = {
    title: 'Attendance month locks',
    preparedBy: `${viewer.name} (${viewer.employeeCode})`,
    coverage: 'Every company - one attendance month lock for the whole group.',
    filters: [{ label: 'Year', value: String(year) }],
  }
  return reportFile([reportSheet('Month locks', months, [
    { header: 'Month', value: (r) => r.name }, { header: 'From', date: true, value: (r) => r.from }, { header: 'To', date: true, value: (r) => r.to },
    { header: 'Status', value: (r) => (r.locked ? 'Locked' : r.ended ? 'Over - not locked' : 'Not over yet') }, { header: 'Locked by', value: (r) => r.locked?.by?.name },
    { header: 'Locked at', dateTime: true, value: (r) => r.locked?.at },
    { header: 'Can be locked from', dateTime: true, value: (r) => r.lockableFrom },
    { header: 'Reopened', width: 50, value: (r) => r.reopened.map((o) => `${o.unlockedAt?.toISOString()} ${o.unlockedBy?.name}: ${o.reason}`).join('\n') },
  ])], details, `attendance-locks-${year}`)
}

// What is still open in a month (a warning before locking)
export async function getChecklist(viewer: CurrentUser, { year, month }: z.infer<typeof monthLockInput>) {
  assertSeesLock(viewer)
  const startDay = await locksRepository.findCycleStartDay()
  const { from, to } = rangeOf(year, month, startDay)
  const [missedPunches, pendingShiftChanges, unmatchedPunches, open, recalculations] = await Promise.all([
    locksRepository.countMissedPunches(from, to),
    locksRepository.countPendingShiftChanges(from, to),
    locksRepository.countUnmatchedPunches(from, addDays(to, 1)),
    locksRepository.findOpenLock(year, month),
    // days of the month waiting to be worked out again in the background, or failed to be (2026-12-15) - these block
    recalculationsService.countOpenOver(from, to),
  ])
  const lockableFrom = open ? null : await lockableFromOf(from, to)
  return { year, month, name: daysService.monthName(year, month), from, to, locked: !!open, lockableFrom, missedPunches, pendingShiftChanges, unmatchedPunches, recalculations }
}

// Locks a month that is over: its days are worked out once more for everyone, then nothing in it changes
export async function lockMonth(viewer: CurrentUser, { year, month }: z.infer<typeof monthLockInput>) {
  assertGroupWide(viewer, AREA, WHAT)
  // the regularization windows first, outside the exclusive transaction below (it reads everyone's plans of the month's
  // last days); "not over yet" is still the first refusal
  const range = rangeOf(year, month, await locksRepository.findCycleStartDay())
  if (range.to >= today()) throw new ORPCError('BAD_REQUEST', { message: `${daysService.monthName(year, month)} is not over yet (it ends on ${range.to.toISOString().slice(0, 10)})` })
  const waitUntil = await lockableFromOf(range.from, range.to, { fresh: true })
  if (waitUntil) throw new ORPCError('BAD_REQUEST', { message: `${daysService.monthName(year, month)} can be locked from ${indiaMoment(waitUntil)} - until then its last days can still be regularized` })
  await prisma.$transaction(async tx => {
    await locksRepository.holdState(tx, true)
    const startDay = await locksRepository.findCycleStartDay(tx)
    const { from, to } = rangeOf(year, month, startDay)
    if (to >= today()) throw new ORPCError('BAD_REQUEST', { message: `${daysService.monthName(year, month)} is not over yet (it ends on ${to.toISOString().slice(0, 10)})` })
    if (await locksRepository.findOpenLock(year, month, tx)) throw new ORPCError('CONFLICT', { message: `${daysService.monthName(year, month)} is already locked` })
    // not while days of it wait to be worked out again in the background (or failed to be) - 2026-12-15
    await recalculationsService.assertNoneOpen(from, to, daysService.monthName(year, month), tx)
    // All final day rows and the lock commit together. Concurrent calculations/corrections wait at the state gate.
    const people = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, from, to }, tx)
    await daysService.recompute(people.map(p => p.id), from, to, { db: tx })
    await locksRepository.createLock({ year, month, lockedAt: new Date(), lockedById: viewer.employeeId }, viewer.employeeId, tx)
  }, { timeout: 120_000 })
  return getChecklist(viewer, { year, month })
}

// Opens a locked month again, with the reason (it can be locked again after the fix)
export async function unlockMonth(viewer: CurrentUser, { year, month, reason }: z.infer<typeof unlockMonthInput>) {
  assertGroupWide(viewer, AREA, WHAT)
  await prisma.$transaction(async tx => {
    await locksRepository.holdState(tx, true)
    const open = await locksRepository.findOpenLock(year, month, tx)
    if (!open) throw new ORPCError('NOT_FOUND', { message: `${daysService.monthName(year, month)} is not locked` })
    await locksRepository.unlock(open.id, { unlockedAt: new Date(), unlockedById: viewer.employeeId, unlockReason: reason }, viewer.employeeId, tx)
  })
  return getChecklist(viewer, { year, month })
}

// The day an attendance month starts - not while a month is locked (its days would move)
export async function setCycleStart(viewer: CurrentUser, { cycleStartDay }: z.infer<typeof cycleStartInput>) {
  assertGroupWide(viewer, 'ATTENDANCE_SETUP', 'The attendance month')
  return prisma.$transaction(async tx => {
    await locksRepository.holdState(tx, true)
    if (await locksRepository.countOpenLocks(tx)) throw new ORPCError('CONFLICT', { message: 'Open the locked months again first - changing the start day moves their days' })
    return locksRepository.setCycleStartDay(cycleStartDay, viewer.employeeId, tx)
  })
}

// Whether every day of from..to lies in a locked attendance month, and when the latest of those locks was made - a pay
// run takes its days only from a locked period, and a lock made after it did means attendance was opened and may have
// changed in between (payroll stage 3, 2026-11-27). Day by day, so it also holds for a period captured under an earlier
// start day.
export async function lockOfDays(from: Date, to: Date, db?: import('#core/db/prisma').DbClient) {
  const [startDay, locks] = await Promise.all([locksRepository.findCycleStartDay(db), locksRepository.listOpenLocks(db)])
  const lockedAtOf = new Map(locks.map((l) => [`${l.year}-${l.month}`, l.lockedAt]))
  let lockedAt: Date | null = null
  for (const day of eachDay(from, to)) {
    const { year, month } = daysService.cycleOf(day, startDay)
    const at = lockedAtOf.get(`${year}-${month}`)
    if (!at) return { locked: false, lockedAt: null }
    if (!lockedAt || at > lockedAt) lockedAt = at
  }
  return { locked: lockedAt !== null, lockedAt }
}

// Payroll captures the current attendance window without receiving attendance records or lock-management access.
export async function getPeriod(year: number, month: number, db?: import('#core/db/prisma').DbClient) {
  const startDay = await locksRepository.findCycleStartDay(db)
  return rangeOf(year, month, startDay)
}
