import { ALL_OF_GROUP, levelOver, SYSTEM_SCOPE } from '#core/auth/scope'
import { SYSTEM_ACTOR, type ActorId, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { ORPCError } from '@orpc/server'
import * as daysService from '../days/days.service.js'
import * as recalculationsRepository from './recalculations.repository.js'

// Working attendance days out again in the background (approved by the user, 2026-12-15). A change that reaches days
// already passed - a shift's times, a schedule pattern, a policy, schedules given, a published roster, a punch file -
// used to work them out inside the request: for the whole group that took minutes and the server's gateway gave up
// ("Bad Gateway"). Now:
// - a few people (up to INLINE_PEOPLE) are still worked out at once, after the save - the person sees any failure;
// - more (or everyone) become a waiting AttendanceRecalculation, saved in the same transaction as the change, which the
//   worker (attendance.runRecalculations, every minute) works out 500 people at a time in id order, keeping its place;
// - a run that fails is tried again by itself (MAX_ATTEMPTS in all), then stays FAILED with its reason on Attendance
//   setup until someone retries it and it is done; a month cannot be locked while one is open over its days;
// - one person's waiting changes not yet started are merged into one run (the days are worked out with the settings as they are
//   when it runs, so one pass covers them all).

export const INLINE_PEOPLE = 100
const BATCH = 500
const MAX_ATTEMPTS = 3
// one worker run works for at most this long, then the rest waits for the next minute (the other jobs run between)
const RUN_BUDGET_MS = 4 * 60_000
// finished ones are still listed this long, so the page sees them end
const SHOW_DONE_MS = 30 * 60_000
const REASON_MAX = 1000

export type Recalculate = { reason: string; from: Date; to: Date } & ({ everyone: true } | { employeeIds: number[] })

const dayText = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
// "from 26 Nov 2026" - for the reasons the callers write
export const fromText = (d: Date) => `from ${dayText(d)}`

export type Planned = { queued: boolean; run: () => Promise<void> }
const QUEUED: Planned = { queued: true, run: async () => {} }

// Called inside the change's own transaction: a big set is saved as a waiting run (with the change, or neither); returns
// `run`, to call once the transaction is committed - it works a small set out at once (`queued` false).
export async function plan(what: Recalculate, actorId: ActorId, db: DbClient): Promise<Planned> {
  const ids = 'employeeIds' in what ? [...new Set(what.employeeIds)] : null
  if (ids && !ids.length) return { queued: false, run: async () => {} }
  if (ids && ids.length <= INLINE_PEOPLE) return { queued: false, run: () => daysService.recompute(ids, what.from, what.to) }
  const row: recalculationsRepository.NewRecalculation = { reason: what.reason.slice(0, REASON_MAX), everyone: !ids, employeeIds: ids ?? [], fromDate: what.from, toDate: what.to }
  const waiting = await recalculationsRepository.findUnstarted(actorId, db)
  if (waiting) {
    const everyone = waiting.everyone || row.everyone
    const reason = waiting.reason.includes(row.reason) ? waiting.reason : `${waiting.reason}; ${row.reason}`
    const merged = {
      reason: reason.length > REASON_MAX ? `${reason.slice(0, REASON_MAX - 12)} ... and more` : reason,
      everyone,
      employeeIds: everyone ? [] : [...new Set([...waiting.employeeIds, ...row.employeeIds])].sort((a, b) => a - b),
      fromDate: waiting.fromDate < row.fromDate ? waiting.fromDate : row.fromDate,
      toDate: waiting.toDate > row.toDate ? waiting.toDate : row.toDate,
    }
    if (await recalculationsRepository.mergeInto(waiting.id, merged, actorId, db)) return QUEUED
  }
  await recalculationsRepository.createRecalculation(row, actorId, db)
  return QUEUED
}

// The people a run covers, in id order
async function peopleOf(run: recalculationsRepository.Recalculation) {
  const ids = run.everyone ? (await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, from: run.fromDate, to: run.toDate })).map((p) => p.id) : run.employeeIds
  return [...new Set(ids)].sort((a, b) => a - b)
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 1000)

// A failed run: waiting again while tries are left, else FAILED (shown with its reason until retried)
async function failed(run: { id: number; attempts: number }, error: string) {
  const attempts = run.attempts + 1
  const final = attempts >= MAX_ATTEMPTS
  await recalculationsRepository.updateRecalculation(run.id, { status: final ? 'FAILED' : 'WAITING', attempts, error, ...(final && { finishedAt: new Date() }) }, SYSTEM_ACTOR)
  return final ? 'failed' : 'will try again'
}

