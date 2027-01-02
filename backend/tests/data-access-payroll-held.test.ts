import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { encrypt, fingerprint } from '#core/crypto/encryption'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { letterTemplatesService } from '#modules/letter-templates'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import * as arrearsService from '../src/modules/payroll/arrears/arrears.service.js'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as checksService from '../src/modules/payroll/checks/checks.service.js'
import * as depositsService from '../src/modules/payroll/deposits/deposits.service.js'
import * as heldService from '../src/modules/payroll/held/held.service.js'
import * as monthCloseService from '../src/modules/payroll/month-close/month-close.service.js'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import * as outsideService from '../src/modules/payroll/outside/outside.service.js'
import * as paymentsService from '../src/modules/payroll/payments/payments.service.js'
import * as payslipsService from '../src/modules/payroll/payslips/payslips.service.js'
import * as peopleService from '../src/modules/payroll/people/people.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import * as plantReportService from '../src/modules/payroll/plant-report/plant-report.service.js'
import * as settlementsService from '../src/modules/payroll/settlements/settlements.service.js'
import * as taxDeclarationsService from '../src/modules/payroll/tax-declarations/tax-declarations.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, settlementComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// Salaries HR holds back (the user, 2026-12-31): HR holds someone's payment or their whole salary in a draft and the rest
// of the company goes on; whoever is held stays held in the months after until HR releases them; a whole salary held back is
// paid once - as arrears by the next month's run once released, in a run of its own ("Pay now"), or by the final settlement.
// Made-up rates from 2136 (a flat 10% tax), made-up State ZH. Made-up data only.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)
const KEYS = ['2136-06', '2136-07', '2136-08', '2136-09']
const PAY = 60_000
type Person = { id: number; employeeCode: string }

