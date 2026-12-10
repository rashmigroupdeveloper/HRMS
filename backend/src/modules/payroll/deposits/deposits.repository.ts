import { scopeWhere, type DataScope } from '#core/auth/scope'
import { prisma, createdBy, updatedBy, type ActorId, type DbClient, type DepositGapReason, Prisma, type StatutoryRole, type StatutoryScheme } from '#core/db/prisma'

// Database access for the statutory deposits (payroll stage 6 slice 3: StatutoryDeposit, StatutoryDepositGap). The
// approved runs and the deposits are found with whole-company Statutory deposits scope (`wholeCompanyScopeOf` - a run and
// a deposit belong to one company); the people and lines hanging on a run are reached only through it. What is due is never
// stored: it is added up from the runs' lines each time, by the classification each line SAVED when its pay was worked out
// (`PayrollRunLine.statutoryRole / stateCode` - CLAUDE.md "Classification snapshots"), never by today's component or work
// location. A run with lines saved before those snapshots (`kind` empty) stays out of the deposits until it is reconciled.

// --- The approved runs and what they worked out ---

// One company / one pay month / the pay months from..before (a quarter, a tax year) - each left out = all
type Which = { companyId?: number | undefined; payMonth?: Date | undefined; from?: Date | undefined; before?: Date | undefined }
const monthsOf = (filter: Which) => [...(filter.payMonth ? [{ payMonth: filter.payMonth }] : []), ...(filter.from && filter.before ? [{ payMonth: { gte: filter.from, lt: filter.before } }] : [])]

// The FINALISED runs in the scope - of one company / one pay month / some pay months, or all
export function listFinalRuns(scope: DataScope, filter: Which, db: DbClient = prisma) {
  return db.payrollRun.findMany({
    where: { AND: [scopeWhere(scope), { status: 'FINALISED' }, ...(filter.companyId ? [{ companyId: filter.companyId }] : []), ...monthsOf(filter)] },
    orderBy: [{ payMonth: 'desc' }, { companyId: 'asc' }],
    select: { id: true, payMonth: true, payslipsReleasedAt: true, company: { select: { id: true, code: true, name: true } } },
  })
}

// The FINALISED runs of these companies' pay months - every run of each month (stage 7: a month can have its regular run
// and leavers' settlements; a month's deposit is due on all of them)
// data access: the months one's own deductions are in (Pay & career › Statutory deposits) - the company totals tell whether
// the month's deposit is complete; never another person's amount - or one company's month being closed (the month-close
// service checked Statutory deposits over the whole company first)
export function listFinalRunsOfMonths(months: { companyId: number; payMonth: Date }[], db: DbClient = prisma) {
  if (!months.length) return Promise.resolve([])
  return db.payrollRun.findMany({
    where: { status: 'FINALISED', OR: months.map((m) => ({ companyId: m.companyId, payMonth: m.payMonth })) },
    select: { id: true, payMonth: true, payslipsReleasedAt: true, company: { select: { id: true, code: true, name: true } } },
  })
}

// The runs among these with a line saved before the classification snapshots (`kind` empty) - they cannot be added up
// data access: runs the service found with whole-company Statutory deposits scope (or the reminder job's own read)
export async function listUnverifiedRuns(runIds: number[], db: DbClient = prisma) {
  if (!runIds.length) return new Set<number>()
  const rows = await db.payrollRun.findMany({ where: { id: { in: runIds }, employees: { some: { lines: { some: { kind: null } } } } }, select: { id: true } })
  return new Set(rows.map((r) => r.id))
}

