import { afterAll, describe, expect, it } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { readFirstSheet } from '#core/excel/workbook'
import { employeesSchemas, employeesService } from '#modules/employees'
import { completeJoiningInput } from '../src/modules/candidates/joining/joining.schema.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

describe('Sales classification: explicit choice, scoped counts and dedicated exports', () => {
  afterAll(() => prisma.$disconnect())
  it('requires HR to choose at joining/add and never defaults older records to Non-sales', () => {
    expect(completeJoiningInput.safeParse({ candidateId: 1, dateOfJoining: new Date() }).success).toBe(false)
    expect(completeJoiningInput.safeParse({ candidateId: 1, dateOfJoining: new Date(), salesClassification: 'SALES' }).success).toBe(true)
    const core = { companyId: 1, plantId: 1, departmentId: 1, firstName: 'Example', dateOfJoining: new Date() }
    expect(employeesSchemas.addEmployeeInput.safeParse(core).success).toBe(false)
    expect(employeesSchemas.addEmployeeInput.safeParse({ ...core, salesClassification: 'NON_SALES' }).success).toBe(true)
    expect(employeesSchemas.salesGroupSchema.safeParse('false').success).toBe(false)
  })

  it('keeps classification filters inside the active role for rows, facets, graphs and Excel', async () => {
    const a = await createCompany(), b = await createCompany()
    const plantA = await createPlant(a.id), plantB = await createPlant(b.id)
    const sales = await createEmployee({ companyId: a.id, plantId: plantA.id })
    const nonSales = await createEmployee({ companyId: a.id, plantId: plantA.id, departmentId: sales.department.id })
    const unknown = await createEmployee({ companyId: a.id, plantId: plantA.id, departmentId: sales.department.id })
    const outside = await createEmployee({ companyId: b.id, plantId: plantB.id })
    const hr = userWith(sales, [{ access: { EMPLOYEES: 'WRITE' }, rows: [row(a.id, null, null, 'WRITE')] }])
    await employeesService.updateEmployee({ employeeCode: sales.employeeCode, salesClassification: 'SALES' }, hr)
    await employeesService.updateEmployee({ employeeCode: nonSales.employeeCode, salesClassification: 'NON_SALES' }, hr)
    await prisma.employee.update({ where: { id: outside.id }, data: { salesClassification: 'SALES', updatedById: SYSTEM_ACTOR } })
    await expect(employeesService.updateEmployee({ employeeCode: outside.employeeCode, salesClassification: 'NON_SALES' }, hr)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const all = await employeesService.organisationBoard(hr, {})
    expect(all.totals.salesClassification).toEqual({ SALES: 1, NON_SALES: 1, NONE: 1 })
    expect(Object.values(all.totals.salesClassification).reduce((a,b) => a+b,0)).toBe(all.totals.headcount)
    for (const [group, person] of [['SALES', sales], ['NON_SALES', nonSales], ['NONE', unknown]] as const) {
      const input = { salesGroups: [group] }
      const directory = await employeesService.listEmployees(input, hr)
      expect(directory.items.map(p => p.employeeCode)).toEqual([person.employeeCode])
      expect(directory.total).toBe(1)
      expect(directory.facets.salesClassification).toEqual(expect.arrayContaining([{ value: 'SALES', count: 1 }, { value: 'NON_SALES', count: 1 }, { value: 'NONE', count: 1 }]))
      const employeeFile = await employeesService.exportEmployees(input, hr)
      const sheet = await readFirstSheet(new Uint8Array(await employeeFile.arrayBuffer()))
      expect(sheet.rows.map(r => r.values['Employee code'])).toEqual([person.employeeCode])
      expect(sheet.rows[0]?.values['Sales classification']).toBe(employeesService.salesClassificationLabel(group))
      const board = await employeesService.organisationBoard(hr, { salesGroup: group })
      expect(board.totals.headcount).toBe(1)
      expect(board.totals.salesClassification[group]).toBe(1)
      const file = await employeesService.exportOrganisationBoard(hr, { salesGroup: group })
      const counts = await readFirstSheet(new Uint8Array(await file.arrayBuffer()))
      expect(counts.rows.at(-1)?.values['Working now']).toBe(1)
      expect(file.name).toContain(group.toLowerCase().replace('_','-'))
    }
    const payrollOnly = userWith(sales, [{ access: { PAYROLL: 'READ' }, rows: [row(a.id, null, null)] }])
    expect((await employeesService.organisationBoard(payrollOnly, { salesGroup: 'SALES' })).totals.headcount).toBe(1)
    await expect(employeesService.exportOrganisationBoard(payrollOnly, { companyId: b.id, salesGroup: 'SALES' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
