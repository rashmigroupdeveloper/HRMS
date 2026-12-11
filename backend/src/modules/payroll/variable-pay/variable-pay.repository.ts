import { type DataScope, scopeWhere } from '#core/auth/scope'
import { prisma, type DbClient, type Prisma } from '#core/db/prisma'
import type { VariablePayInput } from './variable-pay.schema.js'

export const PERF_BONUS_CODES = ['PERF_BONUS', 'PERF_PAY', 'INCENTIVE', 'SALES_INCENTIVE'] as const
export const PERF_BONUS_NAMES = ['Performance Bonus', 'Performance Pay', 'Incentive', 'Sales Incentive'] as const
export const BONUS_CODE = 'BONUS' as const
export const ALLOWANCE_CODES = ['REIMB', 'LTA', 'CONV', 'MED', 'EDU', 'SPEC', 'PROJ', 'SUST', 'OTHER', 'MOBILE', 'CCA', 'PDA'] as const
export const ALLOWANCE_NAMES = [
  'Reimbursement', 'Leave Travel Allowance', 'LTA', 'Conveyance',
  'Medical', 'Education Allowance', 'Special Allowance',
  'Project Allowance', 'Sustenance Allowance', 'Mobile Allowance',
  'City Compensatory Allowance', 'Personal Development Allowance', 'Other Allowance',
] as const

export type VariableBucket = 'PERF_BONUS' | 'BONUS' | 'ALLOWANCE'

// ONE shared classification rule for line components across repository filters, service KPIs and Excel exports.
export function classifyVariableLine(code: string | null | undefined, name = ''): VariableBucket {
  const upperCode = code?.trim().toUpperCase() ?? ''
  const lowerName = name.trim().toLowerCase()
  if ((PERF_BONUS_CODES as readonly string[]).includes(upperCode) || PERF_BONUS_NAMES.some((n) => lowerName.includes(n.toLowerCase()))) {
    return 'PERF_BONUS'
  }
  if (upperCode === BONUS_CODE || (!upperCode && lowerName === 'bonus')) {
    return 'BONUS'
  }
  return 'ALLOWANCE'
}

const perfBonusComponentWhere: Prisma.SalaryComponentWhereInput = {
  OR: [
    { code: { in: [...PERF_BONUS_CODES] } },
    ...PERF_BONUS_NAMES.map((name) => ({ name: { contains: name, mode: 'insensitive' as const } })),
  ],
}

const bonusComponentWhere: Prisma.SalaryComponentWhereInput = {
  OR: [
    { code: BONUS_CODE },
    { AND: [{ code: null }, { name: { equals: 'Bonus', mode: 'insensitive' as const } }] },
  ],
}

const allowanceComponentWhere: Prisma.SalaryComponentWhereInput = {
  OR: [
    { code: { in: [...ALLOWANCE_CODES] } },
    { AND: [{ code: null }, { OR: ALLOWANCE_NAMES.map((name) => ({ name: { contains: name, mode: 'insensitive' as const } })) }] },
  ],
}

const allVariableComponentWhere: Prisma.SalaryComponentWhereInput = {
  OR: [perfBonusComponentWhere, bonusComponentWhere, allowanceComponentWhere],
}

const variableLines: Prisma.EmployeeSalaryLineWhereInput = {
  salaryComponent: allVariableComponentWhere,
  monthlyAmount: { gt: 0 },
}

const nameSelect = { firstName: true, middleName: true, lastName: true } as const
const companySelect = { id: true, code: true, name: true } as const
const plantSelect = { plantCode: true, name: true } as const
const departmentSelect = { name: true } as const

type SalaryFilter = Pick<VariablePayInput, 'kind' | 'statusFilter' | 'companyId' | 'search'> & {
  asOf: Date
  currentIds?: number[]
}
type Page = Pick<VariablePayInput, 'page' | 'pageSize'>

function kindWhere(kind: SalaryFilter['kind']): Prisma.EmployeeSalaryWhereInput {
  const perfPay = { performancePayAnnual: { gt: 0 } }
  const perfBonusLines: Prisma.EmployeeSalaryWhereInput = { lines: { some: { salaryComponent: perfBonusComponentWhere, monthlyAmount: { gt: 0 } } } }
  switch (kind) {
    case 'PERFORMANCE_PAY': return { OR: [perfPay, perfBonusLines] }
    case 'BONUS': return { lines: { some: { salaryComponent: bonusComponentWhere, monthlyAmount: { gt: 0 } } } }
    case 'ALLOWANCES': return { lines: { some: { salaryComponent: allowanceComponentWhere, monthlyAmount: { gt: 0 } } } }
    case 'ALL': return { OR: [perfPay, { lines: { some: variableLines } }] }
  }
}

