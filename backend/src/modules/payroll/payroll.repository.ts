import { prisma, createdBy, updatedBy, type ActorId, type DbClient, type PayrollRunKind, type SalaryComponentKind } from '#core/db/prisma'
import { scopeWhere, type DataScope } from '#core/auth/scope'
import { fromPaise, toPaise } from '#shared/utils/money'
import type { ListInput } from './payroll.schema.js'

const select = { id: true, kind: true, company: { select: { id: true, code: true, name: true } }, settlement: { select: { employeeId: true, leavingDate: true, clearedAt: true } }, payMonth: true, attendanceFrom: true, attendanceTo: true, status: true, peopleRefreshedAt: true, peopleRefreshedById: true, computedAt: true, computedById: true, inputsClosedAt: true, inputsClosedById: true, inputsReopenReason: true, approvalRequestId: true, finalisedAt: true, finalisedById: true, payslipsReleasedAt: true, payslipsReleasedById: true, payslipTemplate: { select: { id: true, name: true } }, createdAt: true, createdById: true, updatedAt: true, updatedById: true } as const

// The pay months a list covers: a calendar year, or from..to (the schema asks for one of the two)
const monthsOf = ({ year, from, to }: ListInput) => (year !== undefined ? { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) } : { gte: from!, lte: to! })

// The service supplies wholeCompanyScopeOf: narrower plant/department rows never authorize a whole-company run.
// Newest pay month first; in a month the companies' regular runs before the others (the kinds' own order in the schema) -
// asked for the other kinds alone, those not final yet first (the statuses' own order)
export async function list(scope: DataScope, input: ListInput, db: DbClient = prisma) {
  const where = { AND: [scopeWhere(scope), { payMonth: monthsOf(input) }, ...(input.companyId ? [{ companyId: input.companyId }] : []), ...(input.kinds ? [{ kind: { in: input.kinds } }] : [])] }
  const others = !!input.kinds && !input.kinds.includes('REGULAR')
  const [items, total] = await Promise.all([db.payrollRun.findMany({ where, select: { ...select, _count: { select: { employees: true } } }, orderBy: [{ payMonth: 'desc' }, ...(others ? [{ status: 'asc' as const }] : []), { kind: 'asc' }, { id: 'desc' }], skip: (input.page - 1) * input.pageSize, take: input.pageSize }), db.payrollRun.count({ where })])
  return { items, total }
}

// Every run of the same months and company, whatever its kind and page: what the list's month-by-month counts and net pay
// are made of
export function listMonthRuns(scope: DataScope, input: ListInput, db: DbClient = prisma) {
  return db.payrollRun.findMany({ where: { AND: [scopeWhere(scope), { payMonth: monthsOf(input) }, ...(input.companyId ? [{ companyId: input.companyId }] : [])] }, select: { id: true, companyId: true, payMonth: true, kind: true, status: true, computedAt: true, _count: { select: { employees: true } } }, orderBy: { payMonth: 'asc' } })
}

// What these runs pay out: the earnings less the deductions of everyone whose pay is worked out (never a held person's
// earnings) - null when nobody's is, or a line is from before the classification snapshots (never guessed)
// data access: runs the service found with whole-company Payroll scope, of companies whose salaries the viewer may see
export async function netOf(runIds: number[], db: DbClient = prisma) {
  if (!runIds.length) return null
  const rows = await db.payrollRunLine.groupBy({ by: ['kind'], where: { runEmployee: { payrollRunId: { in: runIds }, heldFor: { isEmpty: true } } }, _sum: { amount: true } })
  if (!rows.length || rows.some((r) => r.kind === null)) return null
  const paise = (kind: SalaryComponentKind) => toPaise(rows.find((r) => r.kind === kind)?._sum.amount?.toNumber() ?? 0)
  return fromPaise(paise('EARNING') - paise('DEDUCTION'))
}

export function find(id: number, scope: DataScope, db: DbClient = prisma) {
  return db.payrollRun.findFirst({ where: { AND: [scopeWhere(scope), { id }] }, select })
}

export function create(data: { companyId: number; kind: PayrollRunKind; payMonth: Date; attendanceFrom: Date; attendanceTo: Date }, actorId: ActorId, db: DbClient = prisma) {
  return db.payrollRun.create({ data: { ...data, status: 'DRAFT', ...createdBy(actorId) }, select })
}

