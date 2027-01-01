import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { encrypt, fingerprint } from '#core/crypto/encryption'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as arrearsRepository from '../src/modules/payroll/arrears/arrears.repository.js'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import * as peopleService from '../src/modules/payroll/people/people.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// Stage 3B integration tests: off-cycle BONUS / SUPPLEMENTARY runs alongside REGULAR runs,
// HR's whole-salary hold in a draft and its release, and missing-PAN s.206AA 20% TDS inside real runs.
// Uses isolated year 2130 and made-up State ZU.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)

describe('Payroll stage 3B: off-cycle runs, manual draft holds, and missing-PAN TDS', () => {
  let companyId: number
  let plantId: number
  let basicId: number
  let bonusId: number
  let empWithPanId: number
  let empNoPanId: number
  let setup: { from: Date; to: Date }
  const payMonth = month('2130-06')
  const hrActor = (selfEmployeeId = 999999) =>
    userWith({ id: selfEmployeeId, employeeCode: 'PAY3B' }, [{ access: { PAYROLL: 'WRITE', SALARY: 'READ' }, rows: [row(companyId, null, null, 'WRITE')] }])

  const workOut = async (runId: number) =>
    calculationService.compute(hrActor(), { runId, expectedComputedAt: (await payrollService.getRun(hrActor(), { id: runId })).computedAt })

  beforeAll(async () => {
    await madeUpSettings(2130, 'ZU', { taxRatePercent: 10 })
    await roleComponents()
    const s = await payrollService.getSetup(userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true }), { payMonth })
    setup = { from: s.attendanceFrom, to: s.attendanceTo }

    const c = await createCompany()
    companyId = c.id
    await companiesService.updateCompany({ id: companyId, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL003B999', esicEmployerCode: '76543210987654399' }, 0)
    plantId = (await createPlant(companyId)).id

    const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
    basicId = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', displayOrder: 10, taxable: true, pfWage: true, wageClassification: 'WAGE' }, SYSTEM_ACTOR)).id
    bonusId = (await salaryComponentsService.createSalaryComponent({ name: `Annual Bonus ${tag}`, kind: 'EARNING', displayOrder: 20, enteredMonthly: true, taxable: true, wageClassification: 'WAGE' }, SYSTEM_ACTOR)).id
    const location = await workLocationIn('ZU')

    const e1 = await createEmployee({ companyId, plantId })
    const e2 = await createEmployee({ companyId, plantId })
    empWithPanId = e1.id
    empNoPanId = e2.id

    const digits = String(Math.floor(1000 + Math.random() * 9000))
    const pan = `ABCDE${digits}F`
    await prisma.employeeIdentityDocument.create({ data: { employeeId: empWithPanId, type: 'PAN', numberEncrypted: encrypt(pan), numberLast4: pan.slice(-4), numberHash: fingerprint(pan), ...by } })
    const aadhaar = `${Math.floor(10000000 + Math.random() * 90000000)}${digits}`
    await prisma.employeeIdentityDocument.create({ data: { employeeId: empNoPanId, type: 'AADHAAR', numberEncrypted: encrypt(aadhaar), numberLast4: aadhaar.slice(-4), numberHash: fingerprint(aadhaar), ...by } })

    for (const empId of [empWithPanId, empNoPanId]) {
      await prisma.employee.update({ where: { id: empId }, data: { dateOfBirth: new Date('2090-01-01'), gender: 'MALE', dateOfJoining: new Date('2129-01-01') } })
      await placeAt(empId, location.id)
      await prisma.$transaction((tx) =>
        employeesService.saveSalary(empId, { salaryStructureId: null, effectiveFrom: new Date('2129-01-01'), annualCtc: 600000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basicId, monthlyAmount: 50000 }] }, false, SYSTEM_ACTOR, tx),
      )
    }
  })

  afterEach(() => vi.restoreAllMocks())
  afterAll(async () => {
    vi.restoreAllMocks()
    await prisma.$disconnect()
  })

  it('creates BONUS and SUPPLEMENTARY runs alongside REGULAR, unlocks compute without attendance lock, and applies 20% missing-PAN TDS', async () => {
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: false, lockedAt: null })

    const regular = await payrollService.createRun(hrActor(), { companyId, kind: 'REGULAR', payMonth, expectedAttendanceFrom: setup.from, expectedAttendanceTo: setup.to })
    await expect(payrollService.createRun(hrActor(), { companyId, kind: 'REGULAR', payMonth, expectedAttendanceFrom: setup.from, expectedAttendanceTo: setup.to })).rejects.toMatchObject({ code: 'CONFLICT' })
    const bonusRun = await payrollService.createRun(hrActor(), { companyId, kind: 'BONUS', payMonth, expectedAttendanceFrom: setup.from, expectedAttendanceTo: setup.to })
    const suppRun = await payrollService.createRun(hrActor(), { companyId, kind: 'SUPPLEMENTARY', payMonth, expectedAttendanceFrom: setup.from, expectedAttendanceTo: setup.to })
    expect(regular.id).not.toBe(bonusRun.id)
    expect(bonusRun.id).not.toBe(suppRun.id)

    await inputsService.closeInputs(hrActor(), { runId: suppRun.id })
    await workOut(suppRun.id)
    expect((await payrollService.getRun(hrActor(), { id: suppRun.id })).canSend).toBe(false)
    await expect(payrollService.sendRun(hrActor(), { runId: suppRun.id })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Enter earnings for at least one person before sending this off-cycle run',
    })
    await inputsService.reopenInputs(hrActor(), { runId: suppRun.id, reason: 'Enter the approved adjustments' })

    const rowPan = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: bonusRun.id, employeeId: empWithPanId } })
    const rowNoPan = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: bonusRun.id, employeeId: empNoPanId } })

    await inputsService.createInput(hrActor(), { runId: bonusRun.id, personId: rowPan.id, salaryComponentId: bonusId, amount: 25000, note: 'Annual Diwali Bonus' })
    const counts = await workOut(bonusRun.id)
    expect(counts.days).toBe(0)
    expect(counts.peopleHeld).toBe(0)

    const afterList = await peopleService.listPeople(hrActor(), { runId: bonusRun.id, page: 1, pageSize: 50 })
    const afterPan = afterList.items.find((i) => i.id === rowPan.id)!
    const afterNoPan = afterList.items.find((i) => i.id === rowNoPan.id)!
    expect(afterPan.payStatus).toBe('WORKED_OUT')
    expect(afterPan.earnedGross).toBe(25000)
    expect(afterNoPan.payStatus).toBeNull()
    expect(afterNoPan.flags.payNotWorkedOut).toBe(false)

    const detail = await peopleService.getPerson(hrActor(), { runId: bonusRun.id, personId: rowPan.id })
    expect(detail.pay?.lines?.some((l) => l.component.statutoryRole === 'PF_EMPLOYEE')).toBe(false)
    expect(detail.pay?.lines?.some((l) => l.component.statutoryRole === 'PROFESSIONAL_TAX')).toBe(false)
    expect(detail.pay?.lines?.some((l) => l.component.statutoryRole === 'INCOME_TAX')).toBe(true)

    const runSummary = await payrollService.getRun(hrActor(), { id: bonusRun.id })
    expect(runSummary.peopleHeld).toBe(0)
    expect(runSummary.peopleToWorkOutAgain).toBe(0)
    expect(runSummary.peopleWithoutPf).toBe(0)

    // SUPPLEMENTARY run with both PAN and non-PAN employees: verify s.206AA 20% missing-PAN TDS applies
    const rowSuppPan = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: suppRun.id, employeeId: empWithPanId } })
    const rowSuppNoPan = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: suppRun.id, employeeId: empNoPanId } })
    await inputsService.createInput(hrActor(), { runId: suppRun.id, personId: rowSuppPan.id, salaryComponentId: bonusId, amount: 25000, note: 'Adj' })
    await inputsService.createInput(hrActor(), { runId: suppRun.id, personId: rowSuppNoPan.id, salaryComponentId: bonusId, amount: 25000, note: 'Adj' })
    await workOut(suppRun.id)
    const tdsLineOf = async (personId: number) => {
      const p = await peopleService.getPerson(hrActor(), { runId: suppRun.id, personId })
      return p.pay?.lines?.find((l) => l.component.statutoryRole === 'INCOME_TAX')?.amount ?? 0
    }
    expect(await tdsLineOf(rowSuppNoPan.id)).toBeGreaterThan(await tdsLineOf(rowSuppPan.id))

    // A later monthly calculation can compare the regular run's saved days, but never either off-cycle run's days.
    await prisma.$transaction(async (tx) => {
      const where = { id: { in: [regular.id, bonusRun.id, suppRun.id] } }
      await tx.payrollRun.updateMany({ where, data: { status: 'FINALISED' } })
      const history = await arrearsRepository.listFinalRuns(companyId, month('2130-07'), tx)
      expect(history.map((run) => run.id)).toEqual([regular.id])
      await tx.payrollRun.updateMany({ where, data: { status: 'DRAFT' } })
    })
  })

  it('places and releases MANUAL_HOLD on draft runs, prevents self-hold, and keeps holds across input edits', async () => {
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date('2100-01-01T00:00:00Z') })
    vi.spyOn(attendanceService, 'listPayrollDays').mockResolvedValue([])

    const reg = await prisma.payrollRun.findFirstOrThrow({ where: { companyId, kind: 'REGULAR', payMonth } })
    const rowPan = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: reg.id, employeeId: empWithPanId } })
    const rowNoPan = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: reg.id, employeeId: empNoPanId } })

    await expect(peopleService.holdPerson(hrActor(empNoPanId), { runId: reg.id, personId: rowNoPan.id, what: 'SALARY', reason: 'Trying self hold' })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    await peopleService.holdPerson(hrActor(), { runId: reg.id, personId: rowPan.id, what: 'SALARY', reason: 'Pending exit handover check' })
    await workOut(reg.id)

    const heldPerson = await peopleService.getPerson(hrActor(), { runId: reg.id, personId: rowPan.id })
    expect(heldPerson.hold).toMatchObject({ what: 'SALARY', reason: 'Pending exit handover check' })
    expect(heldPerson.pay?.status).toBe('HELD')
    expect(heldPerson.pay?.heldFor).toEqual(['MANUAL_HOLD'])

    await inputsService.createInput(hrActor(), { runId: reg.id, personId: rowPan.id, salaryComponentId: bonusId, amount: 1000, note: 'Test' })
    const stillHeld = await peopleService.getPerson(hrActor(), { runId: reg.id, personId: rowPan.id })
    expect(stillHeld.pay?.heldFor).toEqual(['MANUAL_HOLD'])

    await expect(peopleService.releaseHoldPerson(hrActor(empWithPanId), { runId: reg.id, personId: rowPan.id })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await peopleService.releaseHoldPerson(hrActor(), { runId: reg.id, personId: rowPan.id })
    const released = await peopleService.getPerson(hrActor(), { runId: reg.id, personId: rowPan.id })
    expect(released.hold).toBeNull()
    expect(released.pay?.status).toBe('AGAIN')
  })
})
