import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'

// Database access for regularization / on-duty requests (2026-11-22).

// Shares the leave-application guard: leave, missed-punch and on-duty requests reserve the same employee halves.
export async function lockEmployee(employeeId: number, db: DbClient) {
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('leave-applications'), ${employeeId}::int)::text AS locked`
}

const requestSelect = {
  id: true,
  employeeId: true,
  kind: true,
  fromDate: true,
  toDate: true,
  portion: true,
  fromAt: true,
  toAt: true,
  reason: true,
  status: true,
  approvalRequestId: true,
  createdAt: true,
  employee: { select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, companyId: true, plantId: true, departmentId: true } },
} satisfies Prisma.RegularizationRequestSelect
export type RequestRow = Prisma.RegularizationRequestGetPayload<{ select: typeof requestSelect }>

export function create(data: Omit<Prisma.RegularizationRequestUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient = prisma) {
  return db.regularizationRequest.create({ data: { ...data, ...createdBy(actorId) }, select: requestSelect })
}

export function update(id: number, data: Prisma.RegularizationRequestUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.regularizationRequest.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: requestSelect })
}

export function find(id: number, db: DbClient = prisma) {
  return db.regularizationRequest.findUnique({ where: { id }, select: requestSelect })
}

// The request of an approval request (the approval service's decision comes back by it)
export function findByApprovalRequestId(approvalRequestId: number, db: DbClient = prisma) {
  return db.regularizationRequest.findUnique({ where: { approvalRequestId }, select: requestSelect })
}

// One employee's requests, newest first
export function listByEmployee(employeeId: number, take: number, db: DbClient = prisma) {
  return db.regularizationRequest.findMany({ where: { employeeId }, orderBy: { id: 'desc' }, take, select: requestSelect })
}

// Whether the employee has a request by time waiting for approval on a work day (one at a time - the user, 2026-12-16)
export async function findWaitingOnDay(employeeId: number, date: Date, exceptId: number | undefined, db: DbClient = prisma) {
  return db.regularizationRequest.findFirst({
    where: { employeeId, fromDate: date, portion: null, status: 'PENDING', ...(exceptId !== undefined && { id: { not: exceptId } }) },
    select: { id: true },
  })
}