function searchWords(search?: string) {
  return (search ?? '').split(/\s+/).filter(Boolean)
}

function placementFilterClauses(
  empScope: DataScope,
  salScope: DataScope,
  filter: Pick<SalaryFilter, 'statusFilter' | 'companyId' | 'search'>,
): Prisma.EmployeeWhereInput[] {
  const clauses: Prisma.EmployeeWhereInput[] = [
    scopeWhere(empScope),
    scopeWhere(salScope),
  ]
  if (filter.statusFilter === 'ACTIVE_CURRENT') clauses.push({ status: { in: ['ACTIVE', 'ON_NOTICE'] } })
  if (filter.companyId !== undefined) clauses.push({ companyId: filter.companyId })
  for (const word of searchWords(filter.search)) {
    clauses.push({ OR: [
      { employeeCode: { contains: word, mode: 'insensitive' } },
      { firstName: { contains: word, mode: 'insensitive' } },
      { middleName: { contains: word, mode: 'insensitive' } },
      { lastName: { contains: word, mode: 'insensitive' } },
    ] })
  }
  return clauses
}

function employeeWhere(empScope: DataScope, salScope: DataScope, filter: SalaryFilter): Prisma.EmployeeWhereInput {
  const clauses = placementFilterClauses(empScope, salScope, filter)
  clauses.push(
    filter.currentIds === undefined
      ? { salaries: { some: { effectiveFrom: { lte: filter.asOf }, ...kindWhere(filter.kind) } } }
      : { id: { in: filter.currentIds } },
  )
  return { AND: clauses }
}

const employeePlacementSelect = {
  employeeCode: true,
  status: true,
  ...nameSelect,
  company: { select: companySelect },
  plant: { select: plantSelect },
  department: { select: departmentSelect },
  designation: { select: { name: true } },
} as const

const salaryDetailSelect = {
  annualCtc: true,
  performancePayAnnual: true,
  effectiveFrom: true,
  currency: true,
  reason: true,
  lines: {
    where: variableLines,
    select: { monthlyAmount: true, salaryComponent: { select: { code: true, name: true } } },
  },
} as const

// data access: both employee and salary scopes apply to the employee's legal placement
export function countVariablePayEmployees(empScope: DataScope, salScope: DataScope, filter: SalaryFilter, db: DbClient = prisma) {
  return db.employee.count({ where: employeeWhere(empScope, salScope, filter) })
}

// data access: both employee and salary scopes apply to the employee's legal placement
export function listVariablePayEmployees(empScope: DataScope, salScope: DataScope, filter: SalaryFilter & Page, db: DbClient = prisma) {
  return db.employee.findMany({
    where: employeeWhere(empScope, salScope, filter),
    orderBy: [{ status: 'asc' }, { employeeCode: 'asc' }],
    skip: (filter.page - 1) * filter.pageSize,
    take: filter.pageSize,
    select: {
      ...employeePlacementSelect,
      salaries: {
        where: {
          effectiveFrom: { lte: filter.asOf },
          ...(filter.statusFilter === 'ALL_EVER' ? kindWhere(filter.kind) : {}),
        },
        orderBy: { effectiveFrom: 'desc' },
        take: 1,
        select: salaryDetailSelect,
      },
    },
  })
}

// All qualifying historical & current revisions (used in the Excel workbook's dedicated Incentives / Revisions sheet).
// data access: both employee and salary scopes apply to the employee's legal placement
export function listVariablePayRevisions(
  empScope: DataScope,
  salScope: DataScope,
  filter: Pick<SalaryFilter, 'asOf' | 'kind' | 'statusFilter' | 'companyId' | 'search'> & { take: number },
  db: DbClient = prisma,
) {
  return db.employeeSalary.findMany({
    where: {
      effectiveFrom: { lte: filter.asOf },
      ...kindWhere(filter.kind),
      employee: { AND: placementFilterClauses(empScope, salScope, filter) },
    },
    orderBy: [{ employee: { employeeCode: 'asc' } }, { effectiveFrom: 'desc' }],
    take: filter.take,
    select: {
      ...salaryDetailSelect,
      employee: { select: employeePlacementSelect },
    },
  })
}

