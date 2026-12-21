import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { today } from '#shared/utils/dates'
import * as salaries from '../src/modules/employees/salaries/salaries.service.js'
import * as employees from '../src/modules/employees/employees.service.js'
import * as organization from '../src/modules/organization/organization.service.js'
import * as components from '../src/modules/organization/salary-components/salary-components.service.js'
import * as structures from '../src/modules/organization/salary-structures/salary-structures.service.js'
import { SYSTEM_ACTOR } from '#core/db/prisma'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// The Salaries page (the user, 2026-12-19): the list needs "Salary · Details" View and shows only the employees its data access
// covers by legal placement; the salary components and structures moved from Organization to "Salary · Setup".
describe('Salaries page - data access', () => {
  let a: Awaited<ReturnType<typeof createEmployee>>, b: typeof a, c: typeof a, companyA: number, companyB: number, componentId: number
  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    a = await createEmployee({ companyId: companyA, plantId: (await createPlant(companyA)).id })
    b = await createEmployee({ companyId: companyB, plantId: (await createPlant(companyB)).id })
    c = await createEmployee({ companyId: companyA, plantId: (await createPlant(companyA)).id })
    componentId = (await prisma.salaryComponent.findFirstOrThrow({ where: { kind: 'EARNING', isActive: true, enteredMonthly: false }, select: { id: true } })).id
    const start = new Date(Date.UTC(2026, 0, 1))
    const later = new Date(today().getTime() + 30 * 86_400_000)
    for (const [person, from, amount] of [[a, start, 50_000], [b, start, 70_000], [c, later, 40_000]] as const) {
      await prisma.employeeSalary.create({
        data: {
          employeeId: person.id, effectiveFrom: from, annualCtc: amount * 12, createdById: 0, updatedById: 0,
          lines: { create: [{ salaryComponentId: componentId, monthlyAmount: amount, createdById: 0, updatedById: 0 }] },
        },
      })
    }
  })
  afterAll(() => prisma.$disconnect())

  const viewerOf = (access: Record<string, 'READ' | 'WRITE'>, companyId: number | null = companyA) => userWith(a, [{ access, rows: [row(companyId, null, null, 'READ')] }])

  it('lists the salaries of the companies covered, never another company', async () => {
    const viewer = viewerOf({ SALARIES: 'READ' })
    const mine = await salaries.listSalaries(viewer, { search: a.employeeCode })
    expect(mine.items.map((i) => i.employeeCode)).toEqual([a.employeeCode])
    expect(mine.items[0]!.salary).toMatchObject({ annualCtc: 600_000, monthlyGross: 50_000, upcoming: false })
    expect((await salaries.listSalaries(viewer, { search: b.employeeCode })).total).toBe(0)
  })

  it('marks a first salary that starts later as upcoming', async () => {
    const result = await salaries.listSalaries(viewerOf({ SALARIES: 'READ' }), { search: c.employeeCode })
    expect(result.items[0]!.salary).toMatchObject({ annualCtc: 480_000, upcoming: true })
  })

  it('gives no list with Employee · Salary alone', async () => {
    const result = await salaries.listSalaries(viewerOf({ SALARY: 'READ' }), { search: a.employeeCode })
    expect(result.total).toBe(0)
  })

  it('exports only the people covered', async () => {
    const file = await salaries.exportSalaries(viewerOf({ SALARIES: 'READ' }), { status: 'ALL' })
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(await file.arrayBuffer())
    const codes: string[] = []
    book.getWorksheet('Salaries')!.eachRow((r) => codes.push(String(r.getCell(1).value)))
    expect(codes).toContain(a.employeeCode)
    expect(codes).not.toContain(b.employeeCode)
  })

  it('needs Salary setup, not Organization, for the salary components and structures', async () => {
    const organizationOnly = userWith(a, [{ access: { ORGANIZATION: 'WRITE' }, rows: [row(null, null, null, 'WRITE')] }])
    await expect(components.createSalaryComponentFor(organizationOnly, { name: `Test component ${a.employeeCode}`, kind: 'EARNING', displayOrder: 999 })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(organization.exportOrganization(organizationOnly, { section: 'salaryComponents', ids: [componentId] })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(() => structures.listSalaryStructuresFor(organizationOnly, true)).toThrow()
    const setupView = userWith(a, [{ access: { SALARY_SETUP: 'READ' }, rows: [row(null, null, null, 'READ')] }])
    await expect(organization.exportOrganization(setupView, { section: 'salaryComponents', ids: [componentId] })).resolves.toBeInstanceOf(File)
    await expect(organization.exportOrganization(setupView, { section: 'companies', ids: [companyA] })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    // Edit for one company only: the lists are shared by every company
    const oneCompany = userWith(a, [{ access: { SALARY_SETUP: 'WRITE' }, rows: [row(companyA, null, null, 'WRITE')] }])
    await expect(components.createSalaryComponentFor(oneCompany, { name: `Test component ${a.employeeCode}`, kind: 'EARNING', displayOrder: 999 })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
  it('opens one employee - one\'s own always, others with Salary · Details covering them', async () => {
    const nobody = userWith(a, [])
    expect((await salaries.getSalary(nobody, undefined)).employeeCode).toBe(a.employeeCode)
    await expect(salaries.getSalary(nobody, { employeeCode: c.employeeCode })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const viewer = viewerOf({ SALARIES: 'READ' })
    const other = await salaries.getSalary(viewer, { employeeCode: c.employeeCode })
    expect(other).toMatchObject({ employeeCode: c.employeeCode, self: false })
    // the history and the planned stage pay, as the profile's Salary tab shows them, follow the same rule
    expect((await employees.salaryHistory(viewer, c.employeeCode)).length).toBe(1)
    await expect(employees.stagePay(viewer, c.employeeCode)).resolves.toMatchObject({ canChange: false })
    await expect(salaries.getSalary(viewer, { employeeCode: b.employeeCode })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(employees.salaryHistory(viewer, b.employeeCode)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
  it('filters by the annual CTC of the salary shown', async () => {
    const viewer = viewerOf({ SALARIES: 'READ' })
    const inRange = await salaries.listSalaries(viewer, { search: a.employeeCode, ctcFrom: 500_000, ctcTo: 700_000 })
    expect(inRange.items.map((i) => i.employeeCode)).toEqual([a.employeeCode])
    expect((await salaries.listSalaries(viewer, { search: a.employeeCode, ctcFrom: 700_001 })).total).toBe(0)
    // the CTC range never reaches outside the scope
    expect((await salaries.listSalaries(viewer, { search: b.employeeCode, ctcFrom: 0 })).total).toBe(0)
    await expect(salaries.listSalaries(viewer, { ctcFrom: 10, ctcTo: 5 })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })
  it('lists the salaries whose monthly breakup does not add up to the annual CTC / 12', async () => {
    const d = await createEmployee({ companyId: companyA, plantId: (await createPlant(companyA)).id })
    await prisma.employeeSalary.create({
      data: {
        employeeId: d.id, effectiveFrom: new Date(Date.UTC(2026, 0, 1)), annualCtc: 600_000, createdById: 0, updatedById: 0,
        lines: { create: [{ salaryComponentId: componentId, monthlyAmount: 40_000, createdById: 0, updatedById: 0 }] },
      },
    })
    const viewer = viewerOf({ SALARIES: 'READ' })
    const off = await salaries.listSalaries(viewer, { search: d.employeeCode, salary: 'MISMATCH' })
    expect(off.items.map((i) => i.employeeCode)).toEqual([d.employeeCode])
    expect(off.items[0]!.salary?.breakupDifference).toBe(-10_000)
    expect((await salaries.listSalaries(viewer, { search: a.employeeCode, salary: 'MISMATCH' })).total).toBe(0)
  })
  it('records the structure a breakup was worked out by - only when the lines are exactly what it gives', async () => {
    const kind = { joiningType: 'REGULAR', employmentType: 'PERMANENT', workforceCategory: 'WHITE_COLLAR' } as const
    const worked = await structures.calculateBreakup({ annualCtc: 600_000, ...kind })
    const id = worked.structure!.id
    expect(await structures.structureUsed(id, 600_000, worked.lines)).toBe(id)
    // a line changed by hand, another CTC, an unknown structure or none: nothing recorded
    const edited = worked.lines.map((l, i) => (i === 0 ? { ...l, monthlyAmount: l.monthlyAmount + 1 } : l))
    expect(await structures.structureUsed(id, 600_000, edited)).toBeNull()
    expect(await structures.structureUsed(id, 612_000, worked.lines)).toBeNull()
    expect(await structures.structureUsed(999_999, 600_000, worked.lines)).toBeNull()
    expect(await structures.structureUsed(null, 600_000, worked.lines)).toBeNull()

    // saved with it, found by the Structure filter; a correction without it clears it
    const e = await createEmployee({ companyId: companyA, plantId: (await createPlant(companyA)).id })
    const from = new Date(Date.UTC(2026, 0, 1))
    const salary = { effectiveFrom: from, annualCtc: 600_000, performancePayAnnual: null, currency: 'INR', reason: 'JOINING' as const, jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: worked.lines }
    await prisma.$transaction((tx) => employees.saveSalary(e.id, { ...salary, salaryStructureId: id }, false, SYSTEM_ACTOR, tx))
    const viewer = viewerOf({ SALARIES: 'READ' })
    const found = await salaries.listSalaries(viewer, { search: e.employeeCode, structureId: id })
    expect(found.items[0]!.salary?.structure).toMatchObject({ id })
    expect((await salaries.listSalaries(viewer, { search: e.employeeCode, structureId: 'NONE' })).total).toBe(0)
    await prisma.$transaction((tx) => employees.saveSalary(e.id, { ...salary, reason: 'CORRECTION', salaryStructureId: null }, true, SYSTEM_ACTOR, tx))
    expect((await salaries.listSalaries(viewer, { search: e.employeeCode, structureId: 'NONE' })).total).toBe(1)
  })
})
