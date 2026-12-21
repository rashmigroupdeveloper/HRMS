import { afterAll, describe, expect, it, vi } from 'vitest'
import { env } from '#core/config/env'
import { prisma } from '#core/db/prisma'
import { readFirstSheet, writeWorkbook } from '#core/excel/workbook'
import * as pdf from '#core/pdf/letter-pdf'
import type { LetterNode } from '#core/pdf/letter-pdf'
import { accountsService } from '#modules/accounts'
import { attendanceService } from '#modules/attendance'
import { canteenService } from '#modules/canteen'
import { employeesService } from '#modules/employees'
import { letterTemplatesService } from '#modules/letter-templates'
import { companiesService, costCentersService, plantsService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as calculation from '../src/modules/payroll/calculation/calculation.service.js'
import * as people from '../src/modules/payroll/people/people.service.js'
import * as payslips from '../src/modules/payroll/payslips/payslips.service.js'
import * as register from '../src/modules/payroll/register/register.service.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { giveLogin } from './helpers/approvals.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
import { row, userWith } from './helpers/users.js'

const by = { createdById: 0, updatedById: 0 }
const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
const tag = Math.random().toString(36).slice(2, 8).toUpperCase()
const payMonth = new Date('2092-03-01')
const effectiveFrom = new Date('2026-01-01')
const block = { type: 'letterBlock', attrs: { name: 'pay_table' } }
const net = { type: 'paragraph', content: [{ type: 'text', text: 'Net pay: ' }, { type: 'field', attrs: { name: 'net_pay' } }] }
const body = (content: LetterNode[]) => ({ type: 'doc', content })
const headers = ['Sl.no', 'Employee Code', 'Employee Name', 'Department', 'Department ID', 'Company Name', 'Date', 'Time of Booking', 'Type of Food', 'Balance', 'Actual Price', 'Item Qty.', 'Item Price(Rs.)', 'Total Actual Price', 'Total Item Price', 'Device Name', 'Device ID', 'Transaction Location']

async function sourceFile(rows: (string | number | null)[][]) {
  const bytes = await writeWorkbook([{ name: 'Canteen Report', columns: headers.map(h => ({ header: h, key: h })), rows: rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) }])
  return new File([new Uint8Array(bytes)], `Synthetic canteen ${tag}.xlsx`)
}
const meal = (code: string, time: string, quantity: number, price: number | null) =>
  [1, code, 'Synthetic employee', 'Ignored source department', 999, 'Ignored source company', '01/11/2026', time, 'MEAL', 0, price, quantity, 1, price === null ? null : price * quantity, quantity, 'Synthetic canteen', 'SYN', 'Synthetic location']

