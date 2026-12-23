import { createdBy, prisma, updatedBy, type ActorId, type DbClient } from '#core/db/prisma'

// Data access layer of the e-mail settings: the only place that changes them (core/mail reads them where an e-mail
// leaves). Settings shared by every company, not people's records (CLAUDE.md section 8, rule 6).

export function listSwitches(db: DbClient = prisma) {
  return db.mailSwitch.findMany({ select: { key: true, enabled: true, updatedAt: true, updatedById: true }, orderBy: { key: 'asc' } })
}

// A row exists only once someone switched that kind (no row = on)
export function setSwitch(key: string, enabled: boolean, actorId: ActorId, db: DbClient = prisma) {
  return db.mailSwitch.upsert({
    where: { key },
    create: { key, enabled, ...createdBy(actorId) },
    update: { enabled, ...updatedBy(actorId) },
    select: { key: true, enabled: true },
  })
}

const blockedSelect = { id: true, email: true, note: true, createdAt: true, createdById: true } as const

export function listBlocked(db: DbClient = prisma) {
  return db.mailBlockedAddress.findMany({ select: blockedSelect, orderBy: { email: 'asc' } })
}

export function findBlocked(id: number, db: DbClient = prisma) {
  return db.mailBlockedAddress.findUnique({ where: { id }, select: blockedSelect })
}

export function findBlockedByEmail(email: string, db: DbClient = prisma) {
  return db.mailBlockedAddress.findUnique({ where: { email }, select: blockedSelect })
}

export function createBlocked(data: { email: string; note: string | null }, actorId: ActorId, db: DbClient = prisma) {
  return db.mailBlockedAddress.create({ data: { ...data, ...createdBy(actorId) }, select: blockedSelect })
}

export function deleteBlocked(id: number, db: DbClient = prisma) {
  return db.mailBlockedAddress.delete({ where: { id }, select: { id: true } })
}
