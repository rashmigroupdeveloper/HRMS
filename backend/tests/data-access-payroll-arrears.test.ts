import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { readFirstSheet } from '#core/excel/workbook'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as arrearsService from '../src/modules/payroll/arrears/arrears.service.js'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as depositsRepository from '../src/modules/payroll/deposits/deposits.repository.js'
import * as paymentsRepository from '../src/modules/payroll/payments/payments.repository.js'
import * as peopleService from '../src/modules/payroll/people/people.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import * as payslipsService from '../src/modules/payroll/payslips/payslips.service.js'
import * as registerService from '../src/modules/payroll/register/register.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// Payroll stage 7, arrears (approved by the user 2026-11-28): an approved month worked out again from today's records
// against its own saved copy, both with today's settings - only a changed salary, days or dates raise arrears; the
// difference comes into the next draft run as lines marked with their month (and so into the net, the payments, the
// register, the payslip and the deposits); an overpayment, a person no longer in the run and an open month are listed, never
// paid or deducted. No time limit (the user, 2026-12-12): a salary change older than the look-back has its older approved
// months worked out again for that person alone, once; only months paid before the HRMS are listed (OLDER). Made-up rates from 2107 for runs of August 2107 and March - June
// 2108, made-up State ZN. Made-up data only.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const AUGUST = '2107-08'
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)
const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)
const rateFrom = new Date(Date.UTC(2107, 0, 1))
const setRate = (value: number) => prisma.statutoryRate.update({ where: { parameter_effectiveFrom: { parameter: 'PF_EMPLOYEE_RATE', effectiveFrom: rateFrom } }, data: { value } })

