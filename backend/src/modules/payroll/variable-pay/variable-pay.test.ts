import { beforeEach, describe, expect, it, vi } from 'vitest'
import { row, userWith } from '../../../../tests/helpers/users.js'
import { getVariablePay, exportVariablePay } from './variable-pay.service.js'
import { variablePayInput } from './variable-pay.schema.js'

const db = vi.hoisted(() => ({
  employee: { findMany: vi.fn(), count: vi.fn() },
  payrollInput: { findMany: vi.fn(), count: vi.fn() },
  company: { findMany: vi.fn() },
  $transaction: vi.fn(),
}))

vi.mock('#core/db/prisma', async (importOriginal) => ({
  ...await importOriginal(),
  prisma: db,
}))
vi.mock('#core/excel/report', () => ({ reportFile: vi.fn(), reportSheet: vi.fn() }))

const viewer = userWith({ id: 1, employeeCode: 'TEST' }, [
  { access: { EMPLOYEES: 'READ', PAYROLL: 'READ' }, rows: [row(1, null, null, 'READ')] },
  { access: { SALARY: 'READ' }, rows: [row(1, 2, null, 'READ'), row(3, null, null, 'READ')] },
])
const amount = (value: number) => ({ toNumber: () => value })

beforeEach(() => {
  vi.resetAllMocks()
  db.$transaction.mockImplementation((callback) => callback(db))
  db.employee.count.mockResolvedValue(0)
  db.payrollInput.count.mockResolvedValue(0)
  db.payrollInput.findMany.mockResolvedValue([])
  db.company.findMany.mockResolvedValue([])
})

describe('variable pay', () => {
  it('requires both whole-company scopes on the same run for counts, rows, company choices and exports', async () => {
    const input = variablePayInput.parse({ source: 'PAYROLL', companyId: 1 })
    await getVariablePay(viewer, input)
    await exportVariablePay(viewer, input)
    const run = { AND: [{ OR: [{ companyId: 1 }] }, { OR: [{ companyId: 3 }] }] }
    const where = { AND: [
      { runEmployee: { run } },
      { salaryComponent: { kind: 'EARNING', enteredMonthly: true } },
      { runEmployee: { run: { companyId: 1 } } },
    ] }
    expect(db.payrollInput.findMany.mock.calls.map(([query]) => query.where)).toEqual([where, where])
    expect(db.payrollInput.count.mock.calls.map(([query]) => query.where)).toEqual([where, where])
    expect(db.company.findMany.mock.calls.map(([query]) => query.where)).toEqual([
      { payrollRuns: { some: run } }, { payrollRuns: { some: run } },
    ])
  })

  it('selects a qualifying historical revision and calculates current KPIs by currency', async () => {
    db.employee.findMany.mockResolvedValueOnce([
      { id: 11, salaries: [{ currency: 'INR', performancePayAnnual: 1000, lines: [
        { monthlyAmount: amount(50), salaryComponent: { code: 'MOBILE' } },
      ] }] },
      { id: 12, salaries: [{ currency: 'AED', performancePayAnnual: 200, lines: [
        { monthlyAmount: amount(25), salaryComponent: { code: 'BONUS' } },
      ] }] },
    ]).mockResolvedValueOnce([])
    const report = await getVariablePay(viewer, variablePayInput.parse({ kind: 'BONUS' }))
    expect(db.employee.findMany.mock.calls[0]?.[0].select.salaries.where).toEqual({ effectiveFrom: { lte: expect.any(Date) } })
    expect(db.employee.findMany.mock.calls[1]?.[0].select.salaries.where).toEqual({
      effectiveFrom: { lte: expect.any(Date) },
      lines: { some: { salaryComponent: { code: 'BONUS' }, monthlyAmount: { gt: 0 } } },
    })
    expect(report).toMatchObject({ kpi: { activeWithBonus: 1, activeTotals: [
      { currency: 'AED', performancePayAnnual: 200, bonusMonthly: 25 },
      { currency: 'INR', performancePayAnnual: 1000, bonusMonthly: 0 },
    ] } })
  })

  it('applies the kind filter to the in-force salary before paginating active recipients', async () => {
    db.employee.findMany.mockResolvedValueOnce([
      { id: 11, salaries: [{ currency: 'INR', performancePayAnnual: 0, lines: [] }] },
      { id: 12, salaries: [{ currency: 'INR', performancePayAnnual: 200, lines: [] }] },
    ]).mockResolvedValueOnce([])
    await getVariablePay(viewer, variablePayInput.parse({ kind: 'PERFORMANCE_PAY', statusFilter: 'ACTIVE_CURRENT' }))
    const query = db.employee.findMany.mock.calls[1]?.[0]
    expect(query.where.AND).toContainEqual({ id: { in: [12] } })
    expect(query.select.salaries.where).toEqual({ effectiveFrom: { lte: expect.any(Date) } })
  })

  it('rejects oversized exports instead of returning a partial workbook', async () => {
    const input = { amount: amount(1), salaryComponent: {}, runEmployee: { employee: {}, run: {} } }
    db.payrollInput.findMany.mockResolvedValue(Array(10_001).fill(input))
    await expect(exportVariablePay(viewer, variablePayInput.parse({ source: 'PAYROLL' })))
      .rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })
})