// The statutory amounts of these runs added up per run, SAVED statutory role and SAVED State (the State the run charged
// professional tax and LWF by): how many people, the amount and what it was worked out on - the arrears of earlier months
// paid with a run (stage 7) included, as they are deposited with its challans. One query in the database - a
// list of every month would otherwise read every person's lines.
// data access: runs the service found with whole-company Statutory deposits scope (or the reminder job's own read)
export async function sumStatutory(runIds: number[], db: DbClient = prisma) {
  if (!runIds.length) return []
  // `fees` (stage 7, the tax year part 3): the person is a consultant by the run's own copy - the employment type of
  // their last stretch of the period, as "Work out pay" took it - so their income tax is TDS on fees, not on salary
  const rows = await db.$queryRaw<{ runId: number; role: StatutoryRole; stateCode: string | null; fees: boolean; people: number; amount: string; base: string | null }[]>`
    SELECT e.payroll_run_id AS "runId", l.statutory_role::text AS "role", l.state_code AS "stateCode",
           COALESCE(seg.employment_type::text = 'CONSULTANT', false) AS "fees",
           COUNT(DISTINCT e.id)::int AS "people", SUM(l.amount)::text AS "amount", SUM(l.base)::text AS "base"
    FROM payroll_run_lines l
    JOIN payroll_run_employees e ON e.id = l.payroll_run_employee_id
    LEFT JOIN LATERAL (
      SELECT s.employment_type FROM payroll_run_salary_segments s WHERE s.payroll_run_employee_id = e.id ORDER BY s.to_date DESC LIMIT 1
    ) seg ON true
    WHERE e.payroll_run_id = ANY(${runIds}::int[]) AND l.statutory_role IS NOT NULL AND l.amount <> 0
    GROUP BY e.payroll_run_id, l.statutory_role, l.state_code, COALESCE(seg.employment_type::text = 'CONSULTANT', false)`
  return rows.map((r) => ({ ...r, amount: Number(r.amount), base: r.base === null ? null : Number(r.base) }))
}

// The people of these runs with what their income tax is on (stage 7, the tax year part 4 - the quarterly and yearly TDS
// sheets), one row a person of a run: the earnings paid, the taxable part of them - the taxable classifications saved when payroll was calculated
// and the taxable benefit of a cheap loan, exactly as the pay run's own tax rule reads an earlier month
// (`deductionsService.earlierMonthsOf`) - and the income tax deducted. `fees` as in `sumStatutory`, so the people of
// each income-tax line add up to what the line must deposit.
// data access: people of runs the service found with whole-company scope (Statutory deposits; Payroll for the yearly sheet)
export function listTaxPeople(runIds: number[], db: DbClient = prisma) {
  return taxPeopleOf(runIds, null, db)
}

export type PaymentPeriod = { from?: Date; before?: Date; months?: Date[] }

// data access: approved runs the caller scoped to the legal company (or the exact company months of one's own payments).
export async function listPaidSalaryTaxPeople(runIds: number[], period: PaymentPeriod, db: DbClient = prisma) {
  const rows = await taxPeopleOf(runIds, period, db)
  return rows.flatMap((row) => row.paidOn ? [{ ...row, paidOn: row.paidOn }] : [])
}

async function taxPeopleOf(runIds: number[], paymentPeriod: PaymentPeriod | null, db: DbClient) {
  if (!runIds.length) return []
  const rows = await db.$queryRaw<{ runId: number; paidOn: Date | null; unverified: boolean; employeeId: number; employeeCode: string; fees: boolean; earnings: string; taxable: string | null; tax: string; taxBase: string }[]>`
    SELECT e.payroll_run_id AS "runId", e.employee_id AS "employeeId", e.employee_code AS "employeeCode",
           COALESCE(seg.employment_type::text = 'CONSULTANT', false) AS "fees",
           ${paymentPeriod ? Prisma.sql`p.paid_on` : Prisma.sql`NULL::date`} AS "paidOn",
           BOOL_OR(l.kind IS NULL) AS "unverified",
           COALESCE(SUM(l.amount) FILTER (WHERE l.kind::text = 'EARNING'), 0)::text AS "earnings",
           CASE WHEN BOOL_OR(l.kind::text = 'EARNING' AND l.amount <> 0 AND l.taxable IS NULL) THEN NULL
             ELSE (COALESCE(SUM(l.amount) FILTER (WHERE l.kind::text = 'EARNING' AND l.taxable), 0)
               + COALESCE(SUM(l.base) FILTER (WHERE l.kind::text = 'DEDUCTION' AND l.loan_id IS NOT NULL), 0))::text
           END AS "taxable",
           COALESCE(SUM(l.amount) FILTER (WHERE l.statutory_role::text = 'INCOME_TAX'), 0)::text AS "tax",
           COALESCE(SUM(l.base) FILTER (WHERE l.statutory_role::text = 'INCOME_TAX'), 0)::text AS "taxBase"
    FROM payroll_run_employees e
    JOIN payroll_run_lines l ON l.payroll_run_employee_id = e.id
    ${paymentPeriod ? Prisma.sql`
      JOIN payroll_payments p ON p.payroll_run_employee_id = e.id AND p.status = 'PAID' AND p.paid_on IS NOT NULL
      ${paymentPeriod.from ? Prisma.sql`AND p.paid_on >= ${paymentPeriod.from}::date` : Prisma.empty}
      ${paymentPeriod.before ? Prisma.sql`AND p.paid_on < ${paymentPeriod.before}::date` : Prisma.empty}
      ${paymentPeriod.months ? Prisma.sql`AND date_trunc('month', p.paid_on)::date = ANY(${paymentPeriod.months}::date[])` : Prisma.empty}
    ` : Prisma.empty}
    LEFT JOIN LATERAL (
      SELECT s.employment_type FROM payroll_run_salary_segments s WHERE s.payroll_run_employee_id = e.id ORDER BY s.to_date DESC LIMIT 1
    ) seg ON true
    WHERE e.payroll_run_id = ANY(${runIds}::int[])
    ${paymentPeriod ? Prisma.sql`AND seg.employment_type::text IS DISTINCT FROM 'CONSULTANT'` : Prisma.empty}
    GROUP BY e.id, e.payroll_run_id, e.employee_id, e.employee_code, seg.employment_type${paymentPeriod ? Prisma.sql`, p.paid_on` : Prisma.empty}
    ORDER BY e.employee_code, e.id`
  return rows.map((r) => ({ ...r, earnings: Number(r.earnings), taxable: r.taxable === null ? null : Number(r.taxable), tax: Number(r.tax), taxBase: Number(r.taxBase) }))
}

