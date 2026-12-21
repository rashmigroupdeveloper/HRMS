import { createRouterClient } from '@orpc/server'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Context } from '#core/rpc/procedures'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { letterTemplatesService } from '#modules/letter-templates'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import { fromPaise, toPaise } from '#shared/utils/money'
import * as arrearsService from '../src/modules/payroll/arrears/arrears.service.js'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as depositsService from '../src/modules/payroll/deposits/deposits.service.js'
import { nearestRupee } from '../src/modules/payroll/calculation/calculation.service.js'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import { paymentsRouter } from '../src/modules/payroll/payments/payments.router.js'
import * as peopleService from '../src/modules/payroll/people/people.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import * as settlementsService from '../src/modules/payroll/settlements/settlements.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, settlementComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// Payroll stage 7, the final settlement (approved by the user 2026-11-29): a leaver's own run pays their last salary up to
// the leaving date - from their days before the month is locked - and the leaving items HR types; the month's regular run
// leaves them out; the notice recovery uses what remains of the statutory deduction cap, the rest shown as owed; it waits for
// clearance; approved, it counts for its leaver alone in later arrears; a leaver whose regular month was already approved is
// settled in the next month without salary days. Made-up rates from 2111, made-up State ZT, runs of June - August 2111.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)

describe('Payroll stage 7: the final settlement', () => {
  let a: number, b: number, plantA: number, basic: number
  let leaver: number, stayer: number, mover: number, early: number
  let leaverCode: string
  let june: number, july: number, settlement: number
  let items: Map<string, number>, employeePfId: number, employeeEsiId: number
  const periods = new Map<string, { from: Date; to: Date }>()
  const payroll = (companyId: number) => userWith({ id: 0, employeeCode: 'PAYTEST' }, [{ access: { PAYROLL: 'WRITE', SALARY: 'READ' }, rows: [row(companyId, null, null, 'WRITE')] }])
  const desk = (companyId: number, plantId: number | null = null) => {
    const viewer = userWith({ id: 0, employeeCode: 'PAYDESK' }, [{ access: { PAYROLL_PAYMENTS: 'WRITE' }, rows: [row(companyId, plantId, null)] }])
    return createRouterClient(paymentsRouter, {
      context: (): Context => ({ headers: {}, clientIp: null, getCurrentUser: async () => viewer, getCurrentCandidate: async () => null }),
    })
  }
  const owed = { page: 1, pageSize: 50 }
  // the attendance lock: every period locked long ago, or one left open
  const lockedExcept = (open?: string) =>
    vi.spyOn(attendanceService, 'payrollLockOf').mockImplementation(async (from: Date) => ({ locked: !open || from.getTime() !== periods.get(open)!.from.getTime(), lockedAt: new Date(Date.UTC(2000, 0, 1)) }))
  const regularRun = async (key: string) => {
    const period = periods.get(key)!
    return (await payrollService.createRun(payroll(a), { companyId: a, payMonth: month(key), expectedAttendanceFrom: period.from, expectedAttendanceTo: period.to })).id
  }
  const workOut = async (runId: number) => calculationService.compute(payroll(a), { runId, expectedComputedAt: (await payrollService.getRun(admin, { id: runId })).computedAt })
  const approve = (runId: number) => prisma.payrollRun.update({ where: { id: runId }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })
  const membersOf = async (runId: number) => (await prisma.payrollRunEmployee.findMany({ where: { payrollRunId: runId }, select: { employeeId: true } })).map((m) => m.employeeId)
  const personIn = async (runId: number, employeeId: number) => (await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: runId, employeeId }, select: { id: true } })).id
  const leaves = (employeeId: number, day: Date) => prisma.employee.update({ where: { id: employeeId }, data: { dateOfLeaving: day } })

  beforeAll(async () => {
    await madeUpSettings(2111, 'ZT')
    const roles = await roleComponents()
    employeePfId = roles.get('PF_EMPLOYEE')!
    employeeEsiId = roles.get('ESIC_EMPLOYEE')!
    items = new Map([...(await settlementComponents())].map(([role, id]) => [role as string, id]))
    for (const key of ['2111-06', '2111-07', '2111-08']) {
      const setup = await payrollService.getSetup(admin, { payMonth: month(key) })
      periods.set(key, { from: setup.attendanceFrom, to: setup.attendanceTo })
    }
    const [ca, cb] = [await createCompany(), await createCompany()]
    a = ca.id
    b = cb.id
    await companiesService.updateCompany({ id: a, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0054321', esicEmployerCode: '76543210987654321' }, 0)
    plantA = (await createPlant(a)).id
    const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', displayOrder: 10, pfWage: true, wageClassification: 'WAGE' }, SYSTEM_ACTOR)).id
    const location = await workLocationIn('ZT')
    const make = async () => {
      const e = await createEmployee({ companyId: a, plantId: plantA })
      await prisma.employee.update({ where: { id: e.id }, data: { dateOfBirth: new Date(Date.UTC(2080, 0, 1)), gender: 'MALE', dateOfJoining: new Date(Date.UTC(2105, 3, 1)) } })
      await prisma.$transaction((tx) =>
        employeesService.saveSalary(e.id, { salaryStructureId: null, effectiveFrom: new Date(Date.UTC(2026, 0, 1)), annualCtc: 96000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: 8000 }] }, false, SYSTEM_ACTOR, tx),
      )
      await prisma.employeeStatutory.create({ data: { employeeId: e.id, pfApplicable: true, ...by } })
      await placeAt(e.id, location.id)
      const from = periods.get('2111-06')!.from
      await prisma.attendanceDay.createMany({
        data: Array.from({ length: daysIn(from, periods.get('2111-08')!.to) }, (_, i) => ({ employeeId: e.id, date: addDays(from, i), status: 'PRESENT' as const, firstHalf: 'PRESENT' as const, secondHalf: 'PRESENT' as const, autoStatus: 'PRESENT' as const, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by })),
      })
      return e
    }
    const l = await make()
    leaver = l.id
    leaverCode = l.employeeCode
    stayer = (await make()).id
    mover = (await make()).id
    early = (await make()).id
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(() => prisma.$disconnect())

  it('a leaving item fits its kind: earnings paid, the notice recovery a deduction, all typed on the settlement', async () => {
    const tag = Math.random().toString(36).slice(2, 7)
    await expect(salaryComponentsService.createSalaryComponent({ name: `Wrong ${tag}`, kind: 'DEDUCTION', displayOrder: 1, enteredMonthly: true, settlementRole: 'GRATUITY' }, SYSTEM_ACTOR)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await expect(salaryComponentsService.createSalaryComponent({ name: `Wrong2 ${tag}`, kind: 'EARNING', displayOrder: 1, settlementRole: 'NOTICE_PAY' }, SYSTEM_ACTOR)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('June approved with a leaver in it: their settlement goes into July, without salary days, for the leaving items', async () => {
    lockedExcept()
    await leaves(early, addDays(periods.get('2111-06')!.from, 5))
    june = await regularRun('2111-06')
    expect(await membersOf(june)).toContain(early)
    await workOut(june)
    await approve(june)

    const run = (await settlementsService.createSettlement(payroll(a), { employeeId: early })).id
    const created = await payrollService.getRun(admin, { id: run })
    expect(created).toMatchObject({ kind: 'SETTLEMENT', payMonth: month('2111-07'), settlement: { leavingDate: addDays(periods.get('2111-06')!.from, 5) } })
    const person = await personIn(run, early)
    await inputsService.createInput(payroll(a), { runId: run, personId: person, salaryComponentId: items.get('LEAVE_ENCASHMENT')!, amount: 3000, note: 'Earned leave encashed' })
    await workOut(run)
    const view = await peopleService.getPerson(payroll(a), { runId: run, personId: person })
    expect(view.segments).toEqual([])
    // only the encashment - no salary, no PF on it (made-up: not PF or ESI wages, not taxable)
    expect(view.pay).toMatchObject({ status: 'WORKED_OUT', earnedGross: 3000, netPay: 3000 })
    expect((await settlementsService.getSettlement(payroll(a), { runId: run })).salaryDays).toBe(0)
    const tracker = await desk(a).owed({ ...owed, runId: run })
    expect(tracker.pendingSettlements.items[0]).toMatchObject({ leavingDate: addDays(periods.get('2111-06')!.from, 5), status: 'CLEARANCE_PENDING' })
    expect(tracker.pendingSettlements.items[0]!.dueOn!.getTime()).toBeLessThan(periods.get('2111-07')!.from.getTime())
    expect(tracker.items).toEqual([])
    const earlyPersonId = await personIn(june, early)
    const junePay = (await desk(a).owed({ ...owed, runId: june })).items.find((p) => p.personId === earlyPersonId)
    expect(junePay).toMatchObject({ leavingDate: tracker.pendingSettlements.items[0]!.leavingDate, dueOn: tracker.pendingSettlements.items[0]!.dueOn })
  })

  it('lists the leaver, settles them in the leaving month and takes them out of its regular draft; another company sees nothing', async () => {
    lockedExcept('2111-07')
    const leftOn = addDays(periods.get('2111-07')!.from, 9)
    await leaves(leaver, leftOn)
    await leaves(mover, addDays(periods.get('2111-07')!.from, 12))
    july = await regularRun('2111-07')
    expect(await membersOf(july)).toEqual(expect.arrayContaining([leaver, mover, stayer]))

    const leavers = await settlementsService.listLeavers(payroll(a), {})
    expect(leavers.items.map((l) => l.employeeId)).toEqual(expect.arrayContaining([leaver, mover]))
    // (early's leaving is being settled already)
    expect(leavers.items.some((l) => l.employeeId === early)).toBe(false)
    expect((await settlementsService.listLeavers(payroll(b), {})).items.some((l) => l.employeeId === leaver)).toBe(false)
    await expect(settlementsService.createSettlement(payroll(b), { employeeId: leaver })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    settlement = (await settlementsService.createSettlement(payroll(a), { employeeId: leaver })).id
    await expect(settlementsService.createSettlement(payroll(a), { employeeId: leaver })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await payrollService.getRun(admin, { id: settlement })).toMatchObject({ kind: 'SETTLEMENT', payMonth: month('2111-07'), people: 1 })
    expect(await membersOf(july)).not.toContain(leaver)
    await expect(settlementsService.getSettlement(payroll(b), { runId: settlement })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    // a regular run is not a settlement
    await expect(settlementsService.getSettlement(payroll(a), { runId: july })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('shows final wages during clearance and counts the employee’s actual working days after exit', async () => {
    const leftOn = addDays(periods.get('2111-07')!.from, 9)
    const tag = Math.random().toString(36).slice(2, 7)
    const shift = await prisma.shift.findFirstOrThrow()
    const pattern = await prisma.rosterPattern.create({
      data: { name: `Final wage test ${tag}`, ...by, versions: { create: { effectiveFrom: leftOn, days: [shift.id, shift.id, shift.id, shift.id, shift.id, 0, 0], ...by } } },
    })
    // The leaving day is day five. The next two days are weekly offs, then a full holiday and a published off day.
    await prisma.shiftAssignment.create({ data: { employeeId: leaver, patternId: pattern.id, effectiveFrom: leftOn, patternDay: 5, ...by } })
    const list = await prisma.holidayList.create({ data: { name: `Final wage list ${tag}`, companyId: a, ...by } })
    const category = await prisma.holidayCategory.create({ data: { name: `Final wage category ${tag}`, ...by } })
    await prisma.employeeHolidayList.create({ data: { employeeId: leaver, holidayListId: list.id, effectiveFrom: leftOn, ...by } })
    for (const holiday of [{ offset: 3, portion: 'FULL_DAY' }, { offset: 5, portion: 'SECOND_HALF' }] as const) {
      await prisma.holiday.create({ data: { date: addDays(leftOn, holiday.offset), name: 'Synthetic holiday', categoryId: category.id, portion: holiday.portion, lists: { create: { holidayListId: list.id, ...by } }, ...by } })
    }
    await prisma.rosterEntry.create({ data: { employeeId: leaver, date: addDays(leftOn, 4), shiftId: null, publishedAt: new Date(), publishedById: SYSTEM_ACTOR, ...by } })
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(addDays(leftOn, 8))
      const list = await desk(a).owed({ ...owed, runId: settlement, search: leaverCode })
      const [pending] = list.pendingSettlements.items
      expect(pending).toMatchObject({ leavingDate: leftOn, dueOn: addDays(leftOn, 6), daysOverdue: 2, status: 'CLEARANCE_PENDING' })
      expect(pending).not.toHaveProperty('amount')
      expect(list.owed).toEqual({ count: 0, amount: 0 })
    } finally { vi.useRealTimers() }
    const personId = await personIn(settlement, leaver)
    await expect(desk(a).createBatch({ companyId: a, method: 'CASH', personIds: [personId] })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await desk(b).owed({ ...owed, runId: settlement })).pendingSettlements.total).toBe(0)
    expect((await desk(a, plantA).owed({ ...owed, runId: settlement })).pendingSettlements.total).toBe(0)
  })

  it('a changed leaving date is settled again: worked out it is refused; removed, the regular draft takes the leaver back', async () => {
    lockedExcept('2111-07')
    const run = (await settlementsService.createSettlement(payroll(a), { employeeId: mover })).id
    expect(await membersOf(july)).not.toContain(mover)
    const corrected = addDays(periods.get('2111-07')!.from, 14)
    await leaves(mover, corrected)
    expect((await desk(a).owed({ ...owed, runId: run })).pendingSettlements.items[0]).toMatchObject({ leavingDate: corrected, status: 'NOT_PREPARED' })
    await expect(workOut(run)).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await payrollService.getRun(admin, { id: run })).blockers).toEqual(expect.arrayContaining([expect.stringContaining('leaving date changed')]))
    await expect(settlementsService.removeSettlement(payroll(b), { runId: run })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await settlementsService.removeSettlement(payroll(a), { runId: run })).toMatchObject({ removed: true, regularRunRefreshed: true })
    expect(await prisma.payrollRun.findUnique({ where: { id: run } })).toBeNull()
    expect(await membersOf(july)).toContain(mover)
  })

  it('works out the last salary before the month is locked, caps notice recovery after statutory deductions, protects gratuity, and waits for clearance', async () => {
    lockedExcept('2111-07')
    // the regular run still needs the lock
    await expect(workOut(july)).rejects.toMatchObject({ code: 'CONFLICT' })
    const person = await personIn(settlement, leaver)
    await inputsService.createInput(payroll(a), { runId: settlement, personId: person, salaryComponentId: items.get('GRATUITY')!, amount: 20000, note: 'Gratuity as HR worked it out' })
    await inputsService.createInput(payroll(a), { runId: settlement, personId: person, salaryComponentId: items.get('NOTICE_RECOVERY')!, amount: 50000, note: 'Notice not served' })
    await workOut(settlement)

    const period = periods.get('2111-07')!
    const salaryDays = daysIn(period.from, addDays(period.from, 9))
    const view = await peopleService.getPerson(payroll(a), { runId: settlement, personId: person })
    expect(view.pay!.status).toBe('WORKED_OUT')
    expect(view.pay!.lines!.find((l) => l.component.id === basic)!.amount).toBe(nearestRupee(toPaise(8000) * 2 * salaryDays, 2 * daysIn(period.from, period.to)))
    const wages = view.pay!.lines!.find((line) => line.component.id === basic)!.amount
    const allowed = fromPaise(Math.floor(toPaise(wages) / 2))
    expect(view.pay).toMatchObject({ deductions: allowed, netPay: 20000 + wages - allowed })
    const facts = await settlementsService.getSettlement(payroll(a), { runId: settlement })
    const recovery = facts.items.find((i) => i.role === 'NOTICE_RECOVERY')!
    expect(recovery.typed).toBe(50000)
    expect(recovery.worked! + recovery.owed!).toBe(50000)
    const employeePf = view.pay!.lines!.find((line) => line.component.id === employeePfId)!.amount
    const employeeEsi = view.pay!.lines!.find((line) => line.component.id === employeeEsiId)!.amount
    expect(recovery.worked).toBe(allowed - employeePf - employeeEsi)
    expect(facts).toMatchObject({ employee: { employeeCode: leaverCode }, salaryDays, service: { years: 6 }, leavingDateChanged: false, clearance: null })

    // not sent before clearance; recorded, the blocker goes (the inputs closed first - sending needs it, 2026-12-09)
    await inputsService.closeInputs(payroll(a), { runId: settlement })
    expect((await payrollService.getRun(admin, { id: settlement })).blockers).toEqual(expect.arrayContaining([expect.stringContaining('clearance')]))
    await expect(payrollService.sendRun(payroll(a), { runId: settlement })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('clearance') })
    const saved = await settlementsService.updateSettlement(payroll(a), { runId: settlement, noticeDaysShort: 60, clearance: { note: 'Laptop and ID card returned' }, expectedUpdatedAt: facts.updatedAt })
    expect(saved).toMatchObject({ notice: { daysShort: 60 }, clearance: { note: 'Laptop and ID card returned' } })
    await expect(settlementsService.updateSettlement(payroll(a), { runId: settlement, noticeDaysShort: 30, clearance: null, expectedUpdatedAt: facts.updatedAt })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await payrollService.getRun(admin, { id: settlement })).blockers.some((b) => b.includes('clearance'))).toBe(false)
    expect((await desk(a).owed({ ...owed, runId: settlement })).pendingSettlements.items[0]).toMatchObject({
      status: 'APPROVAL_PENDING', dueOn: addDays(periods.get('2111-07')!.from, 15),
    })
  })

  it('approved with the regular run of its month, the month is deposited as one: the due adds both, the leaver waits for the whole month', async () => {
    await approve(settlement)
    lockedExcept()
    await workOut(july)
    await approve(july)
    const deposits = userWith({ id: 0, employeeCode: 'DEPTEST' }, [{ access: { STATUTORY_DEPOSITS: 'READ' }, rows: [row(a, null, null, 'READ')] }])
    const pfLine = async () => (await depositsService.listDeposits(deposits, { companyId: a, show: 'ALL', page: 1, pageSize: 50 })).items.find((l) => l.scheme === 'PF' && l.payMonth.getTime() === month('2111-07').getTime())!
    const pfOf = async (runIds: number[]) => (await prisma.payrollRunLine.aggregate({ where: { runEmployee: { payrollRunId: { in: runIds } }, statutoryRole: { in: ['PF_EMPLOYEE', 'PF_EMPLOYER', 'EPS', 'EDLI'] } }, _sum: { amount: true } }))._sum.amount!.toNumber()
    const line = await pfLine()
    expect(line.due).toBe(await pfOf([july, settlement]))
    // the leaver in the settlement, the stayer and the mover in the regular run
    expect(line.people).toBe(3)
    // "payslips released" only once every run of the month has them
    expect(line.payslipsReleased).toBe(false)
    const body = { type: 'doc', content: [{ type: 'letterBlock', attrs: { name: 'pay_table' } }] }
    const payslipTemplateId = (await letterTemplatesService.createTemplate({ kind: 'PAYSLIP', name: `Settlement test ${Math.random().toString(36).slice(2, 7)}`, body }, SYSTEM_ACTOR)).id
    const released = { payslipTemplateId, payslipsReleasedAt: new Date(), payslipsReleasedById: SYSTEM_ACTOR }
    await prisma.payrollRun.update({ where: { id: settlement }, data: released })
    expect((await pfLine()).payslipsReleased).toBe(false)
    await prisma.payrollRun.update({ where: { id: july }, data: released })
    expect((await pfLine()).payslipsReleased).toBe(true)
    // a challan paid for exactly the settlement's amount: the month is short - so the leaver's PF is not deposited yet either
    // (their own run alone would look paid in full)
    await prisma.statutoryDeposit.create({ data: { companyId: a, scheme: 'PF', payMonth: month('2111-07'), reference: 'MADE-UP-ECR-1', filedOn: new Date(Date.UTC(2111, 7, 10)), contributions: await pfOf([settlement]), paidOn: new Date(Date.UTC(2111, 7, 12)), paymentReference: 'MADE-UP-CHALLAN-1', paidAt: new Date(), paidById: SYSTEM_ACTOR, ...by } })
    expect((await pfLine()).state).toBe('SHORT')
    const own = await depositsService.listMine(userWith({ id: leaver, employeeCode: leaverCode }, []))
    expect(own.find((m) => m.payMonth.getTime() === month('2111-07').getTime())!.schemes.find((s) => s.scheme === 'PF')).toMatchObject({ deposited: false })
  })

  it('approved, it counts for its leaver alone in the next arrears: a later attendance correction is listed as overpaid', async () => {
    // July locked after the settlement took the leaver's days: compared again - nothing changed, nothing listed
    vi.restoreAllMocks()
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date() })
    const august = await regularRun('2111-08')
    await workOut(august)
    const quiet = await arrearsService.listArrears(payroll(a), { runId: august })
    expect(quiet.people).toEqual([])
    expect(quiet.notes.filter((n) => n.employee?.employeeCode === leaverCode)).toEqual([])
    // a day of the leaver's corrected to absent after the settlement: overpaid, listed - never paid to anyone, never deducted
    await prisma.attendanceDay.updateMany({ where: { employeeId: leaver, date: periods.get('2111-07')!.from }, data: { status: 'ABSENT', firstHalf: 'ABSENT', secondHalf: 'ABSENT' } })
    await workOut(august)
    const listed = await arrearsService.listArrears(payroll(a), { runId: august })
    expect(listed.people).toEqual([])
    expect(listed.notes.map((n) => [n.employee?.employeeCode, n.reason, n.forMonth])).toEqual([[leaverCode, 'OVERPAID', month('2111-07')]])
  })
  it('retains the same deadline after approval, then removes it once the final wages are paid', async () => {
    const deskA = desk(a)
    const leftOn = addDays(periods.get('2111-07')!.from, 9)
    const report = () => deskA.owed({ ...owed, runId: settlement })
    const approved = await report()
    expect(approved.pendingSettlements.total).toBe(0)
    expect(approved.items).toEqual([expect.objectContaining({ employeeCode: leaverCode, leavingDate: leftOn, dueOn: addDays(leftOn, 6) })])
    const { personId } = approved.items[0]!
    const batch = await deskA.createBatch({ companyId: a, method: 'CASH', personIds: [personId] })
    await deskA.sendBatch(batch)
    expect((await report()).items[0]).toMatchObject({ state: 'IN_BATCH', dueOn: addDays(leftOn, 6) })
    await deskA.markPaid({ batchId: batch.id, paidOn: new Date(), reference: 'Synthetic final wage payment' })
    expect(await report()).toMatchObject({ items: [], pendingSettlements: { total: 0 } })
  })

  it('tracks an approved exit before Payroll makes its settlement', async () => {
    const exitDate = addDays(periods.get('2111-08')!.from, 3)
    const employee = await createEmployee({ companyId: a, plantId: plantA })
    const exit = await prisma.separationCase.create({
      data: { employeeId: employee.id, companyId: a, kind: 'RESIGNATION', state: 'APPROVED', reason: 'Private synthetic reason',
        filedOn: addDays(exitDate, -30), requestedLwd: exitDate, approvedLwd: exitDate, ...by },
    })
    const report = () => desk(a).owed({ ...owed, companyId: a, search: employee.employeeCode })
    expect((await report()).pendingSettlements.items).toEqual([expect.objectContaining({ leavingDate: exitDate, dueOn: expect.any(Date), status: 'CLEARANCE_PENDING' })])
    expect(JSON.stringify(await report())).not.toContain('Private synthetic reason')
    await prisma.separationCase.update({ where: { id: exit.id }, data: { state: 'EXITED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })
    expect((await report()).pendingSettlements.items[0]!.status).toBe('NOT_PREPARED')
  })

})
