import { type DataScope, scopeWhere } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma, type ProfileChangeSection } from '#core/db/prisma'

const omitMemberAudit = { id: true, employeeId: true, createdAt: true, createdById: true, updatedAt: true, updatedById: true } as const

const liveStateSelect = {
  id: true,
  employeeCode: true,
  firstName: true,
  middleName: true,
  lastName: true,
  status: true,
  joiningType: true,
  gender: true,
  maritalStatus: true,
  companyId: true,
  plantId: true,
  departmentId: true,
  company: { select: { code: true, name: true } },
  statutory: {
    select: {
      esicApplicable: true,
      gratuityNoFamily: true,
      gratuityParentsNotDependent: true,
      gratuityHusbandsParentsNotDependent: true,
      gratuityHusbandExcludedOn: true,
    },
  },
  addresses: {
    where: { type: { in: ['PRESENT', 'PERMANENT'] } },
    select: { type: true, houseNo: true, locality: true, cityOrVillage: true, district: true, state: true, postalCode: true },
  },
  familyMembers: { omit: omitMemberAudit, orderBy: { id: 'asc' } },
  nominees: { omit: omitMemberAudit, orderBy: [{ scheme: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.EmployeeSelect

export type LiveProfileState = NonNullable<Awaited<ReturnType<typeof findLiveState>>>

const requestSelect = {
  id: true,
  employeeId: true,
  section: true,
  reason: true,
  beforeSnapshotEncrypted: true,
  beforeHash: true,
  proposedSnapshotEncrypted: true,
  approvalRequestId: true,
  closedAt: true,
  appliedAt: true,
  createdAt: true,
  updatedAt: true,
  employee: {
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      companyId: true,
      plantId: true,
      departmentId: true,
      company: { select: { code: true, name: true } },
    },
  },
  approvalRequest: {
    select: {
      id: true,
      status: true,
      summary: true,
      createdAt: true,
      closedAt: true,
      cancelReason: true,
    },
  },
} satisfies Prisma.EmployeeProfileChangeRequestSelect

export type ProfileChangeRequestRow = NonNullable<Awaited<ReturnType<typeof findById>>>

// data access: single employee state for authenticated owner (viewer.employeeId) or an already-scoped request id.
export function findLiveState(employeeId: number, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { id: employeeId }, select: liveStateSelect })
}

// data access: single record fetched before ownership / two-area scope / approval-participant check in the service.
export function findById(id: number, db: DbClient = prisma) {
  return db.employeeProfileChangeRequest.findUnique({ where: { id }, select: requestSelect })
}

// data access: single record looked up by approvalRequestId before permission check or approval decision handling.
export function findByApproval(approvalRequestId: number, db: DbClient = prisma) {
  return db.employeeProfileChangeRequest.findUnique({ where: { approvalRequestId }, select: requestSelect })
}

// data access: open-request guard on the authenticated owner and section before raising a new request.
export function findOpenForSection(employeeId: number, section: ProfileChangeSection, db: DbClient = prisma) {
  return db.employeeProfileChangeRequest.findFirst({ where: { employeeId, section, closedAt: null }, select: { id: true, approvalRequestId: true } })
}

// data access: bounded list of the authenticated owner's own requests (viewer.employeeId from session, never query param).
export function listOwn(employeeId: number, db: DbClient = prisma) {
  return db.employeeProfileChangeRequest.findMany({
    where: { employeeId },
    select: requestSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 50,
  })
}

export async function listScoped(
  employeesScope: DataScope,
  personalScope: DataScope,
  filter: { section?: ProfileChangeSection | undefined; status: 'PENDING' | 'ALL'; employeeCode?: string | undefined; page: number; pageSize: number },
  db: DbClient = prisma,
) {
  const where: Prisma.EmployeeProfileChangeRequestWhereInput = {
    AND: [
      { employee: scopeWhere(employeesScope) },
      { employee: scopeWhere(personalScope) },
      ...(filter.section ? [{ section: filter.section }] : []),
      ...(filter.status === 'PENDING' ? [{ closedAt: null }] : []),
      ...(filter.employeeCode ? [{ employee: { employeeCode: filter.employeeCode } }] : []),
    ],
  }
  const [items, total] = await Promise.all([
    db.employeeProfileChangeRequest.findMany({
      where,
      select: requestSelect,
      orderBy: [{ closedAt: 'asc' }, { createdAt: 'desc' }, { id: 'desc' }],
      skip: (filter.page - 1) * filter.pageSize,
      take: filter.pageSize,
    }),
    db.employeeProfileChangeRequest.count({ where }),
  ])
  return { items, total }
}

export function createRequest(
  data: Omit<Prisma.EmployeeProfileChangeRequestUncheckedCreateInput, 'createdById' | 'updatedById'>,
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.employeeProfileChangeRequest.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function updateRequest(
  id: number,
  data: Prisma.EmployeeProfileChangeRequestUncheckedUpdateInput,
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.employeeProfileChangeRequest.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}
