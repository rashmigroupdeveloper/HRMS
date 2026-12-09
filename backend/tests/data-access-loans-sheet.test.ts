import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { loansService } from '#modules/loans'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { loanComponents } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

// The cut-over: loans brought over from a sheet, and taking one back (the user, 2026-12-09). Each row by the single
// entry's rules - Payroll Edit over the borrower's whole company, never one's own, someone outside reads as nobody; the
// loan's reference tells one already brought over; all the rows that can be loaded are saved, or none. A loan brought
// over by mistake is taken back (cancelled, never deleted) while nothing was recovered on it here. Made-up people,
// loans and figures.

const day = (year: number, month: number, date = 1) => new Date(Date.UTC(year, month - 1, date))
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })

async function sheetOf(headings: string[], rows: (string | number | Date | null)[][], format?: (sheet: ExcelJS.Worksheet) => void) {
  const book = new ExcelJS.Workbook()
  const sheet = book.addWorksheet('Loans')
  sheet.addRow(headings)
  for (const cells of rows) sheet.addRow(cells)
  format?.(sheet)
  return new File([new Uint8Array(await book.xlsx.writeBuffer())], 'made-up-loans.xlsx')
}

describe('The cut-over: loans brought over from a sheet', () => {
  const tag = letters(5)
  let a: number, b: number
  type Who = { id: number; employeeCode: string; name: string }
  let one: Who, two: Who, own: Who, outsider: Who
  let advance: number, housing: number
  const headings = ['Emp Code', 'Employee Name', 'Loan No', 'Loan Type', 'Amount', 'Instalments', 'EMI', 'Rate', 'Repaid', 'Repaid up to', 'First month', 'Remarks']
  const columns = (['EMPLOYEE_CODE', 'EMPLOYEE_NAME', 'REFERENCE', 'LOAN_TYPE', 'AMOUNT', 'INSTALMENTS', 'INSTALMENT', 'INTEREST_RATE', 'ALREADY_REPAID', 'REPAID_UP_TO', 'FIRST_RECOVERY_MONTH', 'IGNORE'] as const).map((use, index) => ({ index, use }))
  const payroll = (companyId: number, access: Record<string, 'READ' | 'WRITE'> = { PAYROLL: 'WRITE', SALARY: 'READ' }, id = 0) => userWith({ id, employeeCode: 'LOANSHEET' }, [{ access, rows: [row(companyId, null, null)] }])
  const input = (file: File, more: Record<string, unknown> = {}) => ({ file, reason: 'Running in the old system - made up', columns, ...more })
  const loansOf = (employeeId: number) => prisma.employeeLoan.findMany({ where: { employeeId }, orderBy: { id: 'asc' }, select: { id: true, status: true, sourceReference: true, amount: true, instalments: true, instalment: true, interestRatePercent: true, firstRecoveryMonth: true, disbursedOn: true, reason: true, loanTypeId: true, recoveries: { select: { kind: true, principal: true, recoveredOn: true } } } })
  // a row of the sheet: someone's loan as the old system has it
  const loan = (w: Who, reference: string, more: Partial<{ type: string; amount: number; count: number; emi: number | string; rate: number | null; repaid: number; upto: Date | string; first: Date | string }> = {}) => [w.employeeCode, w.name, reference, more.type ?? `Festival advance ${tag}`, more.amount ?? 24000, more.count ?? 12, more.emi ?? 2000, more.rate === undefined ? 0 : more.rate, more.repaid ?? 6000, more.upto ?? day(2026, 11, 30), more.first ?? 'Dec 2026', null]

  beforeAll(async () => {
    const [ca, cb] = [await createCompany(), await createCompany()]
    ;[a, b] = [ca.id, cb.id]
    const [plantA, plantB] = [(await createPlant(a)).id, (await createPlant(b)).id]
    const make = async (companyId: number, plantId: number): Promise<Who> => {
      const e = await createEmployee({ companyId, plantId })
      const named = await prisma.employee.update({ where: { id: e.id }, data: { lastName: `Loansheet ${letters(4)}` }, select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true } })
      return { id: named.id, employeeCode: named.employeeCode, name: employeesService.fullName(named) }
    }
    ;[one, two, own, outsider] = [await make(a, plantA), await make(a, plantA), await make(a, plantA), await make(b, plantB)]
    const { recovery } = await loanComponents()
    const type = { minServiceMonths: 0, maxInstalments: 60, maxOpen: 5, maxInstalmentPercentOfGross: 50, recoveryComponentId: recovery, isActive: true }
    advance = (await loansService.saveType(admin, { ...type, name: `Festival advance ${tag}`, method: 'NO_INTEREST', interestRatePercent: 0, taxableBenefit: false })).id
    housing = (await loansService.saveType(admin, { ...type, name: `Housing loan ${tag}`, method: 'REDUCING_BALANCE', interestRatePercent: 6, taxableBenefit: true })).id
  })
  afterAll(() => prisma.$disconnect())

  it('the columns are suggested, never assumed; what the sheet has no column for is typed once for the whole sheet', async () => {
    const file = await sheetOf(headings, [loan(one, 'L-1')])
    await expect(loansService.sheetRead(payroll(a, { PAYROLL: 'READ' }), { file })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const read = await loansService.sheetRead(payroll(a), { file })
    expect(read).toMatchObject({ sheet: 'Loans', rows: 1 })
    expect(read.columns.slice(0, 4).map((c) => c.suggested)).toEqual(['EMPLOYEE_CODE', 'EMPLOYEE_NAME', 'REFERENCE', 'LOAN_TYPE'])
    // (the amounts are for HR to say - nothing is guessed from "Amount" or "EMI")
    expect(read.columns[4]!.suggested).toBeNull()
    expect(read.loanTypes.map((t) => t.id)).toEqual(expect.arrayContaining([advance, housing]))
    // without the type, day and month columns - and nothing typed for the sheet - no row is checked
    const bare = await loansService.sheetCheck(payroll(a), input(file, { columns: columns.map((c) => ([3, 9, 10].includes(c.index) ? { index: c.index, use: 'IGNORE' as const } : c)) }))
    expect(bare.fileProblems).toEqual([expect.stringContaining('loan type of the sheet'), expect.stringContaining('repaid up to'), expect.stringContaining('first month')])
    expect(bare).toMatchObject({ counts: { ready: 0 }, saved: null })
    const noReference = await loansService.sheetCheck(payroll(a), input(file, { columns: columns.filter((c) => c.index !== 2) }))
    expect(noReference.fileProblems).toEqual(expect.arrayContaining([expect.stringContaining("loan's reference in the old system"), expect.stringContaining('"Loan No" has values')]))
  })

  it('each row by the single entry\'s rules; all the rows that can be loaded are brought over, or none', async () => {
    const uploader = payroll(a, { PAYROLL: 'WRITE', SALARY: 'READ' }, own.id)
    const rows = [
      loan(one, 'L-1'),
      // a second loan of the same person, with interest - the rate written as a percentage cell (6%)
      loan(one, 'L-2', { type: `housing loan ${tag}`.toUpperCase(), amount: 120000, count: 24, emi: 5500, rate: 0.06, repaid: 20000.5, upto: '2026-11-30', first: day(2026, 12, 15) }),
      loan(two, 'L-3', { repaid: 0 }),
      // someone of another company, a number nobody has, the uploader's own
      loan(outsider, 'L-4'),
      [`NOBODY${tag}`, 'Someone Else', 'L-5', `Festival advance ${tag}`, 1000, 1, 1000, 0, 0, day(2026, 11, 30), 'Dec 2026', null],
      loan(own, 'L-6'),
    ]
    const percent = (sheet: ExcelJS.Worksheet) => void (sheet.getCell('H3').numFmt = '0%')
    const file = await sheetOf(headings, rows, percent)
    const checked = await loansService.sheetCheck(uploader, input(file))
    expect(checked).toMatchObject({ fileProblems: [], counts: { ready: 3, same: 0, skipped: 3, problems: 0 }, rateFromType: false, totals: { amount: 24000 + 120000 + 24000, alreadyRepaid: 6000 + 20000.5, owed: 18000 + 99999.5 + 24000 }, saved: null })
    const item = (rowNumber: number) => checked.items.find((i) => i.rowNumber === rowNumber)!
    // someone outside the uploader's company reads exactly as a number nobody has - never named, the loan's reference not shown
    expect(item(5)).toEqual({ rowNumber: 5, typed: outsider.employeeCode, reference: '', employee: null, outcome: 'SKIPPED', notes: item(6).notes })
    expect(item(7)).toMatchObject({ outcome: 'SKIPPED', employee: null, notes: [expect.stringContaining('Your own loan')] })
    expect(await loansOf(one.id)).toEqual([])

    // rows to correct: nothing is brought over at all
    const wrongRows = [
      loan(one, 'L-1'),
      loan(two, 'L-3', { repaid: 24000 }),
      loan(two, 'L-7', { type: 'No such type' }),
      loan(two, 'L-8', { rate: 4 }),
      loan(two, 'L-9', { upto: '05/06/2026' }),
      loan(two, 'L-10', { emi: 2000.5, first: 'next month' }),
      loan(two, '', {}),
      loan(two, 'L-11'),
      loan(two, 'L-11'),
      // a blank rate in the rate column: to correct for a type with interest (never the type's rate silently)
      loan(two, 'L-12', { type: `Housing loan ${tag}`, rate: null }),
    ]
    const wrong = await loansService.sheetCheck(uploader, input(await sheetOf(headings, wrongRows), { save: true }))
    expect(wrong).toMatchObject({ counts: { ready: 1, problems: 9 }, saved: null })
    const why = (rowNumber: number) => wrong.items.find((i) => i.rowNumber === rowNumber)!.notes.join(' | ')
    expect(why(3)).toContain('Nothing is owed any more')
    expect(why(4)).toContain('No loan type is called "No such type"')
    expect(why(5)).toContain('This kind has no interest')
    expect(why(6)).toContain('can be read two ways')
    expect(why(7)).toContain('is not a month')
    expect(why(8)).toContain('No reference of the loan')
    expect(why(9)).toContain('rows 9 and 10')
    expect(why(11)).toContain('No interest rate in this row')
    expect(await loansOf(one.id)).toEqual([])

    // brought over: running loans, what was repaid elsewhere as each one's opening row
    const done = await loansService.sheetCheck(uploader, input(file, { save: true }))
    expect(done).toMatchObject({ counts: { ready: 3, skipped: 3 }, saved: 3 })
    const [first, second] = await loansOf(one.id)
    expect(first).toMatchObject({ status: 'ACTIVE', sourceReference: 'L-1', loanTypeId: advance, instalments: 12, firstRecoveryMonth: day(2026, 12), disbursedOn: day(2026, 11, 30), reason: 'Running in the old system - made up' })
    expect([first!.amount.toNumber(), first!.instalment.toNumber(), first!.interestRatePercent.toNumber()]).toEqual([24000, 2000, 0])
    expect(first!.recoveries.map((r) => [r.kind, r.principal.toNumber(), r.recoveredOn])).toEqual([['OPENING', 6000, day(2026, 11, 30)]])
    // the type by its name whatever the capitals; 6% read as 6; a date cell as its month
    expect(second).toMatchObject({ sourceReference: 'L-2', loanTypeId: housing, instalments: 24, firstRecoveryMonth: day(2026, 12) })
    expect([second!.amount.toNumber(), second!.instalment.toNumber(), second!.interestRatePercent.toNumber(), second!.recoveries[0]!.principal.toNumber()]).toEqual([120000, 5500, 6, 20000.5])
    // nothing repaid yet: no opening row
    expect((await loansOf(two.id))[0]).toMatchObject({ sourceReference: 'L-3', recoveries: [] })
    expect(await loansOf(outsider.id)).toEqual([])
    expect(await loansOf(own.id)).toEqual([])

    // the same sheet again: every loan is "already brought over" - nothing twice
    const again = await loansService.sheetCheck(uploader, input(file, { save: true }))
    expect(again).toMatchObject({ counts: { ready: 0, same: 3, skipped: 3 }, saved: null })
    expect((await loansOf(one.id)).length).toBe(2)
  })

  it('a sheet without the type, rate, day and month columns takes them from what is typed for the sheet and the type\'s own rate', async () => {
    const file = await sheetOf(['Emp Code', 'Employee Name', 'Loan No', 'Amount', 'Instalments', 'EMI', 'Repaid'], [[two.employeeCode, two.name, 'H-1', 60000, 12, 5200, 10000]])
    const few = (['EMPLOYEE_CODE', 'EMPLOYEE_NAME', 'REFERENCE', 'AMOUNT', 'INSTALMENTS', 'INSTALMENT', 'ALREADY_REPAID'] as const).map((use, index) => ({ index, use }))
    const done = await loansService.sheetCheck(payroll(a), input(file, { columns: few, loanTypeId: housing, repaidUpTo: day(2026, 11, 25), firstRecoveryMonth: day(2026, 12), save: true }))
    expect(done).toMatchObject({ counts: { ready: 1 }, rateFromType: true, saved: 1 })
    const brought = (await loansOf(two.id)).find((l) => l.sourceReference === 'H-1')!
    expect(brought).toMatchObject({ loanTypeId: housing, firstRecoveryMonth: day(2026, 12), disbursedOn: day(2026, 11, 25) })
    expect(brought.interestRatePercent.toNumber()).toBe(6)
  })

  it('a loan brought over by mistake is taken back while nothing was recovered on it here - cancelled, never deleted', async () => {
    const [first] = await loansOf(one.id)
    const id = first!.id
    await expect(loansService.takeBack(payroll(b), { id, reason: 'Wrong sheet - made up' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(loansService.takeBack(payroll(a, { PAYROLL: 'READ', SALARY: 'READ' }), { id, reason: 'Wrong sheet - made up' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(loansService.takeBack(payroll(a, { PAYROLL: 'WRITE', SALARY: 'READ' }, one.id), { id, reason: 'Wrong sheet - made up' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    // an early payment was recorded here on the second loan: it can only be written off now
    const second = (await loansOf(one.id))[1]!
    await loansService.prepay(payroll(a), { id: second.id, amount: 1000, recoveredOn: day(2026, 12, 1), reference: 'Made-up receipt' })
    await expect(loansService.takeBack(payroll(a), { id: second.id, reason: 'Wrong sheet - made up' })).rejects.toMatchObject({ code: 'CONFLICT' })

    const taken = await loansService.takeBack(payroll(a), { id, reason: 'Wrong sheet - made up' })
    expect(taken).toMatchObject({ status: 'CANCELLED' })
    const kept = (await loansOf(one.id))[0]!
    expect(kept).toMatchObject({ id, status: 'CANCELLED', sourceReference: 'L-1' })
    expect(kept.reason).toContain('Taken back on')
    expect(kept.reason).toContain('Wrong sheet - made up')
    expect(kept.recoveries.map((r) => r.kind)).toEqual(['OPENING'])
    await expect(loansService.takeBack(payroll(a), { id, reason: 'Twice - made up' })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await prisma.auditLog.count({ where: { model: 'EmployeeLoan', recordId: id } })).toBeGreaterThan(1)

    // its reference may be brought over again - by the sheet, and by the single entry
    const file = await sheetOf(headings, [loan(one, 'L-1', { amount: 30000, emi: 2500 })])
    expect(await loansService.sheetCheck(payroll(a), input(file, { save: true }))).toMatchObject({ counts: { ready: 1, same: 0 }, saved: 1 })
    const all = await loansOf(one.id)
    expect(all.filter((l) => l.sourceReference === 'L-1').map((l) => [l.status, l.amount.toNumber()])).toEqual([['CANCELLED', 24000], ['ACTIVE', 30000]])
    // a loan asked for here (no reference) is never "taken back"
    const asked = await prisma.employeeLoan.create({ data: { employeeId: two.id, loanTypeId: advance, amount: 1000, interestRatePercent: 0, instalments: 1, instalment: 1000, firstRecoveryMonth: day(2026, 12), status: 'ACTIVE', reason: 'Made up', disbursalMode: 'OUTSIDE_PAYROLL', createdById: 0, updatedById: 0 }, select: { id: true } })
    await expect(loansService.takeBack(payroll(a), { id: asked.id, reason: 'Not a brought-over one' })).rejects.toMatchObject({ code: 'CONFLICT' })
  })
})
