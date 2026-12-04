import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type NewRow, type Prisma } from '#core/db/prisma'

const reviewSelect = {
  id: true, candidateId: true, revision: true, termsHash: true, managerId: true, hodId: true,
  hrHeadRoleId: true, ceoRoleId: true, status: true, stage: true, decisions: true,
  createdAt: true, createdById: true, updatedAt: true, updatedById: true,
} satisfies Prisma.RecruitmentApprovalSelect
const personSelect = { id: true, firstName: true, middleName: true, lastName: true, employeeCode: true } as const

export function findCurrent(candidateId: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findFirst({ where: { candidateId }, orderBy: { revision: 'desc' }, select: reviewSelect })
}
export function findById(id: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findUnique({ where: { id }, select: reviewSelect })
}
// data access: the service first checks Onboarding View over this candidate's placement.
export function listHistory(candidateId: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findMany({ where: { candidateId }, orderBy: { revision: 'desc' }, select: reviewSelect })
}
// data access: assignment lookup only; service revalidates live identity, portal, placement and terms before returning rows.
export function listAssigned(employeeId: number, activeRoleId: number | null, db: DbClient = prisma) {
  return db.recruitmentApproval.findMany({ where: { status: 'PENDING', OR: activeRoleId === null
    ? [{ stage: 0, managerId: employeeId }, { stage: 1, hodId: employeeId }]
    : [{ stage: 2, hrHeadRoleId: activeRoleId }, { stage: 3, ceoRoleId: activeRoleId }],
  }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: reviewSelect })
}
// data access: names/codes of the two recorded reviewers, after candidate visibility is checked by the service.
export function listPeople(ids: number[], db: DbClient = prisma) {
  return db.employee.findMany({ where: { id: { in: ids } }, select: personSelect })
}
// data access: eligible reviewer picker; service restricts the predicate to the authorized candidate's site/current HOD.
export function listEligiblePeople(where: Prisma.EmployeeWhereInput, db: DbClient = prisma) {
  return db.employee.findMany({ where, select: personSelect, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { id: 'asc' }], take: 35 })
}
// data access: live eligibility check of one named reviewer; the service's predicate pins the id, login, site and HOD/role rules.
// data access: internal single-reviewer eligibility check, constrained by candidate placement or recorded identity in the service.
export function findEligiblePerson(where: Prisma.EmployeeWhereInput, db: DbClient = prisma) {
  return db.employee.findFirst({ where, select: { id: true } })
}
// data access: the appointed HOD of one candidate's plant + department, found after the service has checked candidate access.
// data access: current organizational authority for the authorized candidate post; does not expose a workforce list.
export function findCurrentHod(plantId: number, departmentId: number, active: Prisma.EmployeeWhereInput, at: Date, db: DbClient = prisma) {
  return db.hodAppointment.findFirst({ where: {
    post: { plantId, departmentId, isActive: true }, startsAt: { lte: at },
    OR: [{ endsAt: null }, { endsAt: { gt: at } }], employee: active,
  }, select: { employee: { select: personSelect } } }).then(x => x?.employee ?? null)
}
export function listAuthorityRoles(db: DbClient = prisma) {
  return db.role.findMany({ where: { isSuperAdmin: false, name: { in: ['HR Head', 'CEO'], mode: 'insensitive' } }, select: { name: true, id: true } })
}
// data access: internal authority resolution for one candidate; predicate includes live login, role and placement scope.
export function listRolePeople(where: Prisma.EmployeeWhereInput, db: DbClient = prisma) {
  return db.employee.findMany({ where, select: { id: true } })
}
export function create(data: NewRow<Prisma.RecruitmentApprovalUncheckedCreateInput>, actorId: ActorId, db: DbClient = prisma) {
  return db.recruitmentApproval.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true, revision: true } })
}
export function update(id: number, data: NewRow<Prisma.RecruitmentApprovalUncheckedUpdateInput>, actorId: ActorId, db: DbClient = prisma) {
  return db.recruitmentApproval.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: reviewSelect })
}
export function findLatestResponse(candidateId: number, kind: 'LETTER_OF_INTENT' | 'OFFER_LETTER', db: DbClient = prisma) {
  return db.offerLetter.findFirst({ where: { candidateId, kind }, orderBy: { revision: 'desc' }, select: { response: true, respondedById: true, responseName: true } })
}
