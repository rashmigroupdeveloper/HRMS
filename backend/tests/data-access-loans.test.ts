import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { loansService } from '#modules/loans'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import * as checksService from '../src/modules/payroll/checks/checks.service.js'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import * as peopleService from '../src/modules/payroll/people/people.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import * as settlementsService from '../src/modules/payroll/settlements/settlements.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { loanComponents, madeUpSettings, placeAt, roleComponents, settlementComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// Loans and advances (payroll stage 7, approved by the user 2026-12-02): asked for in self-service within the type's
// eligibility settings; approved, paid out with salary (a line that is never wages) or outside payroll; each month's
// instalment taken by the pay run unless paused; the ledger written when the run is approved; paid back early; a leaver's
// balance taken by the settlement within half of the wages, the rest owed. Whole-company Payroll scope; nobody manages
// their own loan. Made-up rates from 2113, made-up State ZL, runs of June - August 2113.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)

describe('Payroll stage 7: loans and advances', () => {
  let a: number, b: number, basic: number
  let borrower: number, stayer: number
  let borrowerCode: string, secondCode: string
  let type: number, recovery: number, disbursal: number, interest: number
  let stayerCode: string
  let loan: number, settlementRun: number
  // the people who send and approve: they work for the other company, so they are in none of these runs
  let preparer: number, approver: number, approverCode: string, role: { id: number; name: string }
  const approverViewer = () => ({ ...userWith({ id: approver, employeeCode: approverCode }, [{ access: { PAYROLL: 'READ', SALARY: 'READ' }, rows: [row(a, null, null, 'WRITE')] }]), activeRoleId: role.id })
  // a second approver with no Payroll access at all, who never decides the loan request itself - as a reporting manager
  // or an HOD of the starting chains is: they see a loan only because they take part in the approval asked of them
  let second: number, secondApproverCode: string
  const plainApprover = () => ({ ...userWith({ id: second, employeeCode: secondApproverCode }, [{ access: {}, rows: [row(a, null, null, 'WRITE')] }]), activeRoleId: role.id })
  // a run approved for real: its warnings acknowledged, sent along the pay-run chain, decided by the approver
  const sendAndApprove = async (runId: number) => {
    const items = (await checksService.listChecks(payroll(a, preparer), { runId })).items.map((i) => ({ personId: i.personId, warning: i.warning }))
    if (items.length) await checksService.acknowledge(payroll(a, preparer), { runId, items, comment: 'Made-up check' })
    // (sending needs the inputs closed - 2026-12-09)
    if (!(await payrollService.getRun(admin, { id: runId })).inputsClosedAt) await inputsService.closeInputs(payroll(a, preparer), { runId })
    const sent = await payrollService.sendRun(payroll(a, preparer), { runId })
    await approvalsService.decide(approverViewer(), { id: sent.approval!.requestId, approve: true })
  }
  const periods = new Map<string, { from: Date; to: Date }>()
  const payroll = (companyId: number, employeeId = 0) => userWith({ id: employeeId, employeeCode: 'PAYTEST' }, [{ access: { PAYROLL: 'WRITE', SALARY: 'READ' }, rows: [row(companyId, null, null, 'WRITE')] }])
  const self = (employeeId: number) => userWith({ id: employeeId, employeeCode: 'SELF' }, [])
  const regularRun = async (key: string) => {
    const period = periods.get(key)!
    return (await payrollService.createRun(payroll(a), { companyId: a, payMonth: month(key), expectedAttendanceFrom: period.from, expectedAttendanceTo: period.to })).id
  }
  const workOut = async (runId: number) => calculationService.compute(payroll(a), { runId, expectedComputedAt: (await payrollService.getRun(admin, { id: runId })).computedAt })
  // what the last approval does: the loans' ledger, then the run is final
  const approve = async (runId: number, kind: 'REGULAR' | 'SETTLEMENT' = 'REGULAR') => {
    await prisma.$transaction((tx) => loansService.postRun({ id: runId, kind }, SYSTEM_ACTOR, tx))
    await prisma.payrollRun.update({ where: { id: runId }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })
  }
  const linesOf = async (runId: number, employeeId: number) => {
    const person = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: runId, employeeId }, select: { id: true } })
    return (await peopleService.getPerson(payroll(a), { runId, personId: person.id })).pay!
  }
  const approved = (id: number) => prisma.employeeLoan.update({ where: { id }, data: { status: 'APPROVED' } })
  const thisMonth = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1))
  // a calendar day (never a time of day): today by UTC, which is never ahead of the India day the service compares with
  const todayDay = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate()))

  beforeAll(async () => {
    await madeUpSettings(2113, 'ZL')
    await roleComponents()
    await settlementComponents()
    ;({ recovery, disbursal, interest } = await loanComponents())
    for (const key of ['2113-06', '2113-07', '2113-08']) {
      const setup = await payrollService.getSetup(admin, { payMonth: month(key) })
      periods.set(key, { from: setup.attendanceFrom, to: setup.attendanceTo })
    }
    const [ca, cb] = [await createCompany(), await createCompany()]
    a = ca.id
    b = cb.id
    await companiesService.updateCompany({ id: a, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0098765', esicEmployerCode: '99887766554433221' }, 0)
    const plant = (await createPlant(a)).id
    const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 10, pfWage: true }, SYSTEM_ACTOR)).id
    const location = await workLocationIn('ZL')
    const make = async () => {
      const e = await createEmployee({ companyId: a, plantId: plant })
      await prisma.employee.update({ where: { id: e.id }, data: { dateOfBirth: new Date(Date.UTC(2080, 0, 1)), gender: 'MALE', dateOfJoining: new Date(Date.UTC(2020, 0, 1)) } })
      await prisma.$transaction((tx) =>
        employeesService.saveSalary(e.id, { effectiveFrom: new Date(Date.UTC(2021, 0, 1)), annualCtc: 120000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: 10000 }] }, false, SYSTEM_ACTOR, tx),
      )
      await prisma.employeeStatutory.create({ data: { employeeId: e.id, pfApplicable: true, ...by } })
      await placeAt(e.id, location.id)
      const from = periods.get('2113-06')!.from
      await prisma.attendanceDay.createMany({
        data: Array.from({ length: daysIn(from, periods.get('2113-08')!.to) }, (_, i) => ({ employeeId: e.id, date: addDays(from, i), status: 'PRESENT' as const, firstHalf: 'PRESENT' as const, secondHalf: 'PRESENT' as const, autoStatus: 'PRESENT' as const, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by })),
      })
      return e
    }
    const first = await make()
    borrower = first.id
    borrowerCode = first.employeeCode
    const other = await make()
    secondCode = other.employeeCode
    const third = await make()
    stayer = third.id
    stayerCode = third.employeeCode
    const plantB = (await createPlant(b)).id
    const [prep, appr] = [await createEmployee({ companyId: b, plantId: plantB }), await createEmployee({ companyId: b, plantId: plantB })]
    preparer = prep.id
    approver = appr.id
    approverCode = appr.employeeCode
    role = await createRole({ PAYROLL: 'READ', SALARY: 'READ' })
    await giveLogin(approver, [{ roleId: role.id, companyId: a }])
    const appr2 = await createEmployee({ companyId: b, plantId: plantB })
    second = appr2.id
    secondApproverCode = appr2.employeeCode
    await giveLogin(second, [{ roleId: role.id, companyId: a }])
    for (const kind of ['LOAN', 'LOAN_WRITE_OFF', 'PAY_RUN'] as const) await chainsService.saveChain(admin, { kind, companyId: a, steps: [{ approverType: 'ROLE', roleId: role.id }] })
    type = (await loansService.saveType(admin, { name: `Festival advance ${tag}`, method: 'NO_INTEREST', interestRatePercent: 0, minServiceMonths: 6, maxInstalments: 10, maxOpen: 1, maxInstalmentPercentOfGross: 30, recoveryComponentId: recovery, taxableBenefit: false, isActive: true })).id
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(() => prisma.$disconnect())

  it('the types are HR\'s for every company; a loan is asked for within the type\'s settings, in self-service', async () => {
    await expect(loansService.saveType(payroll(a), { name: 'Nope', method: 'NO_INTEREST', interestRatePercent: 0, minServiceMonths: 0, maxInstalments: 1, maxOpen: 1, maxInstalmentPercentOfGross: 10, recoveryComponentId: recovery, taxableBenefit: false, isActive: true })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(loansService.saveType(admin, { name: 'Wrong component', method: 'NO_INTEREST', interestRatePercent: 0, minServiceMonths: 0, maxInstalments: 1, maxOpen: 1, maxInstalmentPercentOfGross: 10, recoveryComponentId: basic, taxableBenefit: false, isActive: true })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    // 12,000 in 3 instalments of 4,000: above 30% of the 10,000 gross
    expect(await loansService.preview(self(borrower), { loanTypeId: type, amount: 12000, instalments: 3 })).toMatchObject({ instalment: 4000, eligible: false })
    await expect(loansService.apply(self(borrower), { loanTypeId: type, amount: 12000, instalments: 3, firstRecoveryMonth: thisMonth, reason: 'Festival' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const asked = await loansService.apply(self(borrower), { loanTypeId: type, amount: 9000, instalments: 3, firstRecoveryMonth: thisMonth, reason: 'Festival' })
    expect(asked).toMatchObject({ status: 'REQUESTED', instalment: 3000, outstanding: 9000, disbursalMode: 'WITH_SALARY', own: true })
    loan = asked.id
    // one of the kind at a time
    await expect(loansService.apply(self(borrower), { loanTypeId: type, amount: 3000, instalments: 3, firstRecoveryMonth: thisMonth, reason: 'Again' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect((await loansService.listMine(self(borrower))).map((l) => l.id)).toEqual([loan])
    // the starting chains shared by every company (the user, 2026-12-03): reporting manager, then HOD - for both kinds
    for (const kind of ['LOAN', 'LOAN_WRITE_OFF'] as const) {
      const shared = await prisma.approvalChain.findFirstOrThrow({ where: { kind, companyId: null }, select: { steps: { orderBy: { stepNo: 'asc' }, select: { approverType: true } } } })
      expect(shared.steps.map((s) => s.approverType)).toEqual(['REPORTING_MANAGER', 'HOD'])
    }
  })

  it('whole-company Payroll sees and manages it; another company sees nothing; nobody manages their own', async () => {
    expect((await loansService.list(payroll(a), { page: 1, pageSize: 50 })).items.map((l) => l.id)).toContain(loan)
    expect((await loansService.list(payroll(b), { page: 1, pageSize: 50 })).items.map((l) => l.id)).not.toContain(loan)
    await expect(loansService.get(payroll(b), { id: loan })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(loansService.get(self(stayer), { id: loan })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(loansService.apply(payroll(b), { loanTypeId: type, amount: 3000, instalments: 3, firstRecoveryMonth: thisMonth, reason: 'For them', employeeCode: secondCode })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    // approved through the approval service: the role's holder sees the loan from the request and decides it
    const requestId = (await loansService.get(payroll(a), { id: loan })).approval!.requestId
    expect(await loansService.getForApproval(approverViewer(), { approvalRequestId: requestId })).toMatchObject({ id: loan, status: 'REQUESTED' })
    expect(await loansService.getForApproval(plainApprover(), { approvalRequestId: requestId })).toMatchObject({ id: loan, canManage: false })
    await expect(loansService.getForApproval(self(stayer), { approvalRequestId: requestId })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await approvalsService.decide(approverViewer(), { id: requestId, approve: true })
    expect(await loansService.get(payroll(a), { id: loan })).toMatchObject({ status: 'APPROVED' })
    await expect(loansService.cancel(payroll(b), { id: loan })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(loansService.cancel(payroll(a, borrower), { id: loan })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('paid out with salary: a line that is never wages, kept for one run; running once the run is approved', async () => {
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
    await prisma.employeeLoan.update({ where: { id: loan }, data: { firstRecoveryMonth: month('2113-07') } })
    const june = await regularRun('2113-06')
    await workOut(june)
    const [mine, other] = [await linesOf(june, borrower), await linesOf(june, stayer)]
    expect(mine.lines!.find((l) => l.component.id === disbursal)).toMatchObject({ amount: 9000 })
    // the same deductions as someone with the same salary and no loan - the pay-out is not wages
    expect(mine.deductions).toBe(other.deductions)
    expect(mine.netPay).toBe(other.netPay! + 9000)
    expect(await loansService.get(payroll(a), { id: loan })).toMatchObject({ status: 'APPROVED', disbursedInRun: { id: june, approved: false } })
    // the run's real last approval writes the loans' side with it
    await sendAndApprove(june)
    expect((await payrollService.getRun(admin, { id: june })).status).toBe('FINALISED')
    expect(await loansService.get(payroll(a), { id: loan })).toMatchObject({ status: 'ACTIVE', outstanding: 9000 })
  })

  it('each month the run takes the instalment unless paused; the ledger is written when the run is approved', async () => {
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
    const july = await regularRun('2113-07')
    // (a pause is for a month still to come - set straight here, as 2113 is far off for the API's "not in the past")
    await prisma.loanPause.create({ data: { loanId: loan, payMonth: month('2113-07'), reason: 'Medical emergency', ...by } })
    await workOut(july)
    expect((await linesOf(july, borrower)).lines!.some((l) => l.component.id === recovery)).toBe(false)
    expect((await loansService.unpause(payroll(a), { id: loan, payMonth: month('2113-07') })).pauses).toEqual([])
    await workOut(july)
    const [mine, other] = [await linesOf(july, borrower), await linesOf(july, stayer)]
    expect(mine.lines!.find((l) => l.component.id === recovery)).toMatchObject({ amount: 3000 })
    expect(mine.netPay).toBe(other.netPay! - 3000)
    // nothing in the ledger until the run is approved
    expect(await loansService.get(payroll(a), { id: loan })).toMatchObject({ outstanding: 9000, repaid: 0 })
    // while the run waits for approval, the loan it takes an instalment of is not touched
    const items = (await checksService.listChecks(payroll(a, preparer), { runId: july })).items.map((i) => ({ personId: i.personId, warning: i.warning }))
    if (items.length) await checksService.acknowledge(payroll(a, preparer), { runId: july, items, comment: 'Made-up check' })
    await inputsService.closeInputs(payroll(a, preparer), { runId: july })
    const sent = await payrollService.sendRun(payroll(a, preparer), { runId: july })
    await expect(loansService.prepay(payroll(a), { id: loan, amount: 1000, recoveredOn: todayDay, reference: 'RCPT-0' })).rejects.toMatchObject({ code: 'CONFLICT' })
    // a write-off may be asked for, but not approved while that run waits; withdrawn, the loan carries on
    const asked = await loansService.writeOff(payroll(a), { id: loan, note: 'Made-up: too early' })
    expect(asked).toMatchObject({ status: 'ACTIVE', writeOff: { reason: 'Made-up: too early', status: 'PENDING' } })
    await expect(approvalsService.decide(approverViewer(), { id: asked.writeOff!.requestId, approve: true })).rejects.toMatchObject({ code: 'CONFLICT' })
    await approvalsService.cancel(payroll(a), { id: asked.writeOff!.requestId, reason: 'Made-up withdrawal' })
    expect(await loansService.get(payroll(a), { id: loan })).toMatchObject({ status: 'ACTIVE', writeOff: null })
    await approvalsService.decide(approverViewer(), { id: sent.approval!.requestId, approve: true })
    const after = await loansService.get(payroll(a), { id: loan })
    expect(after).toMatchObject({ status: 'ACTIVE', outstanding: 6000, repaid: 3000 })
    expect(after.recoveries).toMatchObject([{ kind: 'INSTALMENT', principal: 3000, payMonth: month('2113-07') }])
  })

  it('paid out outside payroll: recorded by HR, then running; paid back early it is closed', async () => {
    const asked = await loansService.apply(payroll(a), { loanTypeId: type, amount: 6000, instalments: 3, firstRecoveryMonth: thisMonth, reason: 'For them', employeeCode: secondCode })
    expect(asked).toMatchObject({ status: 'REQUESTED', own: false })
    await approved(asked.id)
    await expect(loansService.disburse(payroll(a), { id: asked.id, disbursedOn: todayDay, reference: 'UTR-MADE-UP-1' })).rejects.toMatchObject({ code: 'CONFLICT' })
    await loansService.setMode(payroll(a), { id: asked.id, disbursalMode: 'OUTSIDE_PAYROLL' })
    expect(await loansService.disburse(payroll(a), { id: asked.id, disbursedOn: todayDay, reference: 'UTR-MADE-UP-1' })).toMatchObject({ status: 'ACTIVE', disbursementReference: 'UTR-MADE-UP-1' })
    await expect(loansService.prepay(payroll(a), { id: asked.id, amount: 7000, recoveredOn: todayDay, reference: 'RCPT-1' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect(await loansService.prepay(payroll(a), { id: asked.id, amount: 6000, recoveredOn: todayDay, reference: 'RCPT-1' })).toMatchObject({ status: 'CLOSED', outstanding: 0 })
  })

  it('a loan with interest: the run takes the interest on what is owed and the rest as principal; a cheap loan is a taxable benefit', async () => {
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
    const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
    const housing = (await loansService.saveType(admin, { name: `Housing loan ${tag}`, method: 'REDUCING_BALANCE', interestRatePercent: 6, minServiceMonths: 0, maxInstalments: 60, maxOpen: 1, maxInstalmentPercentOfGross: 50, recoveryComponentId: recovery, taxableBenefit: true, isActive: true })).id
    // a loan already running elsewhere, brought over as it stands: 24,000 at 6%, 2,066 a month
    const brought = await loansService.bringOver(payroll(a), { employeeCode: stayerCode, loanTypeId: housing, amount: 24000, instalments: 12, instalment: 2066, interestRatePercent: 6, alreadyRepaid: 0, repaidUpTo: new Date(Date.UTC(2020, 5, 1)), firstRecoveryMonth: month('2113-08'), sourceReference: `SAP-${tag}`, reason: 'Made-up loan from the old system' })
    expect(brought).toMatchObject({ status: 'ACTIVE', outstanding: 24000 })
    await expect(loansService.bringOver(payroll(a), { employeeCode: stayerCode, loanTypeId: housing, amount: 24000, instalments: 12, instalment: 2066, interestRatePercent: 6, alreadyRepaid: 0, repaidUpTo: new Date(Date.UTC(2020, 5, 1)), firstRecoveryMonth: month('2113-08'), sourceReference: `SAP-${tag}`, reason: 'Twice' })).rejects.toMatchObject({ code: 'CONFLICT' })
    // (the borrower leaves 10 days into August's pay period and is settled apart - the regular run leaves them out)
    await prisma.employee.update({ where: { id: borrower }, data: { dateOfLeaving: addDays(periods.get('2113-08')!.from, 9) } })
    settlementRun = (await settlementsService.createSettlement(payroll(a), { employeeId: borrower })).id
    const august = await regularRun('2113-08')
    await workOut(august)
    const pay = await linesOf(august, stayer)
    // 6% a year on 24,000 = 120 this month; the rest of the 2,066 is principal
    expect(pay.lines!.find((l) => l.component.id === interest)).toMatchObject({ amount: 120 })
    expect(pay.lines!.find((l) => l.component.id === recovery)).toMatchObject({ amount: 1946 })
    // the benefit (made-up benchmark 12%, exemption 20,000): 24,000 x (12 - 6)% / 12 = 120 - kept on the principal line
    const line = await prisma.payrollRunLine.findFirstOrThrow({ where: { loanId: brought.id, salaryComponentId: recovery, runEmployee: { payrollRunId: august } }, select: { base: true } })
    expect(line.base?.toNumber()).toBe(120)
    await sendAndApprove(august)
    expect(await loansService.get(payroll(a), { id: brought.id })).toMatchObject({ outstanding: 24000 - 1946, interestPaid: 120 })
  })

  it('a leaver\'s balance is taken by the settlement within half of the wages - the rest stays owed on the loan', async () => {
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
    // the borrower left 10 days into August's pay period, still owing 6,000
    const run = settlementRun
    const person = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: run, employeeId: borrower } })
    const noticeRecovery = (await settlementComponents()).get('NOTICE_RECOVERY')!
    await inputsService.createInput(payroll(a), { runId: run, personId: person.id, salaryComponentId: noticeRecovery, amount: 5000, note: 'Unserved notice' })
    await workOut(run)
    const pay = await linesOf(run, borrower)
    const earned = pay.lines!.find((l) => l.component.id === basic)!.amount
    const taken = pay.lines!.find((l) => l.component.id === recovery)!.amount
    const otherDeductions = pay.deductions! - taken
    // half of the wages less the other deductions - less than the 6,000 owed
    expect(taken).toBe(earned / 2 - otherDeductions)
    expect(taken).toBeLessThan(6000)
    expect((await settlementsService.getSettlement(payroll(a), { runId: run })).items.find((line) => line.role === 'NOTICE_RECOVERY')).toMatchObject({ typed: 5000, worked: 0, owed: 5000 })
    await approve(run, 'SETTLEMENT')
    const after = await loansService.get(payroll(a), { id: loan })
    expect(after).toMatchObject({ status: 'ACTIVE', outstanding: 6000 - taken, employee: { employeeCode: borrowerCode } })
    expect(after.recoveries.at(-1)).toMatchObject({ kind: 'SETTLEMENT', principal: taken })
    // HR asks to give up the rest, with the reason: it goes for approval (its own chain) - never one's own, one at a time
    await expect(loansService.writeOff(payroll(a, borrower), { id: loan, note: 'My own' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(loansService.writeOff(payroll(b), { id: loan, note: 'Not mine to see' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const pending = await loansService.writeOff(payroll(a), { id: loan, note: 'Left - not recoverable' })
    expect(pending).toMatchObject({ status: 'ACTIVE', outstanding: 6000 - taken, writeOff: { status: 'PENDING' } })
    await expect(loansService.writeOff(payroll(a), { id: loan, note: 'Again' })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await loansService.getForApproval(approverViewer(), { approvalRequestId: pending.writeOff!.requestId })).toMatchObject({ id: loan })
    // the people deciding a write-off see the loan too, without Payroll access (a manager, an HOD)
    expect(await loansService.getForApproval(plainApprover(), { approvalRequestId: pending.writeOff!.requestId })).toMatchObject({ id: loan, canManage: false })
    await approvalsService.decide(approverViewer(), { id: pending.writeOff!.requestId, approve: true })
    const written = await loansService.get(payroll(a), { id: loan })
    expect(written).toMatchObject({ status: 'WRITTEN_OFF', outstanding: 0 })
    expect(written.recoveries.at(-1)).toMatchObject({ kind: 'WRITE_OFF', principal: 6000 - taken, note: 'Left - not recoverable' })
  })
})
