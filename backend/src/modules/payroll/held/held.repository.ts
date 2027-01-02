import { scopeWhere, type DataScope } from '#core/auth/scope'
import { prisma, type DbClient } from '#core/db/prisma'

// Database access for the salaries HR holds back whole (the user, 2026-12-31): the people an approved regular run was
// approved without, and what has paid that month since. The hold itself is on the person in the run (people.repository).

const runFacts = { id: true, kind: true, status: true, companyId: true, payMonth: true } as const
const heldSelect = {
  id: true,
  employeeId: true,
  employeeCode: true,
  manualHoldReason: true,
  manualHeldById: true,
  manualHeldAt: true,
  run: { select: { ...runFacts, computedAt: true, company: { select: { id: true, code: true, name: true } } } },
} as const
const HELD_OUT = { manualHoldReason: { not: null } }
const APPROVED = { kind: 'REGULAR' as const, status: 'FINALISED' as const }

// Everyone held out of an approved regular run in the scope (whole companies - `wholeCompanyScopeOf`), oldest month first
export function list(scope: DataScope, filter: { companyId?: number | undefined }, db: DbClient = prisma) {
  return db.payrollRunEmployee.findMany({
    where: { ...HELD_OUT, run: { AND: [scopeWhere(scope), APPROVED, ...(filter.companyId ? [{ companyId: filter.companyId }] : [])] } },
    orderBy: [{ run: { payMonth: 'asc' } }, { employeeCode: 'asc' }],
    select: heldSelect,
  })
}

// The same for one company's months before `beforeMonth`, or for one run
// data access: a run, or the company of a run, the payroll service found with whole-company Payroll scope
export function listOf(which: { companyId: number; beforeMonth: Date } | { runId: number }, db: DbClient = prisma) {
  return db.payrollRunEmployee.findMany({
    where: { ...HELD_OUT, run: { ...APPROVED, ...('runId' in which ? { id: which.runId } : { companyId: which.companyId, payMonth: { lt: which.beforeMonth } }) } },
    orderBy: [{ run: { payMonth: 'asc' } }, { employeeCode: 'asc' }],
    select: heldSelect,
  })
}
export type HeldRow = Awaited<ReturnType<typeof listOf>>[number]

// What may have paid a held month since: these people's runs of held salaries, the runs that pay the month as arrears (an
// earning line for it), and their final settlements
// data access: people held in runs the payroll service found with whole-company Payroll scope
export async function listPayers(employeeIds: number[], heldRunIds: number[], db: DbClient = prisma) {
  if (!employeeIds.length) return { apart: [], later: [], settled: [] }
  const person = { employeeId: true, run: { select: runFacts } } as const
  const [apart, later, settled] = await Promise.all([
    db.payrollRunEmployee.findMany({ where: { employeeId: { in: employeeIds }, run: { kind: 'HELD' } }, select: person }),
    db.payrollRunLine.findMany({
      where: { arrearsOfRunId: { in: heldRunIds }, kind: 'EARNING', runEmployee: { employeeId: { in: employeeIds } } },
      distinct: ['payrollRunEmployeeId', 'arrearsOfRunId'],
      select: { arrearsOfRunId: true, runEmployee: { select: person } },
    }),
    db.payrollSettlement.findMany({ where: { employeeId: { in: employeeIds } }, select: person }),
  ])
  return { apart, later: later.map((l) => ({ ...l.runEmployee, forRunId: l.arrearsOfRunId! })), settled }
}

// The people in a run of held salaries of these pay months of the company (any status), by pay month (its time)
// data access: one company's runs the payroll service found with whole-company Payroll scope
export async function listApartIn(companyId: number, payMonths: Date[], db: DbClient = prisma) {
  const result = new Map<number, Set<number>>(payMonths.map((m) => [m.getTime(), new Set<number>()]))
  if (!payMonths.length) return result
  const rows = await db.payrollRunEmployee.findMany({ where: { run: { kind: 'HELD', companyId, payMonth: { in: payMonths } } }, select: { employeeId: true, run: { select: { payMonth: true } } } })
  for (const row of rows) result.get(row.run.payMonth.getTime())!.add(row.employeeId)
  return result
}

// --- Holds that go on into the next months ---

const holdOf = {
  id: true,
  employeeId: true,
  manualHoldReason: true,
  manualHeldById: true,
  manualHeldAt: true,
  paymentHolds: { where: { releasedAt: null }, select: { id: true, reason: true } },
  run: { select: { ...runFacts, computedAt: true } },
} as const

// Who of the company was held (whole, or only the payment) in a regular run before this month, whatever its status
// data access: one company's runs the payroll service found with whole-company Payroll scope
export async function listHeldBefore(companyId: number, beforeMonth: Date, db: DbClient) {
  const rows = await db.payrollRunEmployee.findMany({
    where: { run: { kind: 'REGULAR', companyId, payMonth: { lt: beforeMonth } }, OR: [HELD_OUT, { paymentHolds: { some: { releasedAt: null } } }] },
    distinct: ['employeeId'],
    select: { employeeId: true },
  })
  return rows.map((r) => r.employeeId)
}

// Each of these people as they stand in their latest regular run of the company before this month
// data access: one company's runs the payroll service found with whole-company Payroll scope
export function listLatestBefore(companyId: number, beforeMonth: Date, employeeIds: number[], db: DbClient) {
  if (!employeeIds.length) return Promise.resolve([])
  return db.payrollRunEmployee.findMany({
    where: { employeeId: { in: employeeIds }, run: { kind: 'REGULAR', companyId, payMonth: { lt: beforeMonth } } },
    orderBy: [{ employeeId: 'asc' }, { run: { payMonth: 'desc' } }],
    distinct: ['employeeId'],
    select: holdOf,
  })
}

// These people in the regular drafts there are, by month
// data access: people held in runs the payroll service found with whole-company Payroll scope
export function listInDrafts(employeeIds: number[], db: DbClient = prisma) {
  if (!employeeIds.length) return Promise.resolve([])
  return db.payrollRunEmployee.findMany({
    where: { employeeId: { in: employeeIds }, run: { kind: 'REGULAR', status: 'DRAFT' } },
    orderBy: { run: { payMonth: 'asc' } },
    select: { id: true, employeeId: true, manualHoldReason: true, run: { select: runFacts } },
  })
}

// These people in the company's regular drafts after this month, by run
// data access: people of a run the payroll service found with whole-company access
export function listInLaterDrafts(companyId: number, afterMonth: Date, employeeIds: number[], db: DbClient) {
  return db.payrollRunEmployee.findMany({
    where: { employeeId: { in: employeeIds }, run: { kind: 'REGULAR', status: 'DRAFT', companyId, payMonth: { gt: afterMonth } } },
    orderBy: { payrollRunId: 'asc' },
    select: holdOf,
  })
}
