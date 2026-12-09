import { createdBy, prisma, SYSTEM_ACTOR, type AccessArea, type AccessLevel } from '#core/db/prisma'
import { employeeLettersService } from '#modules/employee-letters'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import * as statementsService from '../src/modules/payroll/ctc-statements/ctc-statements.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// B3, the annual CTC statement (approved by the user 2026-12-10). Made-up figures in a far-off tax year (2160-61) no
// other test file uses. No real PDF: a template needs a letterhead - the writer is replaced and what it is given checked.

const by = createdBy(SYSTEM_ACTOR)
const day = (text: string) => new Date(`${text}T00:00:00.000Z`)
const taxYearFrom = day('2160-04-01')
type Written = { kind: string; values: Record<string, string | undefined>; blocks: Record<string, { rows: { text: string }[][] }> }
const written: Written[] = []

let a: number
let b: number
let template: number
let staff: Awaited<ReturnType<typeof createEmployee>>
let noSalary: Awaited<ReturnType<typeof createEmployee>>
let hr: Awaited<ReturnType<typeof createEmployee>>
let elsewhere: Awaited<ReturnType<typeof createEmployee>>

const viewer = (grants: Partial<Record<AccessArea, AccessLevel>>, companyId: number) => userWith(hr, [{ access: { EMPLOYEES: 'READ', ...grants }, rows: [row(companyId, null, null, 'WRITE')] }])

beforeAll(async () => {
  // the PDF writer and the template's readiness: replaced on the module the letters actually use
  const writer = await vi.importActual<typeof import('../src/modules/letter-templates/letter-templates.service.js')>('../src/modules/letter-templates/letter-templates.service.js')
  vi.spyOn(writer, 'writeLetter').mockImplementation(async (options) => {
    written.push(options as unknown as Written)
    return Buffer.from('%PDF-1.4\n%%EOF')
  })
  vi.spyOn(writer, 'listCtcStatementTemplates').mockImplementation(async () => [{ id: template, name: 'Made-up CTC statement', ready: true }])

  a = (await createCompany()).id
  b = (await createCompany()).id
  const plantA = (await createPlant(a)).id
  staff = await createEmployee({ companyId: a, plantId: plantA })
  noSalary = await createEmployee({ companyId: a, plantId: plantA })
  hr = await createEmployee({ companyId: a, plantId: plantA })
  elsewhere = await createEmployee({ companyId: b, plantId: (await createPlant(b)).id })
  template = (await prisma.letterTemplate.create({ data: { kind: 'CTC_STATEMENT', name: `CTC statement ${a}`, body: '{}', ...by }, select: { id: true } })).id
  const payslip = (await prisma.letterTemplate.create({ data: { kind: 'PAYSLIP', name: `Payslip ${a}`, body: '{}', ...by }, select: { id: true } })).id
  const component = async (kind: 'EARNING' | 'EMPLOYER_CONTRIBUTION' | 'DEDUCTION', name: string) =>
    (await prisma.salaryComponent.create({ data: { name: `${name} ${a}`, kind, displayOrder: kind === 'EARNING' ? 1 : 2, ...by }, select: { id: true } })).id
  const [basic, pf, deduction] = [await component('EARNING', 'CTC basic'), await component('EMPLOYER_CONTRIBUTION', 'CTC employer PF'), await component('DEDUCTION', 'CTC canteen')]
  for (const e of [staff, hr, elsewhere]) {
    const salary = await prisma.employeeSalary.create({ data: { employeeId: e.id, effectiveFrom: day('2020-01-01'), annualCtc: 13440, currency: 'INR', reason: 'OTHER', ...by }, select: { id: true } })
    await prisma.employeeSalaryLine.createMany({ data: [{ employeeSalaryId: salary.id, salaryComponentId: basic, monthlyAmount: 1000, ...by }, { employeeSalaryId: salary.id, salaryComponentId: pf, monthlyAmount: 120, ...by }] })
  }
  // two months approved and released; a third approved but its payslips not released (not counted)
  const run = async (payMonth: string, released: boolean) => {
    const id = (await prisma.payrollRun.create({
      data: {
        companyId: a, payMonth: day(payMonth), attendanceFrom: day(payMonth), attendanceTo: day(payMonth), status: 'FINALISED', finalisedAt: new Date(), finalisedById: 0,
        ...(released && { payslipTemplateId: payslip, payslipsReleasedAt: new Date(), payslipsReleasedById: SYSTEM_ACTOR }), ...by,
      },
      select: { id: true },
    })).id
    const member = (await prisma.payrollRunEmployee.create({ data: { payrollRunId: id, employeeId: staff.id, employeeCode: staff.employeeCode, ...by }, select: { id: true } })).id
    await prisma.payrollRunLine.createMany({ data: [
      { payrollRunEmployeeId: member, salaryComponentId: basic, amount: 1000, kind: 'EARNING', ...by },
      { payrollRunEmployeeId: member, salaryComponentId: pf, amount: 120, kind: 'EMPLOYER_CONTRIBUTION', ...by },
      { payrollRunEmployeeId: member, salaryComponentId: deduction, amount: 50, kind: 'DEDUCTION', ...by },
    ] })
  }
  await run('2160-04-01', true)
  await run('2160-05-01', true)
  await run('2160-06-01', false)
})