describe('Canteen deductions through payroll, register and issued payslips', () => {
  afterAll(() => prisma.$disconnect())

  it('keeps net pay beside a missing optional field and resolves all payslip insert fields', async () => {
    const renderer = vi.spyOn(pdf, 'renderLetterPdf')
    try {
      const fields = letterTemplatesService.listKinds().find(k => k.kind === 'PAYSLIP')!.placeholders
      const field = (name: string) => ({ type: 'field', attrs: { name } })
      const doc = body([
        { type: 'paragraph', content: [field('leaving_date'), field('net_pay')] },
        ...fields.map(f => ({ type: 'paragraph', content: [field(f.name)] })),
      ])
      await letterTemplatesService.previewTemplate({ kind: 'PAYSLIP', body: doc })
      const parts = renderer.mock.calls.at(-1)![0].doc.content!
      expect(parts[0]?.content?.map(n => n.text)).toEqual(['—', '61,040.00'])
      const values = parts.slice(1).flatMap(p => p.content?.map(n => n.text) ?? [])
      expect(values).toEqual(expect.arrayContaining(['26 Oct 2026', '25 Nov 2026', '64,470.00', '1,200.00', '61,040.00']))
      expect(values).not.toContain('—')
    } finally {
      renderer.mockRestore()
    }
  })
  it('prints the frozen net canteen deduction once, preserves free meals, and protects issued downloads', async () => {
    await madeUpSettings(2091, 'ZC'); await roleComponents()
    const company = await createCompany(), plant = await createPlant(company.id), freeDepartment = await createDepartment()
    await plantsService.addPlantDepartments(plant.id, [freeDepartment.id], 0)
    await companiesService.updateCompany({ id: company.id, name: `RML legal employer example ${tag}`, address: 'Example industrial estate', region: 'Kolkata', isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0012345', esicEmployerCode: '12345678901234567' }, 0)
    const employee = await createEmployee({ companyId: company.id, plantId: plant.id })
    const freeEmployee = await createEmployee({ companyId: company.id, plantId: plant.id, departmentId: freeDepartment.id })
    // RML remains the legal payer even when the same RDL cost centre covers two selected OUMIS departments.
    const workingCompany = await createCompany(), workingPlant = await createPlant(workingCompany.id)
    await companiesService.updateCompany({ id: workingCompany.id, name: `RDL working allocation example ${tag}` }, 0)
    const workingDepartment = await createDepartment(), anotherWorkingDepartment = await createDepartment()
    await plantsService.addPlantDepartments(workingPlant.id, [workingDepartment.id, anotherWorkingDepartment.id], 0)
    const costCenter = await costCentersService.createCostCenter({ companyId: workingCompany.id, plantId: workingPlant.id, code: `RDL${tag}`, name: `RDL operating cost ${tag}` }, 0)
    await employeesService.bulkUpdateMis({ employeeCodes: [employee.employeeCode], costCenterId: costCenter.id, oumisPlantId: workingPlant.id, oumisDepartmentId: workingDepartment.id }, admin)
    await employeesService.bulkUpdateMis({ employeeCodes: [freeEmployee.employeeCode], costCenterId: costCenter.id, oumisPlantId: workingPlant.id, oumisDepartmentId: anotherWorkingDepartment.id }, admin)
    const placement = await employeesService.getByCode(employee.employeeCode)
    expect(placement.company.id).toBe(company.id)
    expect(placement.employeeCode).toBe(employee.employeeCode)
    expect(placement.costCenter?.company.id).toBe(workingCompany.id)
    expect(placement.oumisPost?.plant.company.id).toBe(workingCompany.id)
    const basic = await salaryComponentsService.createSalaryComponent({ name: `Basic pay ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 1 }, 0)
    const deduction = await salaryComponentsService.createSalaryComponent({ name: `Canteen recovery ${tag}`, kind: 'DEDUCTION', enteredMonthly: true, displayOrder: 500 }, 0)
    const hr = userWith({ id: 0, employeeCode: 'HR' }, [{ access: { CANTEEN: 'WRITE', PAYROLL: 'WRITE', SALARY: 'READ' }, rows: [row(company.id, null, null)] }])
    const outside = userWith({ id: 0, employeeCode: 'OUTSIDE' }, [{ access: { PAYROLL: 'WRITE', SALARY: 'READ' }, rows: [row(workingCompany.id, null, null)] }])
    const policy = { companyId: company.id, departmentId: null, expectedVersion: 0, effectiveFrom, isEnabled: true, mode: 'DISCOUNT_PERCENT' as const, discountPercent: 40, deductionComponentId: deduction.id, authorisationReference: 'Synthetic approved meal support policy' }
    await canteenService.savePolicy(policy, admin)
    await canteenService.savePolicy({ ...policy, departmentId: freeDepartment.id, mode: 'FREE', discountPercent: null, deductionComponentId: null }, admin)
    const file = await sourceFile([meal(employee.employeeCode, '08:00:00', 2, 55), meal(employee.employeeCode, '13:00:00', 1, 25), meal(freeEmployee.employeeCode, '13:00:00', 1, null)])
    const preview = await canteenService.previewImport({ file, keepDuplicates: [] }, hr)
    await canteenService.importFile({ file, keepDuplicates: [], reviewToken: preview.reviewToken }, hr)
    const usage = await canteenService.list({ from: new Date('2026-11-01'), to: new Date('2026-11-01'), status: 'ALL', page: 1 }, hr)
    const release = await canteenService.previewRelease(usage.readyIds, hr)
    expect(release).toMatchObject({ count: 3, amount: 81 }) // ₹135 full cost × 60%; source Item Price is never the basis.
    await canteenService.release({ ids: usage.readyIds, reviewToken: release.reviewToken }, hr)
    await canteenService.savePolicy({ ...policy, expectedVersion: 1, isEnabled: false }, admin)

    const location = await workLocationIn('ZC')
    for (const person of [employee, freeEmployee]) {
      await prisma.employee.update({ where: { id: person.id }, data: { firstName: person.id === employee.id ? 'Asha' : 'Mira', lastName: 'Example', dateOfBirth: new Date('2070-01-01'), gender: 'FEMALE', ...by } })
      await placeAt(person.id, location.id)
      await prisma.$transaction(tx => employeesService.saveSalary(person.id, { salaryStructureId: null, effectiveFrom, annualCtc: 1200000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic.id, monthlyAmount: 100000 }] }, false, 0, tx))
    }
    const period = await payrollService.getSetup(admin, { payMonth })
    const run = await payrollService.createRun(hr, { companyId: company.id, payMonth, expectedAttendanceFrom: period.attendanceFrom, expectedAttendanceTo: period.attendanceTo })
    for (const person of [employee, freeEmployee]) {
      const days = []
      for (let d = +period.attendanceFrom; d <= +period.attendanceTo; d += 86400000) days.push({ employeeId: person.id, date: new Date(d), status: 'PRESENT' as const, autoStatus: 'PRESENT' as const, firstHalf: 'PRESENT' as const, secondHalf: 'PRESENT' as const, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by })
      await prisma.attendanceDay.createMany({ data: days })
    }
    const lock = vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date('2000-01-01') })
    try {
      await calculation.compute(hr, { runId: run.id, expectedComputedAt: null })
      await calculation.compute(hr, { runId: run.id, expectedComputedAt: (await payrollService.getRun(hr, { id: run.id })).computedAt })
    } finally { lock.mockRestore() }
    const member = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: run.id, employeeId: employee.id }, select: { id: true } })
    const freeMember = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: run.id, employeeId: freeEmployee.id }, select: { id: true } })
    expect(await prisma.payrollRunLine.count({ where: { payrollRunEmployeeId: member.id, salaryComponentId: deduction.id } })).toBe(1)
    const memberPay = await people.getPerson(hr, { runId: run.id, personId: member.id })
    expect(memberPay.pay?.lines?.find(line => line.component.id === deduction.id)).toMatchObject({
      amount: 81, fromCanteen: true, fromInput: false, arrears: null,
    })
    const freePay = await people.getPerson(hr, { runId: run.id, personId: freeMember.id })
    expect(freePay.pay?.lines?.some(line => line.fromCanteen)).toBe(false)
    const noSalary = userWith({ id: 0, employeeCode: 'NO-SALARY' }, [{ access: { PAYROLL: 'READ' }, rows: [row(company.id, null, null)] }])
    expect((await people.getPerson(noSalary, { runId: run.id, personId: member.id })).pay?.lines).toBeNull()
    const sheet = await readFirstSheet(new Uint8Array(await (await register.exportRegister(hr, { runId: run.id })).arrayBuffer()))
    expect(sheet.rows.find(r => r.values['Employee code'] === employee.employeeCode)?.values).toMatchObject({ [deduction.name]: 81, 'Total deductions': 81, 'Earned gross': 100000, 'Net pay': 99919 })
    const facts = { id: run.id, companyId: company.id, payMonth, attendanceFrom: period.attendanceFrom, attendanceTo: period.attendanceTo }
    const slips = await payslips.payslipsOf(facts)
    expect(slips.get(member.id)?.data.companyId).toBe(company.id)
    expect(slips.get(member.id)?.data.company).toBe(`RML legal employer example ${tag}`)
    expect(slips.get(member.id)?.data.department).toBe(placement.department!.name)
    expect(slips.get(member.id)?.data.department).not.toBe(workingDepartment.name)
    expect(slips.get(member.id)?.data.deductions).toEqual([{ name: deduction.name, amount: 81 }])
    expect(slips.get(freeMember.id)?.data.deductions).toEqual([])

    // Approval decisions have their own integration coverage. Finalize this synthetic run to exercise issuance.
    await prisma.payrollRun.update({ where: { id: run.id }, data: { status: 'FINALISED', finalisedAt: new Date(), finalisedById: 0, ...by } })
    const missingTable = await letterTemplatesService.createTemplate({ kind: 'PAYSLIP', name: `Incomplete payslip ${tag}`, body: body([net]) }, 0)
    await expect(payslips.preview(hr, { runId: run.id, personId: member.id, templateId: missingTable.id })).rejects.toThrow('Earnings and deductions')
    await expect(payslips.release(hr, { runId: run.id, templateId: missingTable.id })).rejects.toThrow('Earnings and deductions')
    const missingNet = await letterTemplatesService.createTemplate({ kind: 'PAYSLIP', name: `Missing net ${tag}`, body: body([block]) }, 0)
    await expect(payslips.preview(hr, { runId: run.id, personId: member.id, templateId: missingNet.id })).rejects.toThrow('Net pay field')
    const duplicateTable = await letterTemplatesService.createTemplate({ kind: 'PAYSLIP', name: `Duplicate pay table ${tag}`, body: body([block, block, net]) }, 0)
    await expect(payslips.release(hr, { runId: run.id, templateId: duplicateTable.id })).rejects.toThrow('exactly one')
    expect((await payrollService.getRun(hr, { id: run.id })).payslips?.releasedAt).toBeNull()
    const template = await letterTemplatesService.createTemplate({ companyId: company.id, kind: 'PAYSLIP', name: `Canteen payslip ${tag}`, body: body([
      { type: 'paragraph', attrs: { textAlign: 'center' }, content: [{ type: 'text', text: 'Salary slip · ' }, { type: 'field', attrs: { name: 'pay_month' } }] },
      { type: 'letterBlock', attrs: { name: 'employee_details' } }, block, net,
      { type: 'paragraph', content: [{ type: 'field', attrs: { name: 'net_pay_words' } }] },
    ]) }, 0)
    const renderer = vi.spyOn(pdf, 'renderLetterPdf')
    try {
      const previewFile = await payslips.preview(hr, { runId: run.id, personId: member.id, templateId: template.id })
      expect(Buffer.from(await previewFile.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-')
      const rendered = JSON.stringify(renderer.mock.calls.at(-1)?.[0])
      expect(rendered).toContain(`RML legal employer example ${tag}`); expect(rendered).not.toContain(`RDL working allocation example ${tag}`)
      expect(rendered).toContain(deduction.name); expect(rendered).toContain('99,919'); expect(rendered).toContain('Total deductions')
      await expect(payslips.preview(outside, { runId: run.id, personId: member.id, templateId: template.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
      const withoutSalary = userWith({ id: 0, employeeCode: 'NO-SALARY' }, [{ access: { PAYROLL: 'READ' }, rows: [row(company.id, null, null)] }])
      await expect(payslips.preview(withoutSalary, { runId: run.id, personId: member.id, templateId: template.id })).rejects.toMatchObject({ code: 'FORBIDDEN' })
      await payslips.release(hr, { runId: run.id, templateId: template.id })
      expect(await payslips.makeDue({ runIds: [run.id] })).toBe('2 payslips made')
    } finally { renderer.mockRestore() }
    const stored = await prisma.payslip.findUniqueOrThrow({ where: { payrollRunEmployeeId: member.id }, select: { id: true } })
    const original = Buffer.from(await (await payslips.downloadMine(userWith(employee, []), { id: stored.id })).arrayBuffer())
    expect(Buffer.compare(original, Buffer.from(await (await payslips.download(hr, { runId: run.id, personId: member.id })).arrayBuffer()))).toBe(0)
    await expect(payslips.downloadMine(userWith(freeEmployee, []), { id: stored.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(payslips.download(outside, { runId: run.id, personId: member.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await canteenService.savePolicy({ ...policy, expectedVersion: 2, mode: 'FREE', discountPercent: null, deductionComponentId: null }, admin)
    await letterTemplatesService.updateTemplate({ id: template.id, body: body([net]) }, 0)
    expect(Buffer.compare(original, Buffer.from(await (await payslips.downloadMine(userWith(employee, []), { id: stored.id })).arrayBuffer()))).toBe(0)
    expect(await payslips.makeDue({ runIds: [run.id] })).toBe('0 payslips made')
  })

  it('lets the verified Master configure only its active company/group scope, never a role-name bypass', async () => {
    const mail = 'core_developers@rashmigroup.com', pin = env.MASTER_CONTROL_ACCOUNT_ID
    if (await prisma.employee.findUnique({ where: { workEmail: mail }, select: { id: true } })) throw new Error('Reserved Master email belongs to an existing test fixture; it was not overwritten')
    const company = await createCompany(), plant = await createPlant(company.id), person = await createEmployee({ companyId: company.id, plantId: plant.id })
    const account = await giveLogin(person.id, [])
    try {
      await prisma.employee.update({ where: { id: person.id }, data: { workEmail: mail, ...by } }); env.MASTER_CONTROL_ACCOUNT_ID = account.id
      const grants = [{ access: { CANTEEN: 'WRITE' as const }, rows: [row(company.id, null, null)] }]
      const master = { ...userWith(person, grants), accountId: account.id }
      expect(await accountsService.canUseMasterControl(master)).toBe(true)
      expect((await canteenService.setup(master)).companies.find(c => c.id === company.id)?.canConfigure).toBe(true)
      expect((await canteenService.setup(master)).canConfigureGroup).toBe(false)
      const policy = { companyId: company.id, departmentId: null, expectedVersion: 0, effectiveFrom, isEnabled: true, mode: 'FREE' as const, discountPercent: null, deductionComponentId: null, authorisationReference: 'Synthetic Master policy reference' }
      await canteenService.savePolicy(policy, master)
      await expect(canteenService.savePolicy({ ...policy, companyId: null }, master)).rejects.toMatchObject({ code: 'FORBIDDEN' })
      const partial = { ...userWith(person, [{ access: { CANTEEN: 'WRITE' }, rows: [row(company.id, plant.id, null)] }]), accountId: account.id }
      await expect(canteenService.savePolicy({ ...policy, expectedVersion: 1 }, partial)).rejects.toMatchObject({ code: 'FORBIDDEN' })
      const readOnly = { ...userWith(person, [{ access: { CANTEEN: 'READ' }, rows: [row(company.id, null, null)] }]), accountId: account.id }
      expect((await canteenService.setup(readOnly)).companies.find(c => c.id === company.id)?.canConfigure).toBe(false)
      await expect(canteenService.savePolicy({ ...policy, expectedVersion: 1 }, readOnly)).rejects.toMatchObject({ code: 'FORBIDDEN' })
      const group = { ...userWith(person, [{ access: { CANTEEN: 'WRITE' }, rows: [row(null, null, null)] }]), accountId: account.id }
      expect((await canteenService.setup(group)).canConfigureGroup).toBe(true)
    } finally {
      env.MASTER_CONTROL_ACCOUNT_ID = pin
      await prisma.employee.update({ where: { id: person.id }, data: { workEmail: null, ...by } })
    }
  })
})
