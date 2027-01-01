import { scopeWhere, type DataScope } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'
import type { ListInput } from './guest-houses.schema.js'

const select = {
  id: true, employeeId: true, companyId: true, plantId: true, departmentId: true,
  bookingReference: true, checkIn: true, checkOut: true, amount: true,
  releasedAt: true, releasedById: true, updatedAt: true, payrollRunEmployeeId: true,
  employee: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
  company: { select: { code: true, isIndiaPayroll: true } },
  plant: { select: { name: true } },
  department: { select: { name: true } },
  payrollRunEmployee: { select: { run: { select: { payMonth: true, status: true } } } },
} satisfies Prisma.GuestHouseChargeSelect

export function lockSources(db: DbClient) {
  return db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('guest-house-financial-sources'))::text`
}

export async function list(scope: DataScope, input: ListInput, db: DbClient = prisma) {
  const search = input.search ? { contains: input.search, mode: 'insensitive' as const } : undefined
  const status: Prisma.GuestHouseChargeWhereInput =
    input.status === 'DRAFT' ? { releasedAt: null } :
      input.status === 'RELEASED' ? { releasedAt: { not: null }, payrollRunEmployeeId: null } :
        input.status === 'IN_PAYROLL' ? { payrollRunEmployeeId: { not: null } } : {}
  const where: Prisma.GuestHouseChargeWhereInput = {
    AND: [
      scopeWhere(scope),
      status,
      ...(search ? [{ OR: [{ bookingReference: search }, { employee: { OR: [{ employeeCode: search }, { firstName: search }, { lastName: search }] } }] }] : []),
    ],
  }
  if (input.checkoutMonth) {
    const month = input.checkoutMonth
    where.checkOut = { gte: month, lt: new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1)) }
  }
  const [items, totals] = await Promise.all([
    db.guestHouseCharge.findMany({ where, select, orderBy: [{ checkOut: 'desc' }, { id: 'desc' }], skip: (input.page - 1) * 50, take: 50 }),
    db.guestHouseCharge.aggregate({ where, _count: { _all: true }, _sum: { amount: true } }),
  ])
  return { items, total: totals._count._all, totalAmount: totals._sum.amount?.toNumber() ?? 0 }
}

export function find(id: number, scope: DataScope, db: DbClient = prisma) {
  return db.guestHouseCharge.findFirst({ where: { AND: [{ id }, scopeWhere(scope)] }, select })
}

// data access: exact lookup for one employee and reference after the service validates the incoming placement; stored placement is checked before comparing booking details.
export function findBooking(employeeId: number, bookingReference: string, db: DbClient) {
  return db.guestHouseCharge.findUnique({
    where: { employeeId_bookingReference: { employeeId, bookingReference } },
    select: { id: true, companyId: true, plantId: true, departmentId: true, checkIn: true, checkOut: true, amount: true },
  })
}

export type ChargeData = Pick<Prisma.GuestHouseChargeUncheckedCreateInput, 'employeeId' | 'companyId' | 'plantId' | 'departmentId' | 'bookingReference'> & {
  checkIn: Date
  checkOut: Date
  amount: number
}

export function create(data: ChargeData, actorId: ActorId, db: DbClient) {
  return db.guestHouseCharge.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function createDrafts(charges: ChargeData[], actorId: ActorId, db: DbClient) {
  return db.guestHouseCharge.createMany({ data: charges.map((charge) => ({ ...charge, ...createdBy(actorId) })) })
}

export function update(id: number, data: ChargeData, actorId: ActorId, db: DbClient) {
  return db.guestHouseCharge.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

export function setReleased(id: number, salaryComponentId: number | null, actorId: ActorId, db: DbClient) {
  return db.guestHouseCharge.update({
    where: { id },
    data: { salaryComponentId, releasedAt: salaryComponentId === null ? null : new Date(), releasedById: salaryComponentId === null ? null : actorId, ...updatedBy(actorId) },
    select: { id: true },
  })
}

export function remove(id: number, db: DbClient) {
  return db.guestHouseCharge.delete({ where: { id }, select: { id: true } })
}

// data access: internal payroll read for one authorised billing company and the explicit employees in its regular run.
export function listPayables(companyId: number, employeeIds: number[], memberIds: number[], until: Date, db: DbClient) {
  return db.guestHouseCharge.findMany({
    where: {
      companyId, employeeId: { in: employeeIds }, checkOut: { lte: until }, releasedAt: { not: null },
      OR: [{ payrollRunEmployeeId: null }, { payrollRunEmployeeId: { in: memberIds } }],
    },
    select: { id: true, employeeId: true, amount: true, payrollRunEmployeeId: true, salaryComponent: { select: { id: true, code: true, kind: true, isActive: true, enteredMonthly: true, statutoryRole: true, loanRole: true, settlementRole: true } } },
  })
}

export function reserve(ids: number[], personId: number, actorId: ActorId, db: DbClient) {
  return db.guestHouseCharge.updateMany({
    where: { id: { in: ids }, payrollRunEmployeeId: null, releasedAt: { not: null } },
    data: { payrollRunEmployeeId: personId, ...updatedBy(actorId) },
  })
}

// data access: members of one draft run the payroll service found with whole-company Payroll scope
export async function release(memberIds: number[], actorId: ActorId, db: DbClient) {
  await db.guestHouseCharge.updateMany({ where: { payrollRunEmployeeId: { in: memberIds } }, data: { payrollRunEmployeeId: null, ...updatedBy(actorId) } })
}

// data access: a single person of a run already authorised by the payroll service.
export async function componentsForPerson(payrollRunEmployeeId: number, db: DbClient = prisma) {
  const rows = await db.guestHouseCharge.findMany({
    where: { payrollRunEmployeeId }, select: { salaryComponentId: true }, distinct: ['salaryComponentId'],
  })
  return new Set(rows.map((row) => row.salaryComponentId))
}

// data access: component-level existence guard for payroll input setup; no employee data is returned.
export async function listReleasedComponents(componentIds: number[], db: DbClient = prisma) {
  if (!componentIds.length) return new Set<number>()
  const rows = await db.guestHouseCharge.groupBy({
    by: ['salaryComponentId'],
    where: { salaryComponentId: { in: componentIds }, releasedAt: { not: null } },
  })
  return new Set(rows.flatMap((row) => row.salaryComponentId === null ? [] : [row.salaryComponentId]))
}

// data access: people the payroll service chose within its own scope (paid outside HRMS, 2026-12-31) - who has a released
// charge no approved pay run took; ids only, no amounts
export function notDeducted(employeeIds: number[], db: DbClient = prisma) {
  return db.guestHouseCharge.findMany({
    where: { employeeId: { in: employeeIds }, releasedAt: { not: null }, OR: [{ payrollRunEmployeeId: null }, { payrollRunEmployee: { run: { status: { not: 'FINALISED' } } } }] },
    distinct: ['employeeId'],
    select: { employeeId: true },
  })
}