// data access: both employee and salary scopes apply to the employee's legal placement
export function summarizeActiveVariablePay(empScope: DataScope, salScope: DataScope, companyId: number | undefined, asOf: Date, db: DbClient = prisma) {
  return db.employee.findMany({
    where: employeeWhere(empScope, salScope, { asOf, companyId, kind: 'ALL', statusFilter: 'ACTIVE_CURRENT' }),
    select: {
      id: true,
      salaries: {
        where: { effectiveFrom: { lte: asOf } },
        orderBy: { effectiveFrom: 'desc' },
        take: 1,
        select: {
          performancePayAnnual: true,
          currency: true,
          lines: {
            where: variableLines,
            select: { monthlyAmount: true, salaryComponent: { select: { code: true, name: true } } },
          },
        },
      },
    },
  })
}

// data access: companies with employees in the intersection of both legal scopes
export function listSalaryCompanies(empScope: DataScope, salScope: DataScope, db: DbClient = prisma) {
  return db.company.findMany({
    where: { employees: { some: { AND: [scopeWhere(empScope), scopeWhere(salScope)] } } },
    orderBy: { code: 'asc' },
    select: companySelect,
  })
}

type PayrollFilter = Page & Pick<VariablePayInput, 'companyId' | 'search'>

function runWhere(payrollScope: DataScope, salaryScope: DataScope): Prisma.PayrollRunWhereInput {
  return { AND: [scopeWhere(payrollScope), scopeWhere(salaryScope)] }
}

function payrollInputWhere(payrollScope: DataScope, salaryScope: DataScope, filter: Pick<PayrollFilter, 'companyId' | 'search'>): Prisma.PayrollInputWhereInput {
  const clauses: Prisma.PayrollInputWhereInput[] = [
    { runEmployee: { run: runWhere(payrollScope, salaryScope) } },
    { salaryComponent: { kind: 'EARNING', enteredMonthly: true } },
  ]
  if (filter.companyId !== undefined) clauses.push({ runEmployee: { run: { companyId: filter.companyId } } })
  for (const word of searchWords(filter.search)) {
    clauses.push({ OR: [
      { note: { contains: word, mode: 'insensitive' } },
      { salaryComponent: { name: { contains: word, mode: 'insensitive' } } },
      { salaryComponent: { code: { contains: word, mode: 'insensitive' } } },
      { runEmployee: { employeeCode: { contains: word, mode: 'insensitive' } } },
      { runEmployee: { employee: { firstName: { contains: word, mode: 'insensitive' } } } },
      { runEmployee: { employee: { middleName: { contains: word, mode: 'insensitive' } } } },
      { runEmployee: { employee: { lastName: { contains: word, mode: 'insensitive' } } } },
    ] })
  }
  return { AND: clauses }
}

// data access: both whole-company scopes constrain the same run inside runEmployee.run
export function listPayrollVariableInputs(payrollScope: DataScope, salaryScope: DataScope, filter: PayrollFilter, db: DbClient = prisma) {
  return db.payrollInput.findMany({
    where: payrollInputWhere(payrollScope, salaryScope, filter),
    orderBy: [{ runEmployee: { run: { payMonth: 'desc' } } }, { salaryComponent: { code: 'asc' } }, { id: 'asc' }],
    skip: (filter.page - 1) * filter.pageSize,
    take: filter.pageSize,
    select: {
      id: true,
      amount: true,
      note: true,
      salaryComponent: { select: { code: true, name: true } },
      runEmployee: {
        select: {
          employeeCode: true,
          employee: {
            select: {
              ...nameSelect,
              plant: { select: plantSelect },
              department: { select: departmentSelect },
            },
          },
          run: { select: { id: true, payMonth: true, status: true, company: { select: companySelect } } },
        },
      },
    },
  })
}

// data access: both whole-company scopes constrain the same run inside runEmployee.run
export function countPayrollVariableInputs(payrollScope: DataScope, salaryScope: DataScope, filter: Pick<PayrollFilter, 'companyId' | 'search'>, db: DbClient = prisma) {
  return db.payrollInput.count({ where: payrollInputWhere(payrollScope, salaryScope, filter) })
}

// data access: both whole-company scopes constrain the same run inside runEmployee.run
export function summarizePayrollVariableInputs(payrollScope: DataScope, salaryScope: DataScope, filter: Pick<PayrollFilter, 'companyId' | 'search'>, db: DbClient = prisma) {
  return db.payrollInput.aggregate({
    where: payrollInputWhere(payrollScope, salaryScope, filter),
    _sum: { amount: true },
  })
}

export function listPayrollCompanies(payrollScope: DataScope, salaryScope: DataScope, db: DbClient = prisma) {
  return db.company.findMany({
    where: { payrollRuns: { some: runWhere(payrollScope, salaryScope) } },
    orderBy: { code: 'asc' },
    select: companySelect,
  })
}
