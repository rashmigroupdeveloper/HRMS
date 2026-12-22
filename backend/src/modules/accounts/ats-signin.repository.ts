import { createdBy, prisma, updatedBy, type ActorId, type DbClient } from '#core/db/prisma'

const identity = {
  id: true, employeeId: true, disabledAt: true, requiresResetOtp: true, mustChangePassword: true, lockedUntil: true,
  employee: { select: { employeeCode: true, workEmail: true, status: true, dateOfLeaving: true } },
} as const
const link = { id: true, subject: true, identityHash: true, nonceToken: true, accountId: true } as const
const grant = {
  id: true, sessionId: true, handleToken: true, challengeHash: true, expiresAt: true, consumedAt: true,
  link: { select: link }, session: { select: { expiresAt: true, account: { select: identity } } },
} as const

// data access: One named login for a group-wide access administrator.
export function target(employeeCode: string, db: DbClient = prisma) {
  return db.userAccount.findFirst({ where: { employee: { employeeCode } }, select: { ...identity, atsLink: { select: link } } })
}
export function own(accountId: number, db: DbClient = prisma) {
  return db.atsAccountLink.findUnique({ where: { accountId }, select: { ...link, account: { select: identity } } })
}
export function connect(accountId: number, subject: string, identityHash: string, actor: ActorId, db: DbClient) {
  return db.atsAccountLink.create({ data: { accountId, subject, identityHash, ...createdBy(actor) }, select: { id: true } })
}
export function disconnect(id: number, db: DbClient) {
  return db.atsAccountLink.delete({ where: { id }, select: { id: true } })
}
export function issue(sessionId: number, linkId: number, codeHash: string, challengeHash: string, expiresAt: Date, actor: ActorId, db: DbClient) {
  return db.atsSignInGrant.create({ data: { sessionId, linkId, codeHash, challengeHash, expiresAt, ...createdBy(actor) }, select: { id: true } })
}
export function byCode(codeHash: string, db: DbClient) {
  return db.atsSignInGrant.findUnique({ where: { codeHash }, select: grant })
}
export function byHandle(handleToken: string, db: DbClient = prisma) {
  return db.atsSignInGrant.findUnique({ where: { handleToken }, select: grant })
}
export function consume(id: number, now: Date, actor: ActorId, db: DbClient) {
  return db.atsSignInGrant.updateMany({
    where: { id, consumedAt: null, expiresAt: { gt: now } },
    data: { consumedAt: now, consumedById: actor, ...updatedBy(actor) },
  })
}
