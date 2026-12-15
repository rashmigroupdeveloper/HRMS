import { prisma } from '#core/db/prisma'
import { afterAll, describe, expect, it, vi } from 'vitest'
import * as daysService from '../src/modules/attendance/days/days.service.js'
import * as recalculations from '../src/modules/attendance/recalculations/recalculations.service.js'
import { row, userWith } from './helpers/users.js'

// Attendance days worked out again in the background (approved by the user, 2026-12-15). The day calculation itself is
// tested elsewhere; here it is replaced by a recorder (and a switch that makes it fail), so only the orchestration is
// checked: a few people at once, many as a waiting run saved with the change, merged while unstarted, worked out 500 at a
// time keeping its place, tried again by itself, then FAILED until retried, and a month not locked while one is open.
// Made-up employee ids and days in 2099, so nothing here touches another test's people or months; the rows are removed
// at the end (the test database is never wiped).

const calls = { batches: [] as number[][], fail: false }
vi.spyOn(daysService, 'recompute').mockImplementation(async (ids: number[]) => {
  if (calls.fail) throw new Error('database went away')
  calls.batches.push([...ids])
})

const ids = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i)
const day = (m: number, d: number) => new Date(Date.UTC(2099, m - 1, d))
const made: number[] = []
const latest = async () => {
  const r = await prisma.attendanceRecalculation.findFirstOrThrow({ orderBy: { id: 'desc' } })
  if (!made.includes(r.id)) made.push(r.id)
  return r
}
const settle = async () => {
  // a run of this file must not be merged into by the next step: mark every unstarted one of ours as started
  await prisma.attendanceRecalculation.updateMany({ where: { id: { in: made }, status: 'WAITING' }, data: { attempts: 0, lastEmployeeId: 0 } })
}

afterAll(async () => {
  await prisma.attendanceRecalculation.deleteMany({ where: { id: { in: made } } })
})

