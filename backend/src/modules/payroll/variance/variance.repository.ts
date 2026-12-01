import { scopeWhere, type DataScope } from '#core/auth/scope'
import { prisma, type DbClient } from '#core/db/prisma'

// Finalised regular runs before the target run's pay month, within whole-company Payroll scope.
export function listBaselineRuns(companyId: number, payMonth: Date, currentRunId: number, scope: DataScope, db: DbClient = prisma) {
  return db.payrollRun.findMany({
    where: {
      AND: [
        scopeWhere(scope),
        { companyId, kind: 'REGULAR', status: 'FINALISED', payMonth: { lt: payMonth }, id: { not: currentRunId } },
      ],
    },
    orderBy: [{ payMonth: 'desc' }, { id: 'desc' }],
    take: 24,
    select: { id: true, payMonth: true, attendanceFrom: true, attendanceTo: true, computedAt: true, finalisedAt: true },
  })
}

// Snapshot members of one run (placement at end of period, sales snapshot, holds, input count), within whole-company Payroll scope.
export function findRunMembers(payrollRunId: number, scope: DataScope, db: DbClient = prisma) {
  return db.payrollRunEmployee.findMany({
    where: {
      AND: [
        { payrollRunId },
        { run: scopeWhere(scope) },
      ],
    },
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      employeeId: true,
      employeeCode: true,
      salesClassification: true,
      heldFor: true,
      _count: { select: { inputs: true } },
      segments: {
        orderBy: { fromDate: 'desc' },
        take: 1,
        select: {
          department: { select: { name: true } },
          plant: { select: { name: true } },
        },
      },
    },
  })
}

// Arrears line count per person in one run, within whole-company Payroll scope.
export async function countArrearsByPerson(payrollRunId: number, scope: DataScope, db: DbClient = prisma) {
  const groups = await db.payrollRunLine.groupBy({
    by: ['payrollRunEmployeeId'],
    where: {
      AND: [
        { arrearsOfRunId: { not: null } },
        { runEmployee: { payrollRunId, run: scopeWhere(scope) } },
      ],
    },
    _count: { _all: true },
  })
  return new Map(groups.map((g) => [g.payrollRunEmployeeId, g._count._all]))
}
