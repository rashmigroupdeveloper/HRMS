import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type TrackingEnd } from '#core/db/prisma'

// Database access for tracked duty (2026-12-29): each stretch from a punch in to a punch out, and its route.

const session = { id: true, startedAt: true, endedAt: true } as const

// The employee's own stretch that nobody ended yet
export function findOpen(employeeId: number, db: DbClient = prisma) {
  return db.trackingSession.findFirst({ where: { employeeId, endedAt: null }, orderBy: { startedAt: 'desc' }, select: session })
}

export function findOwn(id: number, employeeId: number, db: DbClient = prisma) {
  return db.trackingSession.findFirst({ where: { id, employeeId }, select: session })
}

export function create(data: { employeeId: number; startedAt: Date }, actorId: ActorId, db: DbClient = prisma) {
  return db.trackingSession.create({ data: { ...data, ...createdBy(actorId) }, select: session })
}

// Ends it once: a stretch already ended keeps its end
export async function end(id: number, endedAt: Date, endReason: TrackingEnd, actorId: ActorId, db: DbClient = prisma) {
  const { count } = await db.trackingSession.updateMany({ where: { id, endedAt: null }, data: { endedAt, endReason, ...updatedBy(actorId) } })
  return count
}

// data access: the worker's own clean-up of everyone's forgotten stretches - ids and times only, never returned
export function listOpenSince(before: Date, db: DbClient = prisma) {
  return db.trackingSession.findMany({ where: { endedAt: null, startedAt: { lte: before } }, orderBy: { id: 'asc' }, take: 1000, select: { id: true, startedAt: true } })
}

export async function addPoints(sessionId: number, points: { capturedAt: Date; latitude: number; longitude: number; accuracyMeters: number }[], actorId: ActorId, db: DbClient = prisma) {
  const { count } = await db.trackingPoint.createMany({ data: points.map((p) => ({ ...p, sessionId, ...createdBy(actorId) })), skipDuplicates: true })
  return count
}

// data access: the worker deletes everyone's old points; nothing is read
export async function deletePointsBefore(before: Date, db: DbClient = prisma) {
  const { count } = await db.trackingPoint.deleteMany({ where: { capturedAt: { lt: before } } })
  return count
}
