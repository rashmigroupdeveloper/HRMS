import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { row, userWith } from '../../../../tests/helpers/users.js'
import { variablePayInput } from './variable-pay.schema.js'

const db = vi.hoisted(() => ({
  employee: { findMany: vi.fn(), count: vi.fn() },
  employeeSalary: { findMany: vi.fn() },
  payrollInput: { findMany: vi.fn(), count: vi.fn(), aggregate: vi.fn() },
  company: { findMany: vi.fn() },
  $transaction: vi.fn(),
}))

const excel = vi.hoisted(() => ({
  reportFile: vi.fn(async (sheets, details, filename) => ({ sheets, details, filename })),
  reportSheet: vi.fn((name, rows, fields) => ({
    name,
    rows,
    headers: fields.map((f: { header: string }) => f.header),
  })),
}))

vi.mock('../../../core/db/prisma.js', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../../core/db/prisma.js')>(),
  prisma: db,
}))
vi.mock('../../../core/excel/report.js', () => excel)

let getVariablePay: typeof import('./variable-pay.service.js').getVariablePay
let exportVariablePay: typeof import('./variable-pay.service.js').exportVariablePay

beforeAll(async () => {
  // tests/setup-modules.ts eagerly imports modules that load #core/db/prisma and #core/excel/report before test files execute;
  // resetting the module graph ensures variable-pay imports receive these mocks.
  vi.resetModules()
  const svc = await import('./variable-pay.service.js')
  getVariablePay = svc.getVariablePay
  exportVariablePay = svc.exportVariablePay
})

const viewer = userWith({ id: 1, employeeCode: 'TEST' }, [
  { access: { EMPLOYEES: 'READ', PAYROLL: 'READ' }, rows: [row(1, null, null, 'READ')] },
  { access: { SALARY: 'READ' }, rows: [row(1, 2, null, 'READ'), row(3, null, null, 'READ')] },
])
const amount = (value: number) => ({ toNumber: () => value })

beforeEach(() => {
  vi.clearAllMocks()
  db.$transaction.mockImplementation((callback) => callback(db))
  db.employee.findMany.mockResolvedValue([])
  db.employee.count.mockResolvedValue(0)
  db.employeeSalary.findMany.mockResolvedValue([])
  db.payrollInput.count.mockResolvedValue(0)
  db.payrollInput.findMany.mockResolvedValue([])
  db.payrollInput.aggregate.mockResolvedValue({ _sum: { amount: null } })
  db.company.findMany.mockResolvedValue([])
})

