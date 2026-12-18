import { createdBy, IDS_AT_ONCE, prisma, readInBatches, updatedBy, type ActorId, type DbClient, type LeaveStatus, type Prisma } from '#core/db/prisma'

// Database access for leave applications (2026-11-22).

const applicationSelect = {
  id: true,
  employeeId: true,
  leaveTypeId: true,
  fromDate: true,
  toDate: true,
  fromSecondHalf: true,
  toFirstHalf: true,
  days: true,
  reason: true,
  status: true,
  approvalRequestId: true,
  cancelApprovalRequestId: true,
  cancelReason: true,
  createdAt: true,
  leaveType: { select: { id: true, code: true, name: true, isPaid: true, holidaysOnly: true } },
  employee: { select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, salesClassification: true, companyId: true, plantId: true, departmentId: true } },
} satisfies Prisma.LeaveApplicationSelect
export type ApplicationRow = Prisma.LeaveApplicationGetPayload<{ select: typeof applicationSelect }>

export function create(data: Omit<Prisma.LeaveApplicationUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient = prisma) {
  return db.leaveApplication.create({ data: { ...data, ...createdBy(actorId) }, select: applicationSelect })
}

export function update(id: number, data: Prisma.LeaveApplicationUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.leaveApplication.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: applicationSelect })
}

export function find(id: number, db: DbClient = prisma) {
  return db.leaveApplication.findUnique({ where: { id }, select: applicationSelect })
}

// data access: by its approval request - the approval service decided who may act on it
// The application of an approval request - the leave's own, or the one to cancel it
export function findByApprovalRequestId(approvalRequestId: number, db: DbClient = prisma) {
  return db.leaveApplication.findFirst({ where: { OR: [{ approvalRequestId }, { cancelApprovalRequestId: approvalRequestId }] }, select: applicationSelect })
}

// One employee's applications, newest first
export function listByEmployee(employeeId: number, take: number, db: DbClient = prisma) {
  return db.leaveApplication.findMany({ where: { employeeId }, orderBy: [{ fromDate: 'desc' }, { id: 'desc' }], take, select: applicationSelect })
}

// These employees' applications overlapping from..to, of these statuses (the service chose the employees)
export async function listForEmployees(employeeIds: number[], from: Date, to: Date, statuses: LeaveStatus[], db: DbClient = prisma) {
  if (!employeeIds.length) return []
  const read = (some: number[]) =>
    db.leaveApplication.findMany({
      where: { employeeId: { in: some }, fromDate: { lte: to }, toDate: { gte: from }, status: { in: statuses } },
      orderBy: [{ fromDate: 'asc' }, { id: 'asc' }],
      take: 2000,
      select: applicationSelect,
    })
  if (employeeIds.length <= IDS_AT_ONCE) return read(employeeIds)
  // everyone at once is more than one query can carry (32,767 values): some at a time - each part's first 2,000 - and
  // then the first 2,000 of them all, in the same order
  return (await readInBatches(employeeIds, read)).sort((a, b) => a.fromDate.getTime() - b.fromDate.getTime() || a.id - b.id).slice(0, 2000)
}

// The leave of types taken only on their holiday dates, waiting or approved, overlapping from..to (only these employees',
// when given) - checked again when holidays or someone's holiday list change (2026-11-24)
// data access: a system step after a holiday change - the leave is checked, nothing is returned to a viewer
export function listHolidayLeave(from: Date, to: Date, employeeIds: number[] | undefined, db: DbClient = prisma) {
  return db.leaveApplication.findMany({
    where: { fromDate: { lte: to }, toDate: { gte: from }, status: { in: ['PENDING', 'APPROVED'] }, leaveType: { holidaysOnly: true }, ...(employeeIds && { employeeId: { in: employeeIds } }) },
    orderBy: { id: 'asc' },
    select: applicationSelect,
  })
}

// How many waiting / approved leave of this type cover the date - an on-application holiday already taken (2026-11-25)
// data access: a check on the holiday itself (may it still change?) - only a count, no one's leave is returned
export function countCovering(leaveTypeId: number, date: Date, db: DbClient = prisma) {
  return db.leaveApplication.count({ where: { leaveTypeId, fromDate: { lte: date }, toDate: { gte: date }, status: { in: ['PENDING', 'APPROVED'] } } })
}

// Holds this employee's leave requests until the transaction ends: an application is checked again after it, so two sent at
// the same moment (a double click) cannot both pass the overlap and balance checks (2026-11-23)
export async function lockEmployee(employeeId: number, db: DbClient) {
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('leave-applications'), ${employeeId}::int)::text AS locked`
}

// data access: the attendance month lock's checklist (the user, 2026-12-18) - every company's leave applications over the
// month still waiting for approval; a count, no one's record (one lock covers every company)
export function countPendingOver(from: Date, to: Date, db: DbClient = prisma) {
  return db.leaveApplication.count({ where: { status: 'PENDING', fromDate: { lte: to }, toDate: { gte: from } } })
}
