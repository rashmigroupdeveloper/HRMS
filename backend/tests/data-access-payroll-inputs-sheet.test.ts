import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// Monthly inputs from a sheet (the user, 2026-12-09): one row per employee, one column per component, loaded into a
// draft run. The single entry's rules row by row - a component entered each month, only people of the run, never one's
// own; a blank or 0 cell is nothing; by default the amounts are added next to what is there, with "replace existing"
// the inputs of the sheet's components are replaced for each person of the sheet; all the rows that can be loaded are
// saved, or none. Made-up people and amounts, a far-off pay month.

const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const payMonth = new Date(Date.UTC(2121, 2, 1))
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')

async function sheetOf(headings: string[], rows: (string | number | null)[][]) {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Inputs')
  sheet.addRow(headings)
  for (const cells of rows) sheet.addRow(cells)
  return new File([new Uint8Array(await book.xlsx.writeBuffer())], 'made-up-inputs.xlsx')
}

describe('Monthly inputs from a sheet', () => {
  const tag = letters(5)
  let a: number, b: number, runA: number
  let incentive: number, mess: number, basic: number
  type Who = { id: number; employeeCode: string; name: string; personId: number }
  let one: Who, two: Who, own: Who
  let outsiderCode: string
  const headings = ['Emp Code', 'Name', `Incentive ${tag}`, `Mess ${tag}`, 'Remarks']
  const columns = () => [
    { index: 0, use: 'EMPLOYEE_CODE' as const },
    { index: 1, use: 'EMPLOYEE_NAME' as const },
    { index: 2, use: 'COMPONENT' as const, salaryComponentId: incentive },
    { index: 3, use: 'COMPONENT' as const, salaryComponentId: mess },
    { index: 4, use: 'NOTE' as const },
  ]
  const payroll = (companyId: number, level: 'READ' | 'WRITE' = 'WRITE', id = 0) => userWith({ id, employeeCode: 'INPUTSHEET' }, [{ access: { PAYROLL: level, SALARY: 'READ' }, rows: [row(companyId, null, null, level)] }])
  const input = (file: File, more: Record<string, unknown> = {}) => ({ runId: runA, file, note: 'November amounts - made up', replaceExisting: false, columns: columns(), ...more })
  const inputsOf = async (personId: number) =>
    (await prisma.payrollInput.findMany({ where: { payrollRunEmployeeId: personId }, orderBy: { id: 'asc' }, select: { salaryComponentId: true, amount: true, note: true } })).map((i) => [i.salaryComponentId === incentive ? 'incentive' : i.salaryComponentId === mess ? 'mess' : 'other', i.amount.toNumber(), i.note])

  beforeAll(async () => {
    const [ca, cb] = [await createCompany(), await createCompany()]
    ;[a, b] = [ca.id, cb.id]
    for (const id of [a, b]) await companiesService.updateCompany({ id, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0077777', esicEmployerCode: '77665544332211009' }, 0)
    const [plantA, plantB] = [(await createPlant(a)).id, (await createPlant(b)).id]
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', displayOrder: 10 }, SYSTEM_ACTOR)).id
    incentive = (await salaryComponentsService.createSalaryComponent({ name: `Incentive ${tag}`, kind: 'EARNING', displayOrder: 200, enteredMonthly: true }, SYSTEM_ACTOR)).id
    mess = (await salaryComponentsService.createSalaryComponent({ name: `Mess ${tag}`, kind: 'DEDUCTION', displayOrder: 210, enteredMonthly: true }, SYSTEM_ACTOR)).id
    const make = async (companyId: number, plantId: number) => {
      const e = await createEmployee({ companyId, plantId })
      const named = await prisma.employee.update({ where: { id: e.id }, data: { lastName: `Inputsheet ${letters(4)}` }, select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true } })
      await prisma.$transaction((tx) => employeesService.saveSalary(named.id, { salaryStructureId: null, effectiveFrom: new Date(Date.UTC(2026, 0, 1)), annualCtc: 360000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: 30000 }] }, false, SYSTEM_ACTOR, tx))
      return { id: named.id, employeeCode: named.employeeCode, name: employeesService.fullName(named), personId: 0 }
    }
    ;[one, two, own] = [await make(a, plantA), await make(a, plantA), await make(a, plantA)]
    outsiderCode = (await make(b, plantB)).employeeCode
    const setup = await payrollService.getSetup(admin, { payMonth })
    runA = (await payrollService.createRun(payroll(a), { companyId: a, payMonth, expectedAttendanceFrom: setup.attendanceFrom, expectedAttendanceTo: setup.attendanceTo })).id
    for (const w of [one, two, own]) w.personId = (await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: runA, employeeId: w.id }, select: { id: true } })).id
  })
  afterAll(() => prisma.$disconnect())

  it('the run through whole-company Payroll Edit; only components entered each month; the columns are suggested', async () => {
    const file = await sheetOf(headings, [[one.employeeCode, one.name, 1500, 300, null]])
    await expect(inputsService.sheetRead(payroll(b), { runId: runA, file })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(inputsService.sheetRead(payroll(a, 'READ'), { runId: runA, file })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const read = await inputsService.sheetRead(payroll(a), { runId: runA, file })
    expect(read.columns.map((c) => c.suggested)).toEqual([{ use: 'EMPLOYEE_CODE' }, { use: 'EMPLOYEE_NAME' }, { use: 'COMPONENT', salaryComponentId: incentive }, { use: 'COMPONENT', salaryComponentId: mess }, { use: 'IGNORE' }])
    expect(read.components.map((c) => c.id)).toEqual(expect.arrayContaining([incentive, mess]))
    // a component of the salary is never offered, and refused when chosen
    expect(read.components.map((c) => c.id)).not.toContain(basic)
    const wrong = await inputsService.sheetCheck(payroll(a), input(file, { columns: columns().map((c) => (c.index === 2 ? { ...c, salaryComponentId: basic } : c)) }))
    expect(wrong.fileProblems).toEqual([expect.stringContaining('only an active component entered each month')])
    expect(wrong).toMatchObject({ counts: { ready: 0 }, saved: null })
  })

  it('each row by the single entry\'s rules; all the rows that can be loaded are saved, or none', async () => {
    const uploader = payroll(a, 'WRITE', own.id)
    const rows = [
      [one.employeeCode, one.name, 1500.5, 300, null],
      [two.employeeCode, two.name, 2000, 0, 'Night shifts in November - made up'],
      // someone of another company (not in this run), the uploader's own row, a row without amounts, a total row
      [outsiderCode, 'Someone', 100, 100, null],
      [own.employeeCode, own.name, 999, 0, null],
      [null, 'Total', 3500.5, 300, null],
    ]
    const file = await sheetOf(headings, rows)
    const checked = await inputsService.sheetCheck(uploader, input(file))
    expect(checked).toMatchObject({ fileProblems: [], counts: { ready: 2, replaces: 0, same: 0, skipped: 3, problems: 0 }, inputs: 3, removes: 0, alsoHas: 0, saved: null })
    expect(checked.totals).toEqual(expect.arrayContaining([{ salaryComponentId: incentive, component: `Incentive ${tag}`, kind: 'EARNING', people: 2, total: 3500.5 }, { salaryComponentId: mess, component: `Mess ${tag}`, kind: 'DEDUCTION', people: 1, total: 300 }]))
    const why = (rowNumber: number) => checked.items.find((i) => i.rowNumber === rowNumber)!
    expect(why(4)).toMatchObject({ outcome: 'SKIPPED', employee: null, notes: ['Nobody of this pay run has this number'] })
    expect(why(5)).toMatchObject({ outcome: 'SKIPPED', notes: [expect.stringContaining('Your own inputs')] })
    expect(await inputsOf(one.personId)).toEqual([])

    // a row to correct: nothing is saved
    const bad = await inputsService.sheetCheck(uploader, input(await sheetOf(headings, [rows[0]!, [two.employeeCode, two.name, 'fifteen hundred', -5, null]]), { save: true }))
    expect(bad).toMatchObject({ counts: { ready: 1, problems: 1 }, saved: null })
    expect(bad.items[0]!.notes.join(' | ')).toMatch(/is not an amount.*is below zero/)
    expect(await inputsOf(one.personId)).toEqual([])

    // saved: an input per amount above 0, the row's own note where it has one; the pay is to be worked out again
    const done = await inputsService.sheetCheck(uploader, input(file, { save: true }))
    expect(done.saved).toEqual({ people: 2, inputs: 3, removed: 0 })
    expect(await inputsOf(one.personId)).toEqual([['incentive', 1500.5, 'November amounts - made up'], ['mess', 300, 'November amounts - made up']])
    expect(await inputsOf(two.personId)).toEqual([['incentive', 2000, 'Night shifts in November - made up']])
    expect(await inputsOf(own.personId)).toEqual([])
    expect(await prisma.auditLog.count({ where: { model: 'PayrollInput', createdById: own.id } })).toBe(3)
  })

  it('a sheet again: added next to what is there, with a warning - or, ticked, put in its place', async () => {
    const uploader = payroll(a, 'WRITE', own.id)
    const file = await sheetOf(headings, [[one.employeeCode, one.name, 1800, null, null], [two.employeeCode, two.name, 2000, 150, null]])
    // not ticked: added, each person who already has one of these components is listed with a warning
    const added = await inputsService.sheetCheck(uploader, input(file))
    expect(added).toMatchObject({ counts: { ready: 2, replaces: 0 }, inputs: 3, removes: 0, alsoHas: 2 })
    expect(added.items.every((i) => i.outcome === 'READY' && i.notes[0]!.includes('added next to them'))).toBe(true)
    // ticked: the inputs of the sheet's components are replaced - a blank cell removes what was there
    const ticked = await inputsService.sheetCheck(uploader, input(file, { replaceExisting: true }))
    expect(ticked).toMatchObject({ counts: { ready: 0, replaces: 2 }, inputs: 3, removes: 3 })
    const saved = await inputsService.sheetCheck(uploader, input(file, { replaceExisting: true, save: true }))
    expect(saved.saved).toEqual({ people: 2, inputs: 3, removed: 3 })
    expect(await inputsOf(one.personId)).toEqual([['incentive', 1800, 'November amounts - made up']])
    expect(await inputsOf(two.personId)).toEqual([['incentive', 2000, 'November amounts - made up'], ['mess', 150, 'November amounts - made up']])
    // the same sheet again, ticked: every row "replaces" with the same amounts (nothing is lost)
    const again = await inputsService.sheetCheck(uploader, input(file, { replaceExisting: true, save: true }))
    expect(again.saved).toEqual({ people: 2, inputs: 3, removed: 3 })
    expect(await inputsOf(one.personId)).toEqual([['incentive', 1800, 'November amounts - made up']])
  })

  it('never on a run that is not a draft; the Excel of the check lists every row', async () => {
    const file = await sheetOf(headings, [[one.employeeCode, one.name, 10, null, null]])
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await (await inputsService.sheetReport(payroll(a), input(file))).arrayBuffer())
    expect((book.getWorksheet('Rows')!.getRow(1).values as unknown[]).slice(1)).toEqual(['Row in the sheet', 'Employee number in the sheet', 'Employee code', 'Name', 'Number found', 'Amounts', 'What happens', 'Why'])
    await prisma.payrollRun.update({ where: { id: runA }, data: { status: 'FINALISED' } })
    try {
      await expect(inputsService.sheetCheck(payroll(a), input(file))).rejects.toMatchObject({ code: 'CONFLICT' })
    } finally {
      await prisma.payrollRun.update({ where: { id: runA }, data: { status: 'DRAFT' } })
    }
  })
})
