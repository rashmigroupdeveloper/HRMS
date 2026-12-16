import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'

// Database access for shift-change requests.

// (with where they are - the approval's people are limited by data access)
const person = { select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, companyId: true, plantId: true, departmentId: true } } as const
const requestSelect = {
  id: true,
  employeeId: true,
  date: true,
  kind: true,
  requestedShiftId: true,
  swapWithEmployeeId: true,
  reason: true,
  status: true,
  approvalRequestId: true,
  createdAt: true,
  employee: person,
  swapWith: person,
  requestedShift: { select: { id: true, code: true, name: true } },
} satisfies Prisma.ShiftChangeRequestSelect
export type RequestRow = Prisma.ShiftChangeRequestGetPayload<{ select: typeof requestSelect }>

export function create(data: Omit<Prisma.ShiftChangeRequestUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient = prisma) {
  return db.shiftChangeRequest.create({ data: { ...data, ...createdBy(actorId) }, select: requestSelect })
}

export function update(id: number, data: Prisma.ShiftChangeRequestUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.shiftChangeRequest.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: requestSelect })
}

export function find(id: number, db: DbClient = prisma) {
  return db.shiftChangeRequest.findUnique({ where: { id }, select: requestSelect })
}

// A request of this employee for this day still waiting
export function findOpen(employeeId: number, date: Date, exceptId?: number, db: DbClient = prisma) {
  return db.shiftChangeRequest.findFirst({ where: { employeeId, date, status: 'PENDING', ...(exceptId !== undefined && { id: { not: exceptId } }) }, select: { id: true } })
}

// The request of an approval request (the approval service's decision comes back by it)
export function findByApprovalRequestId(approvalRequestId: number, db: DbClient = prisma) {
  return db.shiftChangeRequest.findUnique({ where: { approvalRequestId }, select: requestSelect })
}

export function listByEmployee(employeeId: number, take: number, db: DbClient = prisma) {
  return db.shiftChangeRequest.findMany({ where: { employeeId }, orderBy: { id: 'desc' }, take, select: requestSelect })
}

// The group-wide switch on the attendance settings row (id 1 - the user, 2026-12-16); no row yet = off
export async function findEnabled(db: DbClient = prisma) {
  return (await db.attendanceSetting.findUnique({ where: { id: 1 }, select: { shiftChangeEnabled: true } }))?.shiftChangeEnabled ?? false
}

// (no settings row yet: made with the calendar month as the cycle, as findCycleStartDay reads a missing row)
export function setEnabled(shiftChangeEnabled: boolean, actorId: ActorId, db: DbClient = prisma) {
  return db.attendanceSetting.upsert({
    where: { id: 1 },
    create: { id: 1, cycleStartDay: 1, shiftChangeEnabled, ...createdBy(actorId) },
    update: { shiftChangeEnabled, ...updatedBy(actorId) },
    select: { shiftChangeEnabled: true },
  })
}
