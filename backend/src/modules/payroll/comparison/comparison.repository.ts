import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma, type PayrollComparisonFigure, type PayrollComparisonStatus } from '#core/db/prisma'

// The kept register comparisons of a pay run and their differences (the cut-over, approved by the user 2026-12-09).
// Every function here is reached through the pay run, which the service finds in the viewer's whole-company Payroll
// scope first (peopleService.runFor) and checks for Salary View over the company - a comparison is never listed across
// runs.

const header = {
  id: true,
  payrollRunId: true,
  fileName: true,
  fileStorageKey: true,
  sheetName: true,
  columns: true,
  tolerance: true,
  runComputedAt: true,
  comparedAt: true,
  comparedById: true,
  inRegister: true,
  inRun: true,
  same: true,
  different: true,
  notInRun: true,
  notInRegister: true,
  toCorrect: true,
  approvalRequestId: true,
  signedOffAt: true,
  signedOffById: true,
  approvalRequest: { select: { id: true, status: true } },
} satisfies Prisma.PayrollComparisonSelect

export type ComparisonHeader = Prisma.PayrollComparisonGetPayload<{ select: typeof header }>

// One comparison of a run is saved, explained or sent at a time
export async function holdRun(runId: number, db: DbClient) {
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('payroll-comparison'), ${runId}::int)::text AS locked`
}

// The run's comparisons, the newest first - the first is its current one
export function listOfRun(payrollRunId: number, db: DbClient = prisma) {
  return db.payrollComparison.findMany({ where: { payrollRunId }, select: header, orderBy: { id: 'desc' } })
}

export function findById(id: number, db: DbClient = prisma) {
  return db.payrollComparison.findUnique({ where: { id }, select: header })
}

// The comparison an approval request was sent for, while it is that comparison's current request - with the run's
// working-out, to tell whether the pay was worked out again since
export function findByRequest(approvalRequestId: number, db: DbClient = prisma) {
  return db.payrollComparison.findUnique({ where: { approvalRequestId }, select: { id: true, payrollRunId: true, runComputedAt: true, signedOffAt: true, run: { select: { computedAt: true } } } })
}

type HeaderData = Pick<Prisma.PayrollComparisonUncheckedCreateInput, 'fileName' | 'fileStorageKey' | 'sheetName' | 'columns' | 'tolerance' | 'runComputedAt' | 'comparedAt' | 'comparedById' | 'inRegister' | 'inRun' | 'same' | 'different' | 'notInRun' | 'notInRegister' | 'toCorrect'>

export function create(payrollRunId: number, data: HeaderData, actorId: ActorId, db: DbClient) {
  return db.payrollComparison.create({ data: { payrollRunId, ...data, ...createdBy(actorId) }, select: { id: true } })
}

// Compared and saved again: the same comparison with the new file, figures and counts (never a signed-off one)
export async function replace(id: number, data: HeaderData, actorId: ActorId, db: DbClient) {
  const { count } = await db.payrollComparison.updateMany({ where: { id, signedOffAt: null }, data: { ...data, ...updatedBy(actorId) } })
  return count > 0
}

export type ItemData = {
  employeeId: number | null
  typedCode: string | null
  rowNumber: number | null
  status: PayrollComparisonStatus
  salaryComponentId: number | null
  figure: PayrollComparisonFigure | null
  label: string | null
  registerValue: number | null
  runValue: number | null
  note: string | null
  reason: string | null
  reasonAt: Date | null
  reasonById: number | null
}

// The comparison's differences, made anew (each time it is compared and saved)
export async function replaceItems(comparisonId: number, items: ItemData[], actorId: ActorId, db: DbClient) {
  await db.payrollComparisonItem.deleteMany({ where: { comparisonId } })
  // (some at a time: one query carries at most 32,767 values)
  for (let i = 0; i < items.length; i += 1000) {
    await db.payrollComparisonItem.createMany({ data: items.slice(i, i + 1000).map((item) => ({ comparisonId, ...item, ...createdBy(actorId) })) })
  }
}

// The reasons already given, to carry over to the same differences when the comparison is saved again
// data access: a kept comparison is reached through its pay run, found in the viewer's whole-company Payroll scope by the service
export function listReasons(comparisonId: number, db: DbClient) {
  return db.payrollComparisonItem.findMany({
    where: { comparisonId, reason: { not: null } },
    select: { employeeId: true, typedCode: true, status: true, salaryComponentId: true, figure: true, registerValue: true, runValue: true, note: true, reason: true, reasonAt: true, reasonById: true },
  })
}

export type ItemFilter = { status?: PayrollComparisonStatus; salaryComponentId?: number; figure?: PayrollComparisonFigure; withoutReason?: boolean }
const whereOf = (comparisonId: number, filter: ItemFilter): Prisma.PayrollComparisonItemWhereInput => ({
  comparisonId,
  ...(filter.status && { status: filter.status }),
  ...(filter.salaryComponentId && { salaryComponentId: filter.salaryComponentId }),
  ...(filter.figure && { figure: filter.figure }),
  ...(filter.withoutReason && { reason: null }),
})

// A page of the differences: the figures that differ first (a person's together, in the register's order), then the
// people on one side only, then the rows to correct
// data access: a kept comparison is reached through its pay run, found in the viewer's whole-company Payroll scope by the service
export async function listItems(comparisonId: number, filter: ItemFilter, page: { skip: number; take: number }, db: DbClient = prisma) {
  const where = whereOf(comparisonId, filter)
  const [rows, total] = await Promise.all([
    db.payrollComparisonItem.findMany({
      where,
      select: { id: true, employeeId: true, typedCode: true, rowNumber: true, status: true, salaryComponentId: true, figure: true, label: true, registerValue: true, runValue: true, note: true, reason: true, reasonAt: true, reasonById: true },
      orderBy: [{ status: 'asc' }, { rowNumber: { sort: 'asc', nulls: 'last' } }, { employeeId: 'asc' }, { id: 'asc' }],
      ...page,
    }),
    db.payrollComparisonItem.count({ where }),
  ])
  return { rows, total }
}

// How many differences there are and how many still have no reason, and the figures they are about (for the filter)
// data access: a kept comparison is reached through its pay run, found in the viewer's whole-company Payroll scope by the service
export async function countItems(comparisonId: number, db: DbClient = prisma) {
  const [all, withoutReason, figures] = await Promise.all([
    db.payrollComparisonItem.count({ where: { comparisonId } }),
    db.payrollComparisonItem.count({ where: { comparisonId, reason: null } }),
    db.payrollComparisonItem.groupBy({ by: ['salaryComponentId', 'figure', 'label'], where: { comparisonId, status: 'DIFFERENT' }, _count: true, orderBy: [{ figure: { sort: 'asc', nulls: 'first' } }, { label: 'asc' }] }),
  ])
  return { all, withoutReason, figures: figures.map((f) => ({ salaryComponentId: f.salaryComponentId, figure: f.figure, label: f.label ?? '', rows: f._count })) }
}

// HR's reason on the chosen differences - by their ids, or everything a filter covers; null takes the reason away
export async function setReason(comparisonId: number, which: { ids: number[] } | { filter: ItemFilter }, reason: string | null, actorId: ActorId, db: DbClient) {
  const where = 'ids' in which ? { comparisonId, id: { in: which.ids } } : whereOf(comparisonId, which.filter)
  const { count } = await db.payrollComparisonItem.updateMany({ where, data: reason === null ? { reason: null, reasonAt: null, reasonById: null, ...updatedBy(actorId) } : { reason, reasonAt: new Date(), reasonById: actorId, ...updatedBy(actorId) } })
  return count
}

// Sent for sign-off: the approval request it now waits for (never a signed-off one)
export async function markSent(id: number, approvalRequestId: number, actorId: ActorId, db: DbClient) {
  const { count } = await db.payrollComparison.updateMany({ where: { id, signedOffAt: null }, data: { approvalRequestId, ...updatedBy(actorId) } })
  return count > 0
}

// The last approval: the comparison of this request is signed off
export function signOff(approvalRequestId: number, actorId: ActorId, db: DbClient) {
  return db.payrollComparison.updateMany({ where: { approvalRequestId, signedOffAt: null }, data: { signedOffAt: new Date(), signedOffById: actorId, ...updatedBy(actorId) } })
}
