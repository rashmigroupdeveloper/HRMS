import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { today } from '#shared/utils/dates'
import { addDays } from '#shared/utils/time'
import * as probation from '../src/modules/employees/probation/probation.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

const by = { updatedById: 0 }

async function loadBook(file: File) {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(await file.arrayBuffer())
  return book
}

describe('probation-due and confirmation report', () => {
  let companyA: number
  let companyB: number
  let plantA: number
  let viewer: ReturnType<typeof userWith>
  let manager: Awaited<ReturnType<typeof createEmployee>>
  let overdueEmp: Awaited<ReturnType<typeof createEmployee>>
  let dueSoonEmp: Awaited<ReturnType<typeof createEmployee>>
  let laterEmp: Awaited<ReturnType<typeof createEmployee>>
  let confirmedEmp: Awaited<ReturnType<typeof createEmployee>>
  let unsetEmp: Awaited<ReturnType<typeof createEmployee>>
  let exitedEmp: Awaited<ReturnType<typeof createEmployee>>
  let outsideEmp: Awaited<ReturnType<typeof createEmployee>>

  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    plantA = (await createPlant(companyA)).id
    const plantOther = (await createPlant(companyA)).id
    const plantB = (await createPlant(companyB)).id
    const asOf = today()

    manager = await createEmployee({ companyId: companyA, plantId: plantOther })
    overdueEmp = await createEmployee({ companyId: companyA, plantId: plantA })
    dueSoonEmp = await createEmployee({ companyId: companyA, plantId: plantA })
    laterEmp = await createEmployee({ companyId: companyA, plantId: plantA })
    confirmedEmp = await createEmployee({ companyId: companyA, plantId: plantA })
    unsetEmp = await createEmployee({ companyId: companyA, plantId: plantA })
    exitedEmp = await createEmployee({ companyId: companyA, plantId: plantA })
    outsideEmp = await createEmployee({ companyId: companyB, plantId: plantB })

    await prisma.employee.update({
      where: { id: overdueEmp.id },
      data: { ...by, probationEndDate: addDays(asOf, -10), salesClassification: 'SALES', reportingManagerId: manager.id },
    })
    await prisma.employee.update({
      where: { id: dueSoonEmp.id },
      data: { ...by, probationEndDate: addDays(asOf, 12), salesClassification: 'NON_SALES', reportingManagerId: manager.id, status: 'ON_NOTICE' },
    })
    await prisma.employee.update({
      where: { id: laterEmp.id },
      data: { ...by, probationEndDate: addDays(asOf, 45), salesClassification: 'SALES' },
    })
    await prisma.employee.update({
      where: { id: confirmedEmp.id },
      data: { ...by, probationEndDate: addDays(asOf, -20), confirmationDate: addDays(asOf, -18), salesClassification: 'NON_SALES' },
    })
    await prisma.employee.update({
      where: { id: exitedEmp.id },
      data: { ...by, probationEndDate: addDays(asOf, -5), status: 'EXITED', dateOfLeaving: addDays(asOf, -1) },
    })
    await prisma.employee.update({
      where: { id: outsideEmp.id },
      data: { ...by, probationEndDate: addDays(asOf, -5), salesClassification: 'SALES' },
    })

    viewer = userWith(manager, [{ access: { EMPLOYEES: 'READ' }, rows: [row(companyA, plantA, null, 'READ')] }])
  })

  afterAll(() => prisma.$disconnect())

  it('classifies working employees, isolates data access, and respects window and Sales filters', async () => {
    const attention = await probation.listProbation(viewer, { state: 'ATTENTION', windowDays: 30, page: 1, pageSize: 25 })
    expect(attention.summary).toEqual({
      overdue: 1,
      dueSoon: 1,
      inProbation: 1,
      confirmed: 1,
      unset: 1,
      totalWorking: 5,
    })
    expect(attention.items.map((r) => [r.employeeCode, r.bucket, r.daysDelta])).toEqual([
      [overdueEmp.employeeCode, 'OVERDUE', 10],
      [dueSoonEmp.employeeCode, 'DUE_SOON', -12],
    ])
    expect(attention.items[0]?.manager).toEqual({ employeeCode: manager.employeeCode, name: expect.any(String) })

    // Widening window to 60 days moves laterEmp (+45d) into DUE_SOON
    const wide = await probation.listProbation(viewer, { state: 'ATTENTION', windowDays: 60, page: 1, pageSize: 25 })
    expect(wide.summary.dueSoon).toBe(2)
    expect(wide.summary.inProbation).toBe(0)
    expect(wide.items.map((r) => r.employeeCode)).toEqual([overdueEmp.employeeCode, dueSoonEmp.employeeCode, laterEmp.employeeCode])

    // Sales filter isolates Sales vs Non-sales vs Not classified
    const salesOnly = await probation.listProbation(viewer, { state: 'ALL', windowDays: 30, salesGroup: 'SALES', page: 1, pageSize: 25 })
    expect(salesOnly.items.map((r) => r.employeeCode)).toEqual([overdueEmp.employeeCode, laterEmp.employeeCode])

    const noneOnly = await probation.listProbation(viewer, { state: 'ALL', windowDays: 30, salesGroup: 'NONE', page: 1, pageSize: 25 })
    expect(noneOnly.items.map((r) => r.employeeCode)).toEqual([unsetEmp.employeeCode])

    // Confirmed and Unset views
    const confirmed = await probation.listProbation(viewer, { state: 'CONFIRMED', windowDays: 30, page: 1, pageSize: 25 })
    expect(confirmed.items.map((r) => r.employeeCode)).toEqual([confirmedEmp.employeeCode])

    // Outside-company filter returns empty and never reveals outsideEmp or exitedEmp
    const outside = await probation.listProbation(viewer, { state: 'ALL', windowDays: 30, companyIds: [companyB], page: 1, pageSize: 25 })
    expect(outside.total).toBe(0)
    expect(outside.summary.totalWorking).toBe(0)

    await expect(probation.listProbation(userWith(manager, []), { state: 'ALL', windowDays: 30, page: 1, pageSize: 25 })).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })

  it('exports scoped probation workbook with readable Sales, manager, summary and review notes', async () => {
    const file = await probation.exportProbation(viewer, { state: 'ATTENTION', windowDays: 30, salesGroup: 'SALES' })
    const book = await loadBook(file)
    const sheet = book.getWorksheet('Probation status')!
    expect(sheet.rowCount - 1).toBe(1)
    const rowValues = sheet.getRow(2).values as unknown[]
    expect(rowValues).toContain(overdueEmp.employeeCode)
    expect(rowValues).toContain('Sales')
    expect(rowValues).toContain('Overdue')
    expect(rowValues.join(' ')).not.toContain(outsideEmp.employeeCode)
    expect(rowValues.join(' ')).not.toContain(exitedEmp.employeeCode)

    const summaryText = book.getWorksheet('Summary')!.getSheetValues().flat(2).join(' ')
    expect(summaryText).toContain('Overdue for confirmation')

    const notes = book.getWorksheet('Review notes')!.getSheetValues().flat(2).join(' ')
    expect(notes).toContain('Sales')
    expect(notes).toContain('Overdue & due soon')
  })
})
