import { scopeWhere, type DataScope } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type NewRow, type Prisma } from '#core/db/prisma'
import type { z } from 'zod'
import type { registerLayoffsInput } from './layoffs.schema.js'

// Database access for employee_layoffs (one employee's rows - the service checks the person first).

const layoffSelect = {
  id: true,
  startDate: true,
  rejoinDate: true,
  reason: true,
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
} satisfies Prisma.EmployeeLayoffSelect

const registerSelect = {
  ...layoffSelect,
  employee: {
    select: {
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      status: true,
      dateOfJoining: true,
      companyId: true,
      plantId: true,
      departmentId: true,
      company: { select: { id: true, code: true, name: true } },
      plant: { select: { id: true, plantCode: true, name: true, companyId: true } },
      department: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.EmployeeLayoffSelect

// Distinct companies and plants with lay offs inside the viewer's Directory & job View scope (for register filters).
export function listRegisterOptions(scope: DataScope, db: DbClient = prisma) {
  return db.employee.findMany({
    where: { AND: [scopeWhere(scope), { layoffs: { some: {} } }] },
    distinct: ['companyId', 'plantId'],
    select: {
      company: { select: { id: true, code: true, name: true } },
      plant: { select: { id: true, plantCode: true, name: true, companyId: true } },
    },
  })
}

// Scoped HR lay-off register with status summary (counts reflect current company/plant/search before status filter).
export async function register(scope: DataScope, filter: z.infer<typeof registerLayoffsInput>, asOf: Date, db: DbClient = prisma) {
  const terms = filter.search?.trim() ? filter.search.trim().split(/\s+/) : []
  const baseWhere: Prisma.EmployeeLayoffWhereInput = {
    AND: [
      {
        employee: {
          AND: [
            scopeWhere(scope),
            ...(filter.companyId ? [{ companyId: filter.companyId }] : []),
            ...(filter.plantId ? [{ plantId: filter.plantId }] : []),
          ],
        },
      },
      ...terms.map((term) => ({
        OR: [
          { reason: { contains: term, mode: 'insensitive' as const } },
          ...(['employeeCode', 'firstName', 'middleName', 'lastName'] as const).map((key) => ({
            employee: { [key]: { contains: term, mode: 'insensitive' as const } },
          })),
        ],
      })),
    ],
  }
  const statuses = {
    SCHEDULED: { startDate: { gt: asOf } },
    ACTIVE: { startDate: { lte: asOf }, OR: [{ rejoinDate: null }, { rejoinDate: { gt: asOf } }] },
    RETURNED: { rejoinDate: { lte: asOf } },
  } satisfies Record<Exclude<typeof filter.status, 'ALL'>, Prisma.EmployeeLayoffWhereInput>
  const forStatus = (status: typeof filter.status): Prisma.EmployeeLayoffWhereInput =>
    status === 'ALL' ? baseWhere : { AND: [baseWhere, statuses[status]] }

  const [rows, scheduled, active, returned] = await Promise.all([
    db.employeeLayoff.findMany({
      where: forStatus(filter.status),
      orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
      skip: (filter.page - 1) * filter.pageSize,
      take: filter.pageSize,
      select: registerSelect,
    }),
    db.employeeLayoff.count({ where: forStatus('SCHEDULED') }),
    db.employeeLayoff.count({ where: forStatus('ACTIVE') }),
    db.employeeLayoff.count({ where: forStatus('RETURNED') }),
  ])
  const summary = { all: scheduled + active + returned, scheduled, active, returned }
  const total = filter.status === 'ALL' ? summary.all : filter.status === 'SCHEDULED' ? scheduled : filter.status === 'ACTIVE' ? active : returned
  return { rows, total, summary }
}

// The employee's lay offs, latest first
export function list(employeeId: number, db: DbClient = prisma) {
  return db.employeeLayoff.findMany({ where: { employeeId }, orderBy: { startDate: 'desc' }, select: layoffSelect })
}

// The lay off with its employee - who they are and where (data-access checks) - or null
export function findById(id: number, db: DbClient = prisma) {
  return db.employeeLayoff.findUnique({
    where: { id },
    select: { ...layoffSelect, employee: { select: { id: true, employeeCode: true, companyId: true, plantId: true, departmentId: true, dateOfJoining: true } } },
  })
}

// The employee's date of joining (a lay off cannot start before it) and status (none for one who has left), or null
export function findEmployee(employeeId: number, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { id: employeeId }, select: { employeeCode: true, dateOfJoining: true, status: true } })
}

// Holds this employee's lay offs until the transaction ends: the overlap rules are checked after it, so two changes at the
// same moment cannot both pass them (2026-11-23, the review)
export async function lockEmployee(employeeId: number, db: DbClient) {
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('employee-layoffs'), ${employeeId}::int)::text AS locked`
}

export function create(data: NewRow<Prisma.EmployeeLayoffUncheckedCreateInput>, actorId: ActorId, db: DbClient = prisma) {
  return db.employeeLayoff.create({ data: { ...data, ...createdBy(actorId) }, select: layoffSelect })
}

export function update(id: number, data: Prisma.EmployeeLayoffUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.employeeLayoff.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: layoffSelect })
}

export function remove(id: number, db: DbClient = prisma) {
  return db.employeeLayoff.delete({ where: { id }, select: { id: true } })
}