// The company's regular run of a month (one at most - stage 7: settlement runs are apart), or null
// data access: uniqueness check after the service verifies whole-company scope; no people's records.
export function findMonth(companyId: number, payMonth: Date, db: DbClient = prisma) {
  return db.payrollRun.findFirst({ where: { companyId, payMonth, kind: 'REGULAR' }, select: { id: true, status: true, payMonth: true, attendanceFrom: true, attendanceTo: true } })
}

// Removes a draft run (stage 7: a settlement made by mistake) - its people, copy, days and lines go with it; the caller
// removed its inputs, acknowledgements and settlement through Prisma first (the change history keeps those)
export function deleteDraft(id: number, db: DbClient) {
  return db.payrollRun.deleteMany({ where: { id, status: 'DRAFT' } })
}

// Records that the run's people and salary copy was rebuilt now, by this actor (stage 2) - this is what the change
// history keeps of a refresh; the copy rows themselves are not recorded. The days (stage 3) hang on the people, so they
// are no longer worked out: computedAt / ById are emptied with it
export function markRefreshed(id: number, actorId: ActorId, db: DbClient = prisma) {
  return db.payrollRun.update({ where: { id }, data: { peopleRefreshedAt: new Date(), peopleRefreshedById: actorId, computedAt: null, computedById: null, ...updatedBy(actorId) }, select: { peopleRefreshedAt: true } })
}

// Sends a draft run with its approval request (stage 5) - only while it is still a draft: false when someone sent it a
// moment before (a double click)
export async function markSent(id: number, approvalRequestId: number, actorId: ActorId, db: DbClient) {
  const { count } = await db.payrollRun.updateMany({ where: { id, status: 'DRAFT' }, data: { status: 'IN_APPROVAL', approvalRequestId, ...updatedBy(actorId) } })
  return count > 0
}

// The last approval: the run of this request - while it waits for it - is finalised (stage 5)
export function finalise(approvalRequestId: number, actorId: ActorId, db: DbClient) {
  return db.payrollRun.updateMany({ where: { approvalRequestId, status: 'IN_APPROVAL' }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: actorId, ...updatedBy(actorId) } })
}

// Rejected, withdrawn or expired: the run of this request - while it waits for it - is a draft again (stage 5)
export function backToDraft(approvalRequestId: number, actorId: ActorId, db: DbClient) {
  return db.payrollRun.updateMany({ where: { approvalRequestId, status: 'IN_APPROVAL' }, data: { status: 'DRAFT', ...updatedBy(actorId) } })
}

// The run an approval request was sent for, while it is the run's current request (the approval's link)
export function findByRequest(approvalRequestId: number, db: DbClient = prisma) {
  return db.payrollRun.findUnique({ where: { approvalRequestId }, select: { id: true, kind: true } })
}

// Records that the run's days were taken from attendance now, by this actor (stage 3) - what the change history keeps
// of it; the day rows themselves are not recorded
export function markComputed(id: number, actorId: ActorId, db: DbClient = prisma) {
  return db.payrollRun.update({ where: { id }, data: { computedAt: new Date(), computedById: actorId, ...updatedBy(actorId) }, select: { computedAt: true } })
}

// Serialize draft writers, including canteen source correction, with send/finalization of this run.
export function lockRun(id: number, db: DbClient) {
  return db.$queryRaw`SELECT id FROM payroll_runs WHERE id = ${id} FOR UPDATE`
}

// Closes or reopens a draft run's inputs (2026-12-09) - false when it is no longer a draft, or already so
export async function setInputsClosed(id: number, closed: { at: Date; byId: number } | { reopenReason: string }, actorId: ActorId, db: DbClient) {
  const data = 'at' in closed ? { inputsClosedAt: closed.at, inputsClosedById: closed.byId } : { inputsClosedAt: null, inputsClosedById: null, inputsReopenReason: closed.reopenReason }
  const { count } = await db.payrollRun.updateMany({ where: { id, status: 'DRAFT', inputsClosedAt: 'at' in closed ? null : { not: null } }, data: { ...data, ...updatedBy(actorId) } })
  return count > 0
}
