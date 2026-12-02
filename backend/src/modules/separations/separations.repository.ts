import { type DataScope, scopeWhere } from '#core/auth/scope'
import { prisma, createdBy, updatedBy, type ActorId, type DbClient, type ExitClearanceState, type Prisma } from '#core/db/prisma'

const policySelect = { id: true, companyId: true, updatedAt: true, hrFinaliserRoleId: true, terminationApprovalRequired: true, interviewEnabled: true, interviewReviewerRoleId: true, clearanceRules: { orderBy: { id: 'asc' }, select: { id: true, label: true, stage: true, roleId: true, isRequired: true, isActive: true, role: { select: { name: true } } } } } satisfies Prisma.CompanyExitPolicySelect
export function findPolicy(companyId: number | null, db: DbClient = prisma) {
  return db.companyExitPolicy.findFirst({ where: companyId === null ? { companyId: null } : { OR: [{ companyId }, { companyId: null }] }, select: policySelect, orderBy: { companyId: { sort: 'asc', nulls: 'last' } } })
}
export function findOwnPolicy(companyId: number | null, db: DbClient = prisma) { return db.companyExitPolicy.findFirst({ where: { companyId }, select: policySelect }) }
// data access: shared role definitions, never holders. No role name grants authority.
export function listRolesFor(area: 'EXIT_CLEARANCE' | 'EXIT_MANAGEMENT' | 'EXIT_INTERVIEWS' | 'EXIT_TERMINATIONS', db: DbClient = prisma) {
  return db.role.findMany({ where: { OR: [{ isSuperAdmin: true }, { permissions: { some: { area, level: 'WRITE' } } }] }, select: { id: true, name: true }, orderBy: { name: 'asc' } })
}
export function listClearanceRoles(db: DbClient = prisma) { return listRolesFor('EXIT_CLEARANCE', db) }
export async function savePolicy(companyId: number | null, expected: Date | null, rules: { label: string; stage?: 'IT' | 'ADMIN' | 'FINANCE' | null; roleId: number; isRequired: boolean; isActive: boolean }[], actorId: ActorId, db: DbClient = prisma, settings: { hrFinaliserRoleId?: number | null | undefined; terminationApprovalRequired?: boolean | null | undefined; interviewEnabled?: boolean | undefined; interviewReviewerRoleId?: number | null | undefined } = {}) {
  const own = await findOwnPolicy(companyId, db)
  let id: number
  if (expected === null) {
    if (own) return false
    id = (await db.companyExitPolicy.create({ data: { companyId, ...settings, ...createdBy(actorId) }, select: { id: true } })).id
  } else {
    if (!own || own.updatedAt.getTime() !== expected.getTime()) return false
    const changed = await db.companyExitPolicy.updateMany({ where: { id: own.id, updatedAt: expected }, data: { ...settings, ...updatedBy(actorId), updatedAt: new Date() } })
    if (!changed.count) return false
    id = own.id
  }
  await db.exitClearanceRule.deleteMany({ where: { policyId: id } })
  for (const rule of rules) await db.exitClearanceRule.create({ data: { ...rule, stage: rule.stage ?? null, policyId: id, ...createdBy(actorId) }, select: { id: true } })
  return true
}
// data access: own-record identity is supplied by the authenticated session, or a previously authorized case; never request identity.
export function findSubject(id: number, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { id }, select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, companyId: true, plantId: true, departmentId: true, status: true, dateOfJoining: true, dateOfLeaving: true, confirmationDate: true, noticeMonthsProbation: true, noticeMonthsConfirmed: true } })
}
const caseSelect = {
  finalisedAt: true, finalisedById: true, finalisationNote: true, accessClosedAt: true, closeError: true, settlementRunId: true, waivedNoticeDays: true, waiverReason: true, waiverApprovalRequestId: true, waiverAppliedAt: true, createdById: true,
  interview: { select: { id: true, reviewerRoleId: true, submittedAt: true, declinedAt: true, reviewedAt: true } },
  id: true, employeeId: true, companyId: true, kind: true, state: true, reason: true, filedOn: true, requestedLwd: true, approvedLwd: true, noticeMonths: true, noticeResolutionReason: true, approvalRequestId: true, createdAt: true,
  employee: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true, companyId: true, plantId: true, departmentId: true } },
  company: { select: { code: true, name: true } },
  clearances: { orderBy: { id: 'asc' }, select: { id: true, roleId: true, stage: true, approvalRequestId: true, note: true, decidedAt: true, decidedById: true, label: true, isRequired: true, state: true, role: { select: { name: true } } } },
} satisfies Prisma.SeparationCaseSelect
export function findCase(id: number, db: DbClient = prisma) { return db.separationCase.findUnique({ where: { id }, select: caseSelect }) }
export function findByApproval(approvalRequestId: number, db: DbClient = prisma) { return db.separationCase.findUnique({ where: { approvalRequestId }, select: caseSelect }) }
// data access: only the authenticated employee's history, passed from session; no arbitrary employee picker.
export function listOwn(employeeId: number, db: DbClient = prisma) { return db.separationCase.findMany({ where: { employeeId }, select: caseSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100 }) }
export async function list(scope: DataScope, input: { phase?: 'APPROVAL' | 'CLEARANCE' | 'POST_CLEARANCE' | 'CLOSED' | undefined; companyId?: number | undefined; state?: Prisma.SeparationCaseWhereInput['state']; page: number; take?: number }, db: DbClient = prisma) {
  const completed: ExitClearanceState[] = ['CLEARED', 'WAIVED', 'REFERRED_TO_FINANCE']
  const phase: Prisma.SeparationCaseWhereInput = input.phase === 'APPROVAL' ? { state: 'SUBMITTED' } : input.phase === 'CLOSED' ? { finalisedAt: { not: null } } : input.phase === 'POST_CLEARANCE' ? { state: { in: ['APPROVED', 'EXITED'] }, finalisedAt: null, clearances: { some: {}, none: { isRequired: true, state: { notIn: completed } } } } : input.phase === 'CLEARANCE' ? { state: { in: ['APPROVED', 'EXITED'] }, finalisedAt: null, OR: [{ clearances: { none: {} } }, { clearances: { some: { isRequired: true, state: { notIn: completed } } } }] } : {}
  const where: Prisma.SeparationCaseWhereInput = { AND: [phase, { employee: scopeWhere(scope) }, ...(input.companyId ? [{ companyId: input.companyId }] : []), ...(input.state ? [{ state: input.state }] : [])] }
  const [items, total] = await Promise.all([db.separationCase.findMany({ where, select: caseSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (input.page - 1) * 25, take: input.take ?? 25 }), db.separationCase.count({ where })])
  return { items, total }
}
export function create(data: Omit<Prisma.SeparationCaseUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient = prisma) { return db.separationCase.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } }) }
export function update(id: number, data: Prisma.SeparationCaseUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) { return db.separationCase.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } }) }
export async function resolveNotice(id: number, data: { noticeMonths: number; noticeResolutionReason: string; noticeResolvedAt: Date; noticeResolvedById: number }, actorId: ActorId, db: DbClient = prisma) {
  return (await db.separationCase.updateMany({ where: { id, state: 'SUBMITTED', noticeMonths: null }, data: { ...data, ...updatedBy(actorId) } })).count === 1
}
export function createClearance(data: { separationCaseId: number; label: string; roleId: number; isRequired: boolean; stage?: 'IT' | 'ADMIN' | 'FINANCE' | null }, actorId: ActorId, db: DbClient = prisma) { return db.exitClearance.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } }) }

