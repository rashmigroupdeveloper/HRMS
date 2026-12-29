import { assertSelfService } from '#core/auth/access'
import { prisma, SYSTEM_ACTOR, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { DAY_MS } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import * as punchesService from '../punches/punches.service.js'
import * as trackingRepository from './tracking.repository.js'
import type { AddPointsInput, TrackedPunchInput } from './tracking.schema.js'

// Tracked duty (the user, 2026-12-29): an employee whose punch type is TRACKED punches in anywhere from the mobile app,
// the app records the route, and the punch out ends it. Only between the two, only for them, kept 90 days.

// Nobody punched out: the tracking stops by itself (the user, 2026-12-29). No punch out is made up.
const STOP_AFTER_MS = 16 * 60 * 60_000
const KEEP_DAYS = 90

const stopsAt = (session: { startedAt: Date }) => new Date(session.startedAt.getTime() + STOP_AFTER_MS)

// The stretch running now. One past its 16 hours counts as ended, whether or not the worker has written it yet.
async function running(employeeId: number, now: Date, db?: DbClient) {
  const open = await trackingRepository.findOpen(employeeId, db)
  return open && stopsAt(open) > now ? open : null
}

// For the attendance overview: null when tracked duty is not for this employee. A running stretch can always be ended,
// even when HR changed the punch type meanwhile.
export async function dutyOf(viewer: CurrentUser, now: Date) {
  if (viewer.activeRoleId !== null) return null
  const [standing, open] = await Promise.all([punchesService.mobileStanding(viewer.employeeId, now), running(viewer.employeeId, now)])
  if (!open && standing?.mode !== 'TRACKED') return null
  return { session: open && { id: open.id, startedAt: open.startedAt, stopsAt: stopsAt(open) } }
}

export async function punch({ direction, ...point }: TrackedPunchInput, viewer: CurrentUser) {
  assertSelfService(viewer)
  const { employeeId } = viewer
  return prisma.$transaction(async (tx) => {
    const punchedAt = await punchesService.holdMobilePunch(point.capturedAt, tx)
    const standing = await punchesService.mobileStanding(employeeId, punchedAt, tx)
    let session = await running(employeeId, punchedAt, tx)
    if (!standing || (standing.mode !== 'TRACKED' && !(session && direction === 'OUT')))
      throw new ORPCError('FORBIDDEN', { message: 'Tracked duty is not switched on for you. Contact HR.' })
    if (direction === 'IN' && session) throw new ORPCError('CONFLICT', { message: 'You are already on tracked duty. Punch out first.' })
    const saved = await punchesService.saveMobilePunch({
      employeeId, employeeCode: standing.employeeCode, direction, punchedAt, day: standing.day, timezone: standing.timezone,
      workLocationId: standing.site?.id ?? null, distanceMeters: null, accuracyMeters: point.accuracyMeters,
    }, tx)
    if (direction === 'IN') {
      await stopForgotten(punchedAt, employeeId, tx)
      session = await trackingRepository.create({ employeeId, startedAt: punchedAt }, employeeId, tx)
    } else if (session) await trackingRepository.end(session.id, punchedAt, 'PUNCHED_OUT', employeeId, tx)
    // where each punch was made: the route's first and last point
    if (session) await trackingRepository.addPoints(session.id, [{ ...point, capturedAt: punchedAt }], employeeId, tx)
    return { ...saved, session: direction === 'IN' && session ? { id: session.id, stopsAt: stopsAt(session) } : null }
  }, { timeout: 30_000 })
}

// The app sends the route in batches; what it kept offline may arrive after the punch out. Points outside the stretch
// are dropped, the same point sent again is kept once. `open` false tells the app to stop recording.
export async function addPoints({ sessionId, points }: AddPointsInput, viewer: CurrentUser) {
  assertSelfService(viewer)
  const session = await trackingRepository.findOwn(sessionId, viewer.employeeId)
  if (!session) throw new ORPCError('NOT_FOUND', { message: 'No tracked duty found' })
  const now = new Date()
  const until = session.endedAt ?? stopsAt(session)
  const last = Math.min(until.getTime(), now.getTime() + 5000)
  const oldest = now.getTime() - KEEP_DAYS * DAY_MS
  const inside = points.filter(({ capturedAt }) => capturedAt >= session.startedAt && capturedAt.getTime() <= last && capturedAt.getTime() >= oldest)
  const saved = inside.length ? await trackingRepository.addPoints(session.id, inside, viewer.employeeId) : 0
  return { saved, open: !session.endedAt && until > now }
}

async function stopForgotten(now: Date, employeeId: number, db: DbClient) {
  const open = await trackingRepository.findOpen(employeeId, db)
  if (open && stopsAt(open) <= now) await trackingRepository.end(open.id, stopsAt(open), 'STOPPED', SYSTEM_ACTOR, db)
}

// The worker: writes the end of the stretches nobody punched out of
export async function stopOverdue(now = new Date()) {
  const overdue = await trackingRepository.listOpenSince(new Date(now.getTime() - STOP_AFTER_MS))
  let stopped = 0
  for (const session of overdue) stopped += await trackingRepository.end(session.id, stopsAt(session), 'STOPPED', SYSTEM_ACTOR)
  return `${stopped} forgotten tracked duties stopped`
}

// The worker: the route is kept 90 days
export async function deleteOldPoints(now = new Date()) {
  return `${await trackingRepository.deletePointsBefore(new Date(now.getTime() - KEEP_DAYS * DAY_MS))} route points older than ${KEEP_DAYS} days deleted`
}
