import ExcelJS from 'exceljs'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { companiesService, costCentersService, plantsService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as plantReportService from '../src/modules/payroll/plant-report/plant-report.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
const payMonth = new Date('2118-04-01T00:00:00Z')
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)

describe('Stage 3: plant-based headcount & total salary report', () => {
  let rmlId: number, rdlId: number, plantRml: number, plantRdl: number, deptRdl: number
  let basic: number, runRmlId: number, runRdlId: number
  let rmlCode: string, rdlCode: string
  let empLegalId: number, empCrossId: number, empRdlId: number

  const roleFor = (companyIds: number[], level: 'READ' | 'WRITE' = 'WRITE', opts: { salary?: boolean; employees?: boolean; plantId?: number | null } = { salary: true }) =>
    userWith(
      { id: 0, employeeCode: 'PRPTEST' },
      [
        {
          access: {
            ...(opts.employees ? { EMPLOYEES: 'READ' as const } : { PAYROLL: level }),
            ...(opts.salary ? { SALARY: 'READ' as const } : {}),
          },
          rows: companyIds.map((cid) => row(cid, opts.plantId ?? null, null, level)),
        },
      ],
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
          reason: 'JOINING',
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

  const markDays = async (employeeId: number, from: Date, to: Date) => {
    const count = daysIn(from, to)
    await prisma.attendanceDay.createMany({
      data: Array.from({ length: count }, (_, i) => ({
        employeeId,
        date: addDays(from, i),
        status: 'PRESENT' as const,
        firstHalf: 'PRESENT' as const,
        secondHalf: 'PRESENT' as const,
        autoStatus: 'PRESENT' as const,
        punchCount: 0,
        workedMinutes: 0,
        lateMinutes: 0,
        earlyMinutes: 0,
        ...by,
      })),
    })
  }

  beforeAll(async () => {
    await madeUpSettings(2118, 'ZP')
    await roleComponents()
    const setup = await payrollService.getSetup(admin, { payMonth })
    const rml = await createCompany()
    const rdl = await createCompany()
    rmlId = rml.id
    rdlId = rdl.id
    rmlCode = rml.code
    rdlCode = rdl.code
    for (const id of [rmlId, rdlId]) {
      await companiesService.updateCompany({ id, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0012345', esicEmployerCode: '12345678901234567' }, 0)
    }
    plantRml = (await createPlant(rmlId)).id
    plantRdl = (await createPlant(rdlId)).id
    deptRdl = (await createDepartment()).id
    await plantsService.addPlantDepartments(plantRdl, [deptRdl], SYSTEM_ACTOR)
    const rdlCc = await costCentersService.createCostCenter({ companyId: rdlId, plantId: plantRdl, code: `PRCC${tag}`, name: 'RDL Plant CC' }, SYSTEM_ACTOR)

    basic = (await salaryComponentsService.createSalaryComponent({ name: `PR Basic ${tag}`, kind: 'EARNING', displayOrder: 10 }, SYSTEM_ACTOR)).id
    const location = await workLocationIn('ZP')
    const salaryStart = new Date('2026-01-01T00:00:00Z')

    const eLegal = await createEmployee({ companyId: rmlId, plantId: plantRml })
    empLegalId = eLegal.id
    await prisma.employee.update({ where: { id: empLegalId }, data: { dateOfBirth: new Date(Date.UTC(1980, 0, 1)), salesClassification: 'NON_SALES' } })
    await makeSalary(empLegalId, salaryStart, 20000)
    await placeAt(empLegalId, location.id)
    await markDays(empLegalId, setup.attendanceFrom, setup.attendanceTo)

    const eCross = await createEmployee({ companyId: rmlId, plantId: plantRml })
    empCrossId = eCross.id
    await prisma.employee.update({ where: { id: empCrossId }, data: { dateOfBirth: new Date(Date.UTC(1981, 0, 1)), salesClassification: 'SALES' } })
    const legalHr = userWith(eLegal, [{ access: { EMPLOYEES: 'WRITE', JOB_CHANGE_APPROVAL: 'WRITE' }, rows: [row(rmlId, null, null, 'WRITE')] }])
    await employeesService.updateEmployee(
      { employeeCode: eCross.employeeCode, costCenterId: rdlCc.id, oumisPlantId: plantRdl, oumisDepartmentId: deptRdl },
      legalHr,
    )
    await makeSalary(empCrossId, salaryStart, 30000)
    await placeAt(empCrossId, location.id)
    await markDays(empCrossId, setup.attendanceFrom, setup.attendanceTo)

    const eRdl = await createEmployee({ companyId: rdlId, plantId: plantRdl, departmentId: deptRdl })
    empRdlId = eRdl.id
    await prisma.employee.update({ where: { id: empRdlId }, data: { dateOfBirth: new Date(Date.UTC(1982, 0, 1)), salesClassification: 'NON_SALES' } })
    await makeSalary(empRdlId, salaryStart, 18000)
    await placeAt(empRdlId, location.id)
    await markDays(empRdlId, setup.attendanceFrom, setup.attendanceTo)

    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })

    const rmlActor = roleFor([rmlId])
    runRmlId = (await payrollService.createRun(rmlActor, { companyId: rmlId, payMonth, expectedAttendanceFrom: setup.attendanceFrom, expectedAttendanceTo: setup.attendanceTo })).id
    await calculationService.compute(rmlActor, { runId: runRmlId, expectedComputedAt: null })

    const rdlActor = roleFor([rdlId])
    runRdlId = (await payrollService.createRun(rdlActor, { companyId: rdlId, payMonth, expectedAttendanceFrom: setup.attendanceFrom, expectedAttendanceTo: setup.attendanceTo })).id
    await calculationService.compute(rdlActor, { runId: runRdlId, expectedComputedAt: null })
  })

  afterEach(() => vi.restoreAllMocks())
  afterAll(() => prisma.$disconnect())

  it('aggregates worked-out payroll headcount & salary by working (MIS) vs legal billing plant and builds the cross-company matrix', async () => {
    const both = roleFor([rmlId, rdlId], 'READ', { salary: true })
    const mis = await plantReportService.getPlantReport(both, { source: 'PAYROLL', basis: 'MIS', payMonth })
    expect(mis.totals.headcount).toBe(3)
    const rdlPlantRow = mis.plants.find((p) => p.plantId === plantRdl)!
    const rmlPlantRow = mis.plants.find((p) => p.plantId === plantRml)!
    expect(rdlPlantRow.headcount).toBe(2)
    expect(rmlPlantRow.headcount).toBe(1)
    expect(rdlPlantRow.billingMix).toHaveLength(2)
    expect(rdlPlantRow.billingMix).toEqual(
      expect.arrayContaining([
        { companyId: rdlId, companyCode: rdlCode, headcount: 1 },
        { companyId: rmlId, companyCode: rmlCode, headcount: 1 },
      ]),
    )
    const crossMatrix = mis.matrix.find((m) => m.workingPlantId === plantRdl && m.legalCompanyId === rmlId)!
    expect(crossMatrix.isCrossCompany).toBe(true)
    expect(crossMatrix.headcount).toBe(1)
    expect(crossMatrix.earnedGross).toBeGreaterThan(25000)

    const legal = await plantReportService.getPlantReport(both, { source: 'PAYROLL', basis: 'LEGAL', payMonth })
    expect(legal.plants.find((p) => p.plantId === plantRml)?.headcount).toBe(2)
    expect(legal.plants.find((p) => p.plantId === plantRdl)?.headcount).toBe(1)
    expect(legal.totals.netPay).toBe(mis.totals.netPay)
    expect(legal.totals.earnedGross).toBe(mis.totals.earnedGross)

    // Excel workbook export
    const file = await plantReportService.exportPlantReport(both, { source: 'PAYROLL', basis: 'MIS', runId: runRmlId })
    expect(file.name).toMatch(/^plant-headcount-salary-payroll-mis-.*-DRAFT\.xlsx$/)
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await file.arrayBuffer())
    expect(wb.worksheets.map((s) => s.name)).toEqual(expect.arrayContaining(['By Working Plant (MIS)', 'Plant x Billing Matrix', 'Review notes']))
    expect(wb.getWorksheet('Plant x Billing Matrix')!.rowCount).toBeGreaterThanOrEqual(3)
  })

  it('enforces whole-company Salary View for PAYROLL reports and intersects legal EMPLOYEES + SALARY scope for ACTIVE workforce reports', async () => {
    const payrollOnly = roleFor([rmlId], 'READ', { salary: false })
    await expect(plantReportService.getPlantReport(payrollOnly, { source: 'PAYROLL', basis: 'MIS', runId: runRmlId })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(plantReportService.exportPlantReport(payrollOnly, { source: 'PAYROLL', basis: 'MIS', payMonth })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const partialPayroll = roleFor([rmlId], 'READ', { salary: true, plantId: plantRml })
    await expect(plantReportService.getPlantReport(partialPayroll, { source: 'PAYROLL', basis: 'MIS', runId: runRmlId })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    // Destination RDL viewer with EMPLOYEES+SALARY sees only legal RDL staff in ACTIVE mode (not cross-company RML staff)
    const rdlHr = roleFor([rdlId], 'READ', { employees: true, salary: true })
    const rdlActive = await plantReportService.getPlantReport(rdlHr, { source: 'ACTIVE', basis: 'MIS' })
    expect(rdlActive.totals.headcount).toBe(1)
    expect(rdlActive.totals.monthlyGross).toBe(18000)

    // Legal RML viewer with EMPLOYEES+SALARY sees both RML staff and groups empCross into RDL Plant 1 in MIS mode
    const rmlHr = roleFor([rmlId], 'READ', { employees: true, salary: true })
    const rmlActive = await plantReportService.getPlantReport(rmlHr, { source: 'ACTIVE', basis: 'MIS' })
    expect(rmlActive.totals.headcount).toBe(2)
    expect(rmlActive.totals.monthlyGross).toBe(50000)
    expect(rmlActive.totals.annualCtc).toBe(600000)
    expect(rmlActive.plants.find((p) => p.plantId === plantRdl)?.headcount).toBe(1)
    expect(rmlActive.plants.find((p) => p.plantId === plantRml)?.headcount).toBe(1)
    expect(runRdlId).toBeGreaterThan(0)
  })
})
