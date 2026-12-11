import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'

// Database access for regularization policies (2026-12-11).

export const policySelect = {
  id: true,
  name: true,
  opensAfterMinutes: true,
  closeRule: true,
  openForMinutes: true,
  closeDaysAfter: true,
  closeAtMinute: true,
  isActive: true,
  updatedAt: true,
  updatedById: true,
  // the shifts that follow it
  shifts: { orderBy: { code: 'asc' }, select: { id: true, code: true, name: true, isActive: true } },
} satisfies Prisma.RegularizationPolicySelect
export type PolicyRow = Prisma.RegularizationPolicyGetPayload<{ select: typeof policySelect }>
export type Rules = Pick<PolicyRow, 'opensAfterMinutes' | 'closeRule' | 'openForMinutes' | 'closeDaysAfter' | 'closeAtMinute'>

export function list(includeInactive: boolean, db: DbClient = prisma) {
  return db.regularizationPolicy.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: { name: 'asc' }, select: policySelect })
}

export function find(id: number, db: DbClient = prisma) {
  return db.regularizationPolicy.findUnique({ where: { id }, select: policySelect })
}

export async function create(data: { name: string } & Rules, actorId: ActorId, db: DbClient = prisma) {
  return (await db.regularizationPolicy.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })).id
}

export function update(id: number, data: Partial<{ name: string; isActive: boolean } & Rules>, actorId: ActorId, db: DbClient = prisma) {
  return db.regularizationPolicy.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

// The policy each of these shifts follows (the window of a day on that shift)
export async function listForShifts(shiftIds: number[], db: DbClient = prisma) {
  const rows = await db.shift.findMany({
    where: { id: { in: shiftIds } },
    select: { id: true, regularizationPolicy: { select: { id: true, name: true, opensAfterMinutes: true, closeRule: true, openForMinutes: true, closeDaysAfter: true, closeAtMinute: true } } },
  })
  return new Map(rows.map((r) => [r.id, r.regularizationPolicy]))
}
