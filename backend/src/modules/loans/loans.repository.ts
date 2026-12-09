import { scopeWhere, type DataScope } from '#core/auth/scope'
import { prisma, createdBy, readInBatches, updatedBy, type ActorId, type DbClient, type LoanDisbursalMode, type LoanRecoveryKind, type LoanStatus, type Prisma } from '#core/db/prisma'
import type { SaveTypeInput } from './loans.schema.js'

// Database access for loans and advances (payroll stage 7, approved by the user 2026-12-02). A list of people's loans takes
// the caller's data scope (whole-company Payroll); one's own loans and the reads of a pay run name their people.

const typeSelect = {
  id: true,
  name: true,
  method: true,
  interestRatePercent: true,
  minServiceMonths: true,
  maxInstalments: true,
  maxOpen: true,
  maxInstalmentPercentOfGross: true,
  taxableBenefit: true,
  isActive: true,
  recoveryComponent: { select: { id: true, name: true, loanRole: true, kind: true, isActive: true } },
} as const
const asType = <T extends { interestRatePercent: { toNumber(): number }; maxInstalmentPercentOfGross: { toNumber(): number } }>(row: T) => ({
  ...row,
  interestRatePercent: row.interestRatePercent.toNumber(),
  maxInstalmentPercentOfGross: row.maxInstalmentPercentOfGross.toNumber(),
})

// --- Loan types (HR's settings, one list for every company) ---

export async function listTypes(includeInactive: boolean, db: DbClient = prisma) {
  return (await db.loanType.findMany({ where: includeInactive ? {} : { isActive: true }, orderBy: { name: 'asc' }, select: typeSelect })).map(asType)
}
export async function findType(id: number, db: DbClient = prisma) {
  const row = await db.loanType.findUnique({ where: { id }, select: typeSelect })
  return row && asType(row)
}
export async function saveType({ id, ...data }: SaveTypeInput, actorId: ActorId, db: DbClient = prisma) {
  const row = id
    ? await db.loanType.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: typeSelect })
    : await db.loanType.create({ data: { ...data, ...createdBy(actorId) }, select: typeSelect })
  return asType(row)
}

// --- Loans ---

const loanSelect = {
  id: true,
  employeeId: true,
  amount: true,
  interestRatePercent: true,
  instalments: true,
  instalment: true,
  firstRecoveryMonth: true,
  status: true,
  reason: true,
  disbursalMode: true,
  approvalRequestId: true,
  disbursedOn: true,
  disbursementReference: true,
  disbursedById: true,
  disbursedInRunEmployeeId: true,
  sourceReference: true,
  overpaidRun: { select: { id: true, payMonth: true } },
  writeOffRequestId: true,
  writeOffReason: true,
  createdAt: true,
  createdById: true,
  updatedAt: true,
  employee: { select: { id: true, employeeCode: true, companyId: true, plantId: true, departmentId: true, company: { select: { id: true, code: true, name: true } } } },
  loanType: { select: { id: true, name: true, method: true, taxableBenefit: true, recoveryComponentId: true } },
  // the pay run it is (to be) paid out with
  disbursedInRun: { select: { run: { select: { id: true, payMonth: true, status: true } } } },
  recoveries: {
    orderBy: { id: 'asc' as const },
    select: { id: true, kind: true, principal: true, interest: true, taxableBenefit: true, recoveredOn: true, reference: true, note: true, createdAt: true, createdById: true, runPerson: { select: { run: { select: { id: true, payMonth: true } } } } },
  },
  pauses: { orderBy: { payMonth: 'asc' as const }, select: { payMonth: true, reason: true, createdById: true, createdAt: true } },
} satisfies Prisma.EmployeeLoanSelect
type LoanRow = Prisma.EmployeeLoanGetPayload<{ select: typeof loanSelect }>
const asLoan = (row: LoanRow) => ({
  ...row,
  amount: row.amount.toNumber(),
  interestRatePercent: row.interestRatePercent.toNumber(),
  instalment: row.instalment.toNumber(),
  recoveries: row.recoveries.map((r) => ({ ...r, principal: r.principal.toNumber(), interest: r.interest.toNumber(), taxableBenefit: r.taxableBenefit.toNumber() })),
})
export type Loan = ReturnType<typeof asLoan>

