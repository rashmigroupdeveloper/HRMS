import ExcelJS from 'exceljs'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as calculationService from '../src/modules/payroll/calculation/calculation.service.js'
import * as comparisonService from '../src/modules/payroll/comparison/comparison.service.js'
import { daysIn } from '../src/modules/payroll/people/people.service.js'
import * as peopleService from '../src/modules/payroll/people/people.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// The cut-over's register comparison (the user, 2026-12-08): the old payroll's salary register against what a pay run
// worked out. The run through whole-company Payroll scope, the amounts with Salary View over the company; a register
// row is matched only to a person of the run. The run is of June 2118 with made-up rates and the made-up State ZV; every
// register here is made up from the run's own figures and then changed where the test says so.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const day = (year: number, month: number, date = 1) => new Date(Date.UTC(year, month - 1, date))
const addDays = (date: Date, n: number) => new Date(date.getTime() + n * 86_400_000)
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

async function sheetOf(headings: string[], rows: (string | number | null)[][]) {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Register')
  sheet.addRow(headings)
  for (const cells of rows) sheet.addRow(cells)
  return new File([new Uint8Array(await book.xlsx.writeBuffer())], 'made-up-register.xlsx')
}

describe('The cut-over: the register comparison', () => {
  const tag = letters(5)
  let a: number, b: number
  let run: number
  let basic: number, hra: number, pf: number
  type Who = { id: number; employeeCode: string; name: string; paidDays: number; unpaidDays: number; basic: number; hra: number; pf: number; gross: number; deductions: number; net: number }
  let exact: Who, zeros: Who, changed: Who, missing: Who
  const headings = ['Employee No', 'Name', 'Paid Days', 'LOP', 'BASIC', 'HRA', 'PF', 'GROSS', 'TOTAL DEDUCTIONS', 'NET PAY', 'Remarks']
  let columns: { index: number; use: 'EMPLOYEE_CODE' | 'EMPLOYEE_NAME' | 'PAID_DAYS' | 'UNPAID_DAYS' | 'COMPONENT' | 'GROSS' | 'TOTAL_DEDUCTIONS' | 'NET_PAY' | 'IGNORE'; salaryComponentId?: number }[]

  const payroll = (companyId: number, access: Record<string, 'READ' | 'WRITE'> = { PAYROLL: 'WRITE', SALARY: 'READ' }) => userWith({ id: 0, employeeCode: 'CMPTEST' }, [{ access, rows: [row(companyId, null, null)] }])
  // a register row from the run's own figures, with what the test changes
  const line = (w: Who, change: Partial<Record<'code' | 'name', string> & Record<'paidDays' | 'basic' | 'pf' | 'gross' | 'net', number>> = {}) => [change.code ?? w.employeeCode, change.name ?? w.name, change.paidDays ?? w.paidDays, w.unpaidDays, change.basic ?? w.basic, w.hra, change.pf ?? w.pf, change.gross ?? w.gross, w.deductions, change.net ?? w.net, null]

  beforeAll(async () => {
    const [ca, cb] = [await createCompany(), await createCompany()]
    ;[a, b] = [ca.id, cb.id]
    await companiesService.updateCompany({ id: a, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0066666', esicEmployerCode: '66554433221100998' }, 0)
    const plantA = (await createPlant(a)).id
    await madeUpSettings(2118, 'ZV')
    const roles = await roleComponents()
    pf = roles.get('PF_EMPLOYEE')!
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', displayOrder: 10, pfWage: true }, SYSTEM_ACTOR)).id
    hra = (await salaryComponentsService.createSalaryComponent({ name: `HRA ${tag}`, kind: 'EARNING', displayOrder: 20 }, SYSTEM_ACTOR)).id
    const setup = await payrollService.getSetup(payroll(a), { payMonth: day(2118, 6) })
    const location = await workLocationIn('ZV')
    const make = async (absentDays = 0) => {
      const e = await createEmployee({ companyId: a, plantId: plantA })
      await prisma.employee.update({ where: { id: e.id }, data: { dateOfBirth: day(2085, 1), gender: 'MALE', lastName: `Register ${letters(4)}` } })
      await prisma.$transaction((tx) =>
        employeesService.saveSalary(e.id, { effectiveFrom: day(2026, 1), annualCtc: 600000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: 30000 }, { salaryComponentId: hra, monthlyAmount: 20000 }] }, false, SYSTEM_ACTOR, tx),
      )
      await prisma.employeeStatutory.create({ data: { employeeId: e.id, pfApplicable: true, ...by } })
      await placeAt(e.id, location.id)
      await prisma.attendanceDay.createMany({
        data: Array.from({ length: daysIn(setup.attendanceFrom, setup.attendanceTo) }, (_, i) => {
          const status = i < absentDays ? ('ABSENT' as const) : ('PRESENT' as const)
          return { employeeId: e.id, date: addDays(setup.attendanceFrom, i), status, firstHalf: status, secondHalf: status, autoStatus: status, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by }
        }),
      })
      return e.id
    }
    const ids = [await make(), await make(), await make(2), await make()]
    // the second person's code in the system's style - the register writes it without the zeros
    const zeroCode = `Y${tag}0${String(10000 + Math.floor(Math.random() * 89999))}`
    // (a pay run takes the code from the job timeline - both carry it, as they do for a real employee)
    await prisma.employee.update({ where: { id: ids[1]! }, data: { employeeCode: zeroCode } })
    await prisma.employeeJobRecord.updateMany({ where: { employeeId: ids[1]! }, data: { employeeCode: zeroCode } })
    run = (await payrollService.createRun(payroll(a), { companyId: a, payMonth: day(2118, 6), expectedAttendanceFrom: setup.attendanceFrom, expectedAttendanceTo: setup.attendanceTo })).id

    // before the pay is worked out there is nothing to compare with
    await expect(comparisonService.read(payroll(a), { runId: run, file: await sheetOf(headings, [['X', 'Y', 1, 0, 1, 1, 1, 1, 1, 1, null]]) })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: day(2000, 1) })
    await calculationService.compute(payroll(a), { runId: run, expectedComputedAt: null })

    // what the run worked out for each, read from its own rows
    const totals = await peopleService.dayTotalsOf(run)
    const who = async (employeeId: number): Promise<Who> => {
      const person = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: run, employeeId }, select: { id: true, employeeCode: true, heldFor: true, employee: { select: { firstName: true, middleName: true, lastName: true } }, lines: { select: { salaryComponentId: true, kind: true, amount: true } } } })
      expect(person.heldFor).toEqual([])
      const of = (pick: (l: (typeof person.lines)[number]) => boolean) => person.lines.filter(pick).reduce((sum, l) => sum + l.amount.toNumber(), 0)
      const [gross, deductions] = [of((l) => l.kind === 'EARNING'), of((l) => l.kind === 'DEDUCTION')]
      return { id: employeeId, employeeCode: person.employeeCode, name: employeesService.fullName(person.employee), paidDays: totals.get(person.id)!.paidDays, unpaidDays: totals.get(person.id)!.unpaidDays, basic: of((l) => l.salaryComponentId === basic), hra: of((l) => l.salaryComponentId === hra), pf: of((l) => l.salaryComponentId === pf), gross, deductions, net: gross - deductions }
    }
    ;[exact, zeros, changed, missing] = [await who(ids[0]!), await who(ids[1]!), await who(ids[2]!), await who(ids[3]!)]
    columns = [
      { index: 0, use: 'EMPLOYEE_CODE' },
      { index: 1, use: 'EMPLOYEE_NAME' },
      { index: 2, use: 'PAID_DAYS' },
      { index: 3, use: 'UNPAID_DAYS' },
      { index: 4, use: 'COMPONENT', salaryComponentId: basic },
      { index: 5, use: 'COMPONENT', salaryComponentId: hra },
      { index: 6, use: 'COMPONENT', salaryComponentId: pf },
      { index: 7, use: 'GROSS' },
      { index: 8, use: 'TOTAL_DEDUCTIONS' },
      { index: 9, use: 'NET_PAY' },
    ]
  })
  afterEach(() => vi.restoreAllMocks())
  afterAll(() => prisma.$disconnect())

  it('the run through whole-company Payroll scope, the amounts with Salary View too; the columns are suggested, never assumed', async () => {
    const file = await sheetOf(headings, [line(exact)])
    await expect(comparisonService.read(payroll(b), { runId: run, file })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(comparisonService.read(payroll(a, { PAYROLL: 'READ' }), { runId: run, file })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(comparisonService.compare(payroll(b), { runId: run, file, columns, tolerance: 0 })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(comparisonService.compare(payroll(a, { PAYROLL: 'READ' }), { runId: run, file, columns, tolerance: 0 })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(comparisonService.report(payroll(b), { runId: run, file, columns, tolerance: 0 })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const read = await comparisonService.read(payroll(a, { PAYROLL: 'READ', SALARY: 'READ' }), { runId: run, file })
    expect(read).toMatchObject({ run: { id: run }, sheet: 'Register', rows: 1 })
    const suggested = (heading: string) => read.columns.find((c) => c.heading === heading)?.suggested
    expect(suggested('Employee No')).toEqual({ use: 'EMPLOYEE_CODE' })
    expect(suggested('Name')).toEqual({ use: 'EMPLOYEE_NAME' })
    expect(suggested('Paid Days')).toEqual({ use: 'PAID_DAYS' })
    expect(suggested('LOP')).toEqual({ use: 'UNPAID_DAYS' })
    expect(suggested('GROSS')).toEqual({ use: 'GROSS' })
    expect(suggested('NET PAY')).toEqual({ use: 'NET_PAY' })
    expect(suggested('Remarks')).toEqual({ use: 'IGNORE' })
    // a deduction is offered too - a register has them
    expect(read.components.map((c) => c.id)).toEqual(expect.arrayContaining([basic, hra, pf]))
    // every column with values needs a use
    const unsaid = await comparisonService.compare(payroll(a), { runId: run, file, columns: columns.filter((c) => c.index !== 5), tolerance: 0 })
    expect(unsaid).toMatchObject({ fileProblems: [expect.stringContaining('"HRA" has values in 1 row and no use')], people: { compared: 0 }, items: [] })
  })

  it("a register made of the run's own figures is the same - whoever is only on one side, or cannot be read, is listed", async () => {
    // the absent days of the third person cost pay: the run and the register agree on them
    expect(changed).toMatchObject({ unpaidDays: 2 })
    expect(changed.basic).toBeLessThan(exact.basic)
    const rows = [
      line(exact),
      // the number without its zeros, in small letters - and a deduction the register writes with a minus sign
      line(zeros, { code: zeros.employeeCode.replace(/0+(?=[1-9]\d*$)/, '').toLowerCase(), name: zeros.name.toUpperCase(), pf: -zeros.pf }),
      line(changed),
      [`NOBODY${tag}`, 'Someone Else', 30, 0, 1, 1, 1, 1, 1, 1, null],
      [null, 'Grand Total', null, null, 5, 5, 5, 5, 5, 5, null],
    ]
    const same = await comparisonService.compare(payroll(a), { runId: run, file: await sheetOf(headings, rows), columns, tolerance: 0 })
    expect(same).toMatchObject({ fileProblems: [], people: { inRegister: 5, inRun: 4, compared: 3, same: 3, different: 0, notInRun: 1, notInRegister: 1, toCorrect: 1 }, matchedByNumber: 1, signRead: 1, itemsLeftOut: 0 })
    // (the made-up register has no column for what the employer pays on top - the run's lines of it are listed)
    expect(same.runOnly.length).toBeGreaterThan(0)
    expect(same.runOnly.every((o) => o.kind === 'paid by the employer' && o.people === 4)).toBe(true)
    expect(same.measures.every((m) => m.difference === 0 && m.people === 0)).toBe(true)
    expect(same.measures.find((m) => m.key === 'NET_PAY')).toMatchObject({ unit: 'MONEY', register: exact.net + zeros.net + changed.net, run: exact.net + zeros.net + changed.net })
    // listed, never dropped: the row to correct first, then who is only on one side - and nothing of the unknown number
    expect(same.items.map((i) => [i.status, i.rowNumber, i.employee?.employeeCode ?? null])).toEqual([
      ['TO_CORRECT', 6, null],
      ['NOT_IN_RUN', 5, null],
      ['NOT_IN_REGISTER', null, missing.employeeCode],
    ])

    // the name confirms a number found with its zeros apart - another name is to correct, and without a name column
    // such a register is not compared at all
    const zeroRow = (name: string) => line(zeros, { code: zeros.employeeCode.replace(/0+(?=[1-9]\d*$)/, ''), name })
    const otherName = await comparisonService.compare(payroll(a), { runId: run, file: await sheetOf(headings, [zeroRow('Someone Else')]), columns, tolerance: 0 })
    expect(otherName.items[0]).toMatchObject({ status: 'TO_CORRECT', employee: { employeeCode: zeros.employeeCode }, notes: [expect.stringContaining('only with the zeros apart, and the name in the register is not the name on record')] })
    const noName = await comparisonService.compare(payroll(a), { runId: run, file: await sheetOf(headings, [zeroRow(zeros.name)]), columns: columns.map((c) => (c.index === 1 ? { index: 1, use: 'IGNORE' as const } : c)), tolerance: 0 })
    expect(noName).toMatchObject({ fileProblems: [expect.stringContaining('found only with the leading zeros apart')], people: { compared: 0 } })
    // the same person twice, an amount that is no amount
    const twice = await comparisonService.compare(payroll(a), { runId: run, file: await sheetOf(headings, [line(exact), line(exact)]), columns, tolerance: 0 })
    expect(twice.people).toMatchObject({ compared: 0, toCorrect: 2 })
    const unread = await comparisonService.compare(payroll(a), { runId: run, file: await sheetOf(headings, [[exact.employeeCode, exact.name, 'all', 0, 'thirty thousand', exact.hra, exact.pf, exact.gross, exact.deductions, exact.net, null]]), columns, tolerance: 0 })
    expect(unread.items[0]).toMatchObject({ status: 'TO_CORRECT', notes: [expect.stringContaining('is not an amount'), expect.stringContaining('is not a number of days')] })
  })

  it('what differs is shown figure by figure - money beyond the tolerance, days at all - and what the register has no column for', async () => {
    const rows = [line(exact, { basic: exact.basic - 100, gross: exact.gross - 100, net: exact.net - 100 }), line(changed, { paidDays: changed.paidDays + 1 }), line(missing)]
    const file = await sheetOf(headings, rows)
    const result = await comparisonService.compare(payroll(a), { runId: run, file, columns, tolerance: 0 })
    expect(result.people).toMatchObject({ compared: 3, same: 1, different: 2, notInRegister: 1 })
    const of = (code: string) => result.items.find((i) => i.employee?.employeeCode === code)!
    // the run less the register
    expect(of(exact.employeeCode)).toMatchObject({ status: 'DIFFERENT', differences: [{ label: `Basic ${tag}`, unit: 'MONEY', register: exact.basic - 100, run: exact.basic, difference: 100 }, { label: 'Gross (earnings)', difference: 100 }, { label: 'Net pay', difference: 100 }] })
    expect(of(changed.employeeCode)).toMatchObject({ status: 'DIFFERENT', differences: [{ label: 'Paid days', unit: 'DAYS', register: changed.paidDays + 1, run: changed.paidDays, difference: -1 }] })
    expect(result.measures.find((m) => m.key === `c:${basic}`)).toMatchObject({ label: `Basic ${tag}`, difference: 100, people: 1 })
    expect(result.measures.find((m) => m.key === 'PAID_DAYS')).toMatchObject({ unit: 'DAYS', difference: -1, people: 1 })
    // a tolerance of 100 rupees: the money is no longer reported - the day still is
    const tolerant = await comparisonService.compare(payroll(a), { runId: run, file, columns, tolerance: 100 })
    expect(tolerant.people).toMatchObject({ same: 2, different: 1 })
    expect(tolerant.items.filter((i) => i.status === 'DIFFERENT').map((i) => i.employee!.employeeCode)).toEqual([changed.employeeCode])

    // a register without an HRA column: the gross is still the register's own, and what the run paid on HRA is listed
    const noHra = await comparisonService.compare(payroll(a), { runId: run, file: await sheetOf(headings, [line(exact), line(zeros), line(changed), line(missing)]), columns: columns.map((c) => (c.index === 5 ? { index: 5, use: 'IGNORE' as const } : c)), tolerance: 0 })
    expect(noHra.people).toMatchObject({ compared: 4, same: 4 })
    expect(noHra.runOnly.find((o) => o.kind === 'earning')).toEqual({ component: `HRA ${tag}`, kind: 'earning', people: 4, total: exact.hra + zeros.hra + changed.hra + missing.hra })

    // someone whose pay is held has no deductions and no net in the run: a difference of its own, never a zero
    await prisma.payrollRunEmployee.updateMany({ where: { payrollRunId: run, employeeId: missing.id }, data: { heldFor: ['NO_RATE'] } })
    const held = await comparisonService.compare(payroll(a), { runId: run, file: await sheetOf(headings, [line(missing)]), columns, tolerance: 1000 })
    expect(held.items.find((i) => i.employee?.employeeCode === missing.employeeCode)).toMatchObject({ status: 'DIFFERENT', notes: [expect.stringContaining('held in the run')], differences: [{ label: expect.stringContaining('PF'), run: null, difference: null }, { label: 'Total deductions', run: null, difference: null }, { label: 'Net pay', run: null, difference: null }] })
    await prisma.payrollRunEmployee.updateMany({ where: { payrollRunId: run, employeeId: missing.id }, data: { heldFor: [] } })

    // every difference as Excel, marked as a draft's
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await (await comparisonService.report(payroll(a), { runId: run, file, columns, tolerance: 0 })).arrayBuffer())
    expect(book.worksheets.map((s) => s.name).slice(0, 4)).toEqual(['DRAFT Differences', 'DRAFT People', 'DRAFT Totals', 'DRAFT In the run only'])
    const differences = book.getWorksheet('DRAFT Differences')!
    expect((differences.getRow(1).values as unknown[]).slice(1)).toEqual(['Employee code', 'Name', 'Row in the register', 'Figure', 'In the register', 'In this run', 'Difference (run less register)', 'Note'])
    expect(differences.rowCount).toBe(5)
    expect(book.getWorksheet('DRAFT People')!.rowCount).toBe(5)
  })
})
