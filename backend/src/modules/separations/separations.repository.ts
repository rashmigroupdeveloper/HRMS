import { type DataScope, scopeWhere } from '#core/auth/scope'
import { prisma, createdBy, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'

const policySelect = { id: true, updatedAt: true, clearanceRules: { orderBy: { id: 'asc' }, select: { label: true, roleId: true, isRequired: true, isActive: true, role: { select: { name: true } } } } } satisfies Prisma.CompanyExitPolicySelect
export function findPolicy(companyId: number, db: DbClient = prisma) {
  return db.companyExitPolicy.findUnique({ where: { companyId }, select: policySelect })
}
// data access: shared role-name picker only, no holders or access assignments. Used by authorized exit policy editors.
export function listClearanceRoles(db: DbClient = prisma) {
  return db.role.findMany({ where: { OR: [{ isSuperAdmin: true }, { permissions: { some: { area: 'EXIT_CLEARANCE', level: 'WRITE' } } }] }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
}
export async function savePolicy(companyId: number, expected: Date | null, rules: { label: string; roleId: number; isRequired: boolean; isActive: boolean }[], actorId: ActorId, db: DbClient = prisma) {
  let id: number
  if (expected === null) id = (await db.companyExitPolicy.create({ data: { companyId, ...createdBy(actorId) }, select: { id: true } })).id
  else {
    const changed = await db.companyExitPolicy.updateMany({ where: { companyId, updatedAt: expected }, data: { ...updatedBy(actorId), updatedAt: new Date() } })
    if (!changed.count) return false
    id = (await db.companyExitPolicy.findUniqueOrThrow({ where: { companyId }, select: { id: true } })).id
  }
  await db.exitClearanceRule.deleteMany({ where: { policyId: id } })
  for (const rule of rules) await db.exitClearanceRule.create({ data: { ...rule, policyId: id, ...createdBy(actorId) }, select: { id: true } })
  return true
}
// data access: own-record identity is supplied by the authenticated session, or a previously authorized case; never request identity.
export function findSubject(id: number, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { id }, select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, companyId: true, plantId: true, departmentId: true, status: true, dateOfJoining: true, dateOfLeaving: true, confirmationDate: true, noticeMonthsProbation: true, noticeMonthsConfirmed: true } })
}
const caseSelect = {
  id: true, employeeId: true, companyId: true, kind: true, state: true, reason: true, filedOn: true, requestedLwd: true, approvedLwd: true, noticeMonths: true, noticeResolutionReason: true, approvalRequestId: true, createdAt: true,
  employee: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true, companyId: true, plantId: true, departmentId: true } },
  company: { select: { code: true, name: true } },
  clearances: { orderBy: { id: 'asc' }, select: { label: true, isRequired: true, state: true, role: { select: { name: true } } } },
} satisfies Prisma.SeparationCaseSelect
export function findCase(id: number, db: DbClient = prisma) { return db.separationCase.findUnique({ where: { id }, select: caseSelect }) }
export function findByApproval(approvalRequestId: number, db: DbClient = prisma) { return db.separationCase.findUnique({ where: { approvalRequestId }, select: caseSelect }) }
// data access: only the authenticated employee's history, passed from session; no arbitrary employee picker.
export function listOwn(employeeId: number, db: DbClient = prisma) { return db.separationCase.findMany({ where: { employeeId }, select: caseSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }) }
export async function list(scope: DataScope, input: { companyId?: number | undefined; state?: Prisma.SeparationCaseWhereInput['state']; page: number; take?: number }, db: DbClient = prisma) {
  const where: Prisma.SeparationCaseWhereInput = { AND: [{ employee: scopeWhere(scope) }, ...(input.companyId ? [{ companyId: input.companyId }] : []), ...(input.state ? [{ state: input.state }] : [])] }
  const [items, total] = await Promise.all([db.separationCase.findMany({ where, select: caseSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (input.page - 1) * 25, take: input.take ?? 25 }), db.separationCase.count({ where })])
  return { items, total }
}
export function create(data: Omit<Prisma.SeparationCaseUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient = prisma) { return db.separationCase.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } }) }
export function update(id: number, data: Prisma.SeparationCaseUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) { return db.separationCase.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } }) }
export async function resolveNotice(id: number, data: { noticeMonths: number; noticeResolutionReason: string; noticeResolvedAt: Date; noticeResolvedById: number }, actorId: ActorId, db: DbClient = prisma) {
  return (await db.separationCase.updateMany({ where: { id, state: 'SUBMITTED', noticeMonths: null }, data: { ...data, ...updatedBy(actorId) } })).count === 1
}
export function createClearance(data: { separationCaseId: number; label: string; roleId: number; isRequired: boolean }, actorId: ActorId, db: DbClient = prisma) { return db.exitClearance.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } }) }
