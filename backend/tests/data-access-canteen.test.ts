import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '#core/db/prisma'
import { writeWorkbook, readFirstSheet } from '#core/excel/workbook'
import { canteenService as canteen } from '#modules/canteen'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { payrollService } from '#modules/payroll'
import * as calculation from '../src/modules/payroll/calculation/calculation.service.js'
import * as calculationRepo from '../src/modules/payroll/calculation/calculation.repository.js'
import * as checks from '../src/modules/payroll/checks/checks.service.js'
import * as inputs from '../src/modules/payroll/inputs/inputs.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { userWith, row } from './helpers/users.js'
import { madeUpSettings, placeAt, roleComponents, workLocationIn } from './helpers/payroll.js'
const by = { createdById: 0, updatedById: 0 }
const admin = userWith({ id: 0, employeeCode: 'SYNTHETIC' }, [], { isSuperAdmin: true })
const headers = ['Sl.no','Employee Code','Employee Name','Department','Department ID','Company Name','Date','Time of Booking','Type of Food','Balance','Actual Price','Item Qty.','Item Price(Rs.)','Total Actual Price','Total Item Price','Device Name','Device ID','Transaction Location']
const date = new Date('2026-11-01')
const range = { from: date, to: date, status: 'ALL' as const, page: 1 }
const tag = Math.random().toString(36).slice(2, 8)
let companyId: number, plantId: number, employee: Awaited<ReturnType<typeof createEmployee>>, component: number
let operator: ReturnType<typeof userWith>, outside: ReturnType<typeof userWith>
async function workbook(rows: (string | number | null)[][], filename = 'Synthetic canteen.xlsx') {
  const bytes = await writeWorkbook([{ name: 'Canteen Report', columns: headers.map(h => ({ header: h, key: h })), rows: rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) }])
  return new File([new Uint8Array(bytes)], filename, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
const meal = (code: string, time = '00:05:00', actual: number | null = 25) => [1, code, 'Synthetic person', 'Source text is not scope', 999, 'Source company is not scope', '01/11/2026', time, 'BREAKFAST', 0, actual, 1, 1, actual, 1, 'Synthetic canteen', 'SYN1', 'Synthetic location']
const policy = (changes = {}) => ({ companyId, departmentId: null, expectedVersion: 0, effectiveFrom: new Date('2026-01-01'), isEnabled: true, mode: 'FULL_COST' as const, discountPercent: null, deductionComponentId: component, authorisationReference: 'Synthetic approved recovery policy', ...changes })
async function imported(file: File) { const preview = await canteen.previewImport({ file, keepDuplicates: [] }, operator); return canteen.importFile({ file, keepDuplicates: [], reviewToken: preview.reviewToken }, operator) }
async function released(ids: number[]) { const p = await canteen.previewRelease(ids, operator); return canteen.release({ ids, reviewToken: p.reviewToken }, operator) }
async function bookingRows() { return (await canteen.list(range, operator)).items }
describe('Canteen evidence, legal placement, policy and payroll sources', () => {
  beforeAll(async () => {
    companyId = (await createCompany()).id; plantId = (await createPlant(companyId)).id
    employee = await createEmployee({ companyId, plantId })
    component = (await salaryComponentsService.createSalaryComponent({ name: `Synthetic canteen ${tag}`, kind: 'DEDUCTION', enteredMonthly: true, displayOrder: 500 }, 0)).id
    operator = userWith({ id: 0, employeeCode: 'OPERATOR' }, [{ access: { CANTEEN: 'WRITE', PAYROLL: 'WRITE', SALARY: 'READ' }, rows: [row(companyId, null, null)] }])
    outside = userWith({ id: 0, employeeCode: 'OUTSIDE' }, [{ access: { CANTEEN: 'WRITE' }, rows: [row((await createCompany()).id, null, null)] }])
    await canteen.savePolicy(policy(), admin)
  })
  afterAll(() => prisma.$disconnect())
  it('prices full actual cost, rounds paise once, and never turns a missing cost into zero', () => {
    const b = { quantity: 2, actualTotal: 50, actualUnitPriceOverride: null }
    expect(canteen.priceOf(b, { isEnabled: true, mode: 'FULL_COST', discountPercent: null }).amount).toBe(50)
    expect(canteen.priceOf(b, { isEnabled: true, mode: 'DISCOUNT_PERCENT', discountPercent: 33.33 }).amount).toBe(33.34)
    expect(canteen.priceOf({ ...b, actualTotal: null }, { isEnabled: true, mode: 'FREE', discountPercent: null })).toMatchObject({ basis: null, amount: 0 })
    expect(canteen.priceOf({ ...b, actualTotal: null }, { isEnabled: true, mode: 'FULL_COST', discountPercent: null }).amount).toBeNull()
    expect(canteen.priceOf(b, { isEnabled: false, mode: 'FREE', discountPercent: null }).issue).toContain('paused')
  })
  it('limits policy configuration to active Super Admin or verified scoped Master, with optimistic versions', async () => {
    await expect(canteen.savePolicy(policy({ expectedVersion: 1 }), operator)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(canteen.savePolicy(policy(), admin)).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await canteen.setup(outside)).companies.some(c => c.id === companyId)).toBe(false)
  })
  it('previews without writes, masks outside scope, retains missing prices, skips exact repeats and isolates overlapping files', async () => {
    const file = await workbook([meal(employee.employeeCode), meal(employee.employeeCode, '12:05:00', null), meal('SYNTHETIC_UNKNOWN')])
    const p = await canteen.previewImport({ file, keepDuplicates: [] }, operator)
    expect(p).toMatchObject({ ready: 2, blocked: 1, missingPrices: 1 })
    expect(p.issues.find(i => i.status === 'BLOCKED')?.code).toBeNull()
    expect(await bookingRows()).toHaveLength(0)
    const saved = await canteen.importFile({ file, keepDuplicates: [], reviewToken: p.reviewToken }, operator)
    expect(await bookingRows()).toHaveLength(2)
    expect((await canteen.list(range, outside)).items).toEqual([])
    expect((await canteen.previewImport({ file, keepDuplicates: [] }, operator)).duplicates).toBe(2)
    const overlap = await workbook([meal(employee.employeeCode)], 'Overlapping synthetic.xlsx')
    const ambiguous = await canteen.previewImport({ file: overlap, keepDuplicates: [] }, operator)
    expect(ambiguous).toMatchObject({ ready: 0, blocked: 1 })
    expect(ambiguous.issues[0]?.status).toBe('REVIEW_DUPLICATE')
    const kept = await canteen.previewImport({ file: overlap, keepDuplicates: [{ rowNumber: 2, reason: 'Separate verified receipt' }] }, operator)
    expect(kept.ready).toBe(1)
    const masked = await canteen.previewImport({ file, keepDuplicates: [] }, outside)
    expect(masked.ready).toBe(0); expect(masked.issues.every(i => i.code === null)).toBe(true)
    const exported = await canteen.exportRegister(range, operator)
    expect(exported.size).toBeGreaterThan(1000)
    const sheet = await readFirstSheet(new Uint8Array(await exported.arrayBuffer()))
    expect(sheet.rows).toHaveLength(2)
    expect(sheet.rows.find(r => r.values['Full actual cost'] === 25)?.values['Employee charge']).toBe(25)
    expect(sheet.rows.find(r => r.values['Full actual cost'] === null)?.values['Employee charge']).toBeNull()
    const reviewFile = await canteen.exportImportReview({ file, keepDuplicates: [] }, operator)
    expect((await readFirstSheet(new Uint8Array(await reviewFile.arrayBuffer()))).rows).toHaveLength(3)
    await expect(canteen.downloadOriginal(saved.id, operator)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const original = await canteen.downloadOriginal(saved.id, admin)
    expect(Buffer.compare(Buffer.from(await original.arrayBuffer()), Buffer.from(await file.arrayBuffer()))).toBe(0)
  })
  it('refuses self review and stale price changes, keeps original values, freezes release and permits explicit void/revision', async () => {
    const missing = (await bookingRows()).find(b => b.actualTotal === null)!
    await expect(canteen.previewRelease([missing.id], operator)).rejects.toThrow('price missing')
    const self = userWith(employee, [{ access: { CANTEEN: 'WRITE' }, rows: [row(companyId, null, null)] }])
    await expect(canteen.correctPrice({ id: missing.id, actualUnitPrice: 18, reason: 'Verified synthetic menu price', expectedUpdatedAt: missing.updatedAt }, self)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await canteen.correctPrice({ id: missing.id, actualUnitPrice: 18, reason: 'Verified synthetic menu price', expectedUpdatedAt: missing.updatedAt }, operator)
    await expect(canteen.correctPrice({ id: missing.id, actualUnitPrice: 20, reason: 'Stale synthetic edit', expectedUpdatedAt: missing.updatedAt }, operator)).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await bookingRows()).find(b => b.id === missing.id)).toMatchObject({ actualTotal: null, override: 18, amount: 18 })
    const ready = (await bookingRows()).map(b => b.id)
    await released(ready)
    await canteen.savePolicy(policy({ expectedVersion: 1, mode: 'FREE', deductionComponentId: null }), admin)
    expect((await bookingRows()).map(b => b.amount).sort()).toEqual([18, 25])
    await expect(released(ready)).rejects.toMatchObject({ code: 'CONFLICT' })
    const oldCharge = (await bookingRows()).find(b => b.id === missing.id)!.charge!
    await canteen.voidCharge(missing.id, oldCharge.id, 'Synthetic correction before payroll', operator)
    await released([missing.id])
    expect((await bookingRows()).find(b => b.id === missing.id)).toMatchObject({ amount: 0, status: 'FREE', charge: { revision: 2 } })
    await expect(canteen.voidCharge(missing.id, oldCharge.id, 'A stale drawer cannot void a newer charge', operator)).rejects.toMatchObject({ code: 'CONFLICT' })
  })
  it('computes a single deduction through payroll, retains it for arrears and blocks sent-run correction', async () => {
    await madeUpSettings(2091, 'ZC'); await roleComponents()
    await companiesService.updateCompany({ id: companyId, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0012345', esicEmployerCode: '12345678901234567' }, 0)
    const basic = (await salaryComponentsService.createSalaryComponent({ name: `Synthetic basic ${tag}`, kind: 'EARNING', wageClassification: 'WAGE', displayOrder: 1 }, 0)).id
    await prisma.employee.update({ where: { id: employee.id }, data: { dateOfBirth: new Date('2070-01-01'), gender: 'MALE', ...by } })
    await placeAt(employee.id, (await workLocationIn('ZC')).id)
    await prisma.$transaction(tx => employeesService.saveSalary(employee.id, { salaryStructureId: null, effectiveFrom: new Date('2026-01-01'), annualCtc: 1200000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: [{ salaryComponentId: basic, monthlyAmount: 100000 }] }, false, 0, tx))
    const period = await payrollService.getSetup(admin, { payMonth: new Date('2092-03-01') })
    const run = await payrollService.createRun(admin, { companyId, payMonth: new Date('2092-03-01'), expectedAttendanceFrom: period.attendanceFrom, expectedAttendanceTo: period.attendanceTo })
    const saved = await payrollService.getRun(admin, { id: run.id })
    const days = []
    for (let d = +saved.attendanceFrom; d <= +saved.attendanceTo; d += 86400000) days.push({ employeeId: employee.id, date: new Date(d), status: 'PRESENT' as const, autoStatus: 'PRESENT' as const, firstHalf: 'PRESENT' as const, secondHalf: 'PRESENT' as const, punchCount: 0, workedMinutes: 0, lateMinutes: 0, earlyMinutes: 0, ...by })
    await prisma.attendanceDay.createMany({ data: days })
    const spy = vi.spyOn(attendanceService, 'payrollLockOf').mockResolvedValue({ locked: true, lockedAt: new Date('2000-01-01') })
    try {
      const compute = async () => calculation.compute(operator, { runId: run.id, expectedComputedAt: (await payrollService.getRun(admin, { id: run.id })).computedAt })
      await compute(); await compute()
      const member = await prisma.payrollRunEmployee.findFirstOrThrow({ where: { payrollRunId: run.id, employeeId: employee.id }, select: { id: true } })
      const lines = await prisma.payrollRunLine.findMany({ where: { payrollRunEmployeeId: member.id, salaryComponentId: component } })
      expect(lines).toHaveLength(1); expect(lines[0]!.amount.toNumber()).toBe(25); expect(lines[0]!.kind).toBe('DEDUCTION')
      expect((await calculationRepo.listHistoricalPaySources(run.id))[0]?.inputs).toContainEqual({ salaryComponentId: component, amount: 25, kind: 'DEDUCTION' })
      await expect(inputs.createInput(operator, { runId: run.id, personId: member.id, salaryComponentId: component, amount: 25, note: 'Duplicate manual charge' })).rejects.toThrow('reviewed canteen')
      const warnings = await checks.currentWarnings({ id: run.id, companyId, payMonth: saved.payMonth, attendanceFrom: saved.attendanceFrom, attendanceTo: saved.attendanceTo })
      expect(warnings.get(member.id) ?? []).not.toContain('CANTEEN_PENDING')
      const charged = (await bookingRows()).find(b => b.amount === 25)!
      await prisma.payrollRun.update({ where: { id: run.id }, data: { status: 'IN_APPROVAL', ...by } })
      await expect(canteen.voidCharge(charged.id, charged.charge!.id, 'Cannot modify a sent charge', operator)).rejects.toMatchObject({ code: 'CONFLICT' })
      await prisma.payrollRun.update({ where: { id: run.id }, data: { status: 'DRAFT', ...by } })
      await canteen.voidCharge(charged.id, charged.charge!.id, 'Void a draft source with evidence', operator)
      expect(await prisma.payrollRunLine.count({ where: { payrollRunEmployeeId: member.id } })).toBe(0)
      await imported(await workbook([meal(employee.employeeCode, '16:05:00')]))
      const pending = await checks.currentWarnings({ id: run.id, companyId, payMonth: saved.payMonth, attendanceFrom: saved.attendanceFrom, attendanceTo: saved.attendanceTo })
      expect(pending.get(member.id)).toContain('CANTEEN_PENDING')
      await expect(prisma.$transaction(tx => canteen.assertTransferReady(employee.id, companyId, tx))).rejects.toThrow('canteen usage')
      await canteen.savePolicy(policy({ expectedVersion: 2 }), admin)
      const heavy = (await bookingRows()).find(b => b.foodType === 'BREAKFAST' && b.consumedAt.getUTCHours() === 10)!
      await canteen.correctPrice({ id: heavy.id, actualUnitPrice: 100000, reason: 'Synthetic high recovery for deduction safeguard', expectedUpdatedAt: heavy.updatedAt }, operator)
      await released([heavy.id]); await compute()
      expect((await prisma.payrollRunEmployee.findUniqueOrThrow({ where: { id: member.id }, select: { heldFor: true } })).heldFor).toContain('OVER_HALF')
      const manual = await prisma.payrollInput.create({ data: { payrollRunEmployeeId: member.id, salaryComponentId: component, amount: 1, note: 'Synthetic pre-existing manual conflict', ...by }, select: { id: true } })
      await expect(compute()).rejects.toThrow('manual input')
      await inputs.deleteInput(operator, { runId: run.id, id: manual.id })
      // Deleting a draft member releases its source FK, while retaining the charge/revision.
      await prisma.payrollRunEmployee.delete({ where: { id: member.id } })
      const source = await prisma.canteenCharge.findFirstOrThrow({ where: { bookingId: heavy.id, voidedAt: null }, select: { payrollRunEmployeeId: true } })
      expect(source.payrollRunEmployeeId).toBeNull()
    } finally { spy.mockRestore() }
  })
  it('selects release-ready bookings across pages without widening scope or read-only permissions', async () => {
    const file = await workbook(Array.from({ length: 55 }, (_, i) => meal(employee.employeeCode, `10:00:${String(i).padStart(2, '0')}`)), 'Synthetic multi-page canteen.xlsx')
    await imported(file)
    const view = await canteen.list(range, operator)
    expect(view.items).toHaveLength(50)
    expect(view.readyIds.length).toBeGreaterThan(50)
    expect(view.readyCount).toBe(view.readyIds.length)
    expect((await canteen.previewRelease(view.readyIds, operator)).count).toBe(view.readyCount)
    expect((await canteen.list(range, outside)).readyIds).toEqual([])
    const readOnly = userWith({ id: 0, employeeCode: 'READER' }, [{ access: { CANTEEN: 'READ' }, rows: [row(companyId, null, null)] }])
    expect((await canteen.list(range, readOnly)).readyIds).toEqual([])
    expect((await canteen.list({ ...range, status: 'RELEASED' }, operator)).readyIds).toEqual([])
  })

})
