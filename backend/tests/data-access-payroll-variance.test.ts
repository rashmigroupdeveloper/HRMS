import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as varianceService from '../src/modules/payroll/variance/variance.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)

describe('Payroll variance report (month-over-month comparison)', () => {
  let a: number, b: number, plantA: number, plantB: number, basic: number, bonus: number
  let janRun: number, febRun: number, compBRun: number
  let empSteady: number, empLop: number, empLeft: number, empAdded: number
  const periods = new Map<string, { from: Date; to: Date }>()

  const payrollViewer = (companyId: number, level: 'READ' | 'WRITE' = 'WRITE', withSalary = true) =>
    userWith(
      { id: 0, employeeCode: 'PAYVAR' },
      [{ access: { PAYROLL: level, ...(withSalary ? { SALARY: 'READ' as const } : {}) }, rows: [row(companyId, null, null, level)] }],
    )

  const makeSalary = (employeeId: number, effectiveFrom: Date, monthly: number) =>
    prisma.$transaction((tx) =>
      employeesService.saveSalary(
        employeeId,
        {
          salaryStructureId: null,
          effectiveFrom,
          annualCtc: monthly * 12,
          performancePayAnnual: null,
          currency: 'INR',
          reason: effectiveFrom.getUTCFullYear() < 2110 ? 'JOINING' : 'INCREMENT',
          jobChangeRequestId: null,
          approvedAt: null,
          approvedById: null,
          lines: [{ salaryComponentId: basic, monthlyAmount: monthly }],
        },
        false,
        SYSTEM_ACTOR,
        tx,
      ),
    )

  const markDays = async (employeeId: number, from: Date, to: Date, unpaidDays = 0) => {
    const count = daysIn(from, to)
    await prisma.attendanceDay.createMany({
      data: Array.from({ length: count }, (_, i) => {
        const unpaid = i >= count - unpaidDays
        return {
          employeeId,
          date: addDays(from, i),
          status: unpaid ? ('ABSENT' as const) : ('PRESENT' as const),
          firstHalf: unpaid ? ('ABSENT' as const) : ('PRESENT' as const),
          secondHalf: unpaid ? ('ABSENT' as const) : ('PRESENT' as const),
          autoStatus: unpaid ? ('ABSENT' as const) : ('PRESENT' as const),
          punchCount: 0,
          workedMinutes: 0,
          lateMinutes: 0,
          earlyMinutes: 0,
          ...by,
        }
      }),
    })
  }

  beforeAll(async () => {
    await madeUpSettings(2113, 'ZV')
    await roleComponents()
    for (const key of ['2113-07', '2113-08']) {
      const setup = await payrollService.getSetup(admin, { payMonth: month(key) })
      periods.set(key, { from: setup.attendanceFrom, to: setup.attendanceTo })
    }
    const [ca, cb] = [await createCompany(), await createCompany()]
    a = ca.id
    b = cb.id
    await companiesService.updateCompany({ id: a, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0012345', esicEmployerCode: '12345678901234567' }, 0)
    await companiesService.updateCompany({ id: b, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0099999', esicEmployerCode: '12345678901239999' }, 0)
    plantA = (await createPlant(a)).id
    plantB = (await createPlant(b)).id
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Var Basic ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 10 }, SYSTEM_ACTOR)).id
    bonus = (await salaryComponentsService.createSalaryComponent({ name: `Var Bonus ${tag}`, kind: 'EARNING', wageClassification: 'ADD_BACK', displayOrder: 11, enteredMonthly: true }, SYSTEM_ACTOR)).id
    const location = await workLocationIn('ZV')

    const janFrom = periods.get('2113-07')!.from
    const febTo = periods.get('2113-08')!.to

    const s = await createEmployee({ companyId: a, plantId: plantA })
    empSteady = s.id
    await prisma.employee.update({ where: { id: empSteady }, data: { dateOfBirth: new Date(Date.UTC(2080, 0, 1)), salesClassification: 'SALES' } })
    await makeSalary(empSteady, new Date(Date.UTC(2026, 0, 1)), 20000)
    await placeAt(empSteady, location.id)
    await markDays(empSteady, janFrom, febTo)

    const l = await createEmployee({ companyId: a, plantId: plantA })
    empLop = l.id
    await prisma.employee.update({ where: { id: empLop }, data: { dateOfBirth: new Date(Date.UTC(2081, 0, 1)), salesClassification: 'NON_SALES' } })
    await makeSalary(empLop, new Date(Date.UTC(2026, 0, 1)), 30000)
    await placeAt(empLop, location.id)
    await markDays(empLop, janFrom, periods.get('2113-07')!.to, 0)
    await markDays(empLop, periods.get('2113-08')!.from, febTo, 3)

    const leav = await createEmployee({ companyId: a, plantId: plantA })
    empLeft = leav.id
    await prisma.employee.update({ where: { id: empLeft }, data: { dateOfBirth: new Date(Date.UTC(2082, 0, 1)), salesClassification: 'SALES', dateOfLeaving: periods.get('2113-07')!.to, status: 'EXITED' } })
    await makeSalary(empLeft, new Date(Date.UTC(2026, 0, 1)), 15000)
    await placeAt(empLeft, location.id)
    await markDays(empLeft, janFrom, periods.get('2113-07')!.to)

    const bEmp = await createEmployee({ companyId: b, plantId: plantB })
    await prisma.employee.update({ where: { id: bEmp.id }, data: { dateOfBirth: new Date(Date.UTC(2083, 0, 1)) } })
    await makeSalary(bEmp.id, new Date(Date.UTC(2026, 0, 1)), 18000)
    await placeAt(bEmp.id, location.id)
    await markDays(bEmp.id, janFrom, febTo)

    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })

    const janSetup = periods.get('2113-07')!
    janRun = (await payrollService.createRun(payrollViewer(a), { companyId: a, payMonth: month('2113-07'), expectedAttendanceFrom: janSetup.from, expectedAttendanceTo: janSetup.to })).id
    await calculationService.compute(payrollViewer(a), { runId: janRun, expectedComputedAt: null })
    await prisma.payrollRun.update({ where: { id: janRun }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })

    compBRun = (await payrollService.createRun(payrollViewer(b), { companyId: b, payMonth: month('2113-07'), expectedAttendanceFrom: janSetup.from, expectedAttendanceTo: janSetup.to })).id
    await calculationService.compute(payrollViewer(b), { runId: compBRun, expectedComputedAt: null })
    await prisma.payrollRun.update({ where: { id: compBRun }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })

    // New joiner for August run + bonus input for steady employee
    const joined = await createEmployee({ companyId: a, plantId: plantA })
    empAdded = joined.id
    await prisma.employee.update({ where: { id: empAdded }, data: { dateOfBirth: new Date(Date.UTC(2084, 0, 1)), dateOfJoining: periods.get('2113-08')!.from, salesClassification: null } })
    await makeSalary(empAdded, periods.get('2113-08')!.from, 25000)
    await placeAt(empAdded, location.id)
    await markDays(empAdded, periods.get('2113-08')!.from, febTo)

    const febSetup = periods.get('2113-08')!
    febRun = (await payrollService.createRun(payrollViewer(a), { companyId: a, payMonth: month('2113-08'), expectedAttendanceFrom: febSetup.from, expectedAttendanceTo: febSetup.to })).id
    const runEmpSteady = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: febRun, employeeId: empSteady }, select: { id: true } })
    await prisma.payrollInput.create({ data: { payrollRunEmployeeId: runEmpSteady.id, salaryComponentId: bonus, amount: 2500, note: 'Sales spot bonus', ...by } })
    await calculationService.compute(payrollViewer(a), { runId: febRun, expectedComputedAt: null })
  })

  afterEach(() => vi.restoreAllMocks())
  afterAll(() => prisma.$disconnect())

  it('reports no baseline for first finalised run and compares month-over-month deltas accurately', async () => {
    const first = await varianceService.getVariance(payrollViewer(a), { runId: janRun, kind: 'ALL' })
    expect(first.hasBaseline).toBe(false)
    expect(first.items).toEqual([])
    await expect(varianceService.exportVariance(payrollViewer(a), { runId: janRun, kind: 'ALL' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    const full = await varianceService.getVariance(payrollViewer(a), { runId: febRun, kind: 'ALL' })
    expect(full.hasBaseline).toBe(true)
    expect(full.salaryHidden).toBe(false)
    expect(full.previousRun?.id).toBe(janRun)
    expect(full.summary).toMatchObject({
      currentPeople: 3,
      previousPeople: 3,
      added: 1,
      removed: 1,
      increased: 1,
      decreased: 1,
      unchanged: 0,
      held: 0,
      previousGross: 65000,
      previousDeductions: 350,
      previousNet: 64650,
    })

    // Exact sum of employee deltas equals summary totals (no rounding leakage between rows and totals)
    const rowGrossSum = full.items.reduce((acc, r) => acc + Math.round((r.gross ?? 0) * 100), 0) / 100
    expect(rowGrossSum).toBeCloseTo(full.summary.currentGross!, 2)
    expect(full.summary.currentGross!).toBeGreaterThan(65000)

    const rowNetDeltaSum = full.items.reduce((acc, r) => acc + Math.round((r.netDelta ?? 0) * 100), 0) / 100
    expect(rowNetDeltaSum).toBeCloseTo(full.summary.netDelta!, 2)
    expect(full.summary.currentNet! - full.summary.previousNet!).toBeCloseTo(full.summary.netDelta!, 2)

    const steadyRow = full.items.find((r) => r.changeKind === 'INCREASED')!
    expect(steadyRow.grossDelta).toBe(2500)
    expect(steadyRow.netDelta!).toBeGreaterThan(2000)
    expect(steadyRow.reason).toContain('monthly input')

    const lopRow = full.items.find((r) => r.changeKind === 'DECREASED')!
    expect(lopRow.unpaidDaysDelta).toBe(3)
    expect(lopRow.netDelta!).toBeLessThan(0)
    expect(lopRow.reason).toContain('Unpaid days +3')

    const addedRow = full.items.find((r) => r.changeKind === 'ADDED')!
    expect(addedRow.prevNet).toBeNull()
    expect(addedRow.net).toBe(25000)
    expect(addedRow.salesClassification).toBe('Not classified')

    const removedRow = full.items.find((r) => r.changeKind === 'REMOVED')!
    expect(removedRow.net).toBeNull()
    expect(removedRow.prevGross).toBe(15000)
    expect(removedRow.prevNet).toBe(14850)

    // Sales filter narrows summary and rows accurately
    const salesOnly = await varianceService.getVariance(payrollViewer(a), { runId: febRun, salesGroup: 'SALES', kind: 'ALL' })
    expect(salesOnly.summary.currentPeople).toBe(1)
    expect(salesOnly.summary.previousPeople).toBe(2)
    expect(salesOnly.summary.grossDelta).toBe(-12500) // +2500 steady bonus - 15000 exited sales person
    expect(salesOnly.summary.netDelta).toBe(steadyRow.netDelta! - removedRow.prevNet!)

    // Kind & search filter
    const addedOnly = await varianceService.getVariance(payrollViewer(a), { runId: febRun, kind: 'ADDED' })
    expect(addedOnly.items).toHaveLength(1)
    expect(addedOnly.items[0]!.changeKind).toBe('ADDED')
  })

  it('hides salary figures without Salary View, isolates companies, and builds matching Excel workbook', async () => {
    const noSalary = payrollViewer(a, 'READ', false)
    const masked = await varianceService.getVariance(noSalary, { runId: febRun, kind: 'ALL' })
    expect(masked.salaryHidden).toBe(true)
    expect(masked.summary.currentNet).toBeNull()
    expect(masked.summary.netDelta).toBeNull()
    expect(masked.summary.unpaidDaysDelta).toBe(3)
    expect(masked.items.every((i) => i.net === null && i.gross === null && i.netDelta === null)).toBe(true)
    await expect(varianceService.exportVariance(noSalary, { runId: febRun, kind: 'ALL' })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // Cross-company access or cross-company compareRunId is refused as NOT_FOUND
    const bViewer = payrollViewer(b, 'WRITE', true)
    await expect(varianceService.getVariance(bViewer, { runId: febRun, kind: 'ALL' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(varianceService.exportVariance(bViewer, { runId: febRun, kind: 'ALL' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(varianceService.getVariance(payrollViewer(a), { runId: febRun, compareRunId: compBRun, kind: 'ALL' })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    const file = await varianceService.exportVariance(payrollViewer(a), { runId: febRun, kind: 'ALL' })
    expect(file.name).toMatch(/^payroll-variance-.*2113-08-vs-2113-07-DRAFT\.xlsx$/)
    const ExcelJS = (await import('exceljs')).default
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await file.arrayBuffer())
    expect(book.worksheets.map((s) => s.name)).toEqual(['DRAFT Variance', 'DRAFT Summary', 'Review notes'])
    const summarySheet = book.getWorksheet('DRAFT Summary')!
    expect(summarySheet.getRow(1).values).toEqual([undefined, 'Metric', 'Jul 2113', 'Aug 2113', 'Variance Δ'])
  })
})
