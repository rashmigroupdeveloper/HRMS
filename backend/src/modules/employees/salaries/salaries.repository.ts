import { type DataScope, scopeWhere } from '#core/auth/scope'
import { type DbClient, prisma, type Prisma, readInBatches } from '#core/db/prisma'
import type { SalaryFilters } from './salaries.schema.js'

// The Salaries page's list (the user, 2026-12-19). The people are limited by the viewer's "Salary · Details" scope on their
// LEGAL placement (scopeWhere - never the working / OUMIS placement: a salary follows the legal employer).
export type SalaryPeopleFilter = {
  // whose employees may be listed (data access - required, so no list can leave it out)
  scope: DataScope
  filters: SalaryFilters
}

function peopleWhere({ scope, filters: filter }: SalaryPeopleFilter): Prisma.EmployeeWhereInput {
  const words = (filter.search ?? '').split(/\s+/).filter(Boolean)
  const status = filter.status ?? 'WORKING'
  return {
    AND: [
      scopeWhere(scope),
      ...(status === 'WORKING' ? [{ status: { in: ['ACTIVE', 'ON_NOTICE'] as ('ACTIVE' | 'ON_NOTICE')[] } }] : status === 'EXITED' ? [{ status: 'EXITED' as const }] : []),
      ...(filter.companyIds?.length ? [{ companyId: { in: filter.companyIds } }] : []),
      ...(filter.plantIds?.length ? [{ plantId: { in: filter.plantIds } }] : []),
      ...(filter.departmentIds?.length ? [{ departmentId: { in: filter.departmentIds } }] : []),
      ...(filter.salary === 'WITH' || filter.salary === 'MISMATCH' ? [{ salaries: { some: {} } }] : filter.salary === 'WITHOUT' ? [{ salaries: { none: {} } }] : []),
      ...words.map((word) => ({
        OR: [
          { employeeCode: { contains: word, mode: 'insensitive' as const } },
          { firstName: { contains: word, mode: 'insensitive' as const } },
          { middleName: { contains: word, mode: 'insensitive' as const } },
          { lastName: { contains: word, mode: 'insensitive' as const } },
        ],
      })),
    ],
  }
}

const personSelect = {
  id: true,
  employeeCode: true,
  firstName: true,
  middleName: true,
  lastName: true,
  status: true,
  company: { select: { id: true, code: true, name: true } },
  plant: { select: { id: true, plantCode: true, name: true } },
  department: { select: { id: true, name: true } },
  designation: { select: { name: true } },
} satisfies Prisma.EmployeeSelect

// One page of the people, by employee code, and how many match
export async function listPeople(filter: SalaryPeopleFilter, page: { skip: number; take: number }, db: DbClient = prisma) {
  const where = peopleWhere(filter)
  const [rows, total] = await Promise.all([
    db.employee.findMany({ where, orderBy: { employeeCode: 'asc' }, skip: page.skip, take: page.take, select: personSelect }),
    db.employee.count({ where }),
  ])
  return { rows, total }
}

// How many of the matching people have a salary saved (the page's counts)
export function countWithSalary(filter: SalaryPeopleFilter, db: DbClient = prisma) {
  return db.employee.count({ where: { AND: [peopleWhere(filter), { salaries: { some: {} } }] } })
}

// Every matching person's id, by employee code (the Excel, the CTC filter)
export async function listIds(filter: SalaryPeopleFilter, db: DbClient = prisma) {
  return (await db.employee.findMany({ where: peopleWhere(filter), orderBy: { employeeCode: 'asc' }, select: { id: true } })).map((row) => row.id)
}

// data access: people the service has just found with listIds (the viewer's Salary · Details scope) - their rows in that
// order, some at a time
export async function listPeopleByIds(ids: number[], db: DbClient = prisma) {
  const rows = await readInBatches(ids, (some) => db.employee.findMany({ where: { id: { in: some } }, select: personSelect }))
  const byId = new Map(rows.map((row) => [row.id, row]))
  return ids.flatMap((id) => byId.get(id) ?? [])
}

// data access: the salaries of people the service has just listed or found under the viewer's Salary · Details scope
// (listPeople / listIds / listPeopleByIds) - every salary of each, newest first; the service picks the one in force
export function listSalariesOf(employeeIds: number[], db: DbClient = prisma) {
  return readInBatches(employeeIds, (some) =>
    db.employeeSalary.findMany({
      where: { employeeId: { in: some } },
      orderBy: [{ employeeId: 'asc' }, { effectiveFrom: 'desc' }],
      select: {
        employeeId: true,
        effectiveFrom: true,
        annualCtc: true,
        performancePayAnnual: true,
        currency: true,
        reason: true,
        salaryStructure: { select: { id: true, name: true } },
        lines: { select: { salaryComponentId: true, monthlyAmount: true } },
      },
    }),
  )
}

// One employee's heading on the page's one-employee view - the service checked who may see their salary first
export function findHeading(id: number, db: DbClient = prisma) {
  return db.employee.findUnique({
    where: { id },
    select: {
      ...personSelect,
      joiningType: true,
      employmentType: true,
      workforceCategory: true,
      dateOfJoining: true,
    },
  })
}