// One loan, or null (the service checks whose it is before showing it)
export async function find(id: number, db: DbClient = prisma) {
  const row = await db.employeeLoan.findUnique({ where: { id }, select: loanSelect })
  return row && asLoan(row)
}
// The loan an approval request is about - the request that asked for it, or the one asking to write it off
// data access: one loan by its approval request (both columns are unique) - the service checks who may see it (the
// borrower, Payroll over the whole company, or someone deciding the request) before showing or changing anything
export async function findByRequest(approvalRequestId: number, db: DbClient = prisma) {
  const row = await db.employeeLoan.findFirst({ where: { OR: [{ approvalRequestId }, { writeOffRequestId: approvalRequestId }] }, select: loanSelect })
  return row && asLoan(row)
}

// One employee's loans, newest first - their own (self-service), or for the checks of a new one
// data access: one named employee - their own record, or someone the service found within whole-company Payroll scope
export async function listOf(employeeId: number, db: DbClient = prisma) {
  return (await db.employeeLoan.findMany({ where: { employeeId }, orderBy: { id: 'desc' }, select: loanSelect })).map(asLoan)
}

// The references these employees' loans were brought over with - a cancelled loan's does not count (it was taken back,
// and may be brought over again)
// data access: the borrowers of an uploaded sheet, or one named employee - the service kept only people inside the uploader's whole-company Payroll Edit first
export function listReferences(employeeIds: number[], db: DbClient = prisma) {
  return readInBatches(employeeIds, (some) => db.employeeLoan.findMany({ where: { employeeId: { in: some }, sourceReference: { not: null }, status: { not: 'CANCELLED' } }, select: { employeeId: true, sourceReference: true } }))
}

// What is being recovered of each overpaid month of these people - requested, running or done, never rejected or withdrawn
// data access: the people of one pay run the payroll service found with whole-company Payroll scope
export async function listOverpaidRecoveries(employeeIds: number[], db: DbClient = prisma) {
  const rows = await readInBatches(employeeIds, (some) =>
    db.employeeLoan.findMany({ where: { employeeId: { in: some }, overpaidRunId: { not: null }, status: { notIn: ['REJECTED', 'CANCELLED'] } }, select: { employeeId: true, overpaidRunId: true, amount: true } }),
  )
  return rows.map((r) => ({ employeeId: r.employeeId, overpaidRunId: r.overpaidRunId!, amount: r.amount.toNumber() }))
}

// The loans of the people in the scope (whole-company Payroll), newest first - searched and paged in the database
export async function list(scope: DataScope, filter: { companyId?: number | undefined; status?: LoanStatus | undefined; search?: string | undefined; page: number; pageSize: number }, db: DbClient = prisma) {
  const text = filter.search
  const where: Prisma.EmployeeLoanWhereInput = {
    AND: [
      { employee: scopeWhere(scope) },
      ...(filter.companyId ? [{ employee: { companyId: filter.companyId } }] : []),
      ...(filter.status ? [{ status: filter.status }] : []),
      ...(text ? [{ employee: { OR: [{ employeeCode: { contains: text, mode: 'insensitive' as const } }, { firstName: { contains: text, mode: 'insensitive' as const } }, { lastName: { contains: text, mode: 'insensitive' as const } }] } }] : []),
    ],
  }
  const [rows, total, counts] = await Promise.all([
    db.employeeLoan.findMany({ where, orderBy: { id: 'desc' }, skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize, select: loanSelect }),
    db.employeeLoan.count({ where }),
    db.employeeLoan.groupBy({ by: ['status'], where: { AND: [{ employee: scopeWhere(scope) }, ...(filter.companyId ? [{ employee: { companyId: filter.companyId } }] : [])] }, _count: true }),
  ])
  return { items: rows.map(asLoan), total, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) as Partial<Record<LoanStatus, number>> }
}

