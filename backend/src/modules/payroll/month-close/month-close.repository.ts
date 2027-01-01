import { prisma, createdBy, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'

// Database access for closing a company's pay month (2026-12-09). Every function takes the company and month the service
// found within the viewer's whole-company scope of Payroll, Payroll payments and Statutory deposits.

// Every pay run of the company's month - its regular run and any others (settlements, held salaries...), in any state
// data access: one company's month the month-close service checked whole-company access for first
export function listRuns(companyId: number, payMonth: Date, db: DbClient = prisma) {
  return db.payrollRun.findMany({ where: { companyId, payMonth }, orderBy: { id: 'asc' }, select: { id: true, kind: true, status: true } })
}

const closeSelect = { id: true, closedAt: true, closedById: true, note: true, figures: true, reopenedAt: true, reopenedById: true, reopenReason: true } satisfies Prisma.PayrollMonthCloseSelect

// The closes of the company's month, the newest first (the first not reopened is the month's close)
// data access: one company's month the month-close service checked whole-company access for first
export function listCloses(companyId: number, payMonth: Date, db: DbClient = prisma) {
  return db.payrollMonthClose.findMany({ where: { companyId, payMonth }, orderBy: { id: 'desc' }, select: closeSelect })
}

// One company's month at a time is closed or reopened
export async function holdMonth(companyId: number, payMonth: Date, db: DbClient) {
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('payroll-month-close'), ${companyId * 10000 + payMonth.getUTCFullYear() * 12 + payMonth.getUTCMonth()}::int)::text AS locked`
}

export function create(data: { companyId: number; payMonth: Date; closedAt: Date; closedById: number; note: string | null; figures: Prisma.InputJsonValue }, actorId: ActorId, db: DbClient) {
  return db.payrollMonthClose.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

// Reopens the month's close (never one reopened already) - false when there is none
export async function reopen(companyId: number, payMonth: Date, data: { reopenedAt: Date; reopenedById: number; reopenReason: string }, actorId: ActorId, db: DbClient) {
  const { count } = await db.payrollMonthClose.updateMany({ where: { companyId, payMonth, reopenedAt: null }, data: { ...data, ...updatedBy(actorId) } })
  return count > 0
}
