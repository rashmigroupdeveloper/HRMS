import { type DataScope, scopeWhere } from '#core/auth/scope'
import { prisma, type DbClient, type Prisma } from '#core/db/prisma'
import type { VariablePayInput } from './variable-pay.schema.js'

const BONUS = 'BONUS'
const ALLOWANCES = ['REIMB', 'LTA', 'CONV', 'MED', 'EDU', 'SPEC', 'PROJ', 'SUST', 'OTHER', 'MOBILE']
const variableLines = { salaryComponent: { code: { in: [BONUS, ...ALLOWANCES] } }, monthlyAmount: { gt: 0 } }
const nameSelect = { firstName: true, middleName: true, lastName: true } as const
const companySelect = { id: true, code: true, name: true } as const

type SalaryFilter = Pick<VariablePayInput, 'kind' | 'statusFilter' | 'companyId' | 'search'> & {
  asOf: Date
  currentIds?: number[]
}
type Page = Pick<VariablePayInput, 'page' | 'pageSize'>

function kindWhere(kind: SalaryFilter['kind']): Prisma.EmployeeSalaryWhereInput {
  const performancePay = { performancePayAnnual: { gt: 0 } }
  switch (kind) {
    case 'PERFORMANCE_PAY': return performancePay
    case 'BONUS': return { lines: { some: { ...variableLines, salaryComponent: { code: BONUS } } } }
    case 'ALLOWANCES': return { lines: { some: { ...variableLines, salaryComponent: { code: { in: ALLOWANCES } } } } }
    case 'ALL': return { OR: [performancePay, { lines: { some: variableLines } }] }
  }
}

function employeeWhere(empScope: DataScope, salScope: DataScope, filter: SalaryFilter): Prisma.EmployeeWhereInput {
  const clauses: Prisma.EmployeeWhereInput[] = [
    scopeWhere(empScope),
    scopeWhere(salScope),
    filter.currentIds === undefined
      ? { salaries: { some: { effectiveFrom: { lte: filter.asOf }, ...kindWhere(filter.kind) } } }
      : { id: { in: filter.currentIds } },
  ]
  if (filter.statusFilter === 'ACTIVE_CURRENT') clauses.push({ status: { in: ['ACTIVE', 'ON_NOTICE'] } })
  if (filter.companyId !== undefined) clauses.push({ companyId: filter.companyId })
  for (const word of (filter.search ?? '').split(/\s+/).filter(Boolean)) {
    clauses.push({ OR: [
      { employeeCode: { contains: word, mode: 'insensitive' } },
      { firstName: { contains: word, mode: 'insensitive' } },
      { middleName: { contains: word, mode: 'insensitive' } },
      { lastName: { contains: word, mode: 'insensitive' } },
    ] })
  }
  return { AND: clauses }
}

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
      employeeCode: true,
      status: true,
      ...nameSelect,
      company: { select: companySelect },
      designation: { select: { name: true } },
      salaries: {
        where: {
          effectiveFrom: { lte: filter.asOf },
          ...(filter.statusFilter === 'ALL_EVER' ? kindWhere(filter.kind) : {}),
        },
        orderBy: { effectiveFrom: 'desc' },
        take: 1,
        select: {
          annualCtc: true,
          performancePayAnnual: true,
          effectiveFrom: true,
          currency: true,
          reason: true,
          lines: {
            where: variableLines,
            select: { monthlyAmount: true, salaryComponent: { select: { code: true, name: true } } },
          },
        },
      },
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
            select: { monthlyAmount: true, salaryComponent: { select: { code: true } } },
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

type PayrollFilter = Page & Pick<VariablePayInput, 'companyId'>

function runWhere(payrollScope: DataScope, salaryScope: DataScope): Prisma.PayrollRunWhereInput {
  return { AND: [scopeWhere(payrollScope), scopeWhere(salaryScope)] }
}

function payrollInputWhere(payrollScope: DataScope, salaryScope: DataScope, companyId?: number): Prisma.PayrollInputWhereInput {
  const clauses: Prisma.PayrollInputWhereInput[] = [
    { runEmployee: { run: runWhere(payrollScope, salaryScope) } },
    { salaryComponent: { kind: 'EARNING', enteredMonthly: true } },
  ]
  if (companyId !== undefined) clauses.push({ runEmployee: { run: { companyId } } })
  return { AND: clauses }
}

// data access: both whole-company scopes constrain the same run inside runEmployee.run
export function listPayrollVariableInputs(payrollScope: DataScope, salaryScope: DataScope, filter: PayrollFilter, db: DbClient = prisma) {
  return db.payrollInput.findMany({
    where: payrollInputWhere(payrollScope, salaryScope, filter.companyId),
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
          employee: { select: nameSelect },
          run: { select: { id: true, payMonth: true, company: { select: companySelect } } },
        },
      },
    },
  })
}

// data access: both whole-company scopes constrain the same run inside runEmployee.run
export function countPayrollVariableInputs(payrollScope: DataScope, salaryScope: DataScope, filter: PayrollFilter, db: DbClient = prisma) {
  return db.payrollInput.count({ where: payrollInputWhere(payrollScope, salaryScope, filter.companyId) })
}

export function listPayrollCompanies(payrollScope: DataScope, salaryScope: DataScope, db: DbClient = prisma) {
  return db.company.findMany({
    where: { payrollRuns: { some: runWhere(payrollScope, salaryScope) } },
    orderBy: { code: 'asc' },
    select: companySelect,
  })
}
