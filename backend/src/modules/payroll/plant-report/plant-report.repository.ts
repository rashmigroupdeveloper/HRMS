import { type DataScope, scopeWhere } from '#core/auth/scope'
import { prisma, type DbClient, type SalesClassification } from '#core/db/prisma'

// Database reads for Stage 3 Plant Headcount & Total Salary report.
// Every query enforces the caller's DataScope directly in Prisma `AND`.

// The monthly runs, with the runs that pay a month's held salaries later (2026-12-31)
export function listRegularRunsInScope(
  scope: DataScope,
  filter: { companyId?: number | undefined },
  db: DbClient = prisma,
) {
  return db.payrollRun.findMany({
    where: {
      AND: [
        scopeWhere(scope),
        { kind: { in: ['REGULAR', 'HELD'] } },
        ...(filter.companyId !== undefined ? [{ companyId: filter.companyId }] : []),
      ],
    },
    orderBy: [{ payMonth: 'desc' }, { id: 'desc' }],
    take: 240,
    select: {
      id: true,
      kind: true,
      status: true,
      payMonth: true,
      attendanceFrom: true,
      attendanceTo: true,
      computedAt: true,
      finalisedAt: true,
      company: { select: { id: true, code: true, name: true } },
    },
  })
}

export function listRunPeopleForReport(
  runIds: number[],
  payrollScope: DataScope,
  salesGroup: SalesClassification | 'NONE' | undefined,
  db: DbClient = prisma,
) {
  if (!runIds.length) return Promise.resolve([])
  return db.payrollRunEmployee.findMany({
    where: {
      AND: [
        { payrollRunId: { in: runIds } },
        { run: scopeWhere(payrollScope) },
        ...(salesGroup ? [{ salesClassification: salesGroup === 'NONE' ? null : salesGroup }] : []),
      ],
    },
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      payrollRunId: true,
      employeeId: true,
      employeeCode: true,
      heldFor: true,
      employee: {
        select: {
          plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
          costCenter: {
            select: {
              id: true,
              code: true,
              company: { select: { id: true, code: true, name: true } },
              plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
            },
          },
          oumisPost: {
            select: {
              plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
            },
          },
        },
      },
      segments: {
        orderBy: { fromDate: 'desc' },
        take: 1,
        select: {
          currency: true,
          plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
          costCenter: {
            select: {
              id: true,
              code: true,
              company: { select: { id: true, code: true, name: true } },
              plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
            },
          },
          oumisPost: {
            select: {
              plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
            },
          },
        },
      },
    },
  })
}

// Active & on-notice workforce with current salary, strictly intersecting legal EMPLOYEES: READ and SALARY: READ.
export function listActiveSalaryPeople(
  employeeScope: DataScope,
  salaryScope: DataScope,
  filter: { companyId?: number | undefined; salesGroup?: SalesClassification | 'NONE' | undefined; asOf: Date },
  db: DbClient = prisma,
) {
  return db.employee.findMany({
    where: {
      AND: [
        scopeWhere(employeeScope),
        scopeWhere(salaryScope),
        { status: { in: ['ACTIVE', 'ON_NOTICE'] } },
        ...(filter.companyId !== undefined ? [{ companyId: filter.companyId }] : []),
        ...(filter.salesGroup ? [{ salesClassification: filter.salesGroup === 'NONE' ? null : filter.salesGroup }] : []),
      ],
    },
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      employeeCode: true,
      status: true,
      company: { select: { id: true, code: true, name: true } },
      plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
      costCenter: {
        select: {
          id: true,
          code: true,
          company: { select: { id: true, code: true, name: true } },
          plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
        },
      },
      oumisPost: {
        select: {
          plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
        },
      },
      salaries: {
        where: { effectiveFrom: { lte: filter.asOf } },
        orderBy: { effectiveFrom: 'desc' },
        take: 1,
        select: {
          annualCtc: true,
          currency: true,
          lines: { select: { monthlyAmount: true, salaryComponent: { select: { kind: true } } } },
        },
      },
    },
  })
}
