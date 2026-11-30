import { scopeWhere, type DataScope } from '#core/auth/scope'
import { prisma, type DbClient, type Prisma } from '#core/db/prisma'
import type { z } from 'zod'
import type { probationFilter } from './probation.schema.js'

export type ProbationQuery = { scope: DataScope; filter: z.infer<typeof probationFilter> }

// Working employees only: exited employees no longer require confirmation review.
export function listWorkingForProbation({ scope, filter: f }: ProbationQuery, db: DbClient = prisma) {
  return db.employee.findMany({
    where: {
      AND: [
        scopeWhere(scope),
        { status: { in: ['ACTIVE', 'ON_NOTICE'] } },
        ...(f.salesGroup ? [{ salesClassification: f.salesGroup === 'NONE' ? null : f.salesGroup }] : []),
        ...(f.companyIds?.length ? [{ companyId: { in: f.companyIds } }] : []),
        ...(f.plantIds?.length ? [{ plantId: { in: f.plantIds } }] : []),
        ...(f.departmentIds?.length ? [{ departmentId: { in: f.departmentIds } }] : []),
        ...(f.search
          ? f.search.split(/\s+/).map(
              (term) =>
                ({
                  OR: ['employeeCode', 'firstName', 'middleName', 'lastName'].map((key) => ({ [key]: { contains: term, mode: 'insensitive' } })),
                }) satisfies Prisma.EmployeeWhereInput,
            )
          : []),
      ],
    },
    orderBy: { employeeCode: 'asc' },
    take: 20_001,
    select: {
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      status: true,
      employmentType: true,
      joiningType: true,
      salesClassification: true,
      dateOfJoining: true,
      probationEndDate: true,
      confirmationDate: true,
      company: { select: { id: true, name: true } },
      plant: { select: { id: true, name: true } },
      department: { select: { id: true, name: true } },
      designation: { select: { name: true } },
      reportingManager: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
    },
  })
}
