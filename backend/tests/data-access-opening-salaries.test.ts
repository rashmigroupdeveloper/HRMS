import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as openingSalariesService from '../src/modules/employees/opening-salaries/opening-salaries.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// Opening salaries at the cut-over (decided by the user 2026-12-08): HR's own salary sheet loaded once, no approval per
// person. Salary Edit and Employee View covering each row's person; a number of someone outside reads as "no such
// employee"; nobody loads their own; a salary from an offer or an approved change is never overwritten; while any row
// is to correct nothing is saved. Every sheet here is made up - never HR's real one.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const day = (year: number, month: number, date = 1) => new Date(Date.UTC(year, month - 1, date))
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
const NOT_FOUND = 'No employee with this number (or outside your Salary access)'

// A made-up salary sheet in HR's style: a title-less heading row, a row per employee
async function sheetOf(headings: string[], rows: (string | number | null)[][]) {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Salaries')
  sheet.addRow(headings)
  for (const cells of rows) sheet.addRow(cells)
  return new File([new Uint8Array(await book.xlsx.writeBuffer())], 'made-up-salaries.xlsx')
}

describe('Opening salaries at the cut-over', () => {
  const tag = letters(5)
  let a: number, b: number, overseas: number
  let basic: number, hra: number, employerPf: number, deduction: number
  // the uploader (in company A), and the people of the sheet
  let me: { id: number; employeeCode: string }
  let plain: { id: number; employeeCode: string }, zeros: { id: number; employeeCode: string }, offered: { id: number; employeeCode: string }
  let left: { id: number; employeeCode: string }, outside: { id: number; employeeCode: string }, abroad: { id: number; employeeCode: string }
  let headings: string[]
  let columns: { index: number; use: 'EMPLOYEE_CODE' | 'EMPLOYEE_NAME' | 'COMPONENT' | 'MONTHLY_TOTAL' | 'ANNUAL_FIXED_CTC' | 'ANNUAL_VARIABLE' | 'IGNORE'; salaryComponentId?: number }[]
  // the name on record of the person whose number HR's sheet writes without its zeros
  let zerosName: string
  const from = day(2026, 4)

  const loader = (companyId: number, access: Record<string, 'READ' | 'WRITE'> = { SALARY: 'WRITE', EMPLOYEES: 'READ' }) => userWith(me, [{ access, rows: [row(companyId, null, null)] }])
  // S. No., number, name, Basic, HRA, employer PF, Gross (not used), monthly total, annual fixed CTC, annual variable, remarks
  const line = (n: number, code: string, basicPay: number | string, hraPay: number, pf: number, variable: number | null = null, total?: number, annual?: number, name = `Made-up person ${n}`) => {
    const monthly = (typeof basicPay === 'number' ? basicPay : 0) + hraPay + pf
    return [n, code, name, basicPay, hraPay, pf, monthly - pf, total ?? monthly, annual ?? monthly * 12, variable, null]
  }
  const salariesOf = (employeeId: number) => prisma.employeeSalary.findMany({ where: { employeeId }, orderBy: { effectiveFrom: 'asc' }, select: { id: true, effectiveFrom: true, annualCtc: true, performancePayAnnual: true, reason: true, jobChangeRequestId: true, approvedAt: true, createdById: true, lines: { select: { salaryComponentId: true, monthlyAmount: true } } } })

  beforeAll(async () => {
    const [ca, cb, co] = [await createCompany(), await createCompany(), await createCompany()]
    ;[a, b, overseas] = [ca.id, cb.id, co.id]
    // (the helper's companies are overseas ones: A and B go on India payroll, the third stays abroad)
    for (const id of [a, b]) await companiesService.updateCompany({ id, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0077777', esicEmployerCode: '77665544332211009' }, 0)
    const [plantA, plantB, plantO] = [(await createPlant(a)).id, (await createPlant(b)).id, (await createPlant(overseas)).id]
    const make = async (companyId: number, plantId: number) => {
      const e = await createEmployee({ companyId, plantId })
      return { id: e.id, employeeCode: e.employeeCode }
    }
    ;[me, plain, zeros, offered, left] = await Promise.all([make(a, plantA), make(a, plantA), make(a, plantA), make(a, plantA), make(a, plantA)])
    outside = await make(b, plantB)
    abroad = await make(overseas, plantO)
    // a code in the system's style (letters, then a zero-padded number) - HR's sheet writes it without the zeros
    zeros.employeeCode = `Q${tag}0${String(10000 + Math.floor(Math.random() * 89999))}`
    zerosName = employeesService.fullName(await prisma.employee.update({ where: { id: zeros.id }, data: { employeeCode: zeros.employeeCode, lastName: `Zeroapart ${tag}` }, select: { firstName: true, middleName: true, lastName: true } }))
    await prisma.employee.update({ where: { id: left.id }, data: { status: 'EXITED', dateOfLeaving: day(2026, 2, 15) } })

    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', displayOrder: 10, pfWage: true }, SYSTEM_ACTOR)).id
    hra = (await salaryComponentsService.createSalaryComponent({ name: `House rent ${tag}`, kind: 'EARNING', displayOrder: 20 }, SYSTEM_ACTOR)).id
    employerPf = (await salaryComponentsService.createSalaryComponent({ name: `Employer PF ${tag}`, kind: 'EMPLOYER_CONTRIBUTION', displayOrder: 30 }, SYSTEM_ACTOR)).id
    deduction = (await salaryComponentsService.createSalaryComponent({ name: `Recovery ${tag}`, kind: 'DEDUCTION', displayOrder: 40 }, SYSTEM_ACTOR)).id
    // an offer's salary from the day of joining: never overwritten
    await prisma.$transaction((tx) =>
      employeesService.saveSalary(offered.id, { salaryStructureId: null, effectiveFrom: day(2026, 1), annualCtc: 240000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: 20000 }] }, false, SYSTEM_ACTOR, tx),
    )

    headings = ['S. No.', 'Employee No - ID', 'Employee Name - Name', `BASIC ${tag} - Monthly`, `HOUSING ${tag} - Monthly`, 'PF - Monthly', 'Gross - Monthly', 'Monthly Fixed Gross - Monthly', 'Annual Fixed Gross - Annually', 'Annual Variable - Annually', 'Remarks']
    columns = [
      { index: 0, use: 'IGNORE' },
      { index: 1, use: 'EMPLOYEE_CODE' },
      { index: 2, use: 'EMPLOYEE_NAME' },
      { index: 3, use: 'COMPONENT', salaryComponentId: basic },
      { index: 4, use: 'COMPONENT', salaryComponentId: hra },
      { index: 5, use: 'COMPONENT', salaryComponentId: employerPf },
      { index: 6, use: 'IGNORE' },
      { index: 7, use: 'MONTHLY_TOTAL' },
      { index: 8, use: 'ANNUAL_FIXED_CTC' },
      { index: 9, use: 'ANNUAL_VARIABLE' },
    ]
  })
  afterAll(() => prisma.$disconnect())

  it("reads the sheet's columns with what each probably is - the uploader needs Salary Edit and Employee View", async () => {
    const file = await sheetOf(headings, [line(1, plain.employeeCode, 30000, 15000, 3600)])
    await expect(openingSalariesService.read(loader(a, { SALARY: 'READ', EMPLOYEES: 'READ' }), { file })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(openingSalariesService.read(loader(a, { SALARY: 'WRITE' }), { file })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(openingSalariesService.read(loader(a), { file, sheet: 'No such sheet' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const read = await openingSalariesService.read(loader(a), { file })
    expect(read).toMatchObject({ sheets: ['Salaries'], sheet: 'Salaries', headingRow: 1, rows: 1 })
    const suggested = (heading: string) => read.columns.find((c) => c.heading === heading)?.suggested
    expect(suggested('Employee No - ID')).toEqual({ use: 'EMPLOYEE_CODE' })
    // a component only by exactly its name; a column of numbers is never "not used" by itself; text and empty ones are
    expect(suggested(`BASIC ${tag} - Monthly`)).toEqual({ use: 'COMPONENT', salaryComponentId: basic })
    expect(suggested(`HOUSING ${tag} - Monthly`)).toBeNull()
    expect(suggested('Gross - Monthly')).toBeNull()
    expect(suggested('Employee Name - Name')).toEqual({ use: 'EMPLOYEE_NAME' })
    expect(suggested('Remarks')).toEqual({ use: 'IGNORE' })
    // a deduction is never offered for a salary breakup
    expect(read.components.map((c) => c.id)).toEqual(expect.arrayContaining([basic, hra, employerPf]))
    expect(read.components.map((c) => c.id)).not.toContain(deduction)
  })

  it('every column with values needs a use, and the sheet\'s own total is compulsory - until then no row is checked', async () => {
    const file = await sheetOf(headings, [line(1, plain.employeeCode, 30000, 15000, 3600)])
    const input = { file, effectiveFrom: from }
    const problems = async (cols: typeof columns) => (await openingSalariesService.check(loader(a), { ...input, columns: cols })).fileProblems
    // "Gross - Monthly" left without a use
    expect(await problems(columns.filter((c) => c.index !== 6))).toEqual([expect.stringContaining('"Gross - Monthly" has values in 1 row and no use')])
    // no total of the sheet's own
    expect(await problems(columns.map((c) => (c.use === 'MONTHLY_TOTAL' || c.use === 'ANNUAL_FIXED_CTC' ? { index: c.index, use: 'IGNORE' as const } : c)))).toEqual([expect.stringContaining("the sheet's own total")])
    // a deduction, the same component twice, no employee number
    expect(await problems(columns.map((c) => (c.index === 4 ? { ...c, salaryComponentId: deduction } : c)))).toEqual([expect.stringContaining('cannot be part of a salary breakup')])
    expect(await problems(columns.map((c) => (c.index === 4 ? { ...c, salaryComponentId: basic } : c)))).toEqual([expect.stringContaining('Two columns are set to')])
    expect(await problems(columns.map((c) => (c.index === 1 ? { index: 1, use: 'IGNORE' as const } : c)))).toEqual([expect.stringContaining('exactly one column as the employee number')])
    const checked = await openingSalariesService.check(loader(a), { ...input, columns: columns.filter((c) => c.index !== 6), save: true })
    expect(checked).toMatchObject({ saved: null, counts: { ready: 0, problems: 0 } })
    expect(await salariesOf(plain.id)).toEqual([])
  })

  it('each row is loaded, left out and listed, or to correct - and while any is to correct nothing is saved', async () => {
    const rows = [
      line(1, plain.employeeCode, 30000, 15000, 3600, 60000),
      // HR's sheet writes the number without its leading zeros, in small letters - the name confirms whom it means
      line(2, zeros.employeeCode.replace(/0+(?=[1-9]\d*$)/, '').toLowerCase(), 48666.67, 0, 0, null, undefined, undefined, zerosName.toUpperCase()),
      line(3, outside.employeeCode, 30000, 15000, 3600),
      line(4, `NOSUCH${tag}`, 30000, 15000, 3600),
      line(5, me.employeeCode, 30000, 15000, 3600),
      line(6, offered.employeeCode, 30000, 15000, 3600),
      line(7, left.employeeCode, 30000, 15000, 3600),
      line(8, abroad.employeeCode, 30000, 15000, 3600),
      [9, null, 'A total row', 1, 2, 3, 4, 5, 6, null, null],
    ]
    const wrong = [...rows, line(10, plain.employeeCode, 1, 1, 1), line(11, plain.employeeCode, 1, 1, 1)]
    const input = { effectiveFrom: from, columns }
    const group = userWith(me, [{ access: { SALARY: 'WRITE', EMPLOYEES: 'READ' }, rows: [row(null, null, null)] }])

    // a number found only with its zeros apart needs the name: the name column must be marked, and a row whose name is
    // not the name on record is to correct (a salary never lands on someone on the number alone)
    const unnamed = await openingSalariesService.check(loader(a), { ...input, columns: columns.map((c) => (c.index === 2 ? { index: 2, use: 'IGNORE' as const } : c)), file: await sheetOf(headings, rows), save: true })
    expect(unnamed).toMatchObject({ saved: null, fileProblems: [expect.stringContaining('1 employee number is found only with the leading zeros apart')], counts: { ready: 0 } })
    const otherName = await openingSalariesService.check(loader(a), { ...input, file: await sheetOf(headings, [line(2, zeros.employeeCode.replace(/0+(?=[1-9]\d*$)/, ''), 48666.67, 0, 0, null, undefined, undefined, 'Someone Else')]), save: true })
    expect(otherName).toMatchObject({ saved: null, counts: { ready: 0, problems: 1 }, items: [{ outcome: 'PROBLEM', employee: { employeeCode: zeros.employeeCode }, notes: [expect.stringContaining('only with the zeros apart, and the name in the sheet is not the name on record')] }] })
    // (written in full, the code needs no name)
    expect((await openingSalariesService.check(loader(a), { ...input, file: await sheetOf(headings, [line(2, zeros.employeeCode, 48666.67, 0, 0, null, undefined, undefined, 'Someone Else')]) })).counts).toMatchObject({ ready: 1, problems: 0 })
    expect(await salariesOf(zeros.id)).toEqual([])

    // the same employee twice: both rows are to correct, and saving saves nothing
    const twice = await openingSalariesService.check(loader(a), { ...input, file: await sheetOf(headings, wrong), save: true })
    expect(twice).toMatchObject({ saved: null, counts: { problems: 3 } })
    expect(twice.items.filter((i) => i.outcome === 'PROBLEM').map((i) => i.rowNumber)).toEqual([2, 11, 12])
    // an amount with more than 2 decimals is never rounded here; a total that does not add up shows a left-out column
    const decimals = await openingSalariesService.check(loader(a), { ...input, file: await sheetOf(headings, [line(1, plain.employeeCode, 30000.123, 15000, 3600, null, 48600.12, 583201)]), save: true })
    expect(decimals).toMatchObject({ saved: null, counts: { ready: 0, problems: 1 }, items: [{ outcome: 'PROBLEM', notes: [expect.stringContaining('more than 2 decimals')] }] })
    const total = await openingSalariesService.check(loader(a), { ...input, file: await sheetOf(headings, [line(1, plain.employeeCode, 30000, 15000, 3600, null, 50000, 600000)]), save: true })
    expect(total.items[0]).toMatchObject({ outcome: 'PROBLEM', notes: [expect.stringContaining("sheet's monthly total is 50,000.00, but the component columns add up to 48,600.00"), expect.stringContaining('annual fixed CTC')] })
    const text = await openingSalariesService.check(loader(a), { ...input, file: await sheetOf(headings, [line(1, plain.employeeCode, 'thirty thousand', 15000, 3600)]) })
    expect(text.items[0]).toMatchObject({ outcome: 'PROBLEM', notes: [expect.stringContaining('is not an amount')] })
    expect(await salariesOf(plain.id)).toEqual([])

    // the clean sheet, checked: two to load - one found with the zeros apart; the others left out and listed, each with why
    const file = await sheetOf(headings, rows)
    const checked = await openingSalariesService.check(loader(a), { ...input, file })
    expect(checked).toMatchObject({ rows: 9, saved: null, fileProblems: [], counts: { ready: 2, replaces: 0, same: 0, skipped: 7, problems: 0 }, matchedByNumber: 1, monthlyTotal: 48600 + 48666.67 })
    const why = (rowNumber: number) => checked.items.find((i) => i.rowNumber === rowNumber)
    // another company's person and a number nobody has read the same - and nothing of the person is shown
    expect(why(4)).toEqual({ rowNumber: 4, typed: outside.employeeCode, employee: null, outcome: 'SKIPPED', notes: [NOT_FOUND] })
    expect(why(5)).toMatchObject({ employee: null, outcome: 'SKIPPED', notes: [NOT_FOUND] })
    expect(why(6)).toMatchObject({ outcome: 'SKIPPED', notes: [expect.stringContaining('Your own salary')] })
    expect(why(7)).toMatchObject({ employee: { employeeCode: offered.employeeCode }, outcome: 'SKIPPED', notes: [expect.stringContaining('Already has a salary from')] })
    expect(why(8)).toMatchObject({ outcome: 'SKIPPED', notes: [expect.stringContaining('Has left')] })
    // (company A's loader does not reach the overseas company - someone who does is told why it is left out)
    expect(why(9)).toMatchObject({ outcome: 'SKIPPED', notes: [NOT_FOUND] })
    expect((await openingSalariesService.check(group, { ...input, file })).items.find((i) => i.rowNumber === 9)).toMatchObject({ outcome: 'SKIPPED', notes: [expect.stringContaining('not on India payroll')] })
    expect(why(10)).toMatchObject({ outcome: 'SKIPPED', notes: ['No employee number in this row'] })
    // the list as Excel: no amounts, and nothing of a person outside the uploader's access
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await (await openingSalariesService.report(loader(a), { ...input, file })).arrayBuffer())
    const report = book.getWorksheet('Rows')!
    expect((report.getRow(1).values as unknown[]).slice(1)).toEqual(['Row in the sheet', 'Employee number in the sheet', 'Employee code', 'Name', 'Number found', 'What happens', 'Why', 'Sheet country', 'Sheet currency'])
    expect((report.getRow(4).values as unknown[]).slice(1, 7)).toEqual([4, outside.employeeCode, '', '', '', 'Left out'])
    expect((report.getRow(3).values as unknown[]).slice(3, 7)).toEqual([zeros.employeeCode, zerosName, 'With the zeros apart', 'Will be loaded'])

    // saved: the opening salary of each, from the day given - or the day of joining when that is later
    const saved = await openingSalariesService.check(loader(a), { ...input, file, save: true })
    expect(saved).toMatchObject({ saved: 2, counts: { ready: 2, skipped: 7 } })
    expect(await salariesOf(plain.id)).toMatchObject([{ effectiveFrom: from, annualCtc: 583200, performancePayAnnual: 60000, reason: 'OTHER', jobChangeRequestId: null, approvedAt: null, createdById: me.id, lines: expect.arrayContaining([expect.objectContaining({ salaryComponentId: basic }), expect.objectContaining({ salaryComponentId: hra }), expect.objectContaining({ salaryComponentId: employerPf })]) }])
    // (48,666.67 a month is a whole-rupee 5,84,000 a year to the paisa; a column with nothing has no line)
    expect(await salariesOf(zeros.id)).toMatchObject([{ annualCtc: 584000, performancePayAnnual: null, lines: [{ salaryComponentId: basic }] }])
    expect((await salariesOf(offered.id)).map((s) => s.reason)).toEqual(['JOINING'])
    for (const person of [me, outside, left, abroad]) expect(await salariesOf(person.id)).toEqual([])
    const later = await openingSalariesService.check(loader(a), { ...input, effectiveFrom: day(2025, 4), file: await sheetOf(headings, [rows[0]!]) })
    expect(later.counts).toMatchObject({ replaces: 1 })
  })

  it('a second upload: the same figures change nothing; changed ones replace what the first loaded - until a pay run sent or approved has it', async () => {
    const input = { effectiveFrom: from, columns }
    const one = (basicPay: number) => sheetOf(headings, [line(1, plain.employeeCode, basicPay, 15000, 3600, 60000)])
    const [before] = await salariesOf(plain.id)
    // the same sheet again
    const same = await openingSalariesService.check(loader(a), { ...input, file: await one(30000), save: true })
    expect(same).toMatchObject({ saved: null, counts: { ready: 0, same: 1 }, items: [{ outcome: 'SAME' }] })
    // a corrected sheet: the row loaded earlier is replaced, the same row of the same day
    const changed = await openingSalariesService.check(loader(a), { ...input, file: await one(32000), save: true })
    expect(changed).toMatchObject({ saved: 1, counts: { replaces: 1 }, items: [{ outcome: 'REPLACES', employee: { employeeCode: plain.employeeCode } }] })
    expect(await salariesOf(plain.id)).toMatchObject([{ id: before!.id, annualCtc: 607200 }])
    // another day: the old row goes, a new one from that day
    const moved = await openingSalariesService.check(loader(a), { ...input, effectiveFrom: day(2026, 6), file: await one(32000), save: true })
    expect(moved).toMatchObject({ saved: 1 })
    const [now, ...others] = await salariesOf(plain.id)
    expect(others).toEqual([])
    expect(now).toMatchObject({ effectiveFrom: day(2026, 6), annualCtc: 607200 })
    expect(now!.id).not.toBe(before!.id)

    // a draft pay run copies the salary - a practice month - and the opening salary can still be replaced
    const setup = await payrollService.getSetup(admin, { payMonth: day(2117, 6) })
    const run = await payrollService.createRun(admin, { companyId: a, payMonth: day(2117, 6), expectedAttendanceFrom: setup.attendanceFrom, expectedAttendanceTo: setup.attendanceTo })
    expect(await prisma.payrollRunSalarySegment.count({ where: { employeeSalaryId: now!.id, runEmployee: { payrollRunId: run.id } } })).toBe(1)
    expect((await openingSalariesService.check(loader(a), { ...input, effectiveFrom: day(2026, 6), file: await one(33000) })).counts).toMatchObject({ replaces: 1 })
    // once the run is approved (or sent), it is left out - and a salary made by a job change always is
    await prisma.payrollRun.update({ where: { id: run.id }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: SYSTEM_ACTOR } })
    const kept = await openingSalariesService.check(loader(a), { ...input, effectiveFrom: day(2026, 6), file: await one(33000), save: true })
    expect(kept).toMatchObject({ saved: null, counts: { replaces: 0, skipped: 1 }, items: [{ outcome: 'SKIPPED', notes: [expect.stringContaining('in a pay run sent for approval or approved')] }] })
    expect(await salariesOf(plain.id)).toMatchObject([{ id: now!.id, annualCtc: 607200 }])
    await prisma.employeeSalary.update({ where: { id: (await salariesOf(zeros.id))[0]!.id }, data: { approvedAt: new Date(), approvedById: SYSTEM_ACTOR, ...by } })
    const approved = await openingSalariesService.check(loader(a), { ...input, file: await sheetOf(headings, [line(1, zeros.employeeCode, 50000, 0, 0)]) })
    expect(approved.items[0]).toMatchObject({ outcome: 'SKIPPED', notes: [expect.stringContaining('Already has a salary from')] })
  })

  it.each(['ID:IDR','VN:VND','ES:EUR','BH:BHD','TZ:TZS','AE:AED','ET:ETB','GB:GBP','PH:PHP','NG:USD','ZW:ZWG','SA:SAR','MY:MYR','CI:XOF','IQ:IQD','CA:INR','KE:KES','MM:MMK','NP:NPR','TH:THB','TR:TRY','US:USD'])('matches overseas sheets by posting and keeps the contract currency %s', async pair => {
    const [country, currency] = pair.split(':') as [string, string]
    const site = await prisma.workLocation.create({ data: { name: letters(16), countryCode: country, ...by } })
    const companyId = country === 'VN' ? a : overseas
    const person = await createEmployee({ companyId, plantId: (await createPlant(companyId)).id })
    await prisma.employee.update({ where: { id: person.id }, data: { workLocationId: site.id, updatedById: SYSTEM_ACTOR } })
    const file = await sheetOf(headings, [line(1, person.employeeCode, 30000000, 0, 0)])
    const input = { file, columns, effectiveFrom: from, save: true }
    const user = loader(companyId)
    const check = openingSalariesService.check
    const posting = { country, currency }
    expect((await check(user, input)).counts.skipped).toBe(1)
    expect((await check(user, { ...input, posting: { country: 'FR', currency } })).counts.skipped).toBe(1)
    expect(await check(user, { ...input, posting })).toMatchObject({ saved: 1, currency, monthlyTotal: 30000000, wageRule: null })
    expect(await prisma.employeeSalary.findMany({ where: { employeeId: person.id } })).toMatchObject([{ annualCtc: 360000000, currency }])
    expect((await check(user, { ...input, posting })).counts.same).toBe(1)
    expect((await check(user, { ...input, posting: { country, currency: currency === 'USD' ? 'INR' : 'USD' } })).counts.problems).toBe(1)
  })
})
