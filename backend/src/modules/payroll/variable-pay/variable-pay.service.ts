import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { scopeOf, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma } from '#core/db/prisma'
import { reportFile, reportSheet, type ReportField } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import { fromPaise, toPaise } from '#shared/utils/money'
import { today } from '#shared/utils/dates'
import * as variablePayRepository from './variable-pay.repository.js'
import type { VariablePayInput } from './variable-pay.schema.js'

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const DATE = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
const STAMP = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })

const EXPORT_LIMIT = 10_000
function requireCompleteExport(rows: unknown[]) {
  if (rows.length > EXPORT_LIMIT) {
    throw new ORPCError('BAD_REQUEST', { message: 'This export exceeds 10,000 rows. Choose a company or narrow the salary filters, then try again.' })
  }
}

const sumPaise = (amounts: number[]) => fromPaise(amounts.reduce((s, a) => s + toPaise(a), 0))
const decimalToNumber = (d: { toNumber(): number }) => d.toNumber()
const displayName = (e: { firstName: string; middleName: string | null; lastName: string | null }) =>
  [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ')

// --- SALARY source ---

async function computeSalaryReport(viewer: CurrentUser, input: VariablePayInput, exporting = false) {
  assertAccess(viewer.access, 'EMPLOYEES', 'READ')
  assertAccess(viewer.access, 'SALARY', 'READ')

  const empScope = scopeOf(viewer, 'EMPLOYEES', 'READ')
  const salScope = scopeOf(viewer, 'SALARY', 'READ')

  const asOf = today()
  const { total, rows, companies, everTotal, activeWithPerfPay, activeWithBonus, activeTotals } = await prisma.$transaction(async (tx) => {
    const [activeRows, everTotal, companies] = await Promise.all([
      variablePayRepository.summarizeActiveVariablePay(empScope, salScope, input.companyId, asOf, tx),
      variablePayRepository.countVariablePayEmployees(empScope, salScope, { asOf, companyId: input.companyId, kind: 'ALL', statusFilter: 'ALL_EVER' }, tx),
      variablePayRepository.listSalaryCompanies(empScope, salScope, tx),
    ])
    let activeWithPerfPay = 0
    let activeWithBonus = 0
    const currentIds: number[] = []
    const totals = new Map<string, { performancePayPaise: number; bonusPaise: number }>()
    for (const employee of activeRows) {
      const salary = employee.salaries[0]
      if (!salary) continue
      const performancePay = salary.performancePayAnnual ?? 0
      const bonus = salary.lines.find((line) => line.salaryComponent.code === 'BONUS')?.monthlyAmount.toNumber() ?? 0
      const hasAllowance = salary.lines.some((line) => line.salaryComponent.code !== 'BONUS')
      const matches = {
        ALL: performancePay > 0 || bonus > 0 || hasAllowance,
        PERFORMANCE_PAY: performancePay > 0,
        BONUS: bonus > 0,
        ALLOWANCES: hasAllowance,
      }
      if (matches[input.kind]) currentIds.push(employee.id)
      if (performancePay > 0) activeWithPerfPay++
      if (bonus > 0) activeWithBonus++
      if (performancePay > 0 || bonus > 0) {
        const amounts = totals.get(salary.currency) ?? { performancePayPaise: 0, bonusPaise: 0 }
        amounts.performancePayPaise += toPaise(performancePay)
        amounts.bonusPaise += toPaise(bonus)
        totals.set(salary.currency, amounts)
      }
    }
    const filter = { ...input, asOf, currentIds: input.statusFilter === 'ACTIVE_CURRENT' ? currentIds : undefined }
    const [total, rows] = await Promise.all([
      variablePayRepository.countVariablePayEmployees(empScope, salScope, filter, tx),
      variablePayRepository.listVariablePayEmployees(empScope, salScope, filter, tx),
    ])
    const activeTotals = [...totals.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([currency, amounts]) => ({
      currency,
      performancePayAnnual: fromPaise(amounts.performancePayPaise),
      bonusMonthly: fromPaise(amounts.bonusPaise),
    }))
    return { total, rows, companies, everTotal, activeWithPerfPay, activeWithBonus, activeTotals }
  }, { isolationLevel: 'RepeatableRead' })

  if (exporting) requireCompleteExport(rows)
  const items = rows.map((emp) => {
    const sal = emp.salaries[0] ?? null
    return {
      employeeCode: emp.employeeCode,
      name: displayName(emp),
      status: emp.status,
      company: emp.company,
      designation: emp.designation?.name ?? null,
      salary: sal
        ? {
            annualCtc: sal.annualCtc,
            performancePayAnnual: sal.performancePayAnnual ?? 0,
            effectiveFrom: sal.effectiveFrom,
            currency: sal.currency,
            reason: sal.reason,
            variableLines: sal.lines.map((l) => ({
              componentCode: l.salaryComponent.code ?? '',
              componentName: l.salaryComponent.name,
              monthlyAmount: decimalToNumber(l.monthlyAmount),
            })),
          }
        : null,
    }
  })

  return {
    source: 'SALARY' as const,
    total,
    page: input.page,
    pageSize: input.pageSize,
    companies,
    kpi: {
      everRecipients: everTotal,
      activeWithPerfPay,
      activeWithBonus,
      activeTotals,
    },
    items,
  }
}

// --- PAYROLL source ---

async function computePayrollReport(viewer: CurrentUser, input: VariablePayInput, exporting = false) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  assertAccess(viewer.access, 'SALARY', 'READ')

  const payrollScope = wholeCompanyScopeOf(viewer, 'PAYROLL', 'READ')
  const filter = { companyId: input.companyId, page: input.page, pageSize: input.pageSize }

  const salaryScope = wholeCompanyScopeOf(viewer, 'SALARY', 'READ')
  const [total, rows, companies] = await Promise.all([
    variablePayRepository.countPayrollVariableInputs(payrollScope, salaryScope, filter),
    variablePayRepository.listPayrollVariableInputs(payrollScope, salaryScope, filter),
    variablePayRepository.listPayrollCompanies(payrollScope, salaryScope),
  ])

  if (exporting) requireCompleteExport(rows)
  const items = rows.map((inp) => ({
    id: inp.id,
    employeeCode: inp.runEmployee.employeeCode,
    employeeName: displayName(inp.runEmployee.employee),
    componentCode: inp.salaryComponent.code,
    componentName: inp.salaryComponent.name,
    amount: decimalToNumber(inp.amount),
    note: inp.note,
    payMonth: inp.runEmployee.run.payMonth,
    runId: inp.runEmployee.run.id,
    company: inp.runEmployee.run.company,
  }))

  return { source: 'PAYROLL' as const, total, page: input.page, pageSize: input.pageSize, companies, items }
}

