import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { today } from '#shared/utils/dates'
import { plantsService, costCentersService } from '#modules/organization'
import { departmentTotalsOf } from '../src/modules/employees/organisation/organisation.service.js'
import * as employeesService from '../src/modules/employees/employees.service.js'
import * as hodsService from '../src/modules/employees/hods/hods.service.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

describe('organisation board', () => {
  let companyA: number, companyB: number, plantA: number, plantB: number, dept1: number, dept2: number
  let hod: Awaited<ReturnType<typeof createEmployee>>
  let colleague: Awaited<ReturnType<typeof createEmployee>>
  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    plantA = (await createPlant(companyA)).id
    plantB = (await createPlant(companyB)).id
    hod = await createEmployee({ companyId: companyA, plantId: plantA })
    dept1 = hod.department!.id
    colleague = await createEmployee({ companyId: companyA, plantId: plantA, departmentId: dept1 })
    await createEmployee({ companyId: companyA, plantId: plantA, departmentId: dept1, leavesOn: new Date(Date.UTC(2026, 5, 1)) })
    const exited = await createEmployee({ companyId: companyA, plantId: plantA, departmentId: dept1 })
    await prisma.employee.update({ where: { id: exited.id }, data: { status: 'EXITED', dateOfLeaving: new Date(Date.UTC(2026, 1, 1)) } })
    await prisma.employee.update({ where: { id: colleague.id }, data: { employmentType: 'CONTRACT', workforceCategory: 'BLUE_COLLAR', joiningType: 'REGULAR' } })
    dept2 = (await createDepartment()).id
    await plantsService.addPlantDepartments(plantA, [dept2], SYSTEM_ACTOR)
    await createEmployee({ companyId: companyA, plantId: plantA, departmentId: dept2 })
    await createEmployee({ companyId: companyB, plantId: plantB })
    await hodsService.appointHod({ employeeCode: hod.employeeCode, postIds: [hod.hodPostId!] }, userWith(hod, [], { isSuperAdmin: true }))
  })
  afterAll(() => prisma.$disconnect())

  it('counts six calendar months only inside the requested workforce scope without changing current totals', async () => {
    const local = await createCompany()
    const plant = await createPlant(local.id)
    const other = await createCompany()
    const otherPlant = await createPlant(other.id)
    const now = today()
    const previous = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
    for (const place of [{ companyId: local.id, plantId: plant.id }, { companyId: other.id, plantId: otherPlant.id }]) {
      const person = await createEmployee(place)
      await prisma.employee.update({ where: { id: person.id }, data: { dateOfJoining: previous, dateOfLeaving: now, status: 'EXITED' } })
    }
    const viewer = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(local.id, null, null)] }])
    const board = await employeesService.organisationBoard(viewer, { history: true })
    expect(board.history).toHaveLength(6)
    expect(board.history?.[4]).toEqual({ month: previous, joined: 1, left: 0 })
    expect(board.history?.[5]).toMatchObject({ joined: 0, left: 1 })
    expect(board.totals).toMatchObject({ joined: 0, left: 1, headcount: 0 })
    expect((await employeesService.organisationBoard(viewer, {})).history).toBeUndefined()
    await expect(employeesService.organisationBoard(viewer, { companyId: other.id, history: true })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('shows whole companies to directory and payroll access, and departments after a company is opened', async () => {
    const hr = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] }])
    const companies = await employeesService.organisationBoard(hr, {})
    expect(companies.level).toBe('COMPANY')
    expect(companies.slices.map((slice) => slice.companyId)).toEqual([companyA])
    expect(companies.slices[0]).toMatchObject({
      headcount: 4,
      active: 3,
      onNotice: 1,
      employmentType: { PERMANENT: 3, CONTRACT: 1, TRAINEE: 0, CONSULTANT: 0, APPRENTICE: 0 },
      workforceCategory: { WHITE_COLLAR: 3, BLUE_COLLAR: 1 },
      joiningType: { REGULAR: 1, CONSULTANT_INTERN: 0, OVERSEAS: 3 },
    })
    const departments = await employeesService.organisationBoard(hr, { companyId: companyA })
    expect(departments.level).toBe('DEPARTMENT')
    expect(departments.company?.id).toBe(companyA)
    expect(departments.slices.map((slice) => slice.departmentId).sort()).toEqual([dept1, dept2].sort())
    expect(departments.slices.find((slice) => slice.departmentId === dept1)?.headcount).toBe(3)
    expect(departments.slices.find((slice) => slice.departmentId === dept2)?.headcount).toBe(1)
    await expect(employeesService.organisationBoard(hr, { companyId: companyB })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('keeps a partial directory row on its departments and lets whole-company payroll open every department', async () => {
    const partial = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, plantA, dept1)] }])
    const own = await employeesService.organisationBoard(partial, {})
    expect(own.level).toBe('DEPARTMENT')
    expect(own.slices.map((slice) => slice.departmentId)).toEqual([dept1])
    expect(own.totals.headcount).toBe(3)
    expect((await employeesService.organisationBoard(partial, { companyId: companyA })).slices.map((slice) => slice.departmentId)).toEqual([dept1])
    await expect(employeesService.organisationBoard(partial, { companyId: companyB })).rejects.toMatchObject({ code: 'NOT_FOUND' })

    const payroll = userWith(colleague, [{ access: { PAYROLL: 'READ' }, rows: [row(companyA, null, null)] }])
    expect((await employeesService.organisationBoard(payroll, {})).slices.map((slice) => slice.companyId)).toEqual([companyA])
    expect((await employeesService.organisationBoard(payroll, { companyId: companyA })).slices).toHaveLength(2)

    const mixed = userWith(colleague, [
      { access: { EMPLOYEES: 'READ' }, rows: [row(companyA, plantA, dept1)] },
      { access: { PAYROLL: 'READ' }, rows: [row(companyA, null, null)] },
    ])
    expect((await employeesService.organisationBoard(mixed, {})).level).toBe('COMPANY')
    expect((await employeesService.organisationBoard(mixed, { companyId: companyA })).slices).toHaveLength(2)
  })

  it('gives an HOD their departments, and nothing to a role with neither access', async () => {
    const head = userWith(hod, [])
    const board = await employeesService.organisationBoard(head, {})
    expect(board.level).toBe('DEPARTMENT')
    expect(board.slices).toHaveLength(1)
    expect(board.slices[0]).toMatchObject({
      departmentId: dept1,
      headcount: 2,
      active: 1,
      onNotice: 1,
      employmentType: { PERMANENT: 1, CONTRACT: 1 },
      workforceCategory: { WHITE_COLLAR: 1, BLUE_COLLAR: 1 },
      joiningType: { REGULAR: 1, OVERSEAS: 1 },
    })
    expect(JSON.stringify(board)).not.toMatch(/employeeCode|firstName/)
    expect((await employeesService.organisationBoard(userWith(colleague, [{ access: { ATTENDANCE: 'READ' }, rows: [row(null, null, null)] }]), {})).level).toBe('NONE')
  })

  it('combines reporting variants only inside one company and preserves restricted detail', async () => {
    const hr = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] }])
    const board = await employeesService.organisationBoard(hr, { companyId: companyA })
    expect(board.departmentTotals?.reduce((n, d) => n + d.headcount, 0)).toBe(board.totals.headcount)
    const [first, second] = board.slices
    const rows = departmentTotalsOf([
      { ...first!, name: 'Production' }, { ...second!, name: 'Productions', plantId: plantB },
      { ...second!, name: 'Production', companyId: companyB }, { ...second!, name: 'Production - Hot Mill' },
    ])
    expect(rows).toHaveLength(3)
    const production = rows.find(r => r.companyId === companyA && r.name === 'Production')!
    expect(production).toMatchObject({ headcount: 4, place: '2 plants', gender: null, ageBand: null, plantId: null, departmentId: null })
    expect(production.departmentIds).toEqual(expect.arrayContaining([dept1, dept2]))
    const scoped = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, plantA, dept1)] }])
    expect((await employeesService.organisationBoard(scoped, { companyId: companyA })).departmentTotals?.map(d => d.departmentIds)).toEqual([[dept1]])
  })

  it('exports exactly the board the caller sees, and refuses a role that covers nothing', async () => {
    const hr = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] }])
    const file = await employeesService.exportOrganisationBoard(hr, {})
    expect(file.name).toBe('organisation.xlsx')
    expect(file.size).toBeGreaterThan(0)
    const drill = await employeesService.exportOrganisationBoard(hr, { companyId: companyA })
    expect(drill.name).toMatch(/^organisation-.+\.xlsx$/)
    await expect(employeesService.exportOrganisationBoard(hr, { companyId: companyB })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const nobody = userWith(colleague, [{ access: { ATTENDANCE: 'READ' }, rows: [row(null, null, null)] }])
    await expect(employeesService.exportOrganisationBoard(nobody, {})).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('lists the people behind a count: working now, by joining type, inside the directory scope', async () => {
    const hr = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] }])
    const working = await employeesService.listEmployees({ status: 'WORKING', companyIds: [companyA, companyB] }, hr)
    expect(working.total).toBe(4)
    const regular = await employeesService.listEmployees({ status: 'WORKING', companyIds: [companyA], joiningTypes: ['REGULAR'] }, hr)
    expect(regular.items.map((item) => item.employeeCode)).toEqual([colleague.employeeCode])
    expect((await employeesService.listEmployees({ status: 'WORKING', companyIds: [companyB] }, hr)).total).toBe(0)
  })

  it('counts this month\'s joiners and leavers, exited people included, inside the same coverage', async () => {
    const exited = await prisma.employee.findFirstOrThrow({ where: { companyId: companyA, status: 'EXITED' }, select: { id: true } })
    await prisma.employee.update({ where: { id: colleague.id }, data: { dateOfJoining: today() } })
    await prisma.employee.update({ where: { id: exited.id }, data: { dateOfLeaving: today() } })
    const hr = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] }])
    const companies = await employeesService.organisationBoard(hr, {})
    expect(companies.period.to).toEqual(today())
    expect(companies.slices[0]).toMatchObject({ companyId: companyA, headcount: 4, joined: 1, left: 1 })
    expect(companies.totals).toMatchObject({ joined: 1, left: 1 })
    const departments = await employeesService.organisationBoard(hr, { companyId: companyA })
    expect(departments.slices.find((slice) => slice.departmentId === dept1)).toMatchObject({ joined: 1, left: 1 })
    expect(departments.slices.find((slice) => slice.departmentId === dept2)).toMatchObject({ joined: 0, left: 0 })
    expect((await employeesService.organisationBoard(userWith(hod, []), {})).totals).toMatchObject({ joined: 1, left: 1 })
    const other = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyB, null, null)] }])
    expect((await employeesService.organisationBoard(other, {})).totals).toMatchObject({ joined: 0, left: 0 })
  })

  it('splits by grade and designation, and shows gender only where personal details are covered', async () => {
    const tag = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const actor = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
    const grade = await prisma.grade.create({ data: { code: `G${tag}`, name: `Grade ${tag}`, rank: 50, ...actor } })
    const designation = await prisma.designation.create({ data: { name: `Designation ${tag}`, ...actor } })
    await prisma.employee.update({ where: { id: colleague.id }, data: { gender: 'FEMALE', gradeId: grade.id, designationId: designation.id } })

    const directory = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] }])
    const plain = await employeesService.organisationBoard(directory, {})
    expect(plain.breakdowns.map((b) => b.key)).toEqual(['tenure', 'grade', 'designation'])
    expect(plain.slices[0]!.gender).toBeNull()
    expect(plain.slices[0]!.ageBand).toBeNull()
    expect(plain.slices[0]!.grade[String(grade.id)]).toBe(1)
    expect(plain.slices[0]!.designation[String(designation.id)]).toBe(1)
    expect(plain.breakdowns.find((b) => b.key === 'grade')?.values.map((v) => v.key)).toContain(String(grade.id))
    const byGrade = await employeesService.listEmployees({ status: 'WORKING', gradeIds: [grade.id] }, directory)
    expect(byGrade.items.map((item) => item.employeeCode)).toEqual([colleague.employeeCode])

    const personal = userWith(colleague, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'READ' }, rows: [row(companyA, null, null)] }])
    const full = await employeesService.organisationBoard(personal, {})
    expect(full.breakdowns.map((b) => b.key)).toEqual(['gender', 'ageBand', 'tenure', 'grade', 'designation'])
    expect(full.slices[0]!.gender).toMatchObject({ FEMALE: 1, MALE: 0 })
    expect(full.totals.gender?.FEMALE).toBe(1)

    // personal details on one department only: no partial company count, the other department not shown
    const mixed = userWith(colleague, [
      { access: { EMPLOYEES: 'READ' }, rows: [row(companyA, null, null)] },
      { access: { EMPLOYEES: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'READ' }, rows: [row(companyA, plantA, dept1)] },
    ])
    expect((await employeesService.organisationBoard(mixed, {})).slices[0]!.gender).toBeNull()
    expect((await employeesService.organisationBoard(mixed, {})).slices[0]!.ageBand).toBeNull()
    const departments = await employeesService.organisationBoard(mixed, { companyId: companyA })
    expect(departments.slices.find((s) => s.departmentId === dept1)?.gender?.FEMALE).toBe(1)
    expect(departments.slices.find((s) => s.departmentId === dept2)?.gender).toBeNull()
    expect(departments.slices.find((s) => s.departmentId === dept2)?.ageBand).toBeNull()
    expect(departments.totals.gender).toBeNull()
    expect(departments.totals.ageBand).toBeNull()

    expect((await employeesService.organisationBoard(userWith(hod, []), {})).breakdowns.map((b) => b.key)).toEqual(['tenure', 'grade', 'designation'])

  })

  it('lets a super admin see every company in this fixture', async () => {
    const board = await employeesService.organisationBoard(userWith(hod, [], { isSuperAdmin: true }), {})
    expect(board.level).toBe('COMPANY')
    expect(board.slices.map((slice) => slice.companyId)).toEqual(expect.arrayContaining([companyA, companyB]))
    expect(board.slices.find((slice) => slice.companyId === companyB)?.headcount).toBeGreaterThanOrEqual(1)
  })
  it('keeps the HOD-only view on appointed departments even with a broad active Super Admin role', async () => {
    const head = userWith(hod, [], { isSuperAdmin: true })
    const own = await employeesService.organisationBoard(head, { scope: 'DEPARTMENT' })
    expect(own.level).toBe('DEPARTMENT')
    expect(own.slices.map(slice => slice.departmentId)).toEqual([dept1])
    expect(own.totals.headcount).toBe(2) // not the HOD, the other department, or company B
    expect((await employeesService.organisationBoard(head, { scope: 'DEPARTMENT', companyId: companyA })).totals.headcount).toBe(2)
    await expect(employeesService.organisationBoard(head, { scope: 'DEPARTMENT', companyId: companyB })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(employeesService.exportOrganisationBoard(head, { scope: 'DEPARTMENT', companyId: companyB })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect((await employeesService.organisationBoard(userWith(colleague, [], { isSuperAdmin: true }), { scope: 'DEPARTMENT' })).level).toBe('NONE')
    const file = await employeesService.exportOrganisationBoard(head, { scope: 'DEPARTMENT' })
    const ExcelJS = (await import('exceljs')).default
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await file.arrayBuffer())
    const sheet = workbook.getWorksheet('Departments')!
    const header = sheet.getRow(1).values as string[]
    const headcountColumn = header.indexOf('Working now')
    expect(sheet.getRow(2).getCell(headcountColumn).value).toBe(2)
    expect(sheet.getRow(3).getCell(headcountColumn).value).toBe(2) // total
  })

  it('exposes partial-company departments alongside full-company access without stitching partial payroll grants', async () => {
    const mixed = userWith(colleague, [
      { access: { EMPLOYEES: 'READ' }, rows: [row(companyA, plantA, dept2)] },
      { access: { PAYROLL: 'READ' }, rows: [row(companyB, null, null)] },
    ])
    expect((await employeesService.organisationBoard(mixed, {})).slices.map(slice => slice.companyId)).toEqual([companyB])
    const departments = await employeesService.organisationBoard(mixed, { view: 'DEPARTMENTS' })
    expect(departments.level).toBe('DEPARTMENT')
    expect(departments.slices.map(slice => slice.companyId).sort()).toEqual([companyA, companyB].sort())
    expect(departments.slices.filter(slice => slice.companyId === companyA).map(slice => slice.departmentId)).toEqual([dept2])
    const partialPayroll = userWith(colleague, [{ access: { PAYROLL: 'READ' }, rows: [row(companyA, plantA, dept1), row(companyA, plantA, dept2)] }])
    expect((await employeesService.organisationBoard(partialPayroll, {})).level).toBe('NONE')
    expect((await employeesService.organisationBoard(partialPayroll, { view: 'DEPARTMENTS' })).level).toBe('NONE')
    await expect(employeesService.organisationBoard(partialPayroll, { companyId: companyA })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    for (const slice of departments.slices) {
      expect(Object.values(slice.employmentType).reduce((a, b) => a + b, 0)).toBe(slice.headcount)
      expect(Object.values(slice.workforceCategory).reduce((a, b) => a + b, 0)).toBe(slice.headcount)
      expect(Object.values(slice.joiningType).reduce((a, b) => a + b, 0)).toBe(slice.headcount)
      expect(slice.active + slice.onNotice).toBe(slice.headcount)
    }
  })

  it('does not add inactive assigned roles or another plant to the active-role department view', async () => {
    const hiddenPlant = await createPlant(companyA)
    await createEmployee({ companyId: companyA, plantId: hiddenPlant.id })
    const limited = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, plantA, dept2)] }])
    limited.availableRoles = [{ id: 999999, name: 'HR Head with broader inactive permissions' }]
    const board = await employeesService.organisationBoard(limited, { view: 'DEPARTMENTS' })
    expect(board.slices).toHaveLength(1)
    expect(board.slices[0]).toMatchObject({ companyId: companyA, plantId: plantA, departmentId: dept2, headcount: 1 })
    await expect(employeesService.organisationBoard(limited, { companyId: companyB })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('resolves an all-company department grant by real placements without exposing unrelated companies', async () => {
    await plantsService.addPlantDepartments(plantB, [dept1], SYSTEM_ACTOR)
    await createEmployee({ companyId: companyB, plantId: plantB, departmentId: dept1 })
    const departmentOnly = userWith(colleague, [{ access: { EMPLOYEES: 'READ' }, rows: [row(null, null, dept1)] }])
    const inB = await employeesService.organisationBoard(departmentOnly, { companyId: companyB })
    expect(inB.slices).toHaveLength(1)
    expect(inB.slices[0]).toMatchObject({ companyId: companyB, plantId: plantB, departmentId: dept1, headcount: 1 })
    const unrelated = await createCompany()
    const unrelatedPlant = await createPlant(unrelated.id)
    await createEmployee({ companyId: unrelated.id, plantId: unrelatedPlant.id })
    await expect(employeesService.organisationBoard(departmentOnly, { companyId: unrelated.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('groups tenure for every workforce viewer and gates age bands behind Personal details access', async () => {
    const co = await createCompany()
    const pl = await createPlant(co.id)
    const d1 = await createDepartment()
    const d2 = await createDepartment()
    await plantsService.addPlantDepartments(pl.id, [d1.id, d2.id], SYSTEM_ACTOR)

    const ref = today()
    const yearsAgo = (years: number, deltaDays = 0) =>
      new Date(Date.UTC(ref.getUTCFullYear() - years, ref.getUTCMonth(), ref.getUTCDate() + deltaDays))

    const d1Staff = [
      { join: yearsAgo(0, -180), birth: yearsAgo(23), sales: 'SALES' as const },
      { join: yearsAgo(1, 1), birth: yearsAgo(25, 1), sales: 'SALES' as const }, // < 1 yr & 24 yrs (day before 25th birthday)
      { join: yearsAgo(1, 0), birth: yearsAgo(25, 0), sales: 'NON_SALES' as const }, // exact 1 yr & exact 25th birthday
      { join: yearsAgo(4), birth: yearsAgo(40), sales: 'NON_SALES' as const },
      { join: yearsAgo(7), birth: yearsAgo(50), sales: null },
      { join: yearsAgo(11), birth: yearsAgo(56), sales: 'SALES' as const },
    ]
    for (const spec of d1Staff) {
      const emp = await createEmployee({ companyId: co.id, plantId: pl.id, departmentId: d1.id })
      await prisma.employee.update({
        where: { id: emp.id },
        data: { dateOfJoining: spec.join, dateOfBirth: spec.birth, salesClassification: spec.sales },
      })
    }
    const d2Emp = await createEmployee({ companyId: co.id, plantId: pl.id, departmentId: d2.id })
    await prisma.employee.update({
      where: { id: d2Emp.id },
      data: { dateOfJoining: yearsAgo(3), dateOfBirth: null, salesClassification: 'NON_SALES' },
    })
    // exited employee must not count
    const exited = await createEmployee({ companyId: co.id, plantId: pl.id, departmentId: d1.id })
    await prisma.employee.update({
      where: { id: exited.id },
      data: { status: 'EXITED', dateOfJoining: yearsAgo(12), dateOfBirth: yearsAgo(58), dateOfLeaving: yearsAgo(0, -10) },
    })

    const noPersonal = userWith(d2Emp, [{ access: { EMPLOYEES: 'READ' }, rows: [row(co.id, null, null)] }])
    const plain = await employeesService.organisationBoard(noPersonal, {})
    expect(plain.breakdowns.map((b) => b.key)).toEqual(['tenure', 'grade', 'designation'])
    expect(plain.slices[0]!.tenure).toEqual({ LT_1Y: 2, Y1_3: 1, Y3_5: 2, Y5_10: 1, Y10_PLUS: 1 })
    expect(plain.slices[0]!.ageBand).toBeNull()
    expect(plain.totals.ageBand).toBeNull()

    const withPersonal = userWith(d2Emp, [{ access: { EMPLOYEES: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'READ' }, rows: [row(co.id, null, null)] }])
    const full = await employeesService.organisationBoard(withPersonal, {})
    expect(full.breakdowns.map((b) => b.key)).toEqual(['gender', 'ageBand', 'tenure', 'grade', 'designation'])
    expect(full.slices[0]!.ageBand).toEqual({ UNDER_25: 2, A25_34: 1, A35_44: 1, A45_54: 1, A55_PLUS: 1, NONE: 1 })
    expect(full.totals.ageBand).toEqual({ UNDER_25: 2, A25_34: 1, A35_44: 1, A45_54: 1, A55_PLUS: 1, NONE: 1 })

    const salesOnly = await employeesService.organisationBoard(withPersonal, { salesGroup: 'SALES' })
    expect(salesOnly.totals.headcount).toBe(3)
    expect(salesOnly.totals.tenure).toEqual({ LT_1Y: 2, Y1_3: 0, Y3_5: 0, Y5_10: 0, Y10_PLUS: 1 })
    expect(salesOnly.totals.ageBand).toEqual({ UNDER_25: 2, A25_34: 0, A35_44: 0, A45_54: 0, A55_PLUS: 1, NONE: 0 })

    // Partial personal details (only d1): company overview suppresses ageBand; department drill hides d2 & totals
    const partial = userWith(d2Emp, [
      { access: { EMPLOYEES: 'READ' }, rows: [row(co.id, null, null)] },
      { access: { EMPLOYEES: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'READ' }, rows: [row(co.id, pl.id, d1.id)] },
    ])
    expect((await employeesService.organisationBoard(partial, {})).slices[0]!.ageBand).toBeNull()
    const drill = await employeesService.organisationBoard(partial, { companyId: co.id })
    expect(drill.slices.find((s) => s.departmentId === d1.id)?.ageBand).toEqual({ UNDER_25: 2, A25_34: 1, A35_44: 1, A45_54: 1, A55_PLUS: 1, NONE: 0 })
    expect(drill.slices.find((s) => s.departmentId === d2.id)?.ageBand).toBeNull()
    expect(drill.totals.ageBand).toBeNull()

    // Excel export: tenure always present; age band omitted when no personal access, "not shown" for uncovered rows
    const ExcelJS = (await import('exceljs')).default
    const plainBook = new ExcelJS.Workbook()
    await plainBook.xlsx.load(await (await employeesService.exportOrganisationBoard(noPersonal, {})).arrayBuffer())
    const plainHeaders = plainBook.getWorksheet('Companies')!.getRow(1).values as string[]
    expect(plainHeaders).toContain('Tenure - < 1 yr')
    expect(plainHeaders).toContain('Tenure - 10+ yrs')
    expect(plainHeaders.some((h) => String(h).startsWith('Age band -'))).toBe(false)

    const partialBook = new ExcelJS.Workbook()
    await partialBook.xlsx.load(await (await employeesService.exportOrganisationBoard(partial, { companyId: co.id })).arrayBuffer())
    const deptSheet = partialBook.getWorksheet('Departments')!
    const deptHeaders = deptSheet.getRow(1).values as string[]
    const ageUnder25Col = deptHeaders.indexOf('Age band - Under 25')
    const tenure10PlusCol = deptHeaders.indexOf('Tenure - 10+ yrs')
    expect(ageUnder25Col).toBeGreaterThan(0)
    expect(tenure10PlusCol).toBeGreaterThan(0)
    const rowsByDept = new Map<string, number>()
    deptSheet.eachRow((r, n) => {
      if (n >= 2) rowsByDept.set(String(r.getCell(2).value), n)
    })
    expect(deptSheet.getRow(rowsByDept.get(d1.name)!).getCell(ageUnder25Col).value).toBe(2)
    expect(deptSheet.getRow(rowsByDept.get(d2.name)!).getCell(ageUnder25Col).value).toBe('not shown')
    expect(deptSheet.getRow(rowsByDept.get('Total')!).getCell(ageUnder25Col).value).toBe('not shown')
    expect(deptSheet.getRow(rowsByDept.get('Total')!).getCell(tenure10PlusCol).value).toBe(1)

    // HOD-only scope sees tenure (without self) and hides age bands
    const boss = await createEmployee({ companyId: co.id, plantId: pl.id, departmentId: d2.id })
    await hodsService.appointHod({ employeeCode: boss.employeeCode, postIds: [boss.hodPostId!] }, userWith(boss, [], { isSuperAdmin: true }))
    const hodBoard = await employeesService.organisationBoard(userWith(boss, []), {})
    expect(hodBoard.totals.tenure).toEqual({ LT_1Y: 0, Y1_3: 0, Y3_5: 1, Y5_10: 0, Y10_PLUS: 0 })
    expect(hodBoard.totals.ageBand).toBeNull()
  })

  it('splits MIS / OUMIS vs LEGAL organisation board and protects cross-company PII', async () => {
    const tag = Math.random().toString(36).slice(2, 8).toUpperCase()
    const legalCo = await createCompany()
    const destCo = await createCompany()
    const legalPlant = await createPlant(legalCo.id)
    const destPlant = await createPlant(destCo.id)
    const destDept = await createDepartment()
    await plantsService.addPlantDepartments(destPlant.id, [destDept.id], SYSTEM_ACTOR)
    const destCcWithPlant = await costCentersService.createCostCenter({ companyId: destCo.id, plantId: destPlant.id, code: `DP${tag}`, name: 'Dest Plant CC' }, SYSTEM_ACTOR)
    const destCcCompanyOnly = await costCentersService.createCostCenter({ companyId: destCo.id, code: `DC${tag}`, name: 'Dest Co CC' }, SYSTEM_ACTOR)

    const legalHrEmp = await createEmployee({ companyId: legalCo.id, plantId: legalPlant.id })
    const legalHr = userWith(legalHrEmp, [{ access: { EMPLOYEES: 'WRITE', JOB_CHANGE_APPROVAL: 'WRITE' }, rows: [row(legalCo.id, null, null)] }])

    // Emp 1: legalCo -> destCo with OUMIS (destPlant, destDept)
    const assigned = await createEmployee({ companyId: legalCo.id, plantId: legalPlant.id })
    await employeesService.updateEmployee(
      { employeeCode: assigned.employeeCode, costCenterId: destCcWithPlant.id, oumisPlantId: destPlant.id, oumisDepartmentId: destDept.id },
      legalHr,
    )
    // Emp 2: legalCo -> destCo with NO OUMIS set yet (falls into NO-OUMIS slice under destCo MIS drill)
    const unassigned = await createEmployee({ companyId: legalCo.id, plantId: legalPlant.id })
    await employeesService.updateEmployee({ employeeCode: unassigned.employeeCode, costCenterId: destCcCompanyOnly.id }, legalHr)

    const destViewerEmp = await createEmployee({ companyId: destCo.id, plantId: destPlant.id, departmentId: destDept.id })
    const destHr = userWith(destViewerEmp, [
      { access: { EMPLOYEES: 'READ', EMPLOYEE_PERSONAL_DETAILS: 'READ' }, rows: [row(destCo.id, null, null)] },
    ])

    const misBoard = await employeesService.organisationBoard(destHr, { basis: 'MIS' })
    expect(misBoard.slices).toHaveLength(1)
    expect(misBoard.slices[0]!.companyId).toBe(destCo.id)
    // destViewerEmp (1) + assigned (1) + unassigned (1) = 3 in destCo MIS
    expect(misBoard.slices[0]!.headcount).toBe(3)
    // Slice contains cross-company employees where destHr lacks legal EMPLOYEE_PERSONAL_DETAILS -> ageBand/gender suppressed
    expect(misBoard.slices[0]!.ageBand).toBeNull()
    expect(misBoard.slices[0]!.gender).toBeNull()

    const misDrill = await employeesService.organisationBoard(destHr, { basis: 'MIS', companyId: destCo.id })
    expect(misDrill.slices.find((s) => s.departmentId === destDept.id)?.headcount).toBe(2)
    expect(misDrill.slices.find((s) => s.code === 'NO-OUMIS')?.headcount).toBe(1)

    // LEGAL basis sees only destCo legal employee (1) and keeps ageBand visible for legal own employee
    const legalBoard = await employeesService.organisationBoard(destHr, { basis: 'LEGAL' })
    expect(legalBoard.slices[0]!.headcount).toBe(1)
    expect(legalBoard.slices[0]!.ageBand).not.toBeNull()

    // Legal HR on LEGAL basis sees all 3 legalCo employees; on MIS basis sees only legalHrEmp (1)
    expect((await employeesService.organisationBoard(legalHr, { basis: 'LEGAL' })).slices[0]!.headcount).toBe(3)
    expect((await employeesService.organisationBoard(legalHr, { basis: 'MIS' })).slices[0]!.headcount).toBe(1)
  })
})
