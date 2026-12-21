import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { afterAll, describe, expect, it } from 'vitest'
import * as layoffsService from '../src/modules/employees/layoffs/layoffs.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// Data access, filtering, summary counts, and write-capability checks for `employees.layoffs.register`
// plus `EmployeeSalary.note` persistence & visibility across `getByCodeFor` / `salaryHistory`.
describe('layoffs register data access & salary note visibility', () => {
  afterAll(() => prisma.$disconnect())
  const day = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d))

  it('scopes register rows, summary counts, filter options, search, and per-row canChange strictly to legal EMPLOYEES access', async () => {
    const companyA = (await createCompany()).id
    const companyB = (await createCompany()).id
    const plantA1 = (await createPlant(companyA)).id
    const plantA2 = (await createPlant(companyA)).id
    const plantB1 = (await createPlant(companyB)).id
    const empA1 = await createEmployee({ companyId: companyA, plantId: plantA1 })
    const empA2 = await createEmployee({ companyId: companyA, plantId: plantA2 })
    const empB1 = await createEmployee({ companyId: companyB, plantId: plantB1 })

    const superUser = userWith(empA1, [], { isSuperAdmin: true })

    await layoffsService.createLayoff(
      { employeeCode: empA1.employeeCode, startDate: day(2026, 2, 1), reason: 'Furnace maintenance' },
      superUser,
    )
    await layoffsService.createLayoff(
      { employeeCode: empA2.employeeCode, startDate: day(2026, 3, 1), rejoinDate: day(2026, 3, 15), reason: 'Short shutdown' },
      superUser,
    )
    await layoffsService.createLayoff(
      { employeeCode: empB1.employeeCode, startDate: day(2026, 4, 1), reason: 'Power outage B' },
      superUser,
    )

    // Whole company A Read-only
    const hrReadA = userWith(empB1, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] }])
    const regReadA = await layoffsService.listRegister(hrReadA, { status: 'ALL', page: 1, pageSize: 50 })
    expect(regReadA.items.map((r) => r.employee.employeeCode).sort()).toEqual([empA1.employeeCode, empA2.employeeCode].sort())
    expect(regReadA.items.every((r) => r.canChange === false)).toBe(true)
    expect(regReadA.summary).toEqual({ all: 2, scheduled: 0, active: 1, returned: 1 })
    expect(regReadA.options.companies.map((c) => c.id)).toEqual([companyA])
    expect(regReadA.options.plants.map((p) => p.id).sort()).toEqual([plantA1, plantA2].sort())

    // Status filter preserves full pre-status summary counts for the scoped company
    const activeOnly = await layoffsService.listRegister(hrReadA, { status: 'ACTIVE', page: 1, pageSize: 50 })
    expect(activeOnly.items.map((r) => r.employee.employeeCode)).toEqual([empA1.employeeCode])
    expect(activeOnly.total).toBe(1)
    expect(activeOnly.summary).toEqual({ all: 2, scheduled: 0, active: 1, returned: 1 })

    const returnedOnly = await layoffsService.listRegister(hrReadA, { status: 'RETURNED', page: 1, pageSize: 50 })
    expect(returnedOnly.items.map((r) => r.employee.employeeCode)).toEqual([empA2.employeeCode])
    expect(returnedOnly.summary).toEqual({ all: 2, scheduled: 0, active: 1, returned: 1 })

    // Reason search matches within companyA, never leaks companyB
    const searchFurnace = await layoffsService.listRegister(hrReadA, { search: 'furnace', status: 'ALL', page: 1, pageSize: 50 })
    expect(searchFurnace.items.map((r) => r.employee.employeeCode)).toEqual([empA1.employeeCode])
    const searchOutage = await layoffsService.listRegister(hrReadA, { search: 'outage', status: 'ALL', page: 1, pageSize: 50 })
    expect(searchOutage.items).toHaveLength(0)

    // Company A READ + plant A1 WRITE marks A1 writable and A2 read-only
    const hrMixed = userWith(empB1, [
      { access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] },
      { access: { EMPLOYEES: 'WRITE' }, rows: [row(companyA, plantA1, null)] },
    ])
    const mixed = await layoffsService.listRegister(hrMixed, { status: 'ALL', page: 1, pageSize: 50 })
    expect(mixed.items.find((r) => r.employee.employeeCode === empA1.employeeCode)?.canChange).toBe(true)
    expect(mixed.items.find((r) => r.employee.employeeCode === empA2.employeeCode)?.canChange).toBe(false)

    // Plant-limited viewer on plantA1 sees only plantA1
    const hrA1 = userWith(empB1, [{ access: { EMPLOYEES: 'WRITE' }, rows: [row(companyA, plantA1, null)] }])
    const regA1 = await layoffsService.listRegister(hrA1, { companyId: companyB, status: 'ALL', page: 1, pageSize: 50 })
    expect(regA1.items).toHaveLength(0)
    const regA1All = await layoffsService.listRegister(hrA1, { status: 'ALL', page: 1, pageSize: 50 })
    expect(regA1All.items.map((r) => r.employee.employeeCode)).toEqual([empA1.employeeCode])
    expect(regA1All.options.plants.map((p) => p.id)).toEqual([plantA1])
    // The planned return is in the future, and the scheduled lay-off starts on that same date.
    await layoffsService.updateLayoff({ id: activeOnly.items[0]!.id, rejoinDate: day(2099, 1, 1) }, superUser)
    await layoffsService.createLayoff(
      { employeeCode: empA1.employeeCode, startDate: day(2099, 1, 1), reason: 'Scheduled shutdown' },
      superUser,
    )
    const scheduled = await layoffsService.listRegister(hrReadA, { status: 'SCHEDULED', page: 1, pageSize: 50 })
    expect(scheduled.items.map((record) => record.status)).toEqual(['SCHEDULED'])
    expect(scheduled.summary).toEqual({ all: 3, scheduled: 1, active: 1, returned: 1 })
    const stillActive = await layoffsService.listRegister(hrReadA, { status: 'ACTIVE', page: 1, pageSize: 50 })
    expect(stillActive.items[0]).toMatchObject({ status: 'ACTIVE', rejoinDate: day(2099, 1, 1) })
  })

  it('stores and exposes EmployeeSalary.note on getByCodeFor and salaryHistory while respecting SALARY read scope', async () => {
    const companyId = (await createCompany()).id
    const plantId = (await createPlant(companyId)).id
    const emp = await createEmployee({ companyId, plantId })
    const viewer = await createEmployee({ companyId, plantId })
    const hrWithSalary = userWith(viewer, [{ access: { EMPLOYEES: 'READ', SALARY: 'READ' }, rows: [row(companyId, null, null)] }])
    const hrNoSalary = userWith(viewer, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyId, null, null)] }])

    const comp = await prisma.salaryComponent.findFirstOrThrow({ where: { isActive: true }, select: { id: true } })
    await prisma.$transaction((tx) =>
      employeesService.saveSalary(
        emp.id,
        {
          salaryStructureId: null,
          effectiveFrom: day(2025, 1, 1),
          annualCtc: 600000,
          performancePayAnnual: null,
          currency: 'INR',
          reason: 'JOINING',
          jobChangeRequestId: null,
          approvedAt: null,
          approvedById: null,
          note: 'Appointment with increment · greytHR modified by Usha Rani Kisku (2025-12-01)',
          lines: [{ salaryComponentId: comp.id, monthlyAmount: 50000 }],
        },
        false,
        SYSTEM_ACTOR,
        tx,
      ),
    )

    const profileWithSalary = await employeesService.getByCodeFor(hrWithSalary, emp.employeeCode)
    expect(profileWithSalary.salary?.note).toBe('Appointment with increment · greytHR modified by Usha Rani Kisku (2025-12-01)')

    const history = await employeesService.salaryHistory(hrWithSalary, emp.employeeCode)
    expect(history).toHaveLength(1)
    expect(history[0]?.note).toBe('Appointment with increment · greytHR modified by Usha Rani Kisku (2025-12-01)')

    const profileWithoutSalary = await employeesService.getByCodeFor(hrNoSalary, emp.employeeCode)
    expect(profileWithoutSalary.salary).toBeNull()
    expect(profileWithoutSalary.salaryHidden).toBe(true)
  })
})
