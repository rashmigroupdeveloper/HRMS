import { ORPCError } from '@orpc/server'
import { assertAccess, hasAccess } from '#core/auth/access'
import { scopeOf, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma } from '#core/db/prisma'
import { reportFile, reportSheet, type ReportField } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import { today } from '#shared/utils/dates'
import { fromPaise, toPaise } from '#shared/utils/money'
import {
  classifyVariableLine,
  type VariableBucket,
} from './variable-pay.repository.js'
import * as variablePayRepository from './variable-pay.repository.js'
import type { VariablePayInput } from './variable-pay.schema.js'

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const STAMP = new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })

const EXPORT_LIMIT = 10_000
function requireCompleteExport(rows: unknown[]) {
  if (rows.length > EXPORT_LIMIT) {
    throw new ORPCError('BAD_REQUEST', { message: 'This export exceeds 10,000 rows. Choose a company or narrow the salary filters, then try again.' })
  }
}

const sumPaise = (amounts: number[]) => fromPaise(amounts.reduce((s, a) => s + toPaise(a), 0))
const decimalToNumber = (d: { toNumber(): number } | null | undefined) => (d ? d.toNumber() : 0)
const displayName = (e?: { firstName?: string; middleName?: string | null; lastName?: string | null } | null) =>
  e ? [e.firstName, e.middleName, e.lastName].filter(Boolean).join(' ') : ''
const formatPlant = (p: { code: string; name: string } | null) => (p ? `${p.code} · ${p.name}` : '')

type LineView = {
  componentCode: string
  componentName: string
  bucket: VariableBucket
  monthlyAmount: number
}

function toLineViews(
  lines: { monthlyAmount: { toNumber(): number }; salaryComponent: { code: string | null; name?: string | null } }[],
): LineView[] {
  return lines.map((l) => {
    const code = l.salaryComponent.code ?? ''
    const name = l.salaryComponent.name ?? code
    return {
      componentCode: code,
      componentName: name,
      bucket: classifyVariableLine(code, name),
      monthlyAmount: decimalToNumber(l.monthlyAmount),
    }
  })
}

function summarizeLines(lines: LineView[]) {
  let perfBonusPaise = 0
  let bonusPaise = 0
  let allowancesPaise = 0
  for (const line of lines) {
    const p = toPaise(line.monthlyAmount)
    if (line.bucket === 'PERF_BONUS') perfBonusPaise += p
    else if (line.bucket === 'BONUS') bonusPaise += p
    else allowancesPaise += p
  }
  return {
    perfBonusMonthly: fromPaise(perfBonusPaise),
    bonusMonthly: fromPaise(bonusPaise),
    allowancesMonthly: fromPaise(allowancesPaise),
  }
}

function codeMonthlyAmount(lines: LineView[], codes: readonly string[]) {
  const set = new Set(codes)
  return sumPaise(lines.filter((l) => set.has(l.componentCode.toUpperCase())).map((l) => l.monthlyAmount))
}

function otherAllowancesAmount(lines: LineView[], coveredCodes: Set<string>) {
  return sumPaise(
    lines
      .filter((l) => l.bucket === 'ALLOWANCE' && !coveredCodes.has(l.componentCode.toUpperCase()))
      .map((l) => l.monthlyAmount),
  )
}

function mapSalaryView(sal: {
  annualCtc: number
  performancePayAnnual: number | null
  effectiveFrom: Date
  currency: string
  reason: string
  lines: { monthlyAmount: { toNumber(): number }; salaryComponent: { code: string | null; name?: string | null } }[]
}) {
  const variableLines = toLineViews(sal.lines)
  const summary = summarizeLines(variableLines)
  return {
    annualCtc: sal.annualCtc,
    performancePayAnnual: sal.performancePayAnnual ?? 0,
    effectiveFrom: sal.effectiveFrom,
    currency: sal.currency,
    reason: sal.reason,
    ...summary,
    variableLines,
  }
}

