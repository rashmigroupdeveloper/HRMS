import { createdBy, prisma, updatedBy, type ActorId, type DbClient } from '#core/db/prisma'
import type { AttendanceRecalculationStatus } from '#core/db/prisma'

// Database access for the background recalculations of attendance days (2026-12-15)

const select = {
  id: true,
  reason: true,
  everyone: true,
  employeeIds: true,
  fromDate: true,
  toDate: true,
  status: true,
  totalPeople: true,
  donePeople: true,
  lastEmployeeId: true,
  attempts: true,
  error: true,
  startedAt: true,
  finishedAt: true,
  createdAt: true,
  createdById: true,
  updatedById: true,
} as const

export type Recalculation = NonNullable<Awaited<ReturnType<typeof findRecalculation>>>
export type NewRecalculation = { reason: string; everyone: boolean; employeeIds: number[]; fromDate: Date; toDate: Date }

export function findRecalculation(id: number, db: DbClient = prisma) {
  return db.attendanceRecalculation.findUnique({ where: { id }, select })
}

// A waiting one of the same person never started (nothing done, never failed) - their new change may join it rather than
// run on its own (only their own: the list and Retry go by who made it)
export function findUnstarted(actorId: ActorId, db: DbClient = prisma) {
  return db.attendanceRecalculation.findFirst({ where: { status: 'WAITING', lastEmployeeId: null, attempts: 0, createdById: actorId }, orderBy: { id: 'desc' }, select })
}

export function createRecalculation(data: NewRecalculation, actorId: ActorId, db: DbClient = prisma) {
  return db.attendanceRecalculation.create({ data: { ...data, status: 'WAITING', ...createdBy(actorId) }, select: { id: true } })
}

// Joins a change to a waiting one - only while it is still unstarted (the worker may have taken it meanwhile: then 0)
export async function mergeInto(id: number, data: NewRecalculation, actorId: ActorId, db: DbClient = prisma) {
  const { count } = await db.attendanceRecalculation.updateMany({ where: { id, status: 'WAITING', lastEmployeeId: null, attempts: 0 }, data: { ...data, ...updatedBy(actorId) } })
  return count === 1
}

// The worker takes a waiting one (0 when another took it)
export async function take(id: number, startedAt: Date, actorId: ActorId, db: DbClient = prisma) {
  const { count } = await db.attendanceRecalculation.updateMany({ where: { id, status: 'WAITING' }, data: { status: 'RUNNING', startedAt, ...updatedBy(actorId) } })
  return count === 1
}

export function updateRecalculation(
  id: number,
  data: { status?: AttendanceRecalculationStatus; totalPeople?: number; donePeople?: number; lastEmployeeId?: number | null; attempts?: number; error?: string | null; startedAt?: Date | null; finishedAt?: Date | null },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.attendanceRecalculation.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

// Retry of a failed one: waiting again, keeping its place
export async function retry(id: number, actorId: ActorId, db: DbClient = prisma) {
  const { count } = await db.attendanceRecalculation.updateMany({ where: { id, status: 'FAILED' }, data: { status: 'WAITING', attempts: 0, error: null, finishedAt: null, ...updatedBy(actorId) } })
  return count === 1
}

export function listByStatus(status: AttendanceRecalculationStatus[], db: DbClient = prisma) {
  return db.attendanceRecalculation.findMany({ where: { status: { in: status } }, orderBy: { id: 'asc' }, select })
}

// Waiting, running or failed ones over any day of from..to (a month cannot be locked with them)
export function countOpenOver(from: Date, to: Date, db: DbClient = prisma) {
  return db.attendanceRecalculation.count({ where: { status: { in: ['WAITING', 'RUNNING', 'FAILED'] }, fromDate: { lte: to }, toDate: { gte: from } } })
}

// The ones still to show: open, and those finished in the last hours (so the page sees "done")
export function listRecent(since: Date, db: DbClient = prisma) {
  return db.attendanceRecalculation.findMany({
    where: { OR: [{ status: { in: ['WAITING', 'RUNNING', 'FAILED'] } }, { finishedAt: { gte: since } }] },
    orderBy: { id: 'asc' },
    select,
  })
}