describe('Salaries HR holds back', () => {
  let a: number, b: number, basic: number, bonus: number
  // stays: never held; later: held in June, released in July; broken: no salary in June, held so the month can go, then paid
  // on their own; paid: only the payment held; leaver: held, then settled
  let stays: Person, later: Person, broken: Person, paid: Person, leaver: Person, onlyOne: Person
  let approver: Person, role: { id: number; name: string }
  let june: number, july: number, august: number
  const periods = new Map<string, { from: Date; to: Date }>()

  const hr = (companyId = a, id = 0, level: 'READ' | 'WRITE' = 'WRITE') => userWith({ id, employeeCode: 'HELDTEST' }, [{ access: { PAYROLL: level, SALARY: 'READ' }, rows: [row(companyId, null, null, level)] }])
  const desk = (companyId = a) => userWith({ id: 0, employeeCode: 'PAYDESK' }, [{ access: { PAYROLL_PAYMENTS: 'WRITE' }, rows: [row(companyId, null, null, 'WRITE')] }])
  const approverViewer = () => ({ ...userWith(approver, [{ access: { PAYROLL: 'READ', SALARY: 'READ' }, rows: [row(null, null, null, 'WRITE')] }]), activeRoleId: role.id })
  const locked = () => vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
  const runOf = async (key: string, companyId = a) =>
    (await payrollService.createRun(hr(companyId), { companyId, kind: 'REGULAR', payMonth: month(key), expectedAttendanceFrom: periods.get(key)!.from, expectedAttendanceTo: periods.get(key)!.to })).id
  const run = (id: number) => payrollService.getRun(hr(), { id })
  const workOut = async (runId: number) => calculationService.compute(admin, { runId, expectedComputedAt: (await payrollService.getRun(admin, { id: runId })).computedAt })
  const approve = (runId: number) => prisma.payrollRun.update({ where: { id: runId }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })
  const personIn = async (runId: number, e: Person) => (await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: runId, employeeId: e.id }, select: { id: true } })).id
  const holdIn = async (runId: number, e: Person) => (await peopleService.getPerson(hr(), { runId, personId: await personIn(runId, e) })).hold
  const payOf = async (runId: number, e: Person) => (await peopleService.getPerson(hr(), { runId, personId: await personIn(runId, e) })).pay
  const hold = async (runId: number, e: Person, what: 'SALARY' | 'PAYMENT', reason: string) => peopleService.holdPerson(hr(), { runId, personId: await personIn(runId, e), what, reason })
  const release = async (runId: number, e: Person) => peopleService.releaseHolds(hr(), { runId, personIds: [await personIn(runId, e)] })
  // the months a run pays someone as arrears, with the earnings of each
  const arrearsOf = async (runId: number, e: Person) => {
    const p = (await arrearsService.listArrears(hr(), { runId })).people.find((x) => x.employeeCode === e.employeeCode)
    return (p?.months ?? []).map((m) => ({ payMonth: m.payMonth, earned: m.lines.filter((l) => l.kind === 'EARNING').reduce((s, l) => s + (l.amount ?? 0), 0) }))
  }
  const heldList = async (viewer = hr()) => (await heldService.listHeld(viewer, {})).items
  const giveSalary = (e: Person) =>
    prisma.$transaction((tx) =>
      employeesService.saveSalary(e.id, { salaryStructureId: null, effectiveFrom: new Date(Date.UTC(2136, 0, 1)), annualCtc: PAY * 12, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: PAY }] }, false, SYSTEM_ACTOR, tx),
    )
  async function acknowledgeAll(runId: number) {
    const items = (await checksService.listChecks(hr(), { runId })).items.filter((i) => !i.acknowledgement).map((i) => ({ personId: i.personId, warning: i.warning }))
    if (items.length) await checksService.acknowledge(hr(), { runId, items, comment: 'Checked - made up' })
  }
  // closed, checked, sent and approved the real way
  async function sendAndApprove(runId: number) {
    if (!(await run(runId)).inputsClosedAt) await inputsService.closeInputs(hr(), { runId })
    await workOut(runId)
    await acknowledgeAll(runId)
    const sent = await payrollService.sendRun(hr(), { runId })
    const request = await approvalsService.getRequest(approverViewer(), sent.approval!.requestId)
    await approvalsService.decide(approverViewer(), { id: sent.approval!.requestId, approve: true })
    return request.summary
  }

  beforeAll(async () => {
    await madeUpSettings(2136, 'ZH', { taxRatePercent: 10 })
    await roleComponents()
    await settlementComponents()
    for (const key of KEYS) {
      const setup = await payrollService.getSetup(admin, { payMonth: month(key) })
      periods.set(key, { from: setup.attendanceFrom, to: setup.attendanceTo })
    }
    a = (await createCompany()).id
    b = (await createCompany()).id
    const elsewhere = (await createCompany()).id
    for (const [id, pf, esic] of [[a, 'WBCAL0013600', '13600678901234567'], [b, 'WBCAL0013601', '13601678901234567']] as const) {
      await companiesService.updateCompany({ id, isIndiaPayroll: true, pfEstablishmentCode: pf, esicEmployerCode: esic }, 0)
    }
    const [plantA, plantB, plantC] = [(await createPlant(a)).id, (await createPlant(b)).id, (await createPlant(elsewhere)).id]
    const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 10, pfWage: true, taxable: true }, SYSTEM_ACTOR)).id
    bonus = (await salaryComponentsService.createSalaryComponent({ name: `Bonus ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 20, enteredMonthly: true, taxable: true }, SYSTEM_ACTOR)).id
    const location = await workLocationIn('ZH')
    const make = async (companyId: number, plantId: number, salary = true): Promise<Person> => {
      const e = await createEmployee({ companyId, plantId })
      await prisma.employee.update({ where: { id: e.id }, data: { dateOfBirth: new Date(Date.UTC(2100, 0, 1)), gender: 'MALE', dateOfJoining: new Date(Date.UTC(2136, 0, 1)) } })
      await prisma.employeeStatutory.create({ data: { employeeId: e.id, pfApplicable: true, ...by } })
      const pan = `ABCDE${String(Math.floor(1000 + Math.random() * 9000))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`
      await prisma.employeeIdentityDocument.create({ data: { employeeId: e.id, type: 'PAN', numberEncrypted: encrypt(pan), numberLast4: pan.slice(-4), numberHash: fingerprint(`${pan}${e.id}`), ...by } })
      if (salary) await giveSalary(e)
      await placeAt(e.id, location.id)
      const from = periods.get(KEYS[0]!)!.from
      await prisma.attendanceDay.createMany({
        data: Array.from({ length: daysIn(from, periods.get(KEYS.at(-1)!)!.to) }, (_, i) => ({ employeeId: e.id, date: addDays(from, i), status: 'PRESENT' as const, firstHalf: 'PRESENT' as const, secondHalf: 'PRESENT' as const, autoStatus: 'PRESENT' as const, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by })),
      })
      return e
    }
    stays = await make(a, plantA)
    later = await make(a, plantA)
    broken = await make(a, plantA, false)
    paid = await make(a, plantA)
    leaver = await make(a, plantA)
    onlyOne = await make(b, plantB)
    approver = await createEmployee({ companyId: elsewhere, plantId: plantC })
    role = await createRole({ PAYROLL: 'READ', SALARY: 'READ' })
    await giveLogin(approver.id, [{ roleId: role.id, companyId: null }])
    for (const companyId of [a, b]) await chainsService.saveChain(admin, { kind: 'PAY_RUN', companyId, steps: [{ approverType: 'ROLE', roleId: role.id } as never] })
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(async () => {
    await prisma.$disconnect()
  })

  it('is placed by Payroll Edit over the whole company, never on oneself, one way at a time', async () => {
    locked()
    june = await runOf('2136-06')
    const personId = await personIn(june, later)
    const input = { runId: june, personId, what: 'SALARY' as const, reason: 'Made-up check' }
    await expect(peopleService.holdPerson(hr(b), input)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(peopleService.holdPerson(hr(a, 0, 'READ'), input)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(peopleService.holdPerson(hr(a, later.id), input)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(peopleService.releaseHolds(hr(), { runId: june, personIds: [personId] })).rejects.toMatchObject({ code: 'CONFLICT' })
    await inputsService.createInput(hr(), { runId: june, personId, salaryComponentId: bonus, amount: 5000, note: 'June bonus' })
    // what the month takes from someone is reserved by its calculation...
    const charge = await prisma.guestHouseCharge.create({
      data: { employeeId: later.id, companyId: a, plantId: (await prisma.employee.findUniqueOrThrow({ where: { id: later.id }, select: { plantId: true } })).plantId, departmentId: (await prisma.employee.findUniqueOrThrow({ where: { id: later.id }, select: { departmentId: true } })).departmentId, bookingReference: `GH-${later.employeeCode}`, checkIn: periods.get('2136-06')!.from, checkOut: addDays(periods.get('2136-06')!.from, 2), amount: 700, salaryComponentId: await guestHouseComponent(), releasedAt: new Date(), releasedById: 0, ...by } as never,
      select: { id: true },
    })
    const reserved = async () => (await prisma.guestHouseCharge.findUniqueOrThrow({ where: { id: charge.id }, select: { payrollRunEmployeeId: true } })).payrollRunEmployeeId
    expect(await workOut(june)).toMatchObject({ people: 5, peopleHeld: 1, peopleLeftOut: 0 })
    expect(await reserved()).toBe(personId)
    // (broken has no salary: their pay cannot be worked out, and that stops the whole company)
    expect((await run(june)).blockers).toContainEqual(expect.stringContaining('hold their salary to go on without them'))

    await hold(june, later, 'SALARY', 'Papers missing')
    await expect(hold(june, later, 'PAYMENT', 'Another way')).rejects.toMatchObject({ code: 'CONFLICT' })
    await hold(june, broken, 'SALARY', 'Salary not entered yet')
    await hold(june, leaver, 'SALARY', 'Not coming in')
    await hold(june, paid, 'PAYMENT', 'Bank account in question')
    expect(await workOut(june)).toMatchObject({ people: 5, peopleHeld: 0, peopleLeftOut: 3 })
    // ... and given back when they are held out of it
    expect(await reserved()).toBeNull()
    const detail = await run(june)
    expect(detail).toMatchObject({ peopleHeld: 0, peopleLeftOut: 3, peopleToWorkOutAgain: 0 })
    expect(detail.heldPeople.map((p) => [p.employeeCode, p.what]).sort()).toEqual([[broken.employeeCode, 'SALARY'], [later.employeeCode, 'SALARY'], [leaver.employeeCode, 'SALARY'], [paid.employeeCode, 'PAYMENT']].sort())
    expect(await holdIn(june, later)).toMatchObject({ what: 'SALARY', reason: 'Papers missing' })
    // only the payment held: worked out with everyone; the whole salary: nothing of it in the totals
    const each = (await payOf(june, stays))!.netPay!
    expect((await payOf(june, paid))!.netPay).toBe(each)
    expect(detail.netPay).toBe(each * 2)
    expect((await payOf(june, later))!.lines ?? []).toEqual([])
  })

  it('never stops the others: the month is sent and approved without them', async () => {
    locked()
    // nobody checks the pay of someone who has none here
    const warned = new Set((await checksService.listChecks(hr(), { runId: june })).items.map((i) => i.personId))
    expect(warned).toEqual(new Set([await personIn(june, stays), await personIn(june, paid)]))
    expect(await sendAndApprove(june)).toContain('2 people · 3 held back')
    expect(await run(june)).toMatchObject({ status: 'FINALISED', peopleLeftOut: 3 })
    // the approved run: what became of each - and payments held only for someone who may see the salary payments
    expect((await run(june)).heldPeople.map((p) => [p.employeeCode, p.month?.state]).sort()).toEqual([[broken.employeeCode, 'WAITING'], [later.employeeCode, 'WAITING'], [leaver.employeeCode, 'WAITING']].sort())
    // the monthly run never changes now
    await expect(release(june, later)).rejects.toMatchObject({ code: 'CONFLICT' })
    // their payment waits on Salary payments; the others are owed
    const owed = await paymentsService.listOwed(desk(), { companyId: a, runId: june, page: 1, pageSize: 50 })
    expect(owed.items.map((i) => [i.employeeCode, i.state === 'HELD']).sort()).toEqual([[stays.employeeCode, false], [paid.employeeCode, true]].sort())
    // who waits - only for the company's own Payroll
    expect((await heldList()).map((h) => [h.employeeCode, h.state, h.reason]).sort()).toEqual([[broken.employeeCode, 'WAITING', 'Salary not entered yet'], [later.employeeCode, 'WAITING', 'Papers missing'], [leaver.employeeCode, 'WAITING', 'Not coming in']].sort())
    expect(await heldList(hr(b))).toEqual([])
    expect((await heldList(hr(a, 0, 'READ'))).every((h) => !h.canChange)).toBe(true)
    expect((await heldList(hr(a, later.id))).find((h) => h.employeeCode === later.employeeCode)).toMatchObject({ own: true, canChange: false })
    // closing the month names them: they are in none of its figures
    expect((await monthCloseService.getMonth(admin, { companyId: a, payMonth: month('2136-06') })).heldSalaries.map((h) => [h.employeeCode, h.reason]).sort()).toEqual([[broken.employeeCode, 'Salary not entered yet'], [later.employeeCode, 'Papers missing'], [leaver.employeeCode, 'Not coming in']].sort())
  })

  it('the list of runs shows what each pays out - only to someone who may see the salaries', async () => {
    const list = async (viewer: Parameters<typeof payrollService.listRuns>[0]) => {
      const { items, months } = await payrollService.listRuns(viewer, { from: month('2136-06'), to: month('2136-06'), withNet: true, page: 1, pageSize: 50 })
      const [first] = months
      return { runs: Object.fromEntries(items.map((i) => [i.id, i.netPay])), month: first?.netPay }
    }
    const net = (await run(june)).netPay!
    expect(net).toBeGreaterThan(0)
    expect(await list(hr())).toEqual({ runs: { [june]: net }, month: net })
    // added up only when asked for, and the month's only for one pay month
    const year = (withNet?: boolean) => payrollService.listRuns(hr(), { year: 2136, withNet, page: 1, pageSize: 50 }).then(({ items, months }) => [items[0]!.netPay, months[0]!.netPay])
    expect([await year(), await year(true)]).toEqual([[null, null], [net, null]])
    // Payroll alone: the run, never its amount
    expect(await list(userWith({ id: 0, employeeCode: 'NOPAY' }, [{ access: { PAYROLL: 'WRITE' }, rows: [row(a, null, null, 'WRITE')] }]))).toEqual({ runs: { [june]: null }, month: null })
    // another company's: nothing of it
    expect(await list(hr(b))).toEqual({ runs: {}, month: undefined })
    // the salaries of one of two companies: that run's amount, and no total that leaves the other out unsaid
    const other = await runOf('2136-06', b)
    const both = userWith({ id: 0, employeeCode: 'HALFPAY' }, [{ access: { PAYROLL: 'READ' }, rows: [row(null, null, null, 'READ')] }, { access: { SALARY: 'READ' }, rows: [row(a, null, null, 'READ')] }])
    const seen = await list(both)
    expect([seen.runs[june], seen.runs[other], seen.month]).toEqual([net, null, null])
    await prisma.payrollRunEmployee.deleteMany({ where: { payrollRunId: other } })
    await prisma.payrollRun.delete({ where: { id: other } })
  })

  it('refuses a month with everyone held', async () => {
    locked()
    const only = await runOf('2136-06', b)
    await peopleService.holdPerson(hr(b), { runId: only, personId: await personIn(only, onlyOne), what: 'SALARY', reason: 'Made up' })
    await inputsService.closeInputs(hr(b), { runId: only })
    await workOut(only)
    expect((await payrollService.getRun(hr(b), { id: only })).canSend).toBe(false)
    await expect(payrollService.sendRun(hr(b), { runId: only })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining("Everyone's salary") })
  })

  it('stays held in the next month until HR releases it - then that run pays both months, once', async () => {
    locked()
    july = await runOf('2136-07')
    expect(await holdIn(july, later)).toMatchObject({ what: 'SALARY', reason: 'Papers missing' })
    expect(await holdIn(july, broken)).toMatchObject({ what: 'SALARY' })
    expect(await holdIn(july, paid)).toMatchObject({ what: 'PAYMENT', reason: 'Bank account in question' })
    expect(await holdIn(july, stays)).toBeNull()
    expect((await heldList()).find((h) => h.employeeCode === later.employeeCode)?.nextDraft).toMatchObject({ runId: july, held: true })

    // a payment released on Salary payments is released in the drafts after it too, and held again there
    const junePaid = await personIn(june, paid)
    await expect(paymentsService.releaseHold(desk(), { personId: await personIn(july, paid) })).rejects.toMatchObject({ code: 'CONFLICT' })
    await paymentsService.releaseHold(desk(), { personId: junePaid })
    expect(await holdIn(july, paid)).toBeNull()
    await paymentsService.hold(desk(), { personId: junePaid, reason: 'Still in question' })
    expect(await holdIn(july, paid)).toMatchObject({ what: 'PAYMENT', reason: 'Still in question' })

    // still held: nothing of June or July
    expect(await workOut(july)).toMatchObject({ peopleLeftOut: 3, peopleHeld: 0, peopleWithArrears: 0 })
    await release(july, later)
    expect(await workOut(july)).toMatchObject({ peopleLeftOut: 2, peopleHeld: 0, peopleWithArrears: 1 })
    // June whole: the salary and what was typed for them
    expect(await arrearsOf(july, later)).toEqual([{ payMonth: month('2136-06'), earned: PAY + 5000 }])
    expect((await heldList()).find((h) => h.employeeCode === later.employeeCode)).toMatchObject({ state: 'LATER', paidBy: { id: july, status: 'DRAFT' } })
    const pay = (await payOf(july, later))!
    expect(pay.earnedGross).toBe(PAY * 2 + 5000)
    const lines = pay.lines!
    const sum = (test: (l: (typeof lines)[number]) => boolean) => lines.filter(test).reduce((s, l) => s + l.amount, 0)
    // PF of both months, each on its own month's wages (10% of the made-up ceiling of 10,000)
    expect(sum((l) => l.component.statutoryRole === 'PF_EMPLOYEE')).toBe(2000)
    // the year's tax over the nine months left: twelve months and the bonus (10% and the 4% cess, less the made-up standard
    // deduction; April and May taken at the salary) - June, paid with July, is not counted twice
    const tax = (income: number) => (income - 50_000) * 0.1 * 1.04
    const taxOf = async (runId: number, e: Person) => (await payOf(runId, e))!.lines!.find((l) => l.component.statutoryRole === 'INCOME_TAX')?.amount ?? 0
    const monthly = Math.round(tax(PAY * 12 + 5000) / 9)
    expect(await taxOf(july, later)).toBe(monthly)
    // the guest house charge given back is taken now
    expect(sum((l) => l.component.name === 'Guest House Deduction' || l.component.id === guestHouse)).toBe(700)

    await approve(july)
    expect((await heldList()).some((h) => h.employeeCode === later.employeeCode)).toBe(false)
    august = await runOf('2136-08')
    expect(await holdIn(august, later)).toBeNull()
    await workOut(august)
    expect(await arrearsOf(august, later)).toEqual([])
    // (nor in the months after: nine such months are the year's tax - as ten of someone paid each month)
    expect(await taxOf(august, later)).toBe(monthly)
    expect(await taxOf(august, stays)).toBe(Math.round(tax(PAY * 12) / 10))
  })

  it('"Pay now": a run of the same month with only the people picked, approved like any other', async () => {
    locked()
    // the issue is fixed: their salary is entered
    await giveSalary(broken)
    const personId = await personIn(june, broken)
    await expect(heldService.createRun(hr(b), { runId: june, personIds: [personId] })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(heldService.createRun(hr(a, 0, 'READ'), { runId: june, personIds: [personId] })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(heldService.createRun(hr(a, broken.id), { runId: june, personIds: [personId] })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(heldService.createRun(hr(), { runId: august, personIds: [personId] })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(heldService.createRun(hr(), { runId: june, personIds: [await personIn(june, stays)] })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    // (already paid with July)
    await expect(heldService.createRun(hr(), { runId: june, personIds: [await personIn(june, later)] })).rejects.toMatchObject({ code: 'CONFLICT' })

    const first = (await heldService.createRun(hr(), { runId: june, personIds: [personId, await personIn(june, leaver)] })).id
    expect(await run(first)).toMatchObject({ kind: 'HELD', payMonth: month('2136-06'), people: 2 })
    await expect(heldService.createRun(hr(), { runId: june, personIds: [personId] })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('already in a run') })
    // their hold ends in the months after...
    expect(await holdIn(august, broken)).toBeNull()
    expect(await holdIn(august, leaver)).toBeNull()
    // ... and is back when they are taken out, or the run is removed
    await expect(heldService.takeOut(hr(b), { runId: first, personId: await personIn(first, leaver) })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await heldService.takeOut(hr(), { runId: first, personId: await personIn(first, leaver) })
    expect(await holdIn(august, leaver)).toMatchObject({ what: 'SALARY', reason: 'Not coming in' })
    await expect(heldService.takeOut(hr(), { runId: first, personId: await personIn(first, broken) })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(heldService.removeRun(hr(b), { runId: first })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(heldService.removeRun(hr(), { runId: august })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    await heldService.removeRun(hr(), { runId: first })
    expect(await prisma.payrollRun.count({ where: { id: first } })).toBe(0)
    expect(await holdIn(august, broken)).toMatchObject({ what: 'SALARY', reason: 'Salary not entered yet' })

    // (the plant report counts draft runs too: its figures before there is one)
    const plants = async () => (await plantReportService.getPlantReport(hr(), { source: 'PAYROLL', basis: 'LEGAL', companyId: a, payMonth: month('2136-06') })).totals
    const plantsBefore = await plants()
    // for good: June on its own; July, held as well, comes with August
    const apart = (await heldService.createRun(hr(), { runId: june, personIds: [personId] })).id
    // nobody is put outside HRMS' payroll from that month while they are in it
    const outsideHr = userWith({ id: 0, employeeCode: 'OUT' }, [{ access: { PAYROLL_OUTSIDE: 'WRITE' }, rows: [row(a, null, null, 'WRITE')] }])
    await expect(outsideService.setOutside(outsideHr, { employeeCode: broken.employeeCode, fromMonth: month('2136-06'), reason: 'Made up' })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('held-salaries run') })
    expect(await workOut(apart)).toMatchObject({ people: 1, peopleHeld: 0, peopleWithArrears: 0 })
    expect((await payOf(apart, broken))!).toMatchObject({ status: 'WORKED_OUT', earnedGross: PAY })
    // held in July too: that month is paid by August's run
    expect((await heldList()).map((h) => [h.employeeCode, h.payMonth.getTime(), h.state])).toEqual(
      expect.arrayContaining([
        [broken.employeeCode, month('2136-06').getTime(), 'APART'],
        [broken.employeeCode, month('2136-07').getTime(), 'WAITING'],
      ]),
    )
    // (August's draft was made before their salary was entered; a refresh keeps the holds there are)
    await peopleService.refresh(hr(), { runId: august, expectedRefreshedAt: (await run(august)).peopleRefreshedAt })
    expect(await holdIn(august, leaver)).toMatchObject({ what: 'SALARY' })
    await workOut(august)
    expect(await arrearsOf(august, broken)).toEqual([{ payMonth: month('2136-07'), earned: PAY }])
    // what the month owes the PF, before and after
    const pfOf = async () => (await depositsService.getMonth(admin, { companyId: a, payMonth: month('2136-06') })).lines.find((l) => l.scheme === 'PF')!.due
    const pfBefore = await pfOf()
    expect(await sendAndApprove(apart)).toBe(`Held salaries June 2136 · ${(await run(june)).company.code} · 1 person`)
    expect(await run(apart)).toMatchObject({ status: 'FINALISED', kind: 'HELD' })
    expect((await run(june)).heldPeople.find((p) => p.employeeCode === broken.employeeCode)?.month).toMatchObject({ state: 'APART', paidBy: { id: apart, status: 'FINALISED' } })
    // paid once, and owed on Salary payments like any pay
    await workOut(august)
    expect(await arrearsOf(august, broken)).toEqual([{ payMonth: month('2136-07'), earned: PAY }])
    expect((await paymentsService.listOwed(desk(), { companyId: a, runId: apart, page: 1, pageSize: 50 })).items.map((i) => i.employeeCode)).toEqual([broken.employeeCode])
    // their PF joins the month's (three people of the same pay, two before)
    expect(pfBefore).toBeGreaterThan(0)
    expect(await pfOf()).toBeCloseTo((pfBefore / 2) * 3, 2)
    // the plant report has them once, with their pay
    const plantsAfter = await plants()
    expect([plantsBefore.headcount, plantsAfter.headcount]).toEqual([5, 5])
    expect(plantsAfter.earnedGross! - plantsBefore.earnedGross!).toBe(PAY)
    // a payslip of their own for the month, and none from the run they were held out of
    const templateId = (await letterTemplatesService.createTemplate({ kind: 'PAYSLIP', name: `Payslip ${broken.employeeCode}`, body: payslipBody }, SYSTEM_ACTOR)).id
    for (const runId of [june, apart]) await payslipsService.release(hr(), { runId, templateId })
    expect([(await run(june)).payslips!.total, (await run(apart)).payslips!.total]).toEqual([2, 1])
    expect(await payslipsService.makeDue({ runIds: [june, apart] })).toBe('3 payslips made')
    const mine = (await payslipsService.listMine(userWith(broken, []))).filter((p) => p.payMonth.getTime() === month('2136-06').getTime())
    expect(mine.map((p) => p.personId)).toEqual([await personIn(apart, broken)])
    // the tax year has the month as paid, with the tax that run took
    const sheet = (await taxDeclarationsService.mine(userWith(broken, []), { taxYearFrom: month('2136-04') })).sheets!.NEW
    const taxTaken = (await payOf(apart, broken))!.lines!.find((l) => l.component.statutoryRole === 'INCOME_TAX')!.amount
    expect(taxTaken).toBeGreaterThan(0)
    expect(sheet.sheet?.months.find((m) => m.month.getTime() === month('2136-06').getTime()) ?? sheet.problem).toMatchObject({ kind: 'PAID', taxable: PAY, tds: taxTaken })
    // no longer named when the month is closed
    expect((await monthCloseService.getMonth(admin, { companyId: a, payMonth: month('2136-06') })).heldSalaries.map((h) => h.employeeCode)).not.toContain(broken.employeeCode)
    // the approved monthly run is as it was
    expect(await run(june)).toMatchObject({ status: 'FINALISED', people: 5, peopleLeftOut: 3 })
  })

  it('pays a leaver held back with their final settlement, every held month', async () => {
    locked()
    const leftOn = addDays(periods.get('2136-07')!.from, 9)
    await prisma.employee.update({ where: { id: leaver.id }, data: { dateOfLeaving: leftOn } })
    const settlement = (await settlementsService.createSettlement(hr(), { employeeId: leaver.id })).id
    // July was approved without them: the settlement is July's, with its salary days - and June as arrears
    expect(await run(settlement)).toMatchObject({ kind: 'SETTLEMENT', payMonth: month('2136-07') })
    await workOut(settlement)
    expect(await arrearsOf(settlement, leaver)).toEqual([{ payMonth: month('2136-06'), earned: PAY }])
    const julyDays = daysIn(periods.get('2136-07')!.from, periods.get('2136-07')!.to)
    expect((await payOf(settlement, leaver))!.earnedGross).toBeCloseTo(PAY + (PAY * 10) / julyDays, -1)
    expect((await heldList()).filter((h) => h.employeeCode === leaver.employeeCode).map((h) => h.state)).toEqual(['LATER', 'SETTLED'])
  })
})

const payslipBody = {
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Payslip for ' }, { type: 'field', attrs: { name: 'pay_month' } }] },
    ...['employee_details', 'pay_table', 'leave_table'].map((name) => ({ type: 'letterBlock', attrs: { name } })),
    { type: 'paragraph', content: [{ type: 'text', text: 'Net pay: ' }, { type: 'field', attrs: { name: 'net_pay' } }] },
  ],
}

let guestHouse = 0
async function guestHouseComponent() {
  const { guestHousesService } = await import('#modules/guest-houses')
  guestHouse =
    (await salaryComponentsService.listSalaryComponents()).find(({ code }) => code === guestHousesService.DEDUCTION_CODE)?.id ??
    (await salaryComponentsService.createSalaryComponent({ name: 'Guest House Deduction', code: guestHousesService.DEDUCTION_CODE, kind: 'DEDUCTION', displayOrder: 200, enteredMonthly: true }, SYSTEM_ACTOR)).id
  return guestHouse
}
