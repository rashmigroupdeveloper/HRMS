import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { loansService } from '#modules/loans'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import * as arrearsService from '../src/modules/payroll/arrears/arrears.service.js'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { loanComponents, madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// Recovery plans (the user, 2026-12-09): (1) loan instalments give way to the half-of-wages rule - a run takes what fits
// after the other deductions and the rest stays owed; only the deductions that never give way (statutory, typed) can hold
// the person. (2) An approved month listed as overpaid is recovered as instalments: a loan of a no-interest type with
// nothing paid out, asked for through the approval service (kind OVERPAYMENT_RECOVERY), running from its last approval;
// what is being recovered is not listed again. Made-up rates from 2122, made-up State ZY, runs of 2123.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

describe('Recovery plans', () => {
  const tag = letters(5)
  let a: number, b: number
  let worker: { id: number; employeeCode: string }, other: { id: number; employeeCode: string }
  let basic: number, mess: number, advance: number
  let draft: number, overpaidRun: number
  const payroll = (companyId: number, level: 'READ' | 'WRITE' = 'WRITE', id = 0) => userWith({ id, employeeCode: 'RECOVERY' }, [{ access: { PAYROLL: level, SALARY: 'READ' }, rows: [row(companyId, null, null, level)] }])
  const linesOf = async (employeeId: number, runId: number) => {
    const person = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: runId, employeeId }, select: { heldFor: true, lines: { select: { salaryComponentId: true, amount: true, loanId: true } } } })
    return { heldFor: person.heldFor, loan: person.lines.filter((l) => l.loanId !== null).reduce((sum, l) => sum + l.amount.toNumber(), 0) }
  }

  beforeAll(async () => {
    await madeUpSettings(2122, 'ZY')
    await roleComponents()
    const { recovery } = await loanComponents()
    const [ca, cb] = [await createCompany(), await createCompany()]
    ;[a, b] = [ca.id, cb.id]
    await companiesService.updateCompany({ id: a, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0088888', esicEmployerCode: '88776655443322110' }, 0)
    const plantA = (await createPlant(a)).id
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', displayOrder: 10, wageClassification: 'WAGE' }, SYSTEM_ACTOR)).id
    mess = (await salaryComponentsService.createSalaryComponent({ name: `Mess ${tag}`, kind: 'DEDUCTION', displayOrder: 220, enteredMonthly: true }, SYSTEM_ACTOR)).id
    advance = (await loansService.saveType(admin, { name: `Salary advance ${tag}`, method: 'NO_INTEREST', interestRatePercent: 0, minServiceMonths: 0, maxInstalments: 60, maxOpen: 5, maxInstalmentPercentOfGross: 100, recoveryComponentId: recovery, taxableBenefit: false, isActive: true })).id
    const location = await workLocationIn('ZY')
    const setup = await payrollService.getSetup(admin, { payMonth: month('2123-03') })
    const make = async () => {
      const e = await createEmployee({ companyId: a, plantId: plantA })
      await prisma.employee.update({ where: { id: e.id }, data: { dateOfBirth: new Date(Date.UTC(2090, 0, 1)), gender: 'MALE' } })
      await prisma.$transaction((tx) => employeesService.saveSalary(e.id, { salaryStructureId: null, effectiveFrom: new Date(Date.UTC(2026, 0, 1)), annualCtc: 360000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: 30000 }] }, false, SYSTEM_ACTOR, tx))
      await placeAt(e.id, location.id)
      await prisma.attendanceDay.createMany({
        data: Array.from({ length: daysIn(setup.attendanceFrom, setup.attendanceTo) }, (_, i) => ({ employeeId: e.id, date: addDays(setup.attendanceFrom, i), status: 'PRESENT' as const, firstHalf: 'PRESENT' as const, secondHalf: 'PRESENT' as const, autoStatus: 'PRESENT' as const, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by })),
      })
      return { id: e.id, employeeCode: e.employeeCode }
    }
    ;[worker, other] = [await make(), await make()]
    // a running advance of 10,000 at 5,000 a month (brought over, nothing paid out here)
    await loansService.bringOver(payroll(a), { employeeCode: worker.employeeCode, loanTypeId: advance, amount: 10000, instalments: 2, instalment: 5000, interestRatePercent: 0, alreadyRepaid: 0, repaidUpTo: new Date(Date.UTC(2026, 0, 1)), firstRecoveryMonth: month('2123-01'), sourceReference: `ADV-${tag}`, reason: 'Made-up advance' })
    draft = (await payrollService.createRun(payroll(a), { companyId: a, payMonth: month('2123-03'), expectedAttendanceFrom: setup.attendanceFrom, expectedAttendanceTo: setup.attendanceTo })).id
    // an approved earlier month of the company (made directly - the arrears that list it overpaid are tested apart)
    overpaidRun = (await prisma.payrollRun.create({ data: { companyId: a, payMonth: month('2123-01'), attendanceFrom: month('2122-12'), attendanceTo: month('2123-01'), status: 'FINALISED', finalisedAt: new Date(), finalisedById: 0, ...by }, select: { id: true } })).id
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(() => prisma.$disconnect())

  const workOut = async () => {
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
    const now = await payrollService.getRun(admin, { id: draft })
    await calculationService.compute(payroll(a), { runId: draft, expectedComputedAt: now.computedAt })
  }
  const typeMess = async (amount: number) => {
    const p = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: draft, employeeId: worker.id }, select: { id: true } })
    await prisma.payrollInput.deleteMany({ where: { payrollRunEmployeeId: p.id } })
    await inputsService.createInput(payroll(a), { runId: draft, personId: p.id, salaryComponentId: mess, amount, note: 'Made-up mess' })
  }

  it('loan instalments give way to the half-of-wages rule; only the deductions that never give way hold the person', async () => {
    // no other deduction: the whole instalment
    await workOut()
    expect(await linesOf(worker.id, draft)).toEqual({ heldFor: [], loan: 5000 })
    // 12,000 typed: half of 30,000 less 12,000 leaves 3,000 for the instalment - the rest stays owed on the loan
    await typeMess(12000)
    await workOut()
    expect(await linesOf(worker.id, draft)).toEqual({ heldFor: [], loan: 3000 })
    // 15,000 typed: nothing fits - no instalment this month, nobody held
    await typeMess(15000)
    await workOut()
    expect(await linesOf(worker.id, draft)).toEqual({ heldFor: [], loan: 0 })
    // 16,000 typed: the deductions that never give way are over half on their own - held as before
    await typeMess(16000)
    await workOut()
    expect((await linesOf(worker.id, draft)).heldFor).toEqual(['OVER_HALF'])
    await typeMess(1)
  })

  it('an overpaid month is recovered as instalments through the approval service - and not listed again', async () => {
    // the month listed as overpaid on the draft run (by 9,000 for the worker, by 500 for the other)
    await prisma.payrollArrearNote.createMany({ data: [{ payrollRunId: draft, employeeId: worker.id, forRunId: overpaidRun, reason: 'OVERPAID', amount: 9000, ...by }, { payrollRunId: draft, employeeId: other.id, forRunId: overpaidRun, reason: 'OVERPAID', amount: 500, ...by }] })
    const listed = await arrearsService.listArrears(payroll(a), { runId: draft })
    expect(listed).toMatchObject({ canRecover: true })
    expect(listed.notes.filter((n) => n.reason === 'OVERPAID').map((n) => [n.employee?.employeeCode, n.forRunId, n.amount])).toEqual([[worker.employeeCode, overpaidRun, 9000], [other.employeeCode, overpaidRun, 500]])
    const ask = { runId: draft, employeeCode: worker.employeeCode, forRunId: overpaidRun, loanTypeId: advance, amount: 9000, instalment: 3000, firstRecoveryMonth: month('2123-04'), reason: 'Salary lowered back-dated - made up' }

    // whole-company Payroll Edit with Salary View; the month listed; at most the amount listed; a no-interest type
    await expect(arrearsService.recover(payroll(b), ask)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(arrearsService.recover(payroll(a, 'READ'), ask)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(arrearsService.recover(userWith({ id: 0, employeeCode: 'X' }, [{ access: { PAYROLL: 'WRITE' }, rows: [row(a, null, null)] }]), ask)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(arrearsService.recover(payroll(a, 'WRITE', worker.id), ask)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(arrearsService.recover(payroll(a), { ...ask, forRunId: draft })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(arrearsService.recover(payroll(a), { ...ask, amount: 9000.5 })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const housing = (await loansService.saveType(admin, { name: `Housing ${tag}`, method: 'REDUCING_BALANCE', interestRatePercent: 6, minServiceMonths: 0, maxInstalments: 60, maxOpen: 5, maxInstalmentPercentOfGross: 100, recoveryComponentId: (await loanComponents()).recovery, taxableBenefit: false, isActive: true })).id
    await expect(arrearsService.recover(payroll(a), { ...ask, loanTypeId: housing })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await prisma.employeeLoan.count({ where: { employeeId: worker.id, overpaidRunId: { not: null } } })).toBe(0)

    // its own chain: a role with Payroll View (without one it goes to the "Admin" fallback, as every employee request)
    const role = await createRole({ PAYROLL: 'READ', SALARY: 'READ' })
    const approverPerson = await createEmployee({ companyId: b, plantId: (await createPlant(b)).id })
    await giveLogin(approverPerson.id, [{ roleId: role.id, companyId: a }])
    await chainsService.saveChain(admin, { kind: 'OVERPAYMENT_RECOVERY', companyId: a, steps: [{ approverType: 'ROLE', roleId: role.id }] })
    const { loanId } = await arrearsService.recover(payroll(a), ask)
    const asked = await prisma.employeeLoan.findUniqueOrThrow({ where: { id: loanId }, select: { status: true, overpaidRunId: true, approvalRequestId: true, interestRatePercent: true, instalments: true, disbursalMode: true, reason: true } })
    expect(asked).toMatchObject({ status: 'REQUESTED', overpaidRunId: overpaidRun, instalments: 3, disbursalMode: 'OUTSIDE_PAYROLL', reason: expect.stringContaining('Overpaid Jan 2123') })
    // from now on the month is not listed for the worker (the other one still is)
    expect((await arrearsService.listArrears(payroll(a), { runId: draft })).notes.filter((n) => n.reason === 'OVERPAID').map((n) => n.employee?.employeeCode)).toEqual([other.employeeCode])
    // a second recovery of the same month: refused
    await expect(arrearsService.recover(payroll(a), { ...ask, amount: 1 })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    // approved along its chain: running at once, nothing paid out
    const approver = { ...userWith({ id: approverPerson.id, employeeCode: approverPerson.employeeCode }, [{ access: { PAYROLL: 'READ', SALARY: 'READ' }, rows: [row(a, null, null)] }]), activeRoleId: role.id }
    await approvalsService.decide(approver, { id: asked.approvalRequestId!, approve: true })
    const running = await loansService.get(payroll(a), { id: loanId })
    expect(running).toMatchObject({ status: 'ACTIVE', disbursementReference: 'Overpaid Jan 2123' })
    expect(running.recoveries).toEqual([])

    // rejected or withdrawn, the month is listed again
    const second = await arrearsService.recover(payroll(a), { ...ask, employeeCode: other.employeeCode, amount: 500, instalment: 500 })
    const secondRequest = (await prisma.employeeLoan.findUniqueOrThrow({ where: { id: second.loanId }, select: { approvalRequestId: true } })).approvalRequestId!
    await approvalsService.cancel(payroll(a), { id: secondRequest, reason: 'Made-up withdrawal' })
    expect((await arrearsService.listArrears(payroll(a), { runId: draft })).notes.filter((n) => n.reason === 'OVERPAID').map((n) => [n.employee?.employeeCode, n.amount])).toEqual([[other.employeeCode, 500]])
  })
})