// Works one run out, from where it stopped, until done or `until` (then it waits for the next worker run). Exported for
// the worker and the tests.
export async function runOne(id: number, until = Number.POSITIVE_INFINITY): Promise<'done' | 'paused' | 'failed' | 'will try again' | 'not waiting'> {
  const before = await recalculationsRepository.findRecalculation(id)
  if (!before || before.status !== 'WAITING') return 'not waiting'
  if (!(await recalculationsRepository.take(id, before.startedAt ?? new Date(), SYSTEM_ACTOR))) return 'not waiting'
  // read again once taken: a change merged into it just before is in it now (none can join it after)
  const run = (await recalculationsRepository.findRecalculation(id))!
  try {
    const people = await peopleOf(run)
    let last = run.lastEmployeeId
    const left = last === null ? people : people.filter((p) => p > last!)
    let done = people.length - left.length
    await recalculationsRepository.updateRecalculation(id, { totalPeople: people.length, donePeople: done }, SYSTEM_ACTOR)
    for (let i = 0; i < left.length; i += BATCH) {
      if (Date.now() >= until) {
        await recalculationsRepository.updateRecalculation(id, { status: 'WAITING' }, SYSTEM_ACTOR)
        return 'paused'
      }
      const batch = left.slice(i, i + BATCH)
      await daysService.recompute(batch, run.fromDate, run.toDate)
      last = batch.at(-1)!
      done += batch.length
      await recalculationsRepository.updateRecalculation(id, { donePeople: done, lastEmployeeId: last }, SYSTEM_ACTOR)
    }
    await recalculationsRepository.updateRecalculation(id, { status: 'DONE', error: null, finishedAt: new Date() }, SYSTEM_ACTOR)
    return 'done'
  } catch (error) {
    console.error(`[attendance] recalculation ${id} failed:`, error)
    return failed(run, messageOf(error))
  }
}

// The worker's job (every minute): the waiting runs, oldest first, for at most RUN_BUDGET_MS. The job runs one at a time
// (the scheduler's lock), so a run found RUNNING was left by a worker that stopped (a restart, a deploy): it counts as a
// failed try and goes on from where it was.
export async function runWaiting(budgetMs = RUN_BUDGET_MS) {
  const until = Date.now() + budgetMs
  for (const left of await recalculationsRepository.listByStatus(['RUNNING'])) await failed(left, 'The worker stopped while this ran')
  const results: string[] = []
  for (const run of await recalculationsRepository.listByStatus(['WAITING'])) {
    if (Date.now() >= until) break
    results.push(`#${run.id} ${await runOne(run.id, until)}`)
  }
  return results.length ? results.join(', ') : 'nothing waiting'
}

// A month cannot be locked while days of it wait to be worked out again (or failed to be)
export async function assertNoneOpen(from: Date, to: Date, what: string, db?: DbClient) {
  if (await recalculationsRepository.countOpenOver(from, to, db)) {
    throw new ORPCError('CONFLICT', { message: `Attendance of ${what} is still being worked out again in the background (or that failed) - wait until it is done, or retry the failed one, then lock` })
  }
}

export function countOpenOver(from: Date, to: Date, db?: DbClient) {
  return recalculationsRepository.countOpenOver(from, to, db)
}

const groupLevel = (viewer: CurrentUser) => levelOver(viewer, 'ATTENDANCE_SETUP', ALL_OF_GROUP)

// The runs waiting, running, failed or just finished - one's own, or everyone's with Attendance setup over the whole
// group (as the punch upload history). What changed and how many people, never who.
export async function listRecalculations(viewer: CurrentUser) {
  const all = !!groupLevel(viewer)
  const rows = (await recalculationsRepository.listRecent(new Date(Date.now() - SHOW_DONE_MS))).filter((r) => all || r.createdById === viewer.employeeId)
  const person = await employeesService.lookupPeople(rows.flatMap((r) => [r.createdById, r.updatedById]))
  const canRetry = (r: (typeof rows)[number]) => r.status === 'FAILED' && (groupLevel(viewer) === 'WRITE' || r.createdById === viewer.employeeId)
  return rows.map((r) => ({
    id: r.id,
    reason: r.reason,
    from: r.fromDate,
    to: r.toDate,
    status: r.status,
    everyone: r.everyone,
    totalPeople: r.totalPeople ?? (r.everyone ? null : r.employeeIds.length),
    donePeople: r.donePeople,
    attempts: r.attempts,
    error: r.error,
    startedAt: r.startedAt,
    finishedAt: r.finishedAt,
    createdAt: r.createdAt,
    by: person(r.createdById),
    canRetry: canRetry(r),
  }))
}

// Tries a failed run again (from where it stopped): the one who made the change, or Attendance setup Edit over the whole
// group
export async function retryRecalculation(viewer: CurrentUser, id: number) {
  const run = await recalculationsRepository.findRecalculation(id)
  const level = groupLevel(viewer)
  if (!run || (run.createdById !== viewer.employeeId && !level)) throw new ORPCError('NOT_FOUND', { message: 'No such recalculation' })
  if (run.createdById !== viewer.employeeId && level !== 'WRITE') throw new ORPCError('FORBIDDEN', { message: 'Only the person who made the change, or Attendance setup Edit for the whole group, can retry it' })
  if (!(await recalculationsRepository.retry(id, viewer.employeeId))) throw new ORPCError('CONFLICT', { message: 'It has not failed - it is waiting, running or done' })
  return { retried: true }
}
