import { prisma, SYSTEM_ACTOR, createdBy } from '#core/db/prisma'
import { writeWorkbook } from '#core/excel/workbook'
import { guestHousesService } from '#modules/guest-houses'
import { companiesService, plantsService, salaryComponentsService } from '#modules/organization'
import { afterAll, describe, expect, it } from 'vitest'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

describe('guest-house provider charges', () => {
  afterAll(() => prisma.$disconnect())

  it('scopes Administration access across departments and reserves a released charge once', async () => {
    const company = await createCompany()
    await companiesService.updateCompany({ id: company.id, isIndiaPayroll: true, pfEstablishmentCode: 'WBGH0000999', esicEmployerCode: '12345678901239999' }, SYSTEM_ACTOR)
    const plant = await createPlant(company.id)
    const separatePlant = await createPlant(company.id)
    const employee = await createEmployee({ companyId: company.id, plantId: plant.id })
    const outside = await createEmployee({ companyId: company.id, plantId: separatePlant.id })
    const adminDepartment = await createDepartment()
    await plantsService.addPlantDepartments(plant.id, [adminDepartment.id], SYSTEM_ACTOR)
    const administrator = await createEmployee({ companyId: company.id, plantId: plant.id, departmentId: adminDepartment.id })
    const operator = userWith(administrator, [{ access: { GUEST_HOUSE: 'WRITE' }, rows: [row(company.id, plant.id, null, 'WRITE')] }])
    const otherOperator = userWith(outside, [{ access: { GUEST_HOUSE: 'WRITE' }, rows: [row(company.id, separatePlant.id, null, 'WRITE')] }])
    const time = (date: string) => new Date(`${date}T00:00:00Z`)

    const component = (await salaryComponentsService.listSalaryComponents()).find(({ code }) => code === guestHousesService.DEDUCTION_CODE)
      ?? await salaryComponentsService.createSalaryComponent({
        name: 'Guest House Deduction', code: guestHousesService.DEDUCTION_CODE, kind: 'DEDUCTION', displayOrder: 200, enteredMonthly: true,
      }, SYSTEM_ACTOR)
    const input = { employeeCode: employee.employeeCode, bookingReference: 'GH-1001', checkIn: time('2026-02-01'), checkOut: time('2026-02-02'), amount: 1234.56 }
    await expect(guestHousesService.save(operator, { ...input, employeeCode: outside.employeeCode })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(guestHousesService.save(operator, { ...input, employeeCode: administrator.employeeCode })).rejects.toMatchObject({ code: 'FORBIDDEN' })

    const { id } = await guestHousesService.save(operator, input)
    await expect(guestHousesService.save(operator, input)).rejects.toMatchObject({ code: 'CONFLICT' })
    const filters = { status: 'ALL' as const, page: 1 }
    expect(await guestHousesService.list(otherOperator, filters)).toEqual({ items: [], total: 0, totalAmount: 0 })
    const draft = (await guestHousesService.list(operator, filters)).items[0]!
    expect(draft).toMatchObject({ id, amount: input.amount, releasedAt: null })
    expect(draft).not.toHaveProperty('salary')
    const release = { id, expectedUpdatedAt: draft.updatedAt, release: true }
    await expect(guestHousesService.setReleased(otherOperator, release)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await guestHousesService.setReleased(operator, release)

    const makeMember = async (payMonth: string) => {
      const month = time(payMonth)
      const run = await prisma.payrollRun.create({
        data: { companyId: company.id, payMonth: month, attendanceFrom: month, attendanceTo: month, ...createdBy(SYSTEM_ACTOR) },
        select: { id: true },
      })
      return prisma.payrollRunEmployee.create({
        data: { payrollRunId: run.id, employeeId: employee.id, employeeCode: employee.employeeCode, ...createdBy(SYSTEM_ACTOR) },
        select: { id: true, employeeId: true },
      })
    }
    const first = await makeMember('2026-02-01')
    const next = await makeMember('2026-03-01')
    const collect = (member: typeof first, through: Date) => prisma.$transaction(async (tx) => {
      await guestHousesService.lockSources(tx)
      return guestHousesService.takeDeductions(company.id, [member], through, SYSTEM_ACTOR, tx)
    })
    const deduction = { personId: first.id, salaryComponentId: component.id, amount: 1234.56 }
    expect(await collect(first, time('2026-02-01'))).toEqual([])
    expect(await collect(first, time('2026-02-28'))).toEqual([deduction])
    expect(await collect(first, time('2026-02-28'))).toEqual([deduction])
    expect(await collect(next, time('2026-03-31'))).toEqual([])

    const reserved = (await guestHousesService.list(operator, filters)).items[0]!
    await expect(guestHousesService.setReleased(operator, { id, expectedUpdatedAt: reserved.updatedAt, release: false })).rejects.toMatchObject({ code: 'CONFLICT' })
    await prisma.payrollRunEmployee.delete({ where: { id: first.id }, select: { id: true } })
    expect(await collect(next, time('2026-03-31'))).toEqual([{ ...deduction, personId: next.id }])
  })

  it('checks a mapped workbook, saves drafts once, and releases selected drafts atomically', async () => {
    const company = await createCompany()
    await companiesService.updateCompany({ id: company.id, isIndiaPayroll: true, pfEstablishmentCode: 'WBGH0000998', esicEmployerCode: '12345678901239998' }, SYSTEM_ACTOR)
    const plant = await createPlant(company.id)
    const operatorEmployee = await createEmployee({ companyId: company.id, plantId: plant.id })
    const person = await createEmployee({ companyId: company.id, plantId: plant.id })
    const outsidePlant = await createPlant(company.id)
    const outside = await createEmployee({ companyId: company.id, plantId: outsidePlant.id })
    const operator = userWith(operatorEmployee, [{ access: { GUEST_HOUSE: 'WRITE' }, rows: [row(company.id, plant.id, null, 'WRITE')] }])
    const columns = [
      { index: 0, use: 'AMOUNT' }, { index: 1, use: 'CHECK_OUT' }, { index: 2, use: 'BOOKING_REFERENCE' },
      { index: 3, use: 'EMPLOYEE_CODE' }, { index: 4, use: 'CHECK_IN' }, { index: 5, use: 'IGNORE' },
    ] as const
    const booking = { amount: 1200.5, code: person.employeeCode, from: '1-Feb-2026', to: '2026-02-02', reference: 'GH-IMPORT-1', note: 'Checked' }
    const build = async (rows: typeof booking[]) => {
      const bytes = await writeWorkbook([{ name: 'Recoveries', columns: [
        { key: 'amount', header: 'Employee payable' }, { key: 'to', header: 'End of stay' },
        { key: 'reference', header: 'Stay ref' }, { key: 'code', header: 'Emp code' },
        { key: 'from', header: 'Start of stay' }, { key: 'note', header: 'Notes' },
      ], rows }])
      return new File([Uint8Array.from(bytes)], 'recoveries.xlsx')
    }
    const workbook = await build([booking, { ...booking, reference: 'GH-IMPORT-2', amount: 200 }, booking])
    const input = { file: workbook, columns: [...columns], save: false }
    const filters = { status: 'DRAFT', page: 1 } as const
    expect(await guestHousesService.readImport(input)).toMatchObject({ rows: 3, sheet: 'Recoveries', columns: [{ suggested: 'AMOUNT' }, {}, {}, { suggested: 'EMPLOYEE_CODE' }, {}, {}] })
    const preview = await guestHousesService.checkImport(operator, input)
    expect(preview).toMatchObject({ saved: null, ready: 2, totalAmount: 1400.5, items: [{ outcome: 'READY' }, { outcome: 'READY' }, { outcome: 'DUPLICATE' }] })
    expect((await guestHousesService.list(operator, filters)).total).toBe(0)

    const bad = await build([booking, { ...booking, code: outside.employeeCode }, { ...booking, code: 'DOES-NOT-EXIST' }, { ...booking, amount: 900 }, { ...booking, to: '02/03/2026' }])
    const rejected = await guestHousesService.checkImport(operator, { ...input, file: bad, save: true })
    expect(rejected.saved).toBeNull()
    expect(rejected.items.map(({ outcome }) => outcome)).toEqual(['READY', 'ERROR', 'ERROR', 'ERROR', 'ERROR'])
    expect(rejected.items[1]?.note).toBe(rejected.items[2]?.note)
    expect((await guestHousesService.list(operator, filters)).total).toBe(0)
    expect((await guestHousesService.checkImport(operator, { ...input, save: true })).saved).toBe(2)
    expect((await guestHousesService.checkImport(operator, { ...input, save: true })).items.every(({ outcome }) => outcome === 'DUPLICATE')).toBe(true)

    const drafts = (await guestHousesService.list(operator, filters)).items
    expect(await guestHousesService.list(operator, { ...filters, checkoutMonth: new Date('2026-02-01') })).toMatchObject({ total: 2, totalAmount: 1400.5 })
    expect(await guestHousesService.list(operator, { ...filters, checkoutMonth: new Date('2026-03-01') })).toMatchObject({ total: 0, totalAmount: 0 })
    const charges = drafts.map(({ id, updatedAt }) => ({ id, expectedUpdatedAt: updatedAt }))
    await expect(guestHousesService.releaseMany(operator, { charges: [charges[0]!, { ...charges[1]!, expectedUpdatedAt: new Date(0) }] })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect((await guestHousesService.list(operator, filters)).total).toBe(2)
    expect(await guestHousesService.releaseMany(operator, { charges })).toEqual({ released: 2 })
    expect((await guestHousesService.list(operator, { ...filters, status: 'RELEASED' })).total).toBe(2)
  })
})