describe('Payroll stage 7: arrears', () => {
  let a: number, b: number, plantA: number, basic: number, special: number
  let raise: number, cut: number, steady: number, leaver: number
  let raiseCode: string, steadyCode: string, cutCode: string
  let august: number, march: number, april: number
  const periods = new Map<string, { from: Date; to: Date }>()
  const payroll = (companyId: number, extra: { SALARY?: 'READ' } = { SALARY: 'READ' }) =>
    userWith({ id: 0, employeeCode: 'PAYTEST' }, [{ access: { PAYROLL: 'WRITE', ...extra }, rows: [row(companyId, null, null, 'WRITE')] }])
  // every attendance month locked (long ago), unless a test opens one
  const locked = () => vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date(Date.UTC(2000, 0, 1)) })
  const runOf = async (key: string) => {
    const period = periods.get(key)!
    return (await payrollService.createRun(payroll(a), { companyId: a, payMonth: month(key), expectedAttendanceFrom: period.from, expectedAttendanceTo: period.to })).id
  }
  const workOut = async (runId: number) => calculationService.compute(payroll(a), { runId, expectedComputedAt: (await payrollService.getRun(admin, { id: runId })).computedAt })
  const approve = (runId: number) => prisma.payrollRun.update({ where: { id: runId }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })
  const arrearsOf = (runId: number, viewer = payroll(a)) => arrearsService.listArrears(viewer, { runId })
  const personIn = async (runId: number, employeeId: number) => (await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: runId, employeeId }, select: { id: true } })).id
  const codeOf = async (id: number) => (await prisma.employee.findUniqueOrThrow({ where: { id }, select: { employeeCode: true } })).employeeCode
  // a salary of Basic (PF wages) and, when given, a Special allowance (not PF wages); `correction` corrects the row of that day
  const salary = (employeeId: number, effectiveFrom: Date, monthly: number, { allowance = 0, correction = false } = {}) =>
    prisma.$transaction((tx) =>
      employeesService.saveSalary(
        employeeId,
        {
          salaryStructureId: null,
          effectiveFrom,
          annualCtc: (monthly + allowance) * 12,
          performancePayAnnual: null,
          currency: 'INR',
          reason: effectiveFrom.getUTCFullYear() < 2100 ? 'JOINING' : 'INCREMENT',
          jobChangeRequestId: null,
          approvedAt: null,
          approvedById: null,
          lines: [{ salaryComponentId: basic, monthlyAmount: monthly }, ...(allowance ? [{ salaryComponentId: special, monthlyAmount: allowance }] : [])],
        },
        correction,
        SYSTEM_ACTOR,
        tx,
      ),
    )
  const roleOf = async (componentIds: number[]) => new Map((await prisma.salaryComponent.findMany({ where: { id: { in: componentIds } }, select: { id: true, statutoryRole: true } })).map((c) => [c.id, c.statutoryRole]))
  const byCode = <T extends { employeeCode: string }>(list: T[]) => new Map(list.map((p) => [p.employeeCode, p]))

  beforeAll(async () => {
    await madeUpSettings(2107, 'ZN')
    // March 2108 on is in the next tax years too: their made-up 0% slab (the other tax values carry on)
    await prisma.incomeTaxSlab.deleteMany({ where: { regime: 'NEW', taxYearFrom: new Date(Date.UTC(2108, 3, 1)) } })
    await prisma.incomeTaxSlab.create({ data: { regime: 'NEW', taxYearFrom: new Date(Date.UTC(2108, 3, 1)), incomeFrom: 0, ratePercent: 0, reference: 'made up for tests', ...by } })
    await setRate(10)
    await roleComponents()
    for (const key of [AUGUST, '2108-03', '2108-04', '2108-05', '2108-06']) {
      const setup = await payrollService.getSetup(admin, { payMonth: month(key) })
      periods.set(key, { from: setup.attendanceFrom, to: setup.attendanceTo })
    }
    const [ca, cb] = [await createCompany(), await createCompany()]
    a = ca.id
    b = cb.id
    await companiesService.updateCompany({ id: a, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0012345', esicEmployerCode: '12345678901234567' }, 0)
    plantA = (await createPlant(a)).id
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 10, pfWage: true }, SYSTEM_ACTOR)).id
    special = (await salaryComponentsService.createSalaryComponent({ name: `Special ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 11 }, SYSTEM_ACTOR)).id
    const location = await workLocationIn('ZN')
    const make = async (monthly: number, pf: boolean) => {
      const e = await createEmployee({ companyId: a, plantId: plantA })
      await prisma.employee.update({ where: { id: e.id }, data: { dateOfBirth: new Date(Date.UTC(2075, 0, 1)), gender: 'MALE' } })
      await salary(e.id, new Date(Date.UTC(2026, 0, 1)), monthly)
      if (pf) await prisma.employeeStatutory.create({ data: { employeeId: e.id, pfApplicable: true, ...by } })
      await placeAt(e.id, location.id)
      // every day from August 2107's period to June 2108's, present
      const from = periods.get(AUGUST)!.from
      await prisma.attendanceDay.createMany({
        data: Array.from({ length: daysIn(from, periods.get('2108-06')!.to) }, (_, i) => ({ employeeId: e.id, date: addDays(from, i), status: 'PRESENT' as const, firstHalf: 'PRESENT' as const, secondHalf: 'PRESENT' as const, autoStatus: 'PRESENT' as const, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by })),
      })
      return e
    }
    // below the made-up PF ceiling (10,000) and ESIC ceiling (20,000): PF and ESIC follow the arrears
    const r = await make(8000, true)
    raise = r.id
    raiseCode = r.employeeCode
    const c = await make(8000, false)
    cut = c.id
    cutCode = c.employeeCode
    const s = await make(8000, true)
    steady = s.id
    steadyCode = s.employeeCode
    leaver = (await make(8000, false)).id
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(async () => {
    await setRate(10)
    await prisma.$disconnect()
  })

  it('an approved month nobody changed: no arrears, even after a settings edit', async () => {
    locked()
    // August 2107: approved long before (outside the 6-month look-back of the 2108 runs)
    august = await runOf(AUGUST)
    await workOut(august)
    await approve(august)
    march = await runOf('2108-03')
    await workOut(march)
    await approve(march)
    // a rate edited in place after March was approved, and March's attendance locked again (so everyone is worked out
    // again): both sides use the new rate - nothing to pay
    await setRate(12)
    vi.restoreAllMocks()
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date() })
    const probe = await runOf('2108-04')
    expect(await workOut(probe)).toMatchObject({ peopleHeld: 0, peopleWithArrears: 0 })
    expect(await arrearsOf(probe)).toMatchObject({ people: [], notes: [], arrearsMonths: expect.any(Number) })
    await prisma.payrollRun.delete({ where: { id: probe } })
  })

  it('a back-dated raise is paid with its PF and ESIC - in the net, payments, register, payslip and deposits; a cut is listed as overpaid, a leaver as owed', async () => {
    locked()
    const marchFrom = periods.get('2108-03')!.from
    await salary(raise, marchFrom, 9000)
    await salary(cut, marchFrom, 7000)
    await salary(leaver, marchFrom, 8500)
    // the leaver's last day was the end of March's pay period (not in April's run)
    await prisma.employee.update({ where: { id: leaver }, data: { dateOfLeaving: periods.get('2108-03')!.to } })
    april = await runOf('2108-04')
    expect(await workOut(april)).toMatchObject({ peopleWithArrears: 1 })

    const arrears = await arrearsOf(april)
    expect(arrears.people.map((p) => p.employeeCode)).toEqual([raiseCode])
    const lines = arrears.people[0]!.months[0]!.lines
    expect(arrears.people[0]!.months[0]!.forRunId).toBe(march)
    expect(lines.find((l) => l.component.id === basic)).toMatchObject({ was: 8000, now: 9000, amount: 1000 })
    // PF (now at the edited 12%) and ESIC on the 1,000 - by March's rules; never income tax
    const roles = await roleOf(lines.map((l) => l.component.id))
    const esic = lines.find((l) => roles.get(l.component.id) === 'ESIC_EMPLOYEE')!.amount!
    expect(lines.find((l) => roles.get(l.component.id) === 'PF_EMPLOYEE')).toMatchObject({ amount: 120 })
    expect(esic).toBeGreaterThan(0)
    expect(lines.some((l) => roles.get(l.component.id) === 'INCOME_TAX')).toBe(false)
    expect(arrears.people[0]!.net).toBe(1000 - 120 - esic)
    // listed, never paid or deducted
    expect(arrears.notes.map((n) => [n.employee?.employeeCode ?? null, n.reason, n.amount]).sort()).toEqual([[await codeOf(cut), 'OVERPAID', 1000], [await codeOf(leaver), 'NOT_IN_THIS_RUN', 500]].sort())

    // the arrears reach every reader: the person view, the net the payments pay, the register, the payslip, the deposits
    const person = await personIn(april, raise)
    const view = await peopleService.getPerson(payroll(a), { runId: april, personId: person })
    const arrearLines = view.pay!.lines!.filter((l) => l.arrears)
    expect(arrearLines.find((l) => l.component.id === basic)).toMatchObject({ amount: 1000, arrears: { forRunId: march, was: 8000, now: 9000 } })
    expect((await paymentsRepository.netsOf([person])).get(person)).toBe(view.pay!.netPay)
    expect(view.pay!.netPay).toBe(9000 - 1080 - Math.ceil(9000 * 0.01) + 1000 - 120 - esic)
    const register = await readFirstSheet(new Uint8Array(await (await registerService.exportRegister(payroll(a), { runId: april })).arrayBuffer()))
    expect(register.headers).toContain(`Basic ${tag} - arrears`)
    expect(register.rows.find((r) => r.values['Employee code'] === raiseCode)?.values).toMatchObject({ [`Basic ${tag}`]: 9000, [`Basic ${tag} - arrears`]: 1000 })
    const run = await payrollService.getRun(admin, { id: april })
    const payslip = (await payslipsService.payslipsOf({ id: april, companyId: a, payMonth: run.payMonth, attendanceFrom: run.attendanceFrom, attendanceTo: run.attendanceTo }, [person])).get(person)!
    expect(payslip.data.earnings).toEqual(expect.arrayContaining([{ name: `Basic ${tag} - arrears Mar 2108`, monthly: null, amount: 1000 }]))
    const pf = (await depositsRepository.sumStatutory([april])).filter((s) => s.role === 'PF_EMPLOYEE')
    const pfLines = await prisma.payrollRunLine.aggregate({ where: { runEmployee: { payrollRunId: april }, statutoryRole: 'PF_EMPLOYEE' }, _sum: { amount: true } })
    // the raise's own PF and its arrear PF added up, the person counted once (raise and steady are the PF members)
    expect(pf.reduce((n, s) => n + s.people, 0)).toBe(2)
    expect(pf.reduce((n, s) => n + s.amount, 0)).toBe(pfLines._sum.amount!.toNumber())

    // salary figures need Salary View over the whole company too; another company sees nothing
    const withoutSalary = await arrearsOf(april, payroll(a, {}))
    expect(withoutSalary).toMatchObject({ seesAmounts: false, people: [{ net: null }] })
    expect(withoutSalary.notes.every((n) => n.amount === null)).toBe(true)
    await expect(arrearsOf(april, payroll(b))).rejects.toMatchObject({ code: 'NOT_FOUND' })

    // worked out again: the same
    await workOut(april)
    expect((await arrearsOf(april)).people).toHaveLength(1)
  })

  it('never paid twice - not by two open runs, not after a later rate edit; a change older than the look-back is paid once, for that person alone', async () => {
    locked()
    const months = (p: { months: { payMonth: Date }[] } | undefined) => p?.months.map((m) => m.payMonth)
    const linesOf = (runId: number, employeeId: number, forRunId: number) =>
      prisma.payrollRunLine.findMany({ where: { runEmployee: { payrollRunId: runId, employeeId }, arrearsOfRunId: forRunId }, select: { salaryComponentId: true, statutoryRole: true, amount: true, base: true } })
    // April still a draft: May, open at the same time, does not pay March's arrears again
    const may = await runOf('2108-05')
    await workOut(may)
    expect((await arrearsOf(may)).people).toEqual([])
    // April approved, then the PF rate edited again: worked out again only PF would differ - a settings edit, no arrears
    await approve(april)
    await setRate(13)
    await workOut(may)
    expect((await arrearsOf(may)).people).toEqual([])

    // the raise corrected to 9,500 from March, after March's arrears were paid (at 12%) and the rate edited (13%): only the
    // new 500 is paid - the arrears already paid count as March's pay - with PF at 13% on the 500 alone (and PF wages of 500
    // for the return), never the rate edit on the earlier 1,000; April (its own copy at 9,000) the same
    await salary(raise, periods.get('2108-03')!.from, 9500, { correction: true })
    // a raise for the steady person from August 2107 (outside May's look-back): August, March and April pay it - August
    // worked out again for them alone (no time limit, 2026-12-12)
    await salary(steady, periods.get(AUGUST)!.from, 8200)
    await workOut(may)
    const mayArrears = await arrearsOf(may)
    const mayPeople = byCode(mayArrears.people)
    expect([...mayPeople.keys()].sort()).toEqual([raiseCode, steadyCode].sort())
    expect(months(mayPeople.get(raiseCode))).toEqual([month('2108-03'), month('2108-04')])
    expect(months(mayPeople.get(steadyCode))).toEqual([month(AUGUST), month('2108-03'), month('2108-04')])
    expect(mayPeople.get(steadyCode)!.months[0]!.lines.find((l) => l.component.id === basic)).toMatchObject({ was: 8000, now: 8200, amount: 200 })
    for (const m of mayPeople.get(raiseCode)!.months) expect(m.lines.find((l) => l.component.id === basic)).toMatchObject({ was: 9000, now: 9500, amount: 500 })
    for (const forRunId of [march, april]) {
      const pf = (await linesOf(may, raise, forRunId)).find((l) => l.statutoryRole === 'PF_EMPLOYEE')!
      expect([pf.amount.toNumber(), pf.base?.toNumber()]).toEqual([65, 500])
    }
    expect(mayArrears.notes.some((n) => n.reason === 'OLDER')).toBe(false)

    // while May waits for approval (worked out already): the cut person's salary changed from August 2107 and the raise's
    // from before the company's first approved run - neither seen by May, so June takes them: the cut's August comes out
    // overpaid (listed), the raise's August is paid and the months before the HRMS listed (OLDER, no month)
    await salary(cut, periods.get(AUGUST)!.from, 7500)
    await salary(raise, new Date(Date.UTC(2107, 5, 1)), 8100)
    // May approved (its own copy still had the old salaries - made before the raises): June pays May's difference - never
    // March's or April's again, nor the steady person's August (taken by May) - and August only for the changes May did not see
    await approve(may)
    const june = await runOf('2108-06')
    await workOut(june)
    const juneArrears = await arrearsOf(june)
    const older = juneArrears.notes.filter((n) => n.reason === 'OLDER').map((n) => [n.employee?.employeeCode, n.forMonth?.toISOString() ?? null])
    expect(older).toEqual([[raiseCode, null]])
    expect(juneArrears.notes).toEqual(expect.arrayContaining([expect.objectContaining({ employee: expect.objectContaining({ employeeCode: cutCode }), reason: 'OVERPAID', forMonth: month(AUGUST), amount: 500 })]))
    const junePeople = byCode(juneArrears.people)
    expect([...junePeople.keys()].sort()).toEqual([raiseCode, steadyCode].sort())
    expect(months(junePeople.get(raiseCode))).toEqual([month(AUGUST), month('2108-05')])
    expect(months(junePeople.get(steadyCode))).toEqual([month('2108-05')])
    expect(junePeople.get(raiseCode)!.months[0]!.lines.find((l) => l.component.id === basic)).toMatchObject({ was: 8000, now: 8100, amount: 100 })
    expect(junePeople.get(raiseCode)!.months[1]!.lines.find((l) => l.component.id === basic)).toMatchObject({ was: 9000, now: 9500, amount: 500 })
    expect(junePeople.get(steadyCode)!.months[0]!.lines.find((l) => l.component.id === basic)).toMatchObject({ was: 8000, now: 8200, amount: 200 })

    // the steady person's salary reshuffled from May - Basic (PF wages) down, a Special allowance up, the month up overall:
    // Basic and PF come back below zero, ESIC up; the deposits net them (each person counted once)
    await salary(steady, periods.get('2108-05')!.from, 7700, { allowance: 1000 })
    await workOut(june)
    const shuffled = byCode((await arrearsOf(june)).people).get(steadyCode)!.months[0]!.lines
    expect(shuffled.find((l) => l.component.id === basic)).toMatchObject({ was: 8000, now: 7700, amount: -300 })
    expect(shuffled.find((l) => l.component.id === special)).toMatchObject({ was: 0, now: 1000, amount: 1000 })
    const roles = await roleOf(shuffled.map((l) => l.component.id))
    expect(shuffled.find((l) => roles.get(l.component.id) === 'PF_EMPLOYEE')).toMatchObject({ amount: -39 })
    expect(shuffled.find((l) => roles.get(l.component.id) === 'ESIC_EMPLOYEE')!.amount).toBeGreaterThan(0)
    const pf = (await depositsRepository.sumStatutory([june])).filter((s) => s.role === 'PF_EMPLOYEE')
    const pfLines = await prisma.payrollRunLine.aggregate({ where: { runEmployee: { payrollRunId: june }, statutoryRole: 'PF_EMPLOYEE' }, _sum: { amount: true } })
    expect(pf.reduce((n, s) => n + s.people, 0)).toBe(2)
    expect(pf.reduce((n, s) => n + s.amount, 0)).toBe(pfLines._sum.amount!.toNumber())

    // March's attendance opened again: its arrears wait (listed for the whole month), June can still be worked out
    vi.restoreAllMocks()
    vi.spyOn(attendanceService, 'payrollLockOf').mockImplementation(async (from: Date) => ({ locked: from.getTime() !== periods.get('2108-03')!.from.getTime(), lockedAt: new Date(Date.UTC(2000, 0, 1)) }))
    await workOut(june)
    expect((await arrearsOf(june)).notes).toEqual(expect.arrayContaining([expect.objectContaining({ employee: null, reason: 'MONTH_OPEN', forMonth: month('2108-03') })]))

    // the raise taken back entirely (corrected to March's own 8,000): March's copy matches today's records again, yet the
    // 1,500 already paid as its arrears (by April and May) is listed as overpaid - never left unseen, never deducted (the
    // raise's August, taken by June, is still paid)
    vi.restoreAllMocks()
    locked()
    await salary(raise, periods.get('2108-03')!.from, 8000, { correction: true })
    await workOut(june)
    const takenBack = await arrearsOf(june)
    expect(months(byCode(takenBack.people).get(raiseCode))).toEqual([month(AUGUST)])
    const overpaid = takenBack.notes.filter((n) => n.employee?.employeeCode === raiseCode && n.reason === 'OVERPAID').map((n) => [n.forMonth?.toISOString(), n.amount])
    expect(overpaid).toEqual(expect.arrayContaining([[month('2108-03').toISOString(), 1500]]))
  })
})