// --- Public API ---

export async function getVariablePay(viewer: CurrentUser, input: VariablePayInput) {
  if (input.source === 'PAYROLL') return computePayrollReport(viewer, input)
  return computeSalaryReport(viewer, input)
}

export async function exportVariablePay(viewer: CurrentUser, input: VariablePayInput) {
  if (input.source === 'PAYROLL') {
    const fullInput = { ...input, page: 1, pageSize: EXPORT_LIMIT + 1 }
    const report = await computePayrollReport(viewer, fullInput, true)

    type Row = typeof report.items[number]
    const fields: ReportField<Row>[] = [
      { header: 'Pay month', width: 14, value: (r) => MONTH.format(r.payMonth) },
      { header: 'Company', text: true, width: 10, value: (r) => r.company.code },
      { header: 'Employee code', text: true, width: 14, value: (r) => r.employeeCode },
      { header: 'Employee name', width: 28, value: (r) => r.employeeName },
      { header: 'Component', width: 24, value: (r) => r.componentName },
      { header: 'Amount (Rs)', width: 16, value: (r) => r.amount },
      { header: 'Note', width: 36, value: (r) => r.note },
    ]

    return reportFile(
      [reportSheet('Monthly incentive inputs', report.items, fields)],
      {
        title: 'Monthly variable pay inputs (entered in pay runs)',
        preparedBy: `${viewer.name} (${viewer.employeeCode})`,
        coverage: 'Entered-monthly EARNING inputs from pay runs where the caller holds both whole-company Payroll View and whole-company Salary View.',
        filters: [
          { label: 'As of', value: STAMP.format(new Date()) },
          ...(input.companyId ? [{ label: 'Company', value: String(input.companyId) }] : []),
        ],
      },
      `variable-pay-payroll-inputs-${today().toISOString().slice(0, 10)}`,
    )
  }

  // SALARY source
  const fullInput = { ...input, page: 1, pageSize: EXPORT_LIMIT + 1 }
  const report = await computeSalaryReport(viewer, fullInput, true)

  type EmpRow = typeof report.items[number]

  const summaryFields: ReportField<EmpRow>[] = [
    { header: 'Employee code', text: true, width: 14, value: (r) => r.employeeCode },
    { header: 'Employee name', width: 28, value: (r) => r.name },
    { header: 'Status', width: 12, value: (r) => r.status },
    { header: 'Company', text: true, width: 10, value: (r) => r.company.code },
    { header: 'Designation', width: 24, value: (r) => r.designation ?? '' },
    { header: 'Currency', text: true, width: 10, value: (r) => r.salary?.currency },
    { header: 'Perf. pay / year', width: 22, value: (r) => r.salary?.performancePayAnnual ?? 0 },
    { header: 'Fixed bonus / month', width: 24, value: (r) => r.salary ? sumPaise(r.salary.variableLines.filter((l) => l.componentCode === 'BONUS').map((l) => l.monthlyAmount)) : 0 },
    { header: 'Other allowances / month', width: 28, value: (r) => r.salary ? sumPaise(r.salary.variableLines.filter((l) => l.componentCode !== 'BONUS').map((l) => l.monthlyAmount)) : 0 },
    { header: 'Annual CTC', width: 16, value: (r) => r.salary?.annualCtc ?? 0 },
    { header: 'Effective from', width: 14, value: (r) => r.salary ? DATE.format(r.salary.effectiveFrom) : '' },
    { header: 'Salary reason', width: 14, value: (r) => r.salary?.reason ?? '' },
  ]

  return reportFile(
    [reportSheet('Variable pay summary', report.items, summaryFields)],
    {
      title: 'Variable pay & incentives -- salary structure',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: input.statusFilter === 'ACTIVE_CURRENT'
        ? 'Active and on-notice employees whose salary in force today matches the selected kind, within Employees View and Salary View.'
        : 'The most recent qualifying salary revision effective by today per employee, within Employees View and Salary View.',
      filters: [
        { label: 'Kind', value: input.kind },
        { label: 'Status filter', value: input.statusFilter },
        ...(input.search ? [{ label: 'Search', value: input.search }] : []),
        { label: 'As of', value: STAMP.format(new Date()) },
        ...(input.companyId ? [{ label: 'Company', value: String(input.companyId) }] : []),
      ],
    },
    `variable-pay-salary-${input.kind.toLowerCase()}-${today().toISOString().slice(0, 10)}`,
  )
}
