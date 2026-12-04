import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { afterAll, describe, expect, it } from 'vitest'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

afterAll(() => prisma.$disconnect())

describe('group reporting chart', () => {
  it('follows actual managers across companies and titles; exposes only directory fields outside role scope', async () => {
    const a = await createCompany(), b = await createCompany()
    const pa = await createPlant(a.id), pb = await createPlant(b.id)
    const ceo = await createEmployee({ companyId: a.id, plantId: pa.id })
    const executive = await createEmployee({ companyId: b.id, plantId: pb.id })
    const head = await createEmployee({ companyId: a.id, plantId: pa.id })
    const staff = await createEmployee({ companyId: b.id, plantId: pb.id })
    for (const [person, manager] of [[executive, ceo], [head, executive], [staff, head]] as const) {
      await prisma.employee.update({ where: { id: person.id }, data: { reportingManagerId: manager.id, updatedById: SYSTEM_ACTOR } })
    }
    const viewer = userWith(ceo, [{ access: { EMPLOYEES: 'READ' }, rows: [row(a.id, null, null, 'READ')] }])
    const chart = await employeesService.orgChart(viewer, { employeeCode: staff.employeeCode })
    expect(chart.focusCode).toBe(staff.employeeCode)
    const byCode = new Map(chart.items.map((p) => [p.employeeCode, p]))
    expect(byCode.get(ceo.employeeCode)).toMatchObject({ parentCode: null, totalReports: 3, directReports: 1, issue: null })
    expect(byCode.get(executive.employeeCode)).toMatchObject({ parentCode: ceo.employeeCode, company: { id: b.id }, totalReports: 2 })
    expect(byCode.get(head.employeeCode)?.parentCode).toBe(executive.employeeCode)
    const card = byCode.get(staff.employeeCode)!
    expect(card.parentCode).toBe(head.employeeCode)
    expect(card).not.toHaveProperty('functionalManagerId')
    expect(card).not.toHaveProperty('salary')
    expect(card).not.toHaveProperty('personalEmail')
    expect(card).not.toHaveProperty('dateOfBirth')
    expect(card).not.toHaveProperty('id')
    expect((await employeesService.orgChart(viewer, undefined)).focusCode).toBeNull()
  })

  it('includes more than 200 direct reports and reporting paths deeper than 15 without truncation', async () => {
    const company = await createCompany(), plant = await createPlant(company.id)
    const root = await createEmployee({ companyId: company.id, plantId: plant.id })
    const codeTag = root.employeeCode
    const departmentId = (await employeesService.getByCode(root.employeeCode)).department.id
    // Batch fixtures use the same audited Prisma client and required synthetic placement.
    await prisma.employee.createMany({ data: Array.from({ length: 205 }, (_, i) => ({
      employeeCode: `${codeTag}W${i}`, firstName: `Worker ${i}`, companyId: company.id, plantId: plant.id, departmentId,
      dateOfJoining: new Date('2026-01-01'), joiningType: 'OVERSEAS' as const, employmentType: 'PERMANENT' as const,
      workforceCategory: 'WHITE_COLLAR' as const, reportingManagerId: root.id, createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR,
    })) })
    const siblings = await prisma.employee.findMany({ where: { reportingManagerId: root.id }, select: { id: true, employeeCode: true }, orderBy: { employeeCode: 'asc' } })
    for (let i = 1; i < 20; i++) {
      await prisma.employee.update({ where: { id: siblings[i]!.id }, data: { reportingManagerId: siblings[i - 1]!.id, updatedById: SYSTEM_ACTOR } })
    }
    const chart = await employeesService.orgChart(userWith(root, []), { employeeCode: siblings[19]!.employeeCode })
    const own = chart.items.filter((p) => p.company.id === company.id)
    expect(own).toHaveLength(206)
    expect(own.find((p) => p.employeeCode === root.employeeCode)?.totalReports).toBe(205)
    expect(own.find((p) => p.employeeCode === siblings[19]!.employeeCode)?.parentCode).toBe(siblings[18]!.employeeCode)
    // Restore the broad team and verify its complete direct count as well.
    await prisma.employee.updateMany({ where: { companyId: company.id, id: { not: root.id } }, data: { reportingManagerId: root.id, updatedById: SYSTEM_ACTOR } })
    const broad = await employeesService.orgChart(userWith(root, []), undefined)
    expect(broad.items.find((p) => p.employeeCode === root.employeeCode)?.directReports).toBe(205)
    expect(broad.items.filter((p) => p.parentCode === root.employeeCode)).toHaveLength(205)
  })

  it('labels missing managers and loops, excludes leavers and keeps every working person reachable without writes', async () => {
    const company = await createCompany(), plant = await createPlant(company.id)
    const left = await createEmployee({ companyId: company.id, plantId: plant.id })
    const orphan = await createEmployee({ companyId: company.id, plantId: plant.id })
    const one = await createEmployee({ companyId: company.id, plantId: plant.id })
    const two = await createEmployee({ companyId: company.id, plantId: plant.id })
    const child = await createEmployee({ companyId: company.id, plantId: plant.id })
    await prisma.employee.update({ where: { id: left.id }, data: { status: 'EXITED', updatedById: SYSTEM_ACTOR } })
    for (const [person, manager] of [[orphan, left], [one, two], [two, one], [child, two]] as const) {
      await prisma.employee.update({ where: { id: person.id }, data: { reportingManagerId: manager.id, updatedById: SYSTEM_ACTOR } })
    }
    const viewer = userWith(child, [])
    const chart = await employeesService.orgChart(viewer, undefined)
    const own = chart.items.filter((p) => p.company.id === company.id)
    expect(own).toHaveLength(4)
    expect(own.find((p) => p.employeeCode === orphan.employeeCode)).toMatchObject({ parentCode: null, issue: 'MANAGER_UNAVAILABLE' })
    for (const p of [one, two]) expect(own.find((r) => r.employeeCode === p.employeeCode)).toMatchObject({ parentCode: null, issue: 'REPORTING_LOOP' })
    expect(own.find((p) => p.employeeCode === child.employeeCode)).toMatchObject({ parentCode: two.employeeCode, issue: null })
    expect(await prisma.employee.findUnique({ where: { id: one.id }, select: { reportingManagerId: true } })).toEqual({ reportingManagerId: two.id })
    await expect(employeesService.orgChart(viewer, { employeeCode: left.employeeCode })).rejects.toThrow('No employee found')
  })
})