describe('variable pay', () => {
  it('requires both whole-company scopes on the same run for counts, rows, company choices and exports', async () => {
    const input = variablePayInput.parse({ source: 'PAYROLL', companyId: 1 })
    await getVariablePay(viewer, input)
    await exportVariablePay(viewer, input)
    const run = { AND: [{ OR: [{ companyId: 1 }] }, { OR: [{ companyId: 3 }] }] }
    const where = {
      AND: [
        { runEmployee: { run } },
        { salaryComponent: { kind: 'EARNING', enteredMonthly: true } },
        { runEmployee: { run: { companyId: 1 } } },
      ],
    }
    expect(db.payrollInput.findMany.mock.calls.map(([query]) => query.where)).toEqual([where, where])
    expect(db.payrollInput.count.mock.calls.map(([query]) => query.where)).toEqual([where, where])
    expect(db.payrollInput.aggregate.mock.calls.map(([query]) => query.where)).toEqual([where])
    expect(db.company.findMany.mock.calls.map(([query]) => query.where)).toEqual([
      { payrollRuns: { some: run } },
      { payrollRuns: { some: run } },
    ])
  })

  it('selects qualifying historical revisions, classifies PERF_BONUS and BONUS lines, and totals active KPIs by currency', async () => {
    db.employee.findMany
      .mockResolvedValueOnce([
        {
          id: 11,
          salaries: [{
            currency: 'INR',
            performancePayAnnual: 1000,
            lines: [
              { monthlyAmount: amount(50), salaryComponent: { code: 'MOBILE', name: 'Mobile Allowance' } },
              { monthlyAmount: amount(400), salaryComponent: { code: 'PERF_BONUS', name: 'Performance Bonus' } },
            ],
          }],
        },
        {
          id: 12,
          salaries: [{
            currency: 'AED',
            performancePayAnnual: 200,
            lines: [
              { monthlyAmount: amount(25), salaryComponent: { code: 'BONUS', name: 'Bonus' } },
            ],
          }],
        },
        {
          id: 13,
          salaries: [{
            currency: 'INR',
            performancePayAnnual: 0,
            lines: [
              { monthlyAmount: amount(1500), salaryComponent: { code: null, name: 'Sales Incentive' } },
            ],
          }],
        },
      ])
      .mockResolvedValueOnce([])

    const report = await getVariablePay(viewer, variablePayInput.parse({ kind: 'BONUS' }))
    expect(db.employee.findMany.mock.calls[0]?.[0].select.salaries.where).toEqual({ effectiveFrom: { lte: expect.any(Date) } })
    expect(db.employee.findMany.mock.calls[1]?.[0].select.salaries.where).toEqual({
      effectiveFrom: { lte: expect.any(Date) },
      lines: {
        some: {
          salaryComponent: {
            OR: [
              { code: 'BONUS' },
              { AND: [{ code: null }, { name: { equals: 'Bonus', mode: 'insensitive' } }] },
            ],
          },
          monthlyAmount: { gt: 0 },
        },
      },
    })
    expect(report).toMatchObject({
      kpi: {
        activeWithPerfPay: 3,
        activeWithBonus: 1,
        activeTotals: [
          { currency: 'AED', performancePayAnnual: 200, perfBonusMonthly: 0, bonusMonthly: 25, allowancesMonthly: 0 },
          { currency: 'INR', performancePayAnnual: 1000, perfBonusMonthly: 1900, bonusMonthly: 0, allowancesMonthly: 50 },
        ],
      },
    })
  })

  it('applies the kind filter to the in-force salary before paginating active recipients', async () => {
    db.employee.findMany
      .mockResolvedValueOnce([
        { id: 11, salaries: [{ currency: 'INR', performancePayAnnual: 0, lines: [] }] },
        { id: 12, salaries: [{ currency: 'INR', performancePayAnnual: 200, lines: [] }] },
        { id: 13, salaries: [{ currency: 'INR', performancePayAnnual: 0, lines: [{ monthlyAmount: amount(300), salaryComponent: { code: 'PERF_BONUS', name: 'Performance Bonus' } }] }] },
      ])
      .mockResolvedValueOnce([])
    await getVariablePay(viewer, variablePayInput.parse({ kind: 'PERFORMANCE_PAY', statusFilter: 'ACTIVE_CURRENT' }))
    const query = db.employee.findMany.mock.calls[1]?.[0]
    expect(query.where.AND).toContainEqual({ id: { in: [12, 13] } })
    expect(query.select.salaries.where).toEqual({ effectiveFrom: { lte: expect.any(Date) } })
  })

  it('filters monthly PAYROLL inputs by search words across employee, component and note', async () => {
    db.payrollInput.findMany.mockResolvedValueOnce([])
    await getVariablePay(viewer, variablePayInput.parse({ source: 'PAYROLL', search: 'RML001 Incentive' }))
    const query = db.payrollInput.findMany.mock.calls[0]?.[0]
    expect(query.where.AND).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          OR: expect.arrayContaining([
            { note: { contains: 'RML001', mode: 'insensitive' } },
            { salaryComponent: { name: { contains: 'RML001', mode: 'insensitive' } } },
            { runEmployee: { employeeCode: { contains: 'RML001', mode: 'insensitive' } } },
          ]),
        }),
        expect.objectContaining({
          OR: expect.arrayContaining([
            { note: { contains: 'Incentive', mode: 'insensitive' } },
            { salaryComponent: { name: { contains: 'Incentive', mode: 'insensitive' } } },
          ]),
        }),
      ]),
    )
  })

  it('exports summary, incentives & performance bonuses revisions, and monthly payroll inputs in the SALARY Excel workbook', async () => {
    const eff = new Date('2026-05-01T00:00:00Z')
    db.employee.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          employeeCode: 'RML000778',
          status: 'ACTIVE',
          firstName: 'Test',
          middleName: null,
          lastName: 'Lead',
          company: { id: 1, code: 'RML', name: 'Rashmi Metaliks' },
          plant: { plantCode: 'RML01', name: 'Kharagpur' },
          department: { name: 'Sales & Marketing' },
          designation: { name: 'General Manager' },
          salaries: [{
            annualCtc: 3639984,
            performancePayAnnual: 3380000,
            effectiveFrom: eff,
            currency: 'INR',
            reason: 'INCREMENT',
            lines: [
              { monthlyAmount: amount(10108), salaryComponent: { code: 'BONUS', name: 'Bonus' } },
              { monthlyAmount: amount(31000), salaryComponent: { code: 'REIMB', name: 'Reimbursement' } },
            ],
          }],
        },
      ])
    db.employeeSalary.findMany.mockResolvedValueOnce([
      {
        annualCtc: 3639984,
        performancePayAnnual: 3380000,
        effectiveFrom: eff,
        currency: 'INR',
        reason: 'INCREMENT',
        lines: [{ monthlyAmount: amount(10108), salaryComponent: { code: 'BONUS', name: 'Bonus' } }],
        employee: {
          employeeCode: 'RML000778',
          status: 'ACTIVE',
          firstName: 'Test',
          middleName: null,
          lastName: 'Lead',
          company: { id: 1, code: 'RML', name: 'Rashmi Metaliks' },
          plant: { plantCode: 'RML01', name: 'Kharagpur' },
          department: { name: 'Sales & Marketing' },
          designation: { name: 'General Manager' },
        },
      },
    ])
    db.payrollInput.findMany.mockResolvedValueOnce([
      {
        id: 7,
        amount: amount(25000),
        note: 'Q3 sales target bonus',
        salaryComponent: { code: 'PERF_BONUS', name: 'Performance Bonus' },
        runEmployee: {
          employeeCode: 'RML000778',
          employee: { firstName: 'Test', middleName: null, lastName: 'Lead', plant: { plantCode: 'RML01', name: 'Kharagpur' }, department: { name: 'Sales & Marketing' } },
          run: { id: 10, payMonth: new Date('2026-12-01T00:00:00Z'), status: 'DRAFT', company: { id: 1, code: 'RML', name: 'Rashmi Metaliks' } },
        },
      },
    ])

    const file = await exportVariablePay(viewer, variablePayInput.parse({ source: 'SALARY', kind: 'ALL' })) as unknown as {
      sheets: { name: string; headers: string[]; rows: unknown[] }[]
    }
    expect(file.sheets.map((s) => s.name)).toEqual([
      'Variable pay summary',
      'Incentives & perf. bonuses',
      'Monthly payroll inputs',
    ])
    expect(file.sheets[0]?.headers).toEqual(expect.arrayContaining([
      'Plant', 'Department', 'Perf. pay / year', 'Perf. bonus / month', 'Fixed bonus / month', 'Reimbursement / mo', 'Total CTC (fixed + perf.)',
    ]))
    expect(file.sheets[1]?.rows).toHaveLength(1)
    expect(file.sheets[2]?.rows).toHaveLength(1)
  })

  it('rejects oversized exports instead of returning a partial workbook', async () => {
    const input = { amount: amount(1), salaryComponent: {}, runEmployee: { employee: {}, run: {} } }
    db.payrollInput.findMany.mockResolvedValue(Array(10_001).fill(input))
    await expect(exportVariablePay(viewer, variablePayInput.parse({ source: 'PAYROLL' })))
      .rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })
})
