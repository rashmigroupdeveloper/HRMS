import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as inputsService from '../src/modules/payroll/inputs/inputs.service.js'
import * as monthCloseService from '../src/modules/payroll/month-close/month-close.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// Closing a month (the user, 2026-12-09): (1) a draft run's inputs are closed once collected - nothing typed changes
// after it, sending needs it, reopening needs the reason; (2) a company's pay month is closed once its books match - net
// pay = paid + in a batch + held + still owed with nothing in a batch or owed, every scheme deposited - by one person with
// Payroll, Payroll payments and Statutory deposits at Edit over the whole company; a record, reopened with the reason.
// The approved month is made directly (its pay and payments as rows) - the approval itself is tested apart. Made-up
// people and amounts, pay months of 2124.

const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const month = (key: string) => new Date(`${key}-01T00:00:00Z`)
const letters = (n: number) => Array.from({ length: n }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
type Level = 'READ' | 'WRITE'

describe('Closing a month', () => {
  const tag = letters(5)
  let a: number, b: number, plantA: number
  let basic: number, mess: number, pf: number
  const all = (companyId: number, level: Level = 'WRITE', id = 0) =>
    userWith({ id, employeeCode: 'MONTHCLOSE' }, [{ access: { PAYROLL: level, PAYROLL_PAYMENTS: level, STATUTORY_DEPOSITS: level, SALARY: 'READ' }, rows: [row(companyId, null, null, level)] }])

  beforeAll(async () => {
    const [ca, cb] = [await createCompany(), await createCompany()]
    ;[a, b] = [ca.id, cb.id]
    await companiesService.updateCompany({ id: a, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0099999', esicEmployerCode: '99887766554433221' }, 0)
    plantA = (await createPlant(a)).id
    basic = (await salaryComponentsService.createSalaryComponent({ name: `Basic ${tag}`, kind: 'EARNING', displayOrder: 10 }, SYSTEM_ACTOR)).id
    mess = (await salaryComponentsService.createSalaryComponent({ name: `Mess ${tag}`, kind: 'DEDUCTION', displayOrder: 220, enteredMonthly: true }, SYSTEM_ACTOR)).id
    pf = (await salaryComponentsService.createSalaryComponent({ name: `PF ${tag}`, kind: 'DEDUCTION', displayOrder: 230 }, SYSTEM_ACTOR)).id
  })
  afterAll(() => prisma.$disconnect())

  it('a run\'s inputs are closed once collected: nothing typed changes after it, sending needs it, reopening needs the reason', async () => {
    const e = await createEmployee({ companyId: a, plantId: plantA })
    const run = (await prisma.payrollRun.create({ data: { companyId: a, payMonth: month('2124-01'), attendanceFrom: month('2123-12'), attendanceTo: month('2124-01'), ...by }, select: { id: true } })).id
    const person = (await prisma.payrollRunEmployee.create({ data: { payrollRunId: run, employeeId: e.id, employeeCode: e.employeeCode, ...by }, select: { id: true } })).id
    const typed = await inputsService.createInput(all(a), { runId: run, personId: person, salaryComponentId: mess, amount: 100, note: 'Made-up mess' })
    // not closed: the run is not sent
    expect((await payrollService.getRun(admin, { id: run })).blockers).toContain('Close the inputs (Inputs)')
    await expect(payrollService.sendRun(all(a), { runId: run })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('Close the inputs first') })
    // closing: Payroll Edit over the whole company; another company sees nothing
    await expect(inputsService.closeInputs(all(b), { runId: run })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(inputsService.closeInputs(all(a, 'READ'), { runId: run })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(await inputsService.closeInputs(all(a), { runId: run })).toEqual({ runId: run, closed: true })
    await expect(inputsService.closeInputs(all(a), { runId: run })).rejects.toMatchObject({ code: 'CONFLICT' })
    const closed = await payrollService.getRun(admin, { id: run })
    expect(closed.inputsClosedAt).toBeInstanceOf(Date)
    expect(closed.blockers).not.toContain('Close the inputs (Inputs)')
    // closed: nothing typed changes - added, changed, removed
    await expect(inputsService.createInput(all(a), { runId: run, personId: person, salaryComponentId: mess, amount: 5, note: 'Too late' })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('closed') })
    await expect(inputsService.updateInput(all(a), { runId: run, id: typed.id, amount: 50 })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(inputsService.deleteInput(all(a), { runId: run, id: typed.id })).rejects.toMatchObject({ code: 'CONFLICT' })
    // reopened with the reason: changes again; the reason is kept on the run and in the change history
    expect(await inputsService.reopenInputs(all(a), { runId: run, reason: 'A late incentive from the plant - made up' })).toEqual({ runId: run, closed: false })
    expect(await prisma.payrollRun.findUniqueOrThrow({ where: { id: run }, select: { inputsClosedAt: true, inputsReopenReason: true } })).toEqual({ inputsClosedAt: null, inputsReopenReason: 'A late incentive from the plant - made up' })
    await inputsService.updateInput(all(a), { runId: run, id: typed.id, amount: 150 })
    expect(await prisma.auditLog.count({ where: { model: 'PayrollRun', recordId: run } })).toBeGreaterThan(1)
  })

  it('a company\'s month is closed once its books match - by the three areas at Edit - and reopened with the reason', async () => {
    const payMonth = month('2124-03')
    const [x, y, z] = [await createEmployee({ companyId: a, plantId: plantA }), await createEmployee({ companyId: a, plantId: plantA }), await createEmployee({ companyId: a, plantId: plantA })]
    const regular = (await prisma.payrollRun.create({ data: { companyId: a, payMonth, attendanceFrom: month('2124-02'), attendanceTo: payMonth, status: 'FINALISED', finalisedAt: new Date(), finalisedById: 0, inputsClosedAt: new Date(), inputsClosedById: 0, ...by }, select: { id: true } })).id
    // each person's pay: 20,000 earned, 1,000 deducted (net 19,000)
    const people: number[] = []
    for (const e of [x, y, z]) {
      const id = (await prisma.payrollRunEmployee.create({ data: { payrollRunId: regular, employeeId: e.id, employeeCode: e.employeeCode, ...by }, select: { id: true } })).id
      await prisma.payrollRunLine.createMany({ data: [{ payrollRunEmployeeId: id, salaryComponentId: basic, amount: 20000, kind: 'EARNING', ...by }, { payrollRunEmployeeId: id, salaryComponentId: mess, amount: 1000, kind: 'DEDUCTION', ...by }] })
      people.push(id)
    }
    const batch = (await prisma.payrollPaymentBatch.create({ data: { companyId: a, method: 'BANK', status: 'SENT', sentAt: new Date(), sentById: 0, ...by }, select: { id: true } })).id
    const pay = (personId: number, amount: number, status: 'IN_BATCH' | 'PAID') => prisma.payrollPayment.create({ data: { payrollRunEmployeeId: personId, batchId: batch, amount, status, ...(status === 'PAID' && { paidOn: payMonth, paidAt: new Date(), paidById: 0 }), ...by }, select: { id: true } })
    const first = await pay(people[0]!, 19000, 'PAID')
    const second = await pay(people[1]!, 19000, 'IN_BATCH')
    const input = { companyId: a, payMonth }

    // the three areas at View over the whole company, or nothing
    await expect(monthCloseService.getMonth(all(b), input)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(monthCloseService.getMonth(userWith({ id: 0, employeeCode: 'X' }, [{ access: { PAYROLL: 'WRITE', PAYROLL_PAYMENTS: 'WRITE', STATUTORY_DEPOSITS: 'WRITE' }, rows: [row(a, plantA, null)] }]), input)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const open = await monthCloseService.getMonth(all(a), input)
    expect(open).toMatchObject({
      runs: [{ id: regular, kind: 'REGULAR', status: 'FINALISED' }],
      payments: { amounts: { net: 57000, paid: 19000, inBatch: 19000, held: 0, owed: 19000 }, count: { people: 3, paid: 1, inBatch: 1, held: 0, owed: 1 }, matches: true, mismatches: [] },
      deposits: { unverified: false, lines: [] },
      closed: false,
      canClose: false,
    })
    expect(open.blockers).toEqual(['1 payment is in a batch, not marked paid yet', '1 person is still owed their pay'])
    await expect(monthCloseService.close(all(a), input)).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('do not match yet') })

    // paid, the third held on purpose: the books match - pay held is allowed, listed with its reason
    await prisma.payrollPayment.update({ where: { id: second.id }, data: { status: 'PAID', paidOn: payMonth, paidAt: new Date(), paidById: 0 } })
    await prisma.payrollPaymentHold.create({ data: { payrollRunEmployeeId: people[2]!, reason: 'Absconding - made up', ...by } })
    // a statutory amount nobody deposited stops it
    await prisma.payrollRunLine.create({ data: { payrollRunEmployeeId: people[0]!, salaryComponentId: pf, amount: 0, kind: 'DEDUCTION', statutoryRole: 'PF_EMPLOYEE', ...by } })
    const held = await monthCloseService.getMonth(all(a), input)
    expect(held.payments).toMatchObject({ amounts: { net: 57000, paid: 38000, inBatch: 0, held: 19000, owed: 0 }, held: [{ employeeCode: z.employeeCode, amount: 19000, reason: 'Absconding - made up' }] })
    // (a nil PF line is nothing to deposit - the month's deposits stay empty or deposited)
    expect(held.blockers).toEqual([])
    expect(held.canClose).toBe(true)
    // View only: shown, never closed
    expect((await monthCloseService.getMonth(all(a, 'READ'), input)).canClose).toBe(false)
    await expect(monthCloseService.close(all(a, 'READ'), input)).rejects.toMatchObject({ code: 'FORBIDDEN' })

    // a person paid an amount other than their net: the books do not match
    await prisma.payrollPayment.update({ where: { id: first.id }, data: { amount: 18000 } })
    expect((await monthCloseService.getMonth(all(a), input)).blockers).toEqual(['The salary payments do not add up to the net pay', '1 person was paid an amount other than their net pay'])
    await prisma.payrollPayment.update({ where: { id: first.id }, data: { amount: 19000 } })

    // a settlement of the month still a draft stops it too
    const settlement = (await prisma.payrollRun.create({ data: { companyId: a, kind: 'SETTLEMENT', payMonth, attendanceFrom: month('2124-02'), attendanceTo: payMonth, ...by }, select: { id: true } })).id
    expect((await monthCloseService.getMonth(all(a), input)).blockers).toEqual([`The settlement run #${settlement} is still a draft`])
    await prisma.payrollRun.delete({ where: { id: settlement } })

    // closed: the figures of the moment kept, by whom; a second close refused
    const closed = await monthCloseService.close(all(a), { ...input, note: 'March books match - made up' })
    expect(closed).toMatchObject({ closed: true, canClose: false, canReopen: true })
    expect(closed.closes).toMatchObject([{ note: 'March books match - made up', closedBy: { name: expect.any(String) }, reopenedAt: null, figures: { payments: { amounts: { net: 57000, held: 19000 } } } }])
    await expect(monthCloseService.close(all(a), input)).rejects.toMatchObject({ code: 'CONFLICT' })
    // a record only: held pay is still released and paid after the close
    await prisma.payrollPaymentHold.updateMany({ where: { payrollRunEmployeeId: people[2]! }, data: { releasedAt: new Date(), releasedById: 0 } })
    expect((await monthCloseService.getMonth(all(a), input)).closed).toBe(true)

    // reopened with the reason - the close stays as a record; closed again later, a new close
    await expect(monthCloseService.reopen(all(a, 'READ'), { ...input, reason: 'Made up' })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const reopened = await monthCloseService.reopen(all(a), { ...input, reason: 'A late PF challan - made up' })
    expect(reopened).toMatchObject({ closed: false, closes: [{ reopenReason: 'A late PF challan - made up' }] })
    await expect(monthCloseService.reopen(all(a), { ...input, reason: 'Again - made up' })).rejects.toMatchObject({ code: 'CONFLICT' })
    // (the released person is owed now - paid, it closes again)
    await pay(people[2]!, 19000, 'PAID')
    const again = await monthCloseService.close(all(a), input)
    expect(again.closes.map((c) => [c.reopenedAt === null, c.reopenReason])).toEqual([[true, null], [false, 'A late PF challan - made up']])
    expect(await prisma.auditLog.count({ where: { model: 'PayrollMonthClose' } })).toBeGreaterThan(2)
  })
})
