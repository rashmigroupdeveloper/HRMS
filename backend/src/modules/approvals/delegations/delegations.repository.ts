import { type DataScope, scopeWhere } from '#core/auth/scope'
import { createdBy, updatedBy, prisma, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'
const person = { select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, status: true, companyId: true, plantId: true, departmentId: true } } as const
const select = { id: true, createdAt: true, createdById: true, fromEmployeeId: true, toEmployeeId: true, companyId: true, fromDate: true, toDate: true, revokedAt: true, revokedById: true, fromEmployee: person, toEmployee: person, company: { select: { code: true, name: true } } } satisfies Prisma.ApprovalDelegationSelect
export function find(id: number, db: DbClient = prisma) { return db.approvalDelegation.findUnique({ where: { id }, select }) }
export function findUnrevoked(fromEmployeeId: number, companyId: number, db: DbClient = prisma) { return db.approvalDelegation.findFirst({ where: { fromEmployeeId, companyId, revokedAt: null }, select }) }
// data access: routing one already authorized approval step, by its original named owner and subject company; never an API list.
export function findCurrent(fromEmployeeId: number, companyId: number, on: Date, db: DbClient = prisma) { return db.approvalDelegation.findFirst({ where: { fromEmployeeId, companyId, revokedAt: null, fromDate: { lte: on }, toDate: { gte: on } }, select }) }
// data access: candidate owners for the authenticated delegate's own inbox, never a user-supplied identity.
export function listOrigins(toEmployeeId: number, on: Date, db: DbClient = prisma) { return db.approvalDelegation.findMany({ where: { toEmployeeId, revokedAt: null, fromDate: { lte: on }, toDate: { gte: on } }, select: { fromEmployeeId: true, companyId: true } }) }
export async function list(scope: DataScope, input: { companyId?: number | undefined; participantId?: number; page: number; take?: number }, db: DbClient = prisma) {
  const where: Prisma.ApprovalDelegationWhereInput = { AND: [scopeWhere(scope), ...(input.companyId ? [{ companyId: input.companyId }] : []), ...(input.participantId ? [{ OR: [{ fromEmployeeId: input.participantId }, { toEmployeeId: input.participantId }] }] : [])] }
  const [items, total] = await Promise.all([db.approvalDelegation.findMany({ where, select, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (input.page - 1) * 25, take: input.take ?? 25 }), db.approvalDelegation.count({ where })])
  return { items, total }
}
export function create(data: { fromEmployeeId: number; toEmployeeId: number; companyId: number; fromDate: Date; toDate: Date }, actorId: ActorId, db: DbClient = prisma) { return db.approvalDelegation.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } }) }
export async function revoke(id: number, actorId: ActorId, db: DbClient = prisma) { return (await db.approvalDelegation.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date(), revokedById: actorId, ...updatedBy(actorId) } })).count === 1 }
// Serializes a delegated decision with revocation on the same authority row. No raw SQL writes; the audit records use.
export async function claim(id: number, actorId: ActorId, on: Date, db: DbClient) { return (await db.approvalDelegation.updateMany({ where: { id, toEmployeeId: actorId, revokedAt: null, fromDate: { lte: on }, toDate: { gte: on } }, data: { ...updatedBy(actorId), updatedAt: new Date() } })).count === 1 }
