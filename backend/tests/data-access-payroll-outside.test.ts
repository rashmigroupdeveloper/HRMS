import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { readFirstSheet } from '#core/excel/workbook'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as history from '../src/modules/change-history/change-history.service.js'
import * as arrearsService from '../src/modules/payroll/arrears/arrears.service.js'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import * as outsideService from '../src/modules/payroll/outside/outside.service.js'
import * as paymentsService from '../src/modules/payroll/payments/payments.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import * as readinessService from '../src/modules/payroll/readiness/readiness.service.js'
import * as settlementsService from '../src/modules/payroll/settlements/settlements.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// Paid outside HRMS (the user, 2026-12-31): someone kept on HRMS for everything but payroll is in no pay run, settlement or
// owed list of those months; months already sent or approved never change; once back they are not "paid back" the months
// outside; its own access area over the whole company. Made-up rates from 2134, made-up State ZB. Made-up data only.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)
const KEYS = ['2134-06', '2134-07', '2134-08', '2134-09']

describe('Paid outside HRMS', () => {
  let a: number, b: number, plantA: number, basic: number, bonus: number
  let stays: { id: number; employeeCode: string }, goes: { id: number; employeeCode: string }, other: { id: number; employeeCode: string }
  let june: number, july: number, august: number
  const periods = new Map<string, { from: Date; to: Date }>()
  const hr = (id = 0) => userWith({ id, employeeCode: 'OUTTEST' }, [{ access: { PAYROLL: 'WRITE', SALARY: 'READ', PAYROLL_OUTSIDE: 'WRITE' }, rows: [row(a, null, null, 'WRITE')] }])
  const locked = () => vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
  const runOf = async (key: string, kind: 'REGULAR' | 'BONUS' = 'REGULAR') =>
    (await payrollService.createRun(hr(), { companyId: a, kind, payMonth: month(key), expectedAttendanceFrom: periods.get(key)!.from, expectedAttendanceTo: periods.get(key)!.to })).id
  const workOut = async (runId: number) => calculationService.compute(hr(), { runId, expectedComputedAt: (await payrollService.getRun(admin, { id: runId })).computedAt })
  const approve = (runId: number) => prisma.payrollRun.update({ where: { id: runId }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })
  const inRun = async (runId: number) => (await prisma.payrollRunEmployee.findMany({ where: { payrollRunId: runId }, select: { employeeId: true }, orderBy: { employeeId: 'asc' } })).map((p) => p.employeeId)
  const entryOf = async (employeeCode: string) => (await outsideService.getPerson(hr(), { employeeCode })).entries[0]!

  beforeAll(async () => {
    await madeUpSettings(2134, 'ZB')
    await roleComponents()
    for (const key of KEYS) {
      const setup = await payrollService.getSetup(admin, { payMonth: month(key) })
      periods.set(key, { from: setup.attendanceFrom, to: setup.attendanceTo })
    }
    a = (await createCompany()).id
    b = (await createCompany()).id
    for (const [id, pf, esic] of [[a, 'WBCAL0013400', '13400678901234567'], [b, 'WBCAL0013401', '13401678901234567']] as const) {
      await companiesService.updateCompany({ id, isIndiaPayroll: true, pfEstablishmentCode: pf, esicEmployerCode: esic }, 0)
    }
    plantA = (await createPlant(a)).id
    const plantB = (await createPlant(b)).id
    const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 10, pfWage: true }, SYSTEM_ACTOR)).id
    bonus = (await salaryComponentsService.createSalaryComponent({ name: `Bonus ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 20, enteredMonthly: true }, SYSTEM_ACTOR)).id
    const location = await workLocationIn('ZB')
    const make = async (companyId: number, plantId: number) => {
      const e = await createEmployee({ companyId, plantId })
      await prisma.employee.update({ where: { id: e.id }, data: { dateOfBirth: new Date(Date.UTC(2100, 0, 1)), gender: 'MALE' } })
      await prisma.$transaction((tx) =>
        employeesService.saveSalary(
          e.id,
          { salaryStructureId: null, effectiveFrom: new Date(Date.UTC(2026, 0, 1)), annualCtc: 96000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: 8000 }] },
          false,
          SYSTEM_ACTOR,
          tx,
        ),
      )
      await placeAt(e.id, location.id)
      const from = periods.get(KEYS[0]!)!.from
      await prisma.attendanceDay.createMany({
        data: Array.from({ length: daysIn(from, periods.get(KEYS.at(-1)!)!.to) }, (_, i) => {
          // two absent days in July's pay period
          const absent = i === 35 || i === 36
          const status = absent ? ('ABSENT' as const) : ('PRESENT' as const)
          return { employeeId: e.id, date: addDays(from, i), status, firstHalf: status, secondHalf: status, autoStatus: status, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by }
        }),
      })
      return e
    }
    stays = await make(a, plantA)
    goes = await make(a, plantA)
    other = await make(b, plantB)
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('never touches a month already sent or approved, and leaves the person out of the later runs', async () => {
    locked()
    june = await runOf('2134-06')
    await workOut(june)
    await approve(june)
    await expect(outsideService.setOutside(hr(), { employeeCode: goes.employeeCode, fromMonth: month('2134-06'), reason: 'Paid by the parent company' })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('July 2134') })

    // July's draft exists already, with an amount typed for them: that is removed by HR first, never dropped
    july = await runOf('2134-07')
    expect(await inRun(july)).toEqual([stays.id, goes.id])
    const personId = (await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: july, employeeId: goes.id } })).id
    await inputsService.createInput(hr(), { runId: july, personId, salaryComponentId: bonus, amount: 500, note: 'Typed before' })
    await expect(outsideService.setOutside(hr(), { employeeCode: goes.employeeCode, fromMonth: month('2134-07'), reason: 'Paid by the parent company' })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('inputs') })
    expect((await outsideService.getPerson(hr(), { employeeCode: goes.employeeCode })).entries).toEqual([])
    await prisma.payrollInput.deleteMany({ where: { payrollRunEmployeeId: personId } })

    // a bonus run already approved with an amount for them pays that month here; one without an amount does not count
    const approvedBonus = await runOf('2134-07', 'BONUS')
    const bonusPersonId = (await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: approvedBonus, employeeId: goes.id } })).id
    await inputsService.createInput(hr(), { runId: approvedBonus, personId: bonusPersonId, salaryComponentId: bonus, amount: 700, note: 'Festival' })
    await approve(approvedBonus)
    await expect(outsideService.setOutside(hr(), { employeeCode: goes.employeeCode, fromMonth: month('2134-07'), reason: 'Paid by the parent company' })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('August 2134') })
    await prisma.payrollInput.deleteMany({ where: { payrollRunEmployeeId: bonusPersonId } })

    expect(await outsideService.setOutside(hr(), { employeeCode: goes.employeeCode, fromMonth: month('2134-07'), reason: 'Paid by the parent company' })).toMatchObject({ draftsRefreshed: 1 })
    expect(await inRun(june)).toEqual([stays.id, goes.id])
    expect(await inRun(july)).toEqual([stays.id])
    expect((await payrollService.getRun(hr(), { id: july })).paidOutside).toEqual([{ employeeCode: goes.employeeCode, name: expect.any(String) }])
    expect((await payrollService.getRun(hr(), { id: june })).paidOutside).toEqual([])
    // (the approved bonus run still has them, so it does not say they are left out)
    expect(await inRun(approvedBonus)).toEqual([stays.id, goes.id])
    expect((await payrollService.getRun(hr(), { id: approvedBonus })).paidOutside).toEqual([])
    // a bonus run made from now on leaves them out too
    const bonusRun = await runOf('2134-07', 'BONUS')
    expect(await inRun(bonusRun)).toEqual([stays.id])
    // twice is refused
    await expect(outsideService.setOutside(hr(), { employeeCode: goes.employeeCode, fromMonth: month('2134-09'), reason: 'Again' })).rejects.toMatchObject({ code: 'CONFLICT' })
  })

  it('refuses to send a run that still has someone outside', async () => {
    // (as when the entry was made in the same moment as the run)
    await prisma.payrollRunEmployee.create({ data: { payrollRunId: july, employeeId: goes.id, employeeCode: goes.employeeCode, ...by } })
    await inputsService.closeInputs(hr(), { runId: july })
    expect((await payrollService.getRun(hr(), { id: july })).blockers).toContainEqual(expect.stringContaining('paid outside HRMS'))
    await expect(payrollService.sendRun(hr(), { runId: july })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('paid outside HRMS') })
    await prisma.payrollRunEmployee.deleteMany({ where: { payrollRunId: july, employeeId: goes.id } })
  })

  it('gives their paid and unpaid days as Excel, without salary', async () => {
    locked()
    const file = await outsideService.attendanceSheet(hr(), { payMonth: month('2134-07') })
    const { rows } = await readFirstSheet(Buffer.from(await file.arrayBuffer()))
    const text = JSON.stringify(rows)
    expect(text).toContain(goes.employeeCode)
    expect(text).not.toContain(stays.employeeCode)
    expect(text).not.toContain('8000')
    await expect(outsideService.attendanceSheet(hr(), { payMonth: month('2134-06') })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('is not asked for in the readiness checks of those months', async () => {
    const viewer = userWith({ id: 0, employeeCode: 'READY' }, [{ access: { PAYROLL: 'READ', EMPLOYEES: 'READ', SALARY: 'READ', EMPLOYEE_IDS_BANK: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'READ' }, rows: [row(a, null, null, 'READ')] }])
    const checked = async (key: string) => (await readinessService.getReadiness(viewer, { payMonth: month(key), companyId: a, page: 1, pageSize: 50 })).totalChecked
    expect(await checked('2134-06')).toBe(2)
    expect(await checked('2134-07')).toBe(1)
  })

  it('comes back from a later month without being paid the months outside as arrears', async () => {
    locked()
    await workOut(july)
    await approve(july)
    const entry = await entryOf(goes.employeeCode)
    // July went without them
    await expect(outsideService.comeBack(hr(), { id: entry.id, backFrom: month('2134-07'), expectedUpdatedAt: entry.updatedAt })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(outsideService.removeOutside(hr(), { id: entry.id, expectedUpdatedAt: entry.updatedAt })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('July 2134') })
    august = await runOf('2134-08')
    expect(await inRun(august)).toEqual([stays.id])
    expect(await outsideService.comeBack(hr(), { id: entry.id, backFrom: month('2134-08'), expectedUpdatedAt: entry.updatedAt })).toMatchObject({ draftsRefreshed: 1 })
    expect(await inRun(august)).toEqual([stays.id, goes.id])
    // a stale screen
    await expect(outsideService.comeBack(hr(), { id: entry.id, backFrom: null, expectedUpdatedAt: entry.updatedAt })).rejects.toMatchObject({ code: 'CONFLICT' })

    expect(await workOut(august)).toMatchObject({ peopleHeld: 0, peopleWithArrears: 0 })
    expect(await arrearsService.listArrears(hr(), { runId: august })).toMatchObject({ people: [], notes: [] })
    // also when July's attendance was locked again since (everyone is compared then)
    vi.restoreAllMocks()
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date() })
    expect(await workOut(august)).toMatchObject({ peopleWithArrears: 0 })

    // the planned return taken back: out of August's draft again
    const changed = await entryOf(goes.employeeCode)
    expect(await outsideService.comeBack(hr(), { id: changed.id, backFrom: null, expectedUpdatedAt: changed.updatedAt })).toMatchObject({ draftsRefreshed: 1 })
    expect(await inRun(august)).toEqual([stays.id])
  })

  it('has no settlement or wage deadline here when they leave while outside', async () => {
    const leaving = addDays(periods.get('2134-08')!.to, -5)
    await prisma.employee.updateMany({ where: { id: { in: [stays.id, goes.id] } }, data: { dateOfLeaving: leaving } })
    const exits = await Promise.all([stays, goes].map((e) => prisma.separationCase.create({ data: { employeeId: e.id, companyId: a, kind: 'RESIGNATION', state: 'APPROVED', reason: 'Made-up reason', filedOn: addDays(leaving, -30), requestedLwd: leaving, approvedLwd: leaving, ...by } })))
    const leavers = (await settlementsService.listLeavers(hr(), { companyId: a })).items.map((l) => l.employeeId)
    expect(leavers).toContain(stays.id)
    expect(leavers).not.toContain(goes.id)
    await expect(settlementsService.createSettlement(hr(), { employeeId: goes.id })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('outside HRMS') })
    expect(await settlementsService.exitStatus(goes.id, leaving)).toEqual({ runId: null, status: 'PAID_OUTSIDE' })
    expect(await settlementsService.exitStatus(stays.id, leaving)).toEqual({ runId: null, status: 'NOT_PREPARED' })
    const desk = userWith({ id: 0, employeeCode: 'PAYDESK' }, [{ access: { PAYROLL_PAYMENTS: 'READ' }, rows: [row(a, null, null, 'READ')] }])
    const pending = (await paymentsService.listOwed(desk, { companyId: a, page: 1, pageSize: 50 })).pendingSettlements.items.map((p) => p.employeeCode)
    expect(pending).toEqual([stays.employeeCode])
    await prisma.separationCase.deleteMany({ where: { id: { in: exits.map((e) => e.id) } } })
    await prisma.employee.updateMany({ where: { id: { in: [stays.id, goes.id] } }, data: { dateOfLeaving: null } })
  })

  it('lists what is still open in HRMS, without amounts', async () => {
    const loanType = await prisma.loanType.create({ data: { name: `Made-up loan ${goes.employeeCode}`, method: 'NO_INTEREST', interestRatePercent: 0, minServiceMonths: 0, maxInstalments: 12, maxOpen: 5, maxInstalmentPercentOfGross: 50, recoveryComponentId: basic, ...by } })
    const loan = await prisma.employeeLoan.create({ data: { employeeId: goes.id, loanTypeId: loanType.id, amount: 7777, interestRatePercent: 0, instalments: 7, instalment: 1111, firstRecoveryMonth: month('2134-07'), status: 'ACTIVE', reason: 'Made up', disbursalMode: 'OUTSIDE_PAYROLL', ...by } })
    const list = await outsideService.listOutside(hr(), { show: 'CURRENT', page: 1, pageSize: 50 })
    expect(list.items).toHaveLength(1)
    expect(list.items[0]).toMatchObject({ employee: { employeeCode: goes.employeeCode }, state: 'LATER', left: ['LOAN_RUNNING'], canChange: true })
    expect(JSON.stringify(list)).not.toContain('7777')
    await prisma.employeeLoan.delete({ where: { id: loan.id } })
    await prisma.loanType.delete({ where: { id: loanType.id } })
  })

  it('data access: only its own area over the whole company, never oneself', async () => {
    const viewer = (access: object, rows = [row(a, null, null, 'WRITE')]) => userWith({ id: 0, employeeCode: 'OUTVIEW' }, [{ access, rows }])
    // payroll alone, or one plant only, is not enough
    await expect(outsideService.listOutside(viewer({ PAYROLL: 'WRITE' }), { show: 'CURRENT', page: 1, pageSize: 50 })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const plantOnly = viewer({ PAYROLL_OUTSIDE: 'WRITE' }, [row(a, plantA, null, 'WRITE')])
    expect((await outsideService.listOutside(plantOnly, { show: 'ALL', page: 1, pageSize: 50 })).items).toEqual([])
    await expect(outsideService.getPerson(plantOnly, { employeeCode: goes.employeeCode })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    // someone limited to company A knows nobody of company B
    await expect(outsideService.getPerson(hr(), { employeeCode: other.employeeCode })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(outsideService.setOutside(hr(), { employeeCode: other.employeeCode, fromMonth: month('2134-09'), reason: 'Not mine' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(outsideService.attendanceSheet(hr(), { payMonth: month('2134-07'), companyId: b })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const ofB = userWith({ id: 0, employeeCode: 'OUTB' }, [{ access: { PAYROLL_OUTSIDE: 'WRITE' }, rows: [row(b, null, null, 'WRITE')] }])
    expect((await outsideService.listOutside(ofB, { show: 'ALL', page: 1, pageSize: 50 })).items).toEqual([])
    const entry = await entryOf(goes.employeeCode)
    await expect(outsideService.removeOutside(ofB, { id: entry.id, expectedUpdatedAt: entry.updatedAt })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(outsideService.attendanceSheet(ofB, { payMonth: month('2134-07') })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    // View does not change anything; nobody changes their own
    const reads = viewer({ PAYROLL_OUTSIDE: 'READ' })
    expect((await outsideService.getPerson(reads, { employeeCode: goes.employeeCode })).canChange).toBe(false)
    await expect(outsideService.comeBack(reads, { id: entry.id, backFrom: month('2134-09'), expectedUpdatedAt: entry.updatedAt })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(outsideService.setOutside(hr(stays.id), { employeeCode: stays.employeeCode, fromMonth: month('2134-09'), reason: 'Myself' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('shows the reason in the change history only with its own area', async () => {
    const reasonFor = async (access: object) => {
      const viewer = userWith({ id: 0, employeeCode: 'AUDIT' }, [{ access: { CHANGE_HISTORY: 'READ', ...access }, rows: [row(null, null, null, 'READ')] }])
      const entry = await entryOf(goes.employeeCode)
      const item = (await history.listChangeHistory(viewer, { model: 'EmployeeOutsidePayroll', pageSize: 100 })).items.find((i) => i.recordId === entry.id && i.action === 'CREATE')
      return item!.changes.find((c) => c.field === 'reason')?.after
    }
    expect(await reasonFor({})).toBe('(hidden)')
    expect(await reasonFor({ PAYROLL_OUTSIDE: 'READ' })).toBe('Paid by the parent company')
  })
})