function mapPlacement(emp: {
  employeeCode: string
  status: string
  firstName: string
  middleName: string | null
  lastName: string | null
  company: { id: number; code: string; name: string }
  plant?: { plantCode: string; name: string } | null
  department?: { name: string } | null
  designation?: { name: string } | null
}) {
  return {
    employeeCode: emp.employeeCode,
    name: displayName(emp),
    status: emp.status,
    company: emp.company,
    plant: emp.plant ? { code: emp.plant.plantCode, name: emp.plant.name } : null,
    department: emp.department?.name ?? null,
    designation: emp.designation?.name ?? null,
  }
}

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
    const totals = new Map<string, { performancePayPaise: number; perfBonusPaise: number; bonusPaise: number; allowancesPaise: number }>()
    for (const employee of activeRows) {
      const salary = employee.salaries[0]
      if (!salary) continue
      const performancePay = salary.performancePayAnnual ?? 0
      const lineSummary = summarizeLines(toLineViews(salary.lines))
      const hasPerf = performancePay > 0 || lineSummary.perfBonusMonthly > 0
      const hasBonus = lineSummary.bonusMonthly > 0
      const hasAllowance = lineSummary.allowancesMonthly > 0
      const matches = {
        ALL: hasPerf || hasBonus || hasAllowance,
        PERFORMANCE_PAY: hasPerf,
        BONUS: hasBonus,
        ALLOWANCES: hasAllowance,
      }
      if (matches[input.kind]) currentIds.push(employee.id)
      if (hasPerf) activeWithPerfPay++
      if (hasBonus) activeWithBonus++
      if (hasPerf || hasBonus || hasAllowance) {
        const amounts = totals.get(salary.currency) ?? { performancePayPaise: 0, perfBonusPaise: 0, bonusPaise: 0, allowancesPaise: 0 }
        amounts.performancePayPaise += toPaise(performancePay)
        amounts.perfBonusPaise += toPaise(lineSummary.perfBonusMonthly)
        amounts.bonusPaise += toPaise(lineSummary.bonusMonthly)
        amounts.allowancesPaise += toPaise(lineSummary.allowancesMonthly)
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
      perfBonusMonthly: fromPaise(amounts.perfBonusPaise),
      bonusMonthly: fromPaise(amounts.bonusPaise),
      allowancesMonthly: fromPaise(amounts.allowancesPaise),
    }))
    return { total, rows, companies, everTotal, activeWithPerfPay, activeWithBonus, activeTotals }
  }, { isolationLevel: 'RepeatableRead' })

  if (exporting) requireCompleteExport(rows)
  const items = rows.map((emp) => {
    const sal = emp.salaries[0] ?? null
    return {
      ...mapPlacement(emp),
      salary: sal ? mapSalaryView(sal) : null,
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

type PayrollInputRow = Awaited<ReturnType<typeof variablePayRepository.listPayrollVariableInputs>>[number]

function mapPayrollInput(inp: PayrollInputRow) {
  return {
    id: inp.id,
    employeeCode: inp.runEmployee.employeeCode,
    employeeName: displayName(inp.runEmployee.employee),
    plant: inp.runEmployee.employee?.plant ? { code: inp.runEmployee.employee.plant.plantCode, name: inp.runEmployee.employee.plant.name } : null,
    department: inp.runEmployee.employee?.department?.name ?? null,
    componentCode: inp.salaryComponent.code,
    componentName: inp.salaryComponent.name,
    amount: decimalToNumber(inp.amount),
    note: inp.note,
    payMonth: inp.runEmployee.run.payMonth,
    runId: inp.runEmployee.run.id,
    runStatus: inp.runEmployee.run.status,
    company: inp.runEmployee.run.company,
  }
}

async function computePayrollReport(viewer: CurrentUser, input: VariablePayInput, exporting = false) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  assertAccess(viewer.access, 'SALARY', 'READ')

  const payrollScope = wholeCompanyScopeOf(viewer, 'PAYROLL', 'READ')
  const salaryScope = wholeCompanyScopeOf(viewer, 'SALARY', 'READ')
  const filter = { companyId: input.companyId, search: input.search, page: input.page, pageSize: input.pageSize }

  const [total, rows, companies, totalSum] = await Promise.all([
    variablePayRepository.countPayrollVariableInputs(payrollScope, salaryScope, filter),
    variablePayRepository.listPayrollVariableInputs(payrollScope, salaryScope, filter),
    variablePayRepository.listPayrollCompanies(payrollScope, salaryScope),
    exporting
      ? Promise.resolve(null)
      : variablePayRepository.summarizePayrollVariableInputs(payrollScope, salaryScope, filter),
  ])

  if (exporting) requireCompleteExport(rows)
  const items = rows.map(mapPayrollInput)
  const totalAmount = exporting
    ? sumPaise(items.map((item) => item.amount))
    : decimalToNumber(totalSum?._sum?.amount)

  return { source: 'PAYROLL' as const, total, page: input.page, pageSize: input.pageSize, companies, totalAmount, items }
}

// --- Public API ---

export async function getVariablePay(viewer: CurrentUser, input: VariablePayInput) {
  if (input.source === 'PAYROLL') return computePayrollReport(viewer, input)
  return computeSalaryReport(viewer, input)
}

const COVERED_ALLOWANCE_CODES = new Set(['REIMB', 'LTA', 'CONV', 'MED', 'EDU', 'SPEC', 'PROJ', 'SUST', 'MOBILE'])

function buildSalarySheetFields<T extends {
  employeeCode: string
  name: string
  status: string
  company: { code: string }
  plant: { code: string; name: string } | null
  department: string | null
  designation: string | null
  salary: ReturnType<typeof mapSalaryView> | null
}>(): ReportField<T>[] {
  return [
    { header: 'Employee code', text: true, width: 14, value: (r) => r.employeeCode },
    { header: 'Employee name', width: 28, value: (r) => r.name },
    { header: 'Status', width: 12, value: (r) => r.status },
    { header: 'Company', text: true, width: 10, value: (r) => r.company.code },
    { header: 'Plant', width: 24, value: (r) => formatPlant(r.plant) },
    { header: 'Department', width: 22, value: (r) => r.department ?? '' },
    { header: 'Designation', width: 24, value: (r) => r.designation ?? '' },
    { header: 'Currency', text: true, width: 10, value: (r) => r.salary?.currency ?? '' },
    { header: 'Fixed annual CTC', width: 18, value: (r) => r.salary?.annualCtc ?? 0 },
    { header: 'Perf. pay / year', width: 18, value: (r) => r.salary?.performancePayAnnual ?? 0 },
    { header: 'Total CTC (fixed + perf.)', width: 22, value: (r) => (r.salary ? r.salary.annualCtc + r.salary.performancePayAnnual : 0) },
    { header: 'Perf. bonus / month', width: 20, value: (r) => r.salary?.perfBonusMonthly ?? 0 },
    { header: 'Fixed bonus / month', width: 20, value: (r) => r.salary?.bonusMonthly ?? 0 },
    { header: 'All allowances / month', width: 22, value: (r) => r.salary?.allowancesMonthly ?? 0 },
    { header: 'Reimbursement / mo', width: 18, value: (r) => (r.salary ? codeMonthlyAmount(r.salary.variableLines, ['REIMB']) : 0) },
    { header: 'LTA / mo', width: 14, value: (r) => (r.salary ? codeMonthlyAmount(r.salary.variableLines, ['LTA']) : 0) },
    { header: 'Conveyance / mo', width: 16, value: (r) => (r.salary ? codeMonthlyAmount(r.salary.variableLines, ['CONV']) : 0) },
    { header: 'Medical / mo', width: 14, value: (r) => (r.salary ? codeMonthlyAmount(r.salary.variableLines, ['MED']) : 0) },
    { header: 'Education allow. / mo', width: 20, value: (r) => (r.salary ? codeMonthlyAmount(r.salary.variableLines, ['EDU']) : 0) },
    { header: 'Special allow. / mo', width: 18, value: (r) => (r.salary ? codeMonthlyAmount(r.salary.variableLines, ['SPEC']) : 0) },
    { header: 'Project allow. / mo', width: 18, value: (r) => (r.salary ? codeMonthlyAmount(r.salary.variableLines, ['PROJ']) : 0) },
    { header: 'Sustenance allow. / mo', width: 20, value: (r) => (r.salary ? codeMonthlyAmount(r.salary.variableLines, ['SUST']) : 0) },
    { header: 'Mobile allow. / mo', width: 18, value: (r) => (r.salary ? codeMonthlyAmount(r.salary.variableLines, ['MOBILE']) : 0) },
    { header: 'Other variable allow. / mo', width: 24, value: (r) => (r.salary ? otherAllowancesAmount(r.salary.variableLines, COVERED_ALLOWANCE_CODES) : 0) },
    { header: 'Effective from', date: true, width: 14, value: (r) => r.salary?.effectiveFrom ?? null },
    { header: 'Salary reason', width: 14, value: (r) => r.salary?.reason ?? '' },
  ]
}

function buildPayrollFields(): ReportField<ReturnType<typeof mapPayrollInput>>[] {
  return [
    { header: 'Pay month', width: 14, value: (r) => MONTH.format(r.payMonth) },
    { header: 'Run status', width: 14, value: (r) => r.runStatus },
    { header: 'Company', text: true, width: 10, value: (r) => r.company.code },
    { header: 'Plant', width: 24, value: (r) => formatPlant(r.plant) },
    { header: 'Department', width: 22, value: (r) => r.department ?? '' },
    { header: 'Employee code', text: true, width: 14, value: (r) => r.employeeCode },
    { header: 'Employee name', width: 28, value: (r) => r.employeeName },
    { header: 'Component', width: 24, value: (r) => r.componentName },
    { header: 'Component code', text: true, width: 16, value: (r) => r.componentCode ?? '' },
    { header: 'Amount (Rs)', width: 16, value: (r) => r.amount },
    { header: 'Note', width: 36, value: (r) => r.note },
  ]
}

export async function exportVariablePay(viewer: CurrentUser, input: VariablePayInput) {
  const filters = [
    ...(input.companyId ? [{ label: 'Company', value: String(input.companyId) }] : []),
    ...(input.search ? [{ label: 'Search', value: input.search }] : []),
    { label: 'As of', value: STAMP.format(new Date()) },
  ]

  if (input.source === 'PAYROLL') {
    const fullInput = { ...input, page: 1, pageSize: EXPORT_LIMIT + 1 }
    const report = await computePayrollReport(viewer, fullInput, true)

    return reportFile(
      [reportSheet('Monthly incentive inputs', report.items, buildPayrollFields())],
      {
        title: 'Monthly variable pay inputs (entered in pay runs)',
        preparedBy: `${viewer.name} (${viewer.employeeCode})`,
        coverage: 'Entered-monthly EARNING inputs from pay runs where the caller holds both whole-company Payroll View and whole-company Salary View.',
        filters,
      },
      `variable-pay-payroll-inputs-${today().toISOString().slice(0, 10)}`,
    )
  }

  // SALARY source
  const fullInput = { ...input, page: 1, pageSize: EXPORT_LIMIT + 1 }
  const report = await computeSalaryReport(viewer, fullInput, true)

  const empScope = scopeOf(viewer, 'EMPLOYEES', 'READ')
  const salScope = scopeOf(viewer, 'SALARY', 'READ')
  const asOf = today()
  // Sheet 2 shows every past & current salary revision for Incentives / Performance Pay when browsing ALL or PERFORMANCE_PAY,
  // or every matching revision when filtering by BONUS or ALLOWANCES.
  const revisionKind = input.kind === 'ALL' ? 'PERFORMANCE_PAY' : input.kind
  const rawRevisions = await variablePayRepository.listVariablePayRevisions(empScope, salScope, {
    asOf,
    kind: revisionKind,
    statusFilter: input.statusFilter,
    companyId: input.companyId,
    search: input.search,
    take: EXPORT_LIMIT + 1,
  })
  requireCompleteExport(rawRevisions)
  const revisionRows = rawRevisions.map((rev) => ({
    ...mapPlacement(rev.employee),
    salary: mapSalaryView(rev),
  }))

  type RevisionRow = typeof revisionRows[number]
  const revisionFields: ReportField<RevisionRow>[] = [
    { header: 'Employee code', text: true, width: 14, value: (r) => r.employeeCode },
    { header: 'Employee name', width: 28, value: (r) => r.name },
    { header: 'Status', width: 12, value: (r) => r.status },
    { header: 'Company', text: true, width: 10, value: (r) => r.company.code },
    { header: 'Plant', width: 24, value: (r) => formatPlant(r.plant) },
    { header: 'Department', width: 22, value: (r) => r.department ?? '' },
    { header: 'Designation', width: 24, value: (r) => r.designation ?? '' },
    { header: 'Currency', text: true, width: 10, value: (r) => r.salary.currency },
    { header: 'Effective from', date: true, width: 14, value: (r) => r.salary.effectiveFrom },
    { header: 'Salary reason', width: 14, value: (r) => r.salary.reason },
    { header: 'Fixed annual CTC', width: 18, value: (r) => r.salary.annualCtc },
    { header: 'Perf. pay / year', width: 18, value: (r) => r.salary.performancePayAnnual },
    { header: 'Total CTC (fixed + perf.)', width: 22, value: (r) => r.salary.annualCtc + r.salary.performancePayAnnual },
    { header: 'Perf. bonus / month', width: 20, value: (r) => r.salary.perfBonusMonthly },
    { header: 'Fixed bonus / month', width: 20, value: (r) => r.salary.bonusMonthly },
    { header: 'Reimbursement / month', width: 20, value: (r) => codeMonthlyAmount(r.salary.variableLines, ['REIMB']) },
    { header: 'Variable components detail', width: 42, value: (r) => r.salary.variableLines.map((l) => `${l.componentName}: ${l.monthlyAmount}`).join(' | ') },
  ]

  const sheets = [
    reportSheet('Variable pay summary', report.items, buildSalarySheetFields()),
    reportSheet(
      input.kind === 'ALL' || input.kind === 'PERFORMANCE_PAY' ? 'Incentives & perf. bonuses' : 'Qualifying revisions',
      revisionRows,
      revisionFields,
    ),
  ]

  // Sheet 3: Include entered-monthly payroll incentive inputs automatically when caller also holds whole-company Payroll + Salary View.
  if (hasAccess(viewer.access, 'PAYROLL', 'READ')) {
    const payrollScope = wholeCompanyScopeOf(viewer, 'PAYROLL', 'READ')
    const salaryWholeScope = wholeCompanyScopeOf(viewer, 'SALARY', 'READ')
    const hasScope = (s: { slices: readonly unknown[] | 'ALL' }) => s.slices === 'ALL' || s.slices.length > 0
    if (hasScope(payrollScope) && hasScope(salaryWholeScope)) {
      const payrollRows = await variablePayRepository.listPayrollVariableInputs(payrollScope, salaryWholeScope, {
        companyId: input.companyId,
        search: input.search,
        page: 1,
        pageSize: EXPORT_LIMIT + 1,
      })
      requireCompleteExport(payrollRows)
      if (payrollRows.length > 0) {
        sheets.push(reportSheet('Monthly payroll inputs', payrollRows.map(mapPayrollInput), buildPayrollFields()))
      }
    }
  }

  return reportFile(
    sheets,
    {
      title: 'Variable pay & incentives -- salary structure',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: input.statusFilter === 'ACTIVE_CURRENT'
        ? 'Active and on-notice employees whose salary in force today matches the selected kind, plus all incentive/perf. bonus revisions and pay-run inputs where permitted.'
        : 'Most recent qualifying salary revision per employee, plus every past & current incentive/perf. bonus revision and pay-run inputs where permitted.',
      filters: [
        { label: 'Kind', value: input.kind },
        { label: 'Status filter', value: input.statusFilter },
        ...filters,
      ],
    },
    `variable-pay-salary-${input.kind.toLowerCase()}-${today().toISOString().slice(0, 10)}`,
  )
}