export function clearances(id: number, db: DbClient = prisma) { return db.exitClearance.findMany({ where: { separationCaseId: id }, select: { id: true, separationCaseId: true, label: true, roleId: true, stage: true, state: true, isRequired: true, note: true, approvalRequestId: true, decidedAt: true, decidedById: true, role: { select: { name: true } } }, orderBy: { id: 'asc' } }) }
export function findClearance(id: number, db: DbClient = prisma) { return db.exitClearance.findUnique({ where: { id }, select: { id: true, separationCaseId: true, stage: true, state: true, roleId: true, label: true, approvalRequestId: true } }) }
export function findClearanceByApproval(approvalRequestId: number, db: DbClient = prisma) { return db.exitClearance.findUnique({ where: { approvalRequestId }, select: { id: true, separationCaseId: true, stage: true, state: true, roleId: true, label: true, approvalRequestId: true } }) }
export function updateClearance(id: number, data: Prisma.ExitClearanceUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) { return db.exitClearance.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } }) }
export function removeUnroutedClearances(separationCaseId: number, db: DbClient = prisma) { return db.exitClearance.deleteMany({ where: { separationCaseId, approvalRequestId: null, state: 'PENDING' } }) }
export function findByWaiver(waiverApprovalRequestId: number, db: DbClient = prisma) { return db.separationCase.findUnique({ where: { waiverApprovalRequestId }, select: caseSelect }) }
export function subjects(scope: DataScope, managementScope: DataScope, search: string, db: DbClient = prisma) { return db.employee.findMany({ where: { AND: [scopeWhere(scope), scopeWhere(managementScope), { status: { in: ['ACTIVE', 'ON_NOTICE'] } }, { OR: [{ employeeCode: { contains: search, mode: 'insensitive' } }, { firstName: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } }] }] }, select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true }, take: 30 }) }
export function subjectByCode(scope: DataScope, employeeCode: string, db: DbClient = prisma) { return db.employee.findFirst({ where: { AND: [scopeWhere(scope), { employeeCode }] }, select: { id: true, companyId: true, plantId: true, departmentId: true, status: true, dateOfJoining: true, dateOfLeaving: true } }) }
// data access: a known custody subject, under its employee lock; used to invalidate signed facts after a stock change.
export function activeForSubject(employeeId: number, db: DbClient = prisma) { return db.separationCase.findMany({ where: { employeeId, state: { in: ['APPROVED', 'EXITED'] }, finalisedAt: null }, select: caseSelect }) }
export function due(scope: DataScope, before: Date, db: DbClient = prisma) { return db.separationCase.findMany({ where: { AND: [{ employee: scopeWhere(scope) }, { state: { in: ['APPROVED', 'EXITED'] }, approvedLwd: { lt: before }, accessClosedAt: null }] }, select: caseSelect, take: 200, orderBy: { id: 'asc' } }) }
const resolutionSelect = { id: true, separationCaseId: true, assetAssignmentId: true, issueKind: true, note: true, proposedAmount: true, approvedAmount: true, currency: true, financeOutcome: true, financeNote: true, decidedAt: true, decidedById: true, assignment: { select: { assetId: true, employeeId: true, returnedAt: true, writtenOffAt: true, asset: { select: { assetTag: true, brand: true, model: true } } } } } satisfies Prisma.ExitAssetResolutionSelect
// data access: item facts for an already authorised exit case. Does not enumerate any other employee's records.
export function resolutions(separationCaseId: number, db: DbClient = prisma) { return db.exitAssetResolution.findMany({ where: { separationCaseId }, select: resolutionSelect, orderBy: { id: 'asc' } }) }
export function findResolution(id: number, db: DbClient = prisma) { return db.exitAssetResolution.findUnique({ where: { id }, select: resolutionSelect }) }
export function createResolution(data: Omit<Prisma.ExitAssetResolutionUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient = prisma) { return db.exitAssetResolution.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } }) }
export function updateResolution(id: number, data: Prisma.ExitAssetResolutionUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) { return db.exitAssetResolution.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } }) }

// data access: one existing payroll settlement's subject/date, authorised in payroll before lifecycle handoff.
export function findForSettlement(employeeId: number, approvedLwd: Date, db: DbClient = prisma) { return db.separationCase.findFirst({ where: { employeeId, approvedLwd, state: { in: ['APPROVED', 'EXITED'] } }, select: { ...caseSelect, finalisedById: true }, orderBy: { id: 'desc' } }) }

// data access: one employee already authorised for document issuance or payroll handoff, never a case browse.
export function latestLifecycle(employeeId: number, db: DbClient = prisma) { return db.separationCase.findFirst({ where: { employeeId, state: { in: ['SUBMITTED', 'APPROVED', 'EXITED'] } }, select: caseSelect, orderBy: { id: 'desc' } }) }
