import { prisma, type DbClient, type Prisma, createdBy, updatedBy, type ActorId, type NewRow } from '#core/db/prisma'

const positionSelect = { id: true, name: true, isActive: true } satisfies Prisma.PositionSelect

export function list(includeInactive: boolean, db: DbClient = prisma) {
  return db.position.findMany({
    where: includeInactive ? {} : { isActive: true },
    orderBy: { name: 'asc' },
    select: positionSelect,
  })
}

export function create(data: NewRow<Prisma.PositionCreateInput>, actorId: ActorId, db: DbClient = prisma) {
  return db.position.create({ data: { ...data, ...createdBy(actorId) }, select: positionSelect })
}

export function update(id: number, data: Prisma.PositionUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.position.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: positionSelect })
}

export function findById(id: number, db: DbClient = prisma) {
  return db.position.findUnique({ where: { id }, select: positionSelect })
}

// How many records of each kind name the position.
// data access: a master is deleted only when nobody in any company uses it; only the kinds in use are told, never whose
export async function countUses(id: number, db: DbClient = prisma) {
  const row = await db.position.findUniqueOrThrow({
    where: { id },
    select: { _count: { select: { employees: true, candidates: true, approvedPositions: true, jobRecords: true, jobChanges: true } } },
  })
  return row._count
}

// Anything still naming it is refused by the database
export function remove(id: number, db: DbClient) {
  return db.position.delete({ where: { id }, select: { id: true } })
}
