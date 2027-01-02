import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { costCentersService, departmentsService, plantsService, positionsService } from '#modules/organization'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// Deleting a wrong department, cost centre or position (the user, 2027-01-02): only while nothing uses it - one in use is
// refused and the people on it stay exactly as they are.
describe('deleting a department, cost centre or position', () => {
  let companyA: number
  let companyB: number
  let plantA: number
  const admin = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
  let adminForA: ReturnType<typeof userWith>
  const tag = Math.random().toString(36).slice(2, 8).toUpperCase()

  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    plantA = (await createPlant(companyA)).id
    adminForA = userWith({ id: 0, employeeCode: 'ADMINA' }, [{ access: { ORGANIZATION: 'WRITE' }, rows: [row(companyA, null, null)] }])
  })
  afterAll(() => prisma.$disconnect())

  it('deletes an unused department with its ticks at plants', async () => {
    const { id } = await createDepartment()
    await plantsService.addPlantDepartments(plantA, [id], SYSTEM_ACTOR)
    await expect(departmentsService.deleteDepartmentFor(admin, { id })).resolves.toEqual({ id })
    expect(await prisma.department.findUnique({ where: { id } })).toBeNull()
    expect(await prisma.plantDepartment.count({ where: { departmentId: id } })).toBe(0)
    await expect(departmentsService.deleteDepartmentFor(admin, { id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('keeps a department people are in, its plant tick and the people', async () => {
    const { id } = await createDepartment()
    await plantsService.addPlantDepartments(plantA, [id], SYSTEM_ACTOR)
    const employee = await createEmployee({ companyId: companyA, plantId: plantA, departmentId: id })
    await expect(departmentsService.deleteDepartmentFor(admin, { id })).rejects.toMatchObject({ code: 'CONFLICT', message: expect.stringContaining('employees') })
    expect(await prisma.plantDepartment.count({ where: { departmentId: id, isActive: true } })).toBe(1)
    expect(await prisma.employee.findUnique({ where: { id: employee.id }, select: { departmentId: true } })).toEqual({ departmentId: id })
  })

  it('keeps a cost centre or position an employee has, deletes one nobody has', async () => {
    const [usedCc, freeCc] = [await costCentersService.createCostCenter({ companyId: companyA, code: `U${tag}`, name: 'Used' }, 0), await costCentersService.createCostCenter({ companyId: companyA, code: `F${tag}`, name: 'Free' }, 0)]
    const [usedPos, freePos] = [await positionsService.createPosition({ name: `Used ${tag}` }, 0), await positionsService.createPosition({ name: `Free ${tag}` }, 0)]
    const employee = await createEmployee({ companyId: companyA, plantId: plantA })
    await prisma.employee.update({ where: { id: employee.id }, data: { costCenterId: usedCc.id, positionId: usedPos.id } })

    await expect(costCentersService.deleteCostCenterFor(adminForA, { id: usedCc.id })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(positionsService.deletePositionFor(admin, { id: usedPos.id })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(costCentersService.deleteCostCenterFor(adminForA, { id: freeCc.id })).resolves.toEqual({ id: freeCc.id })
    await expect(positionsService.deletePositionFor(admin, { id: freePos.id })).resolves.toEqual({ id: freePos.id })
    expect(await prisma.employee.findUnique({ where: { id: employee.id }, select: { costCenterId: true, positionId: true } })).toEqual({ costCenterId: usedCc.id, positionId: usedPos.id })
  })

  it('needs Edit for all companies, or for the whole company of a cost centre', async () => {
    const department = await createDepartment()
    const position = await positionsService.createPosition({ name: `Shared ${tag}` }, 0)
    const ofB = await costCentersService.createCostCenter({ companyId: companyB, code: `B${tag}`, name: 'Of B' }, 0)
    await expect(departmentsService.deleteDepartmentFor(adminForA, { id: department.id })).rejects.toThrow('shared by every company')
    await expect(positionsService.deletePositionFor(adminForA, { id: position.id })).rejects.toThrow('shared by every company')
    await expect(costCentersService.deleteCostCenterFor(adminForA, { id: ofB.id })).rejects.toThrow('whole company')
  })
})
