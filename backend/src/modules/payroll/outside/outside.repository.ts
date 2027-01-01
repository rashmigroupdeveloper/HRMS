import { scopeWhere, type DataScope } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type ActorId, type DbClient } from '#core/db/prisma'

// Database access for "Paid outside HRMS" (the user, 2026-12-31): the pay months someone's payroll is done outside HRMS.

const select = { id: true, employeeId: true, fromMonth: true, toMonth: true, reason: true, createdAt: true, createdById: true, updatedAt: true, updatedById: true } as const
// the entries that cover a pay month
const covering = (month: Date) => ({ fromMonth: { lte: month }, OR: [{ toMonth: null }, { toMonth: { gte: month } }] })
// the runs of the pay months from..to (to null: every later month)
const within = (from: Date, to: Date | null) => ({ gte: from, ...(to && { lte: to }) })

export async function list(scope: DataScope, filter: { companyId?: number | undefined; notBackBefore?: Date | undefined }, page: { skip: number; take: number }, db: DbClient = prisma) {
  const where = {
    AND: [
      { employee: scopeWhere(scope) },
      ...(filter.companyId ? [{ employee: { companyId: filter.companyId } }] : []),
      ...(filter.notBackBefore ? [{ OR: [{ toMonth: null }, { toMonth: { gte: filter.notBackBefore } }] }] : []),
    ],
  }
  const [items, total] = await Promise.all([
    db.employeeOutsidePayroll.findMany({ where, orderBy: [{ fromMonth: 'desc' }, { id: 'desc' }], ...page, select: { ...select, employee: { select: { company: { select: { id: true, code: true, name: true } } } } } }),
    db.employeeOutsidePayroll.count({ where }),
  ])
  return { items, total }
}

// data access: one entry; the service checks its employee's whole company before showing or changing it
export function find(id: number, db: DbClient = prisma) {
  return db.employeeOutsidePayroll.findUnique({ where: { id }, select: { ...select, employee: { select: { employeeCode: true } } } })
}

// data access: the people the service chose (one employee it checked, or the leavers / exits it listed within its scope)
export function listOf(employeeIds: number[], db: DbClient = prisma) {
  if (!employeeIds.length) return Promise.resolve([])
  return db.employeeOutsidePayroll.findMany({ where: { employeeId: { in: employeeIds } }, orderBy: { fromMonth: 'desc' }, select })
}

// Who is outside in each of these pay months, by the month's time
// data access: employee ids only, to keep them out of runs the payroll service found with whole-company Payroll scope
export async function outsideIn(payMonths: Date[], db: DbClient = prisma) {
  const result = new Map<number, Set<number>>(payMonths.map((m) => [m.getTime(), new Set<number>()]))
  if (!payMonths.length) return result
  const rows = await db.employeeOutsidePayroll.findMany({ where: { OR: payMonths.map(covering) }, select: { employeeId: true, fromMonth: true, toMonth: true } })
  for (const month of payMonths) {
    for (const r of rows) if (r.fromMonth <= month && (!r.toMonth || r.toMonth >= month)) result.get(month.getTime())!.add(r.employeeId)
  }
  return result
}

// How many people of a run are outside in its pay month (they were put outside while it was being made)
// data access: a count within one run the payroll service found with whole-company Payroll scope
export function countInRun(payrollRunId: number, payMonth: Date, db: DbClient = prisma) {
  return db.payrollRunEmployee.count({ where: { payrollRunId, employee: { outsidePayroll: { some: covering(payMonth) } } } })
}

// Which of these people a run has
// data access: ids within one run the payroll service found with whole-company Payroll scope
export async function whoIsIn(payrollRunId: number, employeeIds: number[], db: DbClient = prisma) {
  return new Set((await db.payrollRunEmployee.findMany({ where: { payrollRunId, employeeId: { in: employeeIds } }, select: { employeeId: true } })).map((p) => p.employeeId))
}

const runSelect = { id: true, kind: true, status: true, companyId: true, payMonth: true, attendanceFrom: true, attendanceTo: true, company: { select: { code: true } } } as const

// The runs of these pay months that have this person, with how many inputs they have in each
// data access: one employee the service checked (Paid outside HRMS Edit over their whole company)
export function listRunsWith(employeeId: number, from: Date, to: Date | null, db: DbClient) {
  return db.payrollRunEmployee.findMany({
    where: { employeeId, run: { payMonth: within(from, to) } },
    orderBy: { payrollRunId: 'asc' },
    select: { manualHoldReason: true, _count: { select: { inputs: true } }, run: { select: runSelect } },
  })
}

// Every run of these pay months but settlements (a leaver's own) and held salaries (the people picked for it) - which of them the person belongs in is the service's to say
export function listRuns(from: Date, to: Date | null, db: DbClient) {
  return db.payrollRun.findMany({ where: { payMonth: within(from, to), kind: { notIn: ['SETTLEMENT', 'HELD'] } }, orderBy: { id: 'asc' }, select: runSelect })
}

// One change of a person's months at a time
export async function lock(employeeId: number, db: DbClient) {
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('payroll-outside'), ${employeeId}::int)::text AS locked`
}

export function create(data: { employeeId: number; fromMonth: Date; reason: string }, actorId: ActorId, db: DbClient) {
  return db.employeeOutsidePayroll.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function setLastMonth(id: number, toMonth: Date | null, actorId: ActorId, db: DbClient) {
  return db.employeeOutsidePayroll.update({ where: { id }, data: { toMonth, ...updatedBy(actorId) }, select: { id: true } })
}

export function remove(id: number, db: DbClient) {
  return db.employeeOutsidePayroll.delete({ where: { id }, select: { id: true } })
}