export function create(
  data: { employeeId: number; loanTypeId: number; amount: number; interestRatePercent: number; instalments: number; instalment: number; firstRecoveryMonth: Date; status: LoanStatus; reason: string; disbursalMode: LoanDisbursalMode; approvalRequestId?: number; overpaidRunId?: number; disbursedOn?: Date; disbursementReference?: string; disbursedById?: number; sourceReference?: string },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.employeeLoan.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

// A change of a loan only while it still has one of these statuses - false when someone changed it a moment before
export async function updateIf(id: number, statuses: LoanStatus[], data: Prisma.EmployeeLoanUncheckedUpdateManyInput, actorId: ActorId, db: DbClient = prisma) {
  const { count } = await db.employeeLoan.updateMany({ where: { id, status: { in: statuses } }, data: { ...data, ...updatedBy(actorId) } })
  return count > 0
}

export function addRecovery(
  data: { loanId: number; kind: LoanRecoveryKind; principal: number; interest?: number; taxableBenefit?: number; payrollRunEmployeeId?: number; recoveredOn?: Date; reference?: string; note?: string | null },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.loanRecovery.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function addPause(loanId: number, payMonth: Date, reason: string, actorId: ActorId, db: DbClient = prisma) {
  return db.loanPause.create({ data: { loanId, payMonth, reason, ...createdBy(actorId) }, select: { id: true } })
}
export function removePause(loanId: number, payMonth: Date, db: DbClient = prisma) {
  return db.loanPause.deleteMany({ where: { loanId, payMonth } })
}

// Serialises the changes of one loan (two instalments, a pay-out and a write-off never race): a row lock for the transaction
// data access: one loan by id, locked - the service has found it within the caller's access
export async function lock(id: number, db: DbClient) {
  await db.$queryRaw`SELECT id FROM employee_loans WHERE id = ${id} FOR UPDATE`
}

// --- For a pay run ("Work out pay" and its approval) ---

// The loans of a run's people that the run may touch: approved ones to pay out with salary, and running ones
// data access: the people of one pay run - the payroll service found the run with whole-company Payroll scope first
export async function listForRun(employeeIds: number[], db: DbClient = prisma) {
  if (!employeeIds.length) return []
  return (await db.employeeLoan.findMany({ where: { employeeId: { in: employeeIds }, status: { in: ['APPROVED', 'ACTIVE'] } }, orderBy: { id: 'asc' }, select: loanSelect })).map(asLoan)
}

// Keeps an approved loan for one run person to pay out (false when another run holds it), and lets go of the ones this run
// no longer pays
export async function reserve(id: number, payrollRunEmployeeId: number, actorId: ActorId, db: DbClient) {
  const { count } = await db.employeeLoan.updateMany({
    where: { id, status: 'APPROVED', disbursalMode: 'WITH_SALARY', OR: [{ disbursedInRunEmployeeId: null }, { disbursedInRunEmployeeId: payrollRunEmployeeId }] },
    data: { disbursedInRunEmployeeId: payrollRunEmployeeId, ...updatedBy(actorId) },
  })
  return count > 0
}
export function releaseOthers(payrollRunId: number, keepLoanIds: number[], actorId: ActorId, db: DbClient) {
  return db.employeeLoan.updateMany({
    where: { status: 'APPROVED', disbursedInRun: { payrollRunId }, id: { notIn: keepLoanIds } },
    data: { disbursedInRunEmployeeId: null, ...updatedBy(actorId) },
  })
}

// Whether a pay run waiting for approval holds a line of this loan (its instalment or pay-out)
// data access: one loan the service found within the caller's access
export async function hasSentRunLine(loanId: number, db: DbClient = prisma) {
  return (await db.payrollRunLine.count({ where: { loanId, runEmployee: { run: { status: 'IN_APPROVAL' } } } })) > 0
}

// The loan lines an approved run worked out (its pay-outs, principal and interest), with each line's component role
// data access: the lines of one pay run the payroll service found with whole-company Payroll scope
export async function listRunLoanLines(payrollRunId: number, db: DbClient = prisma) {
  const rows = await db.payrollRunLine.findMany({
    where: { loanId: { not: null }, runEmployee: { payrollRunId } },
    select: { loanId: true, amount: true, base: true, payrollRunEmployeeId: true, salaryComponent: { select: { loanRole: true } } },
  })
  return rows.map((r) => ({ loanId: r.loanId!, personId: r.payrollRunEmployeeId, amount: r.amount.toNumber(), base: r.base?.toNumber() ?? null, role: r.salaryComponent.loanRole }))
}
