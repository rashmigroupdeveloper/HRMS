import { createdBy, prisma, updatedBy, type ActorId, type DbClient } from '#core/db/prisma'
import type { DraftKind } from './intake-drafts.schema.js'

const select = { revision: true, detailsEncrypted: true, updatedAt: true } as const
export function find(accountId: number, kind: DraftKind, db: DbClient = prisma) {
  return db.hiringIntakeDraft.findUnique({ where: { accountId_kind: { accountId, kind } }, select })
}
export function save(accountId: number, kind: DraftKind, revision: string, detailsEncrypted: string, actorId: ActorId, db: DbClient = prisma) {
  return db.hiringIntakeDraft.upsert({
    where: { accountId_kind: { accountId, kind } },
    create: { accountId, kind, revision, detailsEncrypted, ...createdBy(actorId) },
    update: { revision, detailsEncrypted, ...updatedBy(actorId) },
    select,
  })
}
export function remove(accountId: number, kind: DraftKind, db: DbClient = prisma) {
  return db.hiringIntakeDraft.delete({ where: { accountId_kind: { accountId, kind } }, select: { id: true } })
}