describe('attendance recalculations in the background', () => {
  it('works a few people out at once and saves many as a waiting run with the change', async () => {
    calls.batches = []
    const few = await prisma.$transaction((tx) => recalculations.plan({ reason: 'few', employeeIds: ids(910_001, 3), from: day(3, 1), to: day(3, 5) }, 0, tx))
    expect(few.queued).toBe(false)
    expect(calls.batches).toEqual([])
    await few.run()
    expect(calls.batches).toEqual([ids(910_001, 3)])

    // a change that fails takes its waiting run with it
    await expect(
      prisma.$transaction(async (tx) => {
        await recalculations.plan({ reason: 'rolled back', employeeIds: ids(920_001, 150), from: day(3, 1), to: day(3, 5) }, 0, tx)
        throw new Error('the save failed')
      }),
    ).rejects.toThrow('the save failed')
    expect(await prisma.attendanceRecalculation.count({ where: { reason: 'rolled back' } })).toBe(0)
  })

  it('merges unstarted runs, then works them out 500 at a time keeping its place', async () => {
    calls.batches = []
    calls.fail = false
    const tag = `merge ${Math.random().toString(36).slice(2, 7)}`
    const first = await prisma.$transaction((tx) => recalculations.plan({ reason: `${tag} A`, employeeIds: ids(930_001, 700), from: day(3, 10), to: day(3, 12) }, 0, tx))
    expect(first.queued).toBe(true)
    const a = await latest()
    await prisma.$transaction((tx) => recalculations.plan({ reason: `${tag} B`, employeeIds: ids(930_501, 400), from: day(3, 2), to: day(3, 20) }, 0, tx))
    const merged = await latest()
    expect(merged.id).toBe(a.id)
    expect(merged).toMatchObject({ status: 'WAITING', reason: `${tag} A; ${tag} B`, fromDate: day(3, 2), toDate: day(3, 20) })
    expect(merged.employeeIds).toHaveLength(900)
    // someone else's change is never merged into it (their own run - they see it and can retry it)
    await prisma.$transaction((tx) => recalculations.plan({ reason: `${tag} C`, employeeIds: ids(950_001, 200), from: day(3, 2), to: day(3, 3) }, 987_700, tx))
    const theirs = await latest()
    expect(theirs.id).not.toBe(a.id)
    expect(theirs).toMatchObject({ createdById: 987_700, reason: `${tag} C`, status: 'WAITING' })
    await prisma.attendanceRecalculation.update({ where: { id: theirs.id }, data: { status: 'DONE' } })

    // no time left: stops before the first batch, waiting with nothing done
    expect(await recalculations.runOne(a.id, Date.now() - 1)).toBe('paused')
    expect(await prisma.attendanceRecalculation.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ status: 'WAITING', totalPeople: 900, donePeople: 0 })

    expect(await recalculations.runOne(a.id)).toBe('done')
    expect(calls.batches.map((b) => b.length)).toEqual([500, 400])
    expect(calls.batches.flat()).toEqual(ids(930_001, 900))
    expect(await prisma.attendanceRecalculation.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ status: 'DONE', donePeople: 900, lastEmployeeId: 930_900, error: null })
    // done is done
    expect(await recalculations.runOne(a.id)).toBe('not waiting')
  })

  it('tries a failing run again by itself, then shows it FAILED until retried - and the retry goes on from its place', async () => {
    calls.batches = []
    await settle()
    await prisma.$transaction((tx) => recalculations.plan({ reason: 'fails', employeeIds: ids(940_001, 1200), from: day(4, 1), to: day(4, 3) }, 0, tx))
    const run = await latest()
    expect(run.reason).toBe('fails')
    // the first 500 done, then the place is kept and the database "goes away"
    await prisma.attendanceRecalculation.update({ where: { id: run.id }, data: { lastEmployeeId: 940_500, donePeople: 500 } })
    calls.fail = true
    expect(await recalculations.runOne(run.id)).toBe('will try again')
    expect(await recalculations.runOne(run.id)).toBe('will try again')
    expect(await recalculations.runOne(run.id)).toBe('failed')
    const failed = await prisma.attendanceRecalculation.findUniqueOrThrow({ where: { id: run.id } })
    expect(failed).toMatchObject({ status: 'FAILED', attempts: 3, error: 'database went away', lastEmployeeId: 940_500 })
    expect(failed.finishedAt).not.toBeNull()
    // a failed run is not taken again by itself
    expect(await recalculations.runOne(run.id)).toBe('not waiting')

    // a month with a failed run over its days cannot be locked
    await expect(recalculations.assertNoneOpen(day(3, 26), day(4, 25), 'April 2099')).rejects.toThrow('still being worked out again')
    await expect(recalculations.assertNoneOpen(day(5, 26), day(6, 25), 'June 2099')).resolves.toBeUndefined()

    // seen by the one who made it and by the whole group; retried only by them or with Edit over the whole group
    const group = userWith({ id: 0, employeeCode: 'RCGROUP' }, [{ access: { ATTENDANCE_SETUP: 'WRITE' }, rows: [row(null, null, null)] }])
    const viewOnly = { ...userWith({ id: 0, employeeCode: 'RCVIEW' }, [{ access: { ATTENDANCE_SETUP: 'READ' }, rows: [row(null, null, null)] }]), employeeId: 987_655 }
    const plant = userWith({ id: 0, employeeCode: 'RCPLANT' }, [{ access: { ATTENDANCE_SETUP: 'WRITE' }, rows: [row(1, null, null)] }])
    const other = { ...plant, employeeId: 987_654 }
    expect((await recalculations.listRecalculations(viewOnly)).find((r) => r.id === run.id)).toMatchObject({ status: 'FAILED', canRetry: false, error: 'database went away' })
    expect((await recalculations.listRecalculations(other)).find((r) => r.id === run.id)).toBeUndefined()
    await expect(recalculations.retryRecalculation(other, run.id)).rejects.toThrow('No such recalculation')
    await expect(recalculations.retryRecalculation(viewOnly, run.id)).rejects.toThrow('Only the person')

    calls.fail = false
    expect(await recalculations.retryRecalculation({ ...group, employeeId: 987_656 }, run.id)).toEqual({ retried: true })
    await expect(recalculations.retryRecalculation(group, run.id)).rejects.toThrow('has not failed')
    expect(await recalculations.runOne(run.id)).toBe('done')
    // only the people after its place
    expect(calls.batches.flat()).toEqual(ids(940_501, 700))
    expect(await prisma.attendanceRecalculation.findUniqueOrThrow({ where: { id: run.id } })).toMatchObject({ status: 'DONE', donePeople: 1200, attempts: 0, error: null })
    await expect(recalculations.assertNoneOpen(day(3, 26), day(4, 25), 'April 2099')).resolves.toBeUndefined()
  })
})
