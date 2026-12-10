import { prisma, type DbClient } from '#core/db/prisma'

// Data access for A2, logins in bulk. A login itself is made with accountsRepository.create.

// Which of these employees already have a login (at most a sheet's 5,000 people at a time)
// data access: only whether a login exists, for people the service already checked against the viewer's Roles & access
// Edit range - nothing of the login is read
export async function listEmployeeIdsWithLogin(employeeIds: number[], db: DbClient = prisma) {
  if (!employeeIds.length) return new Set<number>()
  const rows = await db.userAccount.findMany({ where: { employeeId: { in: employeeIds } }, select: { employeeId: true } })
  return new Set(rows.map((r) => r.employeeId))
}
