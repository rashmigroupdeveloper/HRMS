import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type PunchMode } from '#core/db/prisma'

// Database access for the mobile punch modes (2026-12-29): each work location's, and the employees with their own.

export function listSites(db: DbClient = prisma) {
  return db.workLocation.findMany({
    orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    select: { id: true, name: true, isActive: true, latitude: true, longitude: true, radiusMeters: true, punchMode: true },
  })
}

export function setSites(ids: number[], punchMode: PunchMode, actorId: ActorId, db: DbClient = prisma) {
  return db.workLocation.updateMany({ where: { id: { in: ids } }, data: { punchMode, ...updatedBy(actorId) } })
}

// Everyone with a mode of their own: ids and modes only
// data access: the service keeps only the employees inside the viewer's Attendance setup data access
export function listOwn(db: DbClient = prisma) {
  return db.employeePunchMode.findMany({ select: { employeeId: true, mode: true } })
}

// data access: the service checked Attendance setup Edit covering each of these employees first
export async function setOwn(employeeIds: number[], mode: PunchMode, actorId: ActorId, db: DbClient = prisma) {
  await db.employeePunchMode.updateMany({ where: { employeeId: { in: employeeIds } }, data: { mode, ...updatedBy(actorId) } })
  await db.employeePunchMode.createMany({ data: employeeIds.map((employeeId) => ({ employeeId, mode, ...createdBy(actorId) })), skipDuplicates: true })
}

// data access: the service checked Attendance setup Edit covering each of these employees first
export function clearOwn(employeeIds: number[], db: DbClient = prisma) {
  return db.employeePunchMode.deleteMany({ where: { employeeId: { in: employeeIds } } })
}
