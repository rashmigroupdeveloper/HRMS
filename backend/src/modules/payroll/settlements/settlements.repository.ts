import { prisma, createdBy, updatedBy, type ActorId, type DbClient } from '#core/db/prisma'

// Database access for final settlements (payroll stage 7, approved by the user 2026-11-29). The settlement's run is found by
// the payroll service with whole-company Payroll scope first; the leaver is checked against the same scope before a
// settlement is made.

const select = { id: true, payrollRunId: true, employeeId: true, leavingDate: true, noticeDaysShort: true, clearedAt: true, clearedById: true, clearanceNote: true, updatedAt: true } as const

// The settlement of a run (null for a regular run)
export function findByRun(payrollRunId: number, db: DbClient = prisma) {
  return db.payrollSettlement.findUnique({ where: { payrollRunId }, select })
}

// data access: a uniqueness check for one leaver the service found within whole-company Payroll scope
export function findByLeaving(employeeId: number, leavingDate: Date, db: DbClient = prisma) {
  return db.payrollSettlement.findUnique({ where: { employeeId_leavingDate: { employeeId, leavingDate } }, select: { payrollRunId: true } })
}

// A settlement of this leaver not approved yet (a draft or waiting for approval) - one at a time
// data access: one leaver the service found within whole-company Payroll scope
export function findOpen(employeeId: number, db: DbClient = prisma) {
  return db.payrollSettlement.findFirst({ where: { employeeId, run: { status: { not: 'FINALISED' } } }, select: { payrollRunId: true, leavingDate: true } })
}

export function create(data: { payrollRunId: number; employeeId: number; leavingDate: Date }, actorId: ActorId, db: DbClient = prisma) {
  return db.payrollSettlement.create({ data: { ...data, ...createdBy(actorId) }, select })
}

// The notice days short and the clearance - only while the settlement is the one the screen saw (false otherwise)
export async function update(payrollRunId: number, expectedUpdatedAt: Date, data: { noticeDaysShort: number | null; clearedAt: Date | null; clearedById: number | null; clearanceNote: string | null }, actorId: ActorId, db: DbClient = prisma) {
  const { count } = await db.payrollSettlement.updateMany({ where: { payrollRunId, updatedAt: expectedUpdatedAt }, data: { ...data, ...updatedBy(actorId) } })
  return count > 0
}

// Removed with its draft run - through Prisma first, so the change history keeps it (the run's delete would cascade)
export function deleteOf(payrollRunId: number, db: DbClient) {
  return db.payrollSettlement.delete({ where: { payrollRunId } })
}

// The leavers with a settlement run in these pay months of the company (any status - the regular run of the month leaves
// them out, and arrears compare them in their settlement), by pay month (its time)
// data access: one company's runs the payroll service found with whole-company Payroll scope
export async function listSettledIn(companyId: number, payMonths: Date[], db: DbClient = prisma) {
  const result = new Map<number, Set<number>>()
  if (!payMonths.length) return result
  const rows = await db.payrollSettlement.findMany({ where: { run: { companyId, payMonth: { in: payMonths } } }, select: { employeeId: true, run: { select: { payMonth: true } } } })
  for (const row of rows) {
    const key = row.run.payMonth.getTime()
    const set = result.get(key) ?? result.set(key, new Set()).get(key)!
    set.add(row.employeeId)
  }
  return result
}

// Which of these people's leavings are settled already (or being settled): employee id and leaving date
// data access: the leavers the service listed with whole-company Payroll scope
export function listLeavings(employeeIds: number[], db: DbClient = prisma) {
  if (!employeeIds.length) return Promise.resolve([])
  return db.payrollSettlement.findMany({ where: { employeeId: { in: employeeIds } }, select: { employeeId: true, leavingDate: true } })
}

// Each company's first regular run: where its pay period starts (leavers before it were settled outside this system)
// data access: run dates of the companies the service checked; no people's records
export async function listFirstRunStarts(companyIds: number[], db: DbClient = prisma) {
  if (!companyIds.length) return []
  const rows = await db.payrollRun.groupBy({ by: ['companyId'], where: { companyId: { in: companyIds }, kind: 'REGULAR' }, _min: { attendanceFrom: true } })
  return rows.flatMap((r) => (r._min.attendanceFrom ? [{ companyId: r.companyId, leftFrom: r._min.attendanceFrom }] : []))
}

// data access: status-only facts for one authorised exit subject/date. No amounts, banking or other employees.
export function exitStatus(employeeId: number, leavingDate: Date, db: DbClient = prisma) {
  return db.payrollSettlement.findUnique({ where: { employeeId_leavingDate: { employeeId, leavingDate } }, select: { payrollRunId: true, clearedAt: true, run: { select: { status: true, employees: { where: { employeeId }, select: { payments: { select: { status: true } } } } } } } })
}