// The people of these runs with an amount of these (saved) statutory roles: their lines of them, the State those lines saved
// and whether they are left out of the scheme's return
// data access: people of runs the service found with whole-company Statutory deposits scope
export async function listSchemePeople(runIds: number[], roles: StatutoryRole[], scheme: StatutoryScheme, db: DbClient = prisma) {
  const rows = await db.payrollRunEmployee.findMany({
    where: { payrollRunId: { in: runIds }, lines: { some: { amount: { gt: 0 }, statutoryRole: { in: roles } } } },
    orderBy: [{ employeeCode: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      payrollRunId: true,
      employeeId: true,
      employeeCode: true,
      lines: { where: { statutoryRole: { in: roles } }, select: { amount: true, base: true, statutoryRole: true, stateCode: true } },
      depositGaps: { where: { scheme }, select: gapSelect },
    },
  })
  return rows.map(({ lines, depositGaps, ...row }) => ({
    ...row,
    lines: lines.map((l) => ({ role: l.statutoryRole!, amount: l.amount.toNumber(), base: l.base?.toNumber() ?? null })),
    stateCode: lines.find((l) => l.stateCode)?.stateCode ?? null,
    gap: depositGaps[0] ?? null,
  }))
}

// How many half days each of these people was paid and not paid in their run (the days of the PF and ESIC returns)
// data access: people of runs the service found with whole-company Statutory deposits scope
export async function countHalves(personIds: number[], db: DbClient = prisma) {
  const halves = new Map<number, { paid: number; unpaid: number }>()
  if (!personIds.length) return halves
  const by = (half: 'firstHalf' | 'secondHalf') => db.payrollRunDay.groupBy({ by: ['payrollRunEmployeeId', half], where: { payrollRunEmployeeId: { in: personIds } }, _count: { _all: true } })
  const [first, second] = await Promise.all([by('firstHalf'), by('secondHalf')])
  for (const g of [...first.map((r) => ({ id: r.payrollRunEmployeeId, pay: r.firstHalf, n: r._count._all })), ...second.map((r) => ({ id: r.payrollRunEmployeeId, pay: r.secondHalf, n: r._count._all }))]) {
    const h = halves.get(g.id) ?? { paid: 0, unpaid: 0 }
    if (g.pay === 'PAID') h.paid += g.n
    else h.unpaid += g.n
    halves.set(g.id, h)
  }
  return halves
}

// --- Deposits ---

const depositSelect = {
  id: true,
  companyId: true,
  scheme: true,
  stateCode: true,
  payMonth: true,
  reference: true,
  bankCode: true,
  filedOn: true,
  contributions: true,
  otherCharges: true,
  paidOn: true,
  paymentReference: true,
  paidAt: true,
  paidById: true,
  note: true,
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
  company: { select: { id: true, code: true, name: true } },
  _count: { select: { gapsCovered: true } },
} satisfies Prisma.StatutoryDepositSelect

const asNumbers = <T extends { contributions: Prisma.Decimal; otherCharges: Prisma.Decimal; _count: { gapsCovered: number } }>({ contributions, otherCharges, _count, ...row }: T) => ({
  ...row,
  contributions: contributions.toNumber(),
  otherCharges: otherCharges.toNumber(),
  // how many people left out of an earlier deposit it took in
  takesIn: _count.gapsCovered,
})

// The deposits in the scope - of one company / one pay month / some pay months, or all
export async function listDeposits(scope: DataScope, filter: Which, db: DbClient = prisma) {
  const rows = await db.statutoryDeposit.findMany({
    where: { AND: [scopeWhere(scope), ...(filter.companyId ? [{ companyId: filter.companyId }] : []), ...monthsOf(filter)] },
    orderBy: [{ payMonth: 'desc' }, { filedOn: 'asc' }, { id: 'asc' }],
    select: depositSelect,
  })
  return rows.map(asNumbers)
}

// The deposits of these companies' pay months (the months of one's own runs - only their standing reaches the employee)
// data access: the months of one's own approved runs (the logged-in employee's id) - no amount of anyone else is returned
export async function listDepositsOfMonths(months: { companyId: number; payMonth: Date }[], db: DbClient = prisma) {
  if (!months.length) return []
  const rows = await db.statutoryDeposit.findMany({ where: { OR: months.map((m) => ({ companyId: m.companyId, payMonth: m.payMonth })) }, select: depositSelect })
  return rows.map(asNumbers)
}

export async function findDeposit(id: number, scope: DataScope, db: DbClient = prisma) {
  const row = await db.statutoryDeposit.findFirst({ where: { AND: [scopeWhere(scope), { id }] }, select: depositSelect })
  return row ? asNumbers(row) : null
}

// Whether this income-tax challan (bank code, serial number, deposit day) is recorded already - other than `exceptId`
// data access: every company on purpose - a challan is one payment at one bank and must not be entered twice anywhere
export async function challanExists(challan: { bankCode: string; reference: string; paidOn: Date }, exceptId: number | null, db: DbClient = prisma) {
  return !!(await db.statutoryDeposit.findFirst({ where: { ...challan, ...(exceptId !== null && { id: { not: exceptId } }) }, select: { id: true } }))
}

export type NewDeposit = {
  companyId: number
  scheme: StatutoryScheme
  stateCode: string | null
  payMonth: Date
  reference: string
  // an income-tax challan's bank code (the other schemes: null)
  bankCode: string | null
  filedOn: Date
  contributions: number
  otherCharges: number
  note: string | null
  paidOn: Date | null
  paymentReference: string | null
  paidAt: Date | null
  paidById: number | null
}
export function createDeposit(data: NewDeposit, actorId: ActorId, db: DbClient = prisma) {
  return db.statutoryDeposit.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

// Changes a deposit only while it is still paid / not paid as the caller saw it - false when someone changed it a moment before
export async function updateDepositIf(id: number, wasPaid: boolean, data: Prisma.StatutoryDepositUncheckedUpdateManyInput, actorId: ActorId, db: DbClient = prisma) {
  const { count } = await db.statutoryDeposit.updateMany({ where: { id, paidOn: wasPaid ? { not: null } : null }, data: { ...data, ...updatedBy(actorId) } })
  return count > 0
}

// Removes a deposit recorded by mistake - only while it took nobody in
export async function deleteDepositIf(id: number, db: DbClient = prisma) {
  const { count } = await db.statutoryDeposit.deleteMany({ where: { id, gapsCovered: { none: {} } } })
  return count > 0
}

// --- People left out ---

const gapSelect = {
  id: true,
  scheme: true,
  reason: true,
  note: true,
  depositId: true,
  coveredAt: true,
  coveredById: true,
  createdAt: true,
  createdById: true,
  deposit: { select: { reference: true, filedOn: true, paidOn: true } },
} satisfies Prisma.StatutoryDepositGapSelect

// The people left out of these runs' returns (taken in later or not), with their amounts of the scheme's roles
// data access: people of runs the service found with whole-company Statutory deposits scope (or one's own runs)
export async function listGaps(runIds: number[], roles: StatutoryRole[], db: DbClient = prisma) {
  if (!runIds.length) return []
  const rows = await db.statutoryDepositGap.findMany({
    where: { runEmployee: { payrollRunId: { in: runIds } } },
    select: {
      ...gapSelect,
      runEmployee: {
        select: {
          id: true,
          payrollRunId: true,
          employeeId: true,
          lines: { where: { statutoryRole: { in: roles } }, select: { amount: true, statutoryRole: true } },
        },
      },
    },
  })
  return rows.map(({ runEmployee: { lines, ...person }, ...gap }) => ({
    ...gap,
    person,
    lines: lines.map((l) => ({ role: l.statutoryRole!, amount: l.amount.toNumber() })),
  }))
}

// These people of runs, with their run (company, pay month, status), whether they have an amount of these roles and a mark
// of the scheme already
// data access: the people asked for - the service checks each one's run company and month (whole-company Statutory deposits)
export function listPeopleToMark(personIds: number[], roles: StatutoryRole[], scheme: StatutoryScheme, db: DbClient = prisma) {
  return db.payrollRunEmployee.findMany({
    where: { id: { in: personIds } },
    select: {
      id: true,
      employeeId: true,
      employeeCode: true,
      run: { select: { companyId: true, payMonth: true, status: true } },
      lines: { where: { amount: { gt: 0 }, statutoryRole: { in: roles } }, select: { id: true } },
      depositGaps: { where: { scheme }, select: { id: true } },
    },
  })
}

export async function createGaps(rows: { payrollRunEmployeeId: number; scheme: StatutoryScheme; reason: DepositGapReason; note: string | null }[], actorId: ActorId, db: DbClient = prisma) {
  await db.statutoryDepositGap.createMany({ data: rows.map((row) => ({ ...row, ...createdBy(actorId) })) })
}

// These marks with their person's run (company, pay month) - the service checks them
// data access: the marks asked for - the service checks each one's run company (whole-company Statutory deposits)
export function findGaps(gapIds: number[], db: DbClient = prisma) {
  return db.statutoryDepositGap.findMany({
    where: { id: { in: gapIds } },
    select: { id: true, scheme: true, depositId: true, runEmployee: { select: { employeeId: true, employeeCode: true, run: { select: { companyId: true, payMonth: true } } } } },
  })
}

// Sets (or clears) the later deposit that took these people in - only the marks still as the caller saw them (open when
// setting, taken in when clearing); how many changed
export async function setGapsDeposit(gapIds: number[], depositId: number | null, actorId: ActorId, db: DbClient) {
  const { count } = await db.statutoryDepositGap.updateMany({
    where: { id: { in: gapIds }, depositId: depositId === null ? { not: null } : null },
    data: depositId === null ? { depositId: null, coveredAt: null, coveredById: null, ...updatedBy(actorId) } : { depositId, coveredAt: new Date(), coveredById: actorId, ...updatedBy(actorId) },
  })
  return count
}

// Removes these marks - only the ones not taken in; how many went
export async function deleteOpenGaps(gapIds: number[], db: DbClient) {
  const { count } = await db.statutoryDepositGap.deleteMany({ where: { id: { in: gapIds }, depositId: null } })
  return count
}

// --- One's own ---

// One's own people rows of approved runs whose payslips are released: the run, their statutory lines (by the saved role),
// their marks
// data access: one's own record - the logged-in employee's id, never one from the request
export async function listOwn(employeeId: number, roles: StatutoryRole[], db: DbClient = prisma) {
  const rows = await db.payrollRunEmployee.findMany({
    where: { employeeId, run: { status: 'FINALISED', payslipsReleasedAt: { not: null } }, lines: { some: { amount: { gt: 0 }, statutoryRole: { in: roles } } } },
    orderBy: [{ run: { payMonth: 'desc' } }, { id: 'desc' }],
    select: {
      id: true,
      employeeCode: true,
      run: { select: { id: true, payMonth: true, company: { select: { id: true, code: true, name: true } } } },
      lines: { where: { statutoryRole: { in: roles } }, select: { amount: true, statutoryRole: true, stateCode: true } },
      depositGaps: { select: gapSelect },
      // (a consultant's income tax is TDS on fees - by the employment type of the run's last stretch for them)
      segments: { orderBy: { toDate: 'desc' }, take: 1, select: { employmentType: true } },
      payments: { where: { status: 'PAID', paidOn: { not: null } }, take: 1, select: { paidOn: true } },
    },
  })
  return rows.map(({ lines, segments, payments, ...row }) => ({
    ...row,
    consultant: segments[0]?.employmentType === 'CONSULTANT',
    paidOn: payments[0]?.paidOn ?? null,
    lines: lines.map((l) => ({ role: l.statutoryRole!, amount: l.amount.toNumber() })),
    stateCode: lines.find((l) => l.stateCode)?.stateCode ?? null,
  }))
}
