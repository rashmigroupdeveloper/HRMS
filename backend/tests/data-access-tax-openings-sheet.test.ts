import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import * as openingsService from '../src/modules/payroll/tax-openings/tax-openings.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// The cut-over: opening tax figures from a sheet (the user, 2026-12-09). The single entry's rules row by row - Payroll
// Edit over the person's whole company, never one's own, someone outside reads as nobody; existing figures are left
// alone unless "replace existing figures" is ticked (and then only where the uploader may see them); paise are rounded
// to the rupee; all the rows that can be loaded are saved, or none. Made-up people and figures, a far-off tax year.

const day = (year: number, month: number, date = 1) => new Date(Date.UTC(year, month - 1, date))
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
const taxYearFrom = day(2119, 4)
const throughPayMonth = day(2119, 10)

async function sheetOf(headings: string[], rows: (string | number | null)[][]) {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Tax so far')
  sheet.addRow(headings)
  for (const cells of rows) sheet.addRow(cells)
  return new File([new Uint8Array(await book.xlsx.writeBuffer())], 'made-up-tax.xlsx')
}

describe('The cut-over: opening tax figures from a sheet', () => {
  const tag = letters(5)
  let a: number, b: number
  type Who = { id: number; employeeCode: string; name: string }
  let one: Who, two: Who, zeros: Who, own: Who, outsider: Who
  const headings = ['Employee No', 'Name', 'Taxable Income', 'TDS', 'Remarks']
  const columns = [
    { index: 0, use: 'EMPLOYEE_CODE' as const },
    { index: 1, use: 'EMPLOYEE_NAME' as const },
    { index: 2, use: 'TAXABLE_INCOME' as const },
    { index: 3, use: 'TAX_DEDUCTED' as const },
    { index: 4, use: 'IGNORE' as const },
  ]
  const payroll = (companyId: number, access: Record<string, 'READ' | 'WRITE'> = { PAYROLL: 'WRITE', SALARY: 'READ' }, id = 0) => userWith({ id, employeeCode: 'TAXSHEET' }, [{ access, rows: [row(companyId, null, null)] }])
  const input = (file: File, more: Record<string, unknown> = {}) => ({ file, taxYearFrom, throughPayMonth, replaceExisting: false, columns, ...more })
  const saved = (employeeId: number) => prisma.taxOpeningBalance.findUnique({ where: { employeeId_taxYearFrom: { employeeId, taxYearFrom } }, select: { taxableIncome: true, taxDeducted: true, throughPayMonth: true, note: true } })

  beforeAll(async () => {
    const [ca, cb] = [await createCompany(), await createCompany()]
    ;[a, b] = [ca.id, cb.id]
    const [plantA, plantB] = [(await createPlant(a)).id, (await createPlant(b)).id]
    const make = async (companyId: number, plantId: number): Promise<Who> => {
      const e = await createEmployee({ companyId, plantId })
      const named = await prisma.employee.update({ where: { id: e.id }, data: { lastName: `Taxsheet ${letters(4)}` }, select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true } })
      return { id: named.id, employeeCode: named.employeeCode, name: employeesService.fullName(named) }
    }
    ;[one, two, zeros, own, outsider] = [await make(a, plantA), await make(a, plantA), await make(a, plantA), await make(a, plantA), await make(b, plantB)]
    // the third person's code in the system's style - the sheet writes it without the zeros
    const zeroCode = `T${tag}0${String(10000 + Math.floor(Math.random() * 89999))}`
    await prisma.employee.update({ where: { id: zeros.id }, data: { employeeCode: zeroCode } })
    zeros.employeeCode = zeroCode
  })
  afterAll(() => prisma.$disconnect())

  it('the columns are suggested, never assumed - and every column with values needs a use', async () => {
    const file = await sheetOf(headings, [[one.employeeCode, one.name, 412000, 3100, 'made up']])
    await expect(openingsService.sheetRead(payroll(a, { PAYROLL: 'READ' }), { file })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const read = await openingsService.sheetRead(payroll(a), { file })
    expect(read).toMatchObject({ sheet: 'Tax so far', rows: 1 })
    expect(read.columns.map((c) => c.suggested)).toEqual(['EMPLOYEE_CODE', 'EMPLOYEE_NAME', 'TAXABLE_INCOME', 'TAX_DEDUCTED', 'IGNORE'])
    const unsaid = await openingsService.sheetCheck(payroll(a), input(file, { columns: columns.filter((c) => c.index !== 3) }))
    expect(unsaid.fileProblems).toEqual(expect.arrayContaining([expect.stringContaining('income tax deducted so far'), expect.stringContaining('"TDS" has values in 1 row and no use')]))
    expect(unsaid).toMatchObject({ counts: { ready: 0 }, saved: null })
  })

  it('each row by the single entry\'s rules; paise are rounded; all the rows that can be loaded are saved, or none', async () => {
    const rows = [
      [one.employeeCode, one.name, 412345.67, 3100.5, null],
      // the number without its zeros, the name in capitals
      [zeros.employeeCode.replace(/0+(?=[1-9]\d*$)/, '').toLowerCase(), zeros.name.toUpperCase(), 250000, 0, null],
      // someone of another company, a number nobody has, the uploader's own, a row without a number
      [outsider.employeeCode, outsider.name, 100000, 1000, null],
      [`NOBODY${tag}`, 'Someone Else', 100000, 1000, null],
      [own.employeeCode, own.name, 100000, 1000, null],
      [null, 'Total', 962345.67, 5100.5, null],
    ]
    const file = await sheetOf(headings, rows)
    const uploader = payroll(a, { PAYROLL: 'WRITE', SALARY: 'READ' }, own.id)
    const checked = await openingsService.sheetCheck(uploader, input(file))
    expect(checked).toMatchObject({ fileProblems: [], counts: { ready: 2, replaces: 0, same: 0, skipped: 4, problems: 0 }, matchedByNumber: 1, rounded: 2, totals: { taxableIncome: 412346 + 250000, taxDeducted: 3101 }, saved: null })
    // someone outside the uploader's company reads exactly as a number nobody has - and is never named
    const notes = (rowNumber: number) => checked.items.find((i) => i.rowNumber === rowNumber)
    expect(notes(4)).toEqual({ rowNumber: 4, typed: outsider.employeeCode, employee: null, outcome: 'SKIPPED', notes: notes(5)!.notes })
    expect(notes(6)).toMatchObject({ outcome: 'SKIPPED', employee: null, notes: [expect.stringContaining('Your own figures')] })
    expect(notes(7)).toMatchObject({ outcome: 'SKIPPED', notes: ['No employee number in this row'] })
    expect(await saved(one.id)).toBeNull()

    // a row to correct: nothing is saved at all
    const wrong = await openingsService.sheetCheck(uploader, input(await sheetOf(headings, [rows[0]!, [two.employeeCode, two.name, 'four lakh', 10, null]]), { save: true }))
    expect(wrong).toMatchObject({ counts: { ready: 1, problems: 1 }, saved: null })
    expect(wrong.items[0]).toMatchObject({ outcome: 'PROBLEM', employee: { employeeCode: two.employeeCode }, notes: [expect.stringContaining('is not an amount')] })
    expect(await saved(one.id)).toBeNull()
    // the same person twice, a name that is not the one on record, no name column for a number found by its zeros
    const zeroRow = (name: string) => [zeros.employeeCode.replace(/0+(?=[1-9]\d*$)/, ''), name, 1, 1, null]
    expect((await openingsService.sheetCheck(uploader, input(await sheetOf(headings, [rows[0]!, rows[0]!])))).counts).toMatchObject({ ready: 0, problems: 2 })
    expect((await openingsService.sheetCheck(uploader, input(await sheetOf(headings, [zeroRow('Someone Else')])))).items[0]).toMatchObject({ outcome: 'PROBLEM', employee: null, notes: [expect.stringContaining('the name in the sheet is not the name on record')] })
    expect((await openingsService.sheetCheck(uploader, input(await sheetOf(headings, [zeroRow(zeros.name)]), { columns: columns.map((c) => (c.index === 1 ? { index: 1, use: 'IGNORE' as const } : c)) }))).fileProblems).toEqual([expect.stringContaining('found only with the leading zeros apart')])

    // saved: the two people, in whole rupees, with the sheet's month and note
    const done = await openingsService.sheetCheck(uploader, input(file, { save: true, note: 'Old payroll, April - October (made up)' }))
    expect(done).toMatchObject({ counts: { ready: 2, skipped: 4 }, saved: 2 })
    expect(await saved(one.id)).toEqual({ taxableIncome: 412346, taxDeducted: 3101, throughPayMonth, note: 'Old payroll, April - October (made up)' })
    expect(await saved(zeros.id)).toMatchObject({ taxableIncome: 250000, taxDeducted: 0 })
    expect(await saved(outsider.id)).toBeNull()
    expect(await saved(own.id)).toBeNull()
  })

  it('someone who already has figures is left alone and listed - replaced only when that is ticked, and only where the uploader may see them', async () => {
    const uploader = payroll(a, { PAYROLL: 'WRITE', SALARY: 'READ' }, own.id)
    const file = await sheetOf(headings, [[one.employeeCode, one.name, 500000, 4000, null], [zeros.employeeCode, zeros.name, 250000, 0, null], [two.employeeCode, two.name, 90000, 0, null]])
    // not ticked: the changed one is left out, the same one is "already there", the new one is loaded
    const left = await openingsService.sheetCheck(uploader, input(file))
    expect(left.counts).toEqual({ ready: 1, replaces: 0, same: 1, skipped: 1, problems: 0 })
    expect(left.items.find((i) => i.employee?.employeeCode === one.employeeCode)).toMatchObject({ outcome: 'SKIPPED', notes: [expect.stringContaining('Already has opening figures for this tax year')] })
    // ticked, but without Salary View over the company: figures the uploader cannot see are not replaced
    const blind = await openingsService.sheetCheck(payroll(a, { PAYROLL: 'WRITE' }, own.id), input(file, { replaceExisting: true }))
    expect(blind.items.find((i) => i.employee?.employeeCode === one.employeeCode)).toMatchObject({ outcome: 'SKIPPED', notes: [expect.stringContaining('you cannot see')] })
    // ticked: shown as "will replace" before anything is saved, then replaced
    const ticked = await openingsService.sheetCheck(uploader, input(file, { replaceExisting: true }))
    expect(ticked.counts).toEqual({ ready: 1, replaces: 1, same: 1, skipped: 0, problems: 0 })
    expect(await saved(one.id)).toMatchObject({ taxableIncome: 412346 })
    expect(await openingsService.sheetCheck(uploader, input(file, { replaceExisting: true, save: true }))).toMatchObject({ saved: 2 })
    expect(await saved(one.id)).toMatchObject({ taxableIncome: 500000, taxDeducted: 4000 })
    expect(await saved(two.id)).toMatchObject({ taxableIncome: 90000 })
    // (in the change history, by the uploader)
    expect(await prisma.auditLog.count({ where: { model: 'TaxOpeningBalance', employeeId: one.id, createdById: own.id } })).toBeGreaterThan(0)
  })

  it('another company\'s payroll loads nobody of this one; the Excel of the check has no amounts', async () => {
    const file = await sheetOf(headings, [[one.employeeCode, one.name, 999999, 9999, null], [outsider.employeeCode, outsider.name, 70000, 700, null]])
    const other = await openingsService.sheetCheck(payroll(b), input(file, { replaceExisting: true, save: true }))
    expect(other).toMatchObject({ counts: { ready: 1, replaces: 0, skipped: 1 }, saved: 1 })
    expect(other.items).toEqual([{ rowNumber: 2, typed: one.employeeCode, employee: null, outcome: 'SKIPPED', notes: ['No employee with this number (or outside your Payroll access)'] }])
    expect(await saved(one.id)).toMatchObject({ taxableIncome: 500000 })
    expect(await saved(outsider.id)).toMatchObject({ taxableIncome: 70000, taxDeducted: 700 })

    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await (await openingsService.sheetReport(payroll(b), input(file))).arrayBuffer())
    const sheet = book.getWorksheet('Rows')!
    expect((sheet.getRow(1).values as unknown[]).slice(1)).toEqual(['Row in the sheet', 'Employee number in the sheet', 'Employee code', 'Name', 'Number found', 'What happens', 'Why'])
    const text = JSON.stringify(sheet.getSheetValues())
    expect(text).not.toContain('999999')
    expect(text).not.toContain(one.name)
    expect(text).toContain(outsider.name)
  })
})
