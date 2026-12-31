import { prisma, type AuditAction, type DbClient, type Prisma } from '#core/db/prisma'

// Data access for the change history (audit_logs). Rows are written only by core/audit; here they are only read.

export type HistoryFilter = {
  from?: Date | undefined
  // before this moment (the day after the last day asked for)
  before?: Date | undefined
  actorId?: number | undefined
  employeeId?: number | undefined
  candidateId?: number | undefined
  model?: string | undefined
  action?: AuditAction | undefined
}

const historySelect = {
  id: true,
  action: true,
  model: true,
  recordId: true,
  employeeId: true,
  candidateId: true,
  source: true,
  changes: true,
  details: true,
  ip: true,
  createdAt: true,
  createdById: true,
} satisfies Prisma.AuditLogSelect

// One page, newest first, and how many rows match
export async function list(filter: HistoryFilter, page: { skip: number; take: number }, db: DbClient = prisma) {
  const where: Prisma.AuditLogWhereInput = {
    ...((filter.from || filter.before) && { createdAt: { ...(filter.from && { gte: filter.from }), ...(filter.before && { lt: filter.before }) } }),
    ...(filter.actorId !== undefined && { createdById: filter.actorId }),
    ...(filter.employeeId !== undefined && { employeeId: filter.employeeId }),
    ...(filter.candidateId !== undefined && { candidateId: filter.candidateId }),
    ...(filter.model && { model: filter.model }),
    ...(filter.action && { action: filter.action }),
  }
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { id: 'desc' }, skip: page.skip, take: page.take, select: historySelect }),
    db.auditLog.count({ where }),
  ])
  return { rows, total }
}

// The kinds of record that appear in the history
// data access: the names of the tables in the history - no one's data
// (one step per name along the (model, record_id) index - Prisma's `distinct` reads every row of the ever-growing
// table and took over a second per page at 900,000 rows)
export async function listModels(db: DbClient = prisma) {
  const rows = await db.$queryRaw<{ model: string }[]>`
    WITH RECURSIVE m AS (
      SELECT min(model) AS model FROM audit_logs
      UNION ALL
      SELECT (SELECT min(model) FROM audit_logs WHERE model > m.model) FROM m WHERE m.model IS NOT NULL
    )
    SELECT model FROM m WHERE model IS NOT NULL`
  return rows.map((row) => row.model)
}

// Rows in chain order after `afterId`, with everything their fingerprint covers - for the integrity check
// data access: the integrity check reads every row - allowed only with Change history View for all companies (changeHistory.verify)
export function listChain(afterId: number, take: number, db: DbClient = prisma) {
  return db.auditLog.findMany({
    where: { id: { gt: afterId } },
    orderBy: { id: 'asc' },
    take,
    select: { ...historySelect, userAgent: true, previousHash: true, hash: true },
  })
}

// data access: owner company only, for payroll audit rows already in the viewer's Change history page.
// The service uses this placement to mask values. Missing/deleted owners require group-wide access.
export async function payrollOwnerCompanies(rows: { model: string | null; recordId: number | null }[], db: DbClient = prisma) {
  const ids = (model: string) => rows.flatMap((r) => r.model === model && r.recordId !== null ? [r.recordId] : [])
  if (!rows.length) return new Map<string, number>()
  const owners = await db.$queryRaw<{ model: string; id: number; companyId: number }[]>`
    SELECT 'PayrollInput' AS model, i.id, r.company_id AS "companyId"
      FROM payroll_inputs i JOIN payroll_run_employees e ON e.id = i.payroll_run_employee_id
      JOIN payroll_runs r ON r.id = e.payroll_run_id WHERE i.id = ANY(${ids('PayrollInput')}::int[])
    UNION ALL
    SELECT 'PayrollPayment', p.id, b.company_id FROM payroll_payments p
      JOIN payroll_payment_batches b ON b.id = p.batch_id WHERE p.id = ANY(${ids('PayrollPayment')}::int[])
    UNION ALL
    SELECT 'PayrollPaymentBatch', b.id, b.company_id FROM payroll_payment_batches b
      WHERE b.id = ANY(${ids('PayrollPaymentBatch')}::int[])
    UNION ALL
    SELECT 'PayrollPaymentHold', h.id, r.company_id FROM payroll_payment_holds h
      JOIN payroll_run_employees e ON e.id = h.payroll_run_employee_id
      JOIN payroll_runs r ON r.id = e.payroll_run_id WHERE h.id = ANY(${ids('PayrollPaymentHold')}::int[])
    UNION ALL
    SELECT 'TaxOpeningBalance', t.id, e.company_id FROM tax_opening_balances t
      JOIN employees e ON e.id = t.employee_id WHERE t.id = ANY(${ids('TaxOpeningBalance')}::int[])
    UNION ALL
    SELECT 'EmployeeLoan', l.id, e.company_id FROM employee_loans l
      JOIN employees e ON e.id = l.employee_id WHERE l.id = ANY(${ids('EmployeeLoan')}::int[])
    UNION ALL
    SELECT 'LoanRecovery', a.id, e.company_id FROM loan_recoveries a
      JOIN employee_loans l ON l.id = a.loan_id JOIN employees e ON e.id = l.employee_id
      WHERE a.id = ANY(${ids('LoanRecovery')}::int[])
    UNION ALL
    SELECT 'LoanPause', a.id, e.company_id FROM loan_pauses a
      JOIN employee_loans l ON l.id = a.loan_id JOIN employees e ON e.id = l.employee_id
      WHERE a.id = ANY(${ids('LoanPause')}::int[])
    UNION ALL
    SELECT 'EmployeeOutsidePayroll', o.id, e.company_id FROM employee_outside_payroll o
      JOIN employees e ON e.id = o.employee_id WHERE o.id = ANY(${ids('EmployeeOutsidePayroll')}::int[])
    UNION ALL
    SELECT 'ApprovalRequest', a.id, e.company_id FROM approval_requests a
      JOIN employees e ON e.id = a.employee_id
      WHERE a.feature::text = 'LOANS' AND a.id = ANY(${ids('ApprovalRequest')}::int[])`
  return new Map(owners.map((owner) => [`${owner.model}:${owner.id}`, owner.companyId]))
}