describe('the annual CTC statement (B3)', () => {
  it('works out what the year paid: released months, earnings and employer contributions - never deductions', async () => {
    const paid = await statementsService.paidOf(staff.id, a, taxYearFrom)
    expect(paid).toMatchObject({ taxYear: '2160-61', months: 2 })
    expect(paid.lines).toEqual([{ name: `CTC basic ${a}`, kind: 'EARNING', amount: 2000 }, { name: `CTC employer PF ${a}`, kind: 'EMPLOYER_CONTRIBUTION', amount: 240 }])
  })

  it('needs Payroll and Salary View over the whole company to read, Edit to issue - outside the company is not found', async () => {
    const input = { employeeCode: staff.employeeCode, templateId: template, taxYearFrom, letterDate: day('2161-04-10') }
    await expect(statementsService.listStatements(viewer({ PAYROLL: 'READ', SALARY: 'READ' }, b), { companyId: a })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(statementsService.listStatements(viewer({ PAYROLL: 'READ' }, a), { companyId: a })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(statementsService.issueStatement(viewer({ PAYROLL: 'READ', SALARY: 'READ' }, a), input)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(statementsService.issueStatement(viewer({ PAYROLL: 'WRITE', SALARY: 'READ' }, b), input)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(statementsService.issueStatement(viewer({ PAYROLL: 'WRITE', SALARY: 'READ' }, a), { ...input, employeeCode: hr.employeeCode })).rejects.toMatchObject({ code: 'FORBIDDEN', message: expect.stringContaining('Your own') })
    await expect(statementsService.issueStatement(viewer({ PAYROLL: 'WRITE', SALARY: 'READ' }, a), { ...input, employeeCode: noSalary.employeeCode })).rejects.toMatchObject({ code: 'BAD_REQUEST' })

    const issued = await statementsService.issueStatement(viewer({ PAYROLL: 'WRITE', SALARY: 'READ' }, a), input)
    expect(issued.letterNumber).toMatch(/\/CTC\/\d{4}\/\d{4}$/)
    const letter = written.at(-1)!
    expect(letter).toMatchObject({ kind: 'CTC_STATEMENT', values: { tax_year: '2160-61', paid_months: '2', paid_total: '2,240.00' } })
    expect(Object.keys(letter.blocks).sort()).toEqual(['ctc_table', 'paid_table'])

    // reading it: the employee always; someone else with the letters' rights only with Salary View covering them
    const letters = (viewerGrants: Partial<Record<AccessArea, AccessLevel>>) => employeeLettersService.listLetters(viewer({ EMPLOYEE_DOCUMENTS: 'READ', ...viewerGrants }, a), staff.employeeCode)
    expect((await letters({})).some((l) => l.kind === 'CTC_STATEMENT')).toBe(false)
    const shown = (await letters({ SALARY: 'READ' })).find((l) => l.kind === 'CTC_STATEMENT')!
    expect(shown.letterNumber).toBe(issued.letterNumber)
    await expect(employeeLettersService.downloadLetter(viewer({ EMPLOYEE_DOCUMENTS: 'READ' }, a), shown.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const own = userWith(staff, [])
    expect((await employeeLettersService.listLetters(own, staff.employeeCode)).some((l) => l.kind === 'CTC_STATEMENT')).toBe(true)
  })

  it('the whole company: one batch at a time, made by the job for everyone active with a salary - never twice', async () => {
    const issuer = viewer({ PAYROLL: 'WRITE', SALARY: 'READ' }, a)
    const input = { companyId: a, templateId: template, taxYearFrom, letterDate: day('2161-04-15') }
    await expect(statementsService.issueCompany(viewer({ PAYROLL: 'WRITE' }, a), input)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const asked = await statementsService.issueCompany(issuer, input)
    // staff and hr have a salary; noSalary has none
    expect(asked.people).toBe(2)
    await expect(statementsService.issueCompany(issuer, input)).rejects.toMatchObject({ code: 'CONFLICT' })

    await statementsService.makeDue()
    const made = await prisma.employeeLetter.findMany({ where: { ctcStatementBatchId: asked.id }, select: { employeeId: true, kind: true, issuedById: true } })
    expect(made.map((m) => m.employeeId).sort((x, y) => x - y)).toEqual([staff.id, hr.id].sort((x, y) => x - y))
    expect(made.every((m) => m.kind === 'CTC_STATEMENT' && m.issuedById === SYSTEM_ACTOR)).toBe(true)
    // run again: nothing more is made, and the batch is finished
    await statementsService.makeDue()
    expect(await prisma.employeeLetter.count({ where: { ctcStatementBatchId: asked.id } })).toBe(2)
    const listed = await statementsService.listStatements(issuer, { companyId: a })
    expect(listed.batches[0]).toMatchObject({ id: asked.id, taxYear: '2160-61', made: 2, notMade: [] })
    expect(listed.batches[0]!.finishedAt).toBeInstanceOf(Date)
    // a new batch for the same year once the first is finished
    expect((await statementsService.issueCompany(issuer, input)).people).toBe(2)
    await statementsService.makeDue()
  })
})
