import { prisma, SYSTEM_ACTOR, createdBy } from '#core/db/prisma'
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
    expect(await guestHousesService.list(otherOperator, filters)).toEqual({ items: [], total: 0 })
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
})
