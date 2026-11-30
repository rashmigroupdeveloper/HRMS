import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { hodsService } from '#modules/employees'
import { today } from '#shared/utils/dates'
import { addDays } from '#shared/utils/time'
import * as applications from '../src/modules/leave/applications/applications.service.js'
import * as balances from '../src/modules/leave/balances/balances.service.js'
import * as types from '../src/modules/leave/types/types.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

const by = { createdById: 0, updatedById: 0 }

async function loadBook(file: File) {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(await file.arrayBuffer())
  return book
}

describe('leave applications and balances register Sales filtering', () => {
  let companyA: number
  let companyB: number
  let plantA: number
  let manager: Awaited<ReturnType<typeof createEmployee>>
  let salesEmp: Awaited<ReturnType<typeof createEmployee>>
  let nonSalesEmp: Awaited<ReturnType<typeof createEmployee>>
  let unknownEmp: Awaited<ReturnType<typeof createEmployee>>
  let outsideSales: Awaited<ReturnType<typeof createEmployee>>
  const day = today()

  beforeAll(async () => {
    companyA = (await createCompany()).id
    companyB = (await createCompany()).id
    plantA = (await createPlant(companyA)).id
    const plantManager = (await createPlant(companyA)).id
    const plantB = (await createPlant(companyB)).id

    manager = await createEmployee({ companyId: companyA, plantId: plantManager })
    salesEmp = await createEmployee({ companyId: companyA, plantId: plantA })
    nonSalesEmp = await createEmployee({ companyId: companyA, plantId: plantA })
    unknownEmp = await createEmployee({ companyId: companyA, plantId: plantA })
    outsideSales = await createEmployee({ companyId: companyB, plantId: plantB })

    await prisma.employee.updateMany({ where: { id: { in: [salesEmp.id, outsideSales.id] } }, data: { salesClassification: 'SALES', updatedById: 0 } })
    await prisma.employee.update({ where: { id: nonSalesEmp.id }, data: { salesClassification: 'NON_SALES', updatedById: 0 } })
    await prisma.employee.updateMany({ where: { id: { in: [salesEmp.id, nonSalesEmp.id] } }, data: { reportingManagerId: manager.id, updatedById: 0 } })

    const hodPostId = (await prisma.employee.findUniqueOrThrow({ where: { id: unknownEmp.id }, select: { hodPostId: true } })).hodPostId!
    await hodsService.appointHod({ employeeCode: manager.employeeCode, postIds: [hodPostId] }, userWith(manager, [], { isSuperAdmin: true }))

    const paidType = (await types.allTypes()).find((t) => t.isPaid && t.isActive)!
    for (const [index, person] of [salesEmp, nonSalesEmp, unknownEmp, outsideSales].entries()) {
      await prisma.leaveLedgerEntry.create({
        data: { ...by, employeeId: person.id, leaveTypeId: paidType.id, kind: 'ADJUSTMENT', days: index + 2, effectiveDate: day, note: 'Sales filter fixture' },
      })
      const approval = await prisma.approvalRequest.create({
        data: { ...by, feature: 'LEAVE', kinds: ['LEAVE'], employeeId: person.id, requestedById: person.id, summary: 'Sales filter leave fixture', heldAt: new Date(), heldById: 0, heldReason: 'Fixture' },
        select: { id: true },
      })
      await prisma.leaveApplication.create({
        data: { ...by, employeeId: person.id, leaveTypeId: paidType.id, fromDate: day, toDate: day, days: 1, reason: `Fixture leave ${person.employeeCode}`, status: 'APPROVED', approvalRequestId: approval.id },
      })
    }
  })

  afterAll(() => prisma.$disconnect())

  it('filters leave applications, balances register and Excel exports by Sales classification within scope', async () => {
    const viewer = userWith(manager, [{ access: { LEAVE: 'READ' }, rows: [row(companyA, plantA, null, 'READ')] }])
    const year = day.getUTCFullYear()

    for (const [salesGroup, target, label] of [
      ['SALES', salesEmp, 'Sales'],
      ['NON_SALES', nonSalesEmp, 'Non-sales'],
      ['NONE', unknownEmp, 'Not classified'],
    ] as const) {
      const reg = await balances.getRegister(viewer, { scope: 'ALL', year, salesGroup })
      expect(reg.rows.map((r) => r.employeeCode)).toEqual([target.employeeCode])
      expect(reg.rows[0]?.salesClassification).toBe(label)

      const regBook = await loadBook(await balances.exportRegister(viewer, { scope: 'ALL', year, salesGroup }))
      const regSheet = regBook.getWorksheet(`Leave ${year}`)!
      expect(regSheet.rowCount - 1).toBe(1)
      expect(regSheet.getRow(2).values as unknown[]).toContain(target.employeeCode)
      expect(regSheet.getRow(2).values as unknown[]).toContain(label)
      expect(regBook.getWorksheet('Review notes')!.getSheetValues().flat(2).join(' ')).toContain(label)

      const apps = await applications.list(viewer, { scope: 'ALL', from: day, to: addDays(day, 1), salesGroup })
      expect(apps.map((a) => a.employee.employeeCode)).toEqual([target.employeeCode])
      expect(apps[0]?.employee.salesClassification).toBe(label)

      const appsBook = await loadBook(await applications.exportApplications(viewer, { scope: 'ALL', from: day, to: addDays(day, 1), salesGroup }))
      const appsSheet = appsBook.getWorksheet('Applications')!
      expect(appsSheet.rowCount - 1).toBe(1)
      expect(appsSheet.getRow(2).values as unknown[]).toContain(target.employeeCode)
      expect(appsSheet.getRow(2).values as unknown[]).toContain(label)
      expect(appsBook.getWorksheet('Review notes')!.getSheetValues().flat(2).join(' ')).toContain(label)
    }

    // Outside-company isolation stays intact
    expect((await balances.getRegister(viewer, { scope: 'ALL', year, salesGroup: 'SALES', companyIds: [companyB] })).rows).toEqual([])
    expect(await applications.list(viewer, { scope: 'ALL', from: day, to: addDays(day, 1), salesGroup: 'SALES', companyIds: [companyB] })).toEqual([])

    // TEAM and DEPARTMENT relationship scopes apply Sales filtering without LEAVE role
    const teamOnly = userWith(manager, [])
    expect((await applications.list(teamOnly, { scope: 'TEAM', from: day, to: addDays(day, 1), salesGroup: 'SALES' })).map((a) => a.employee.employeeCode)).toEqual([salesEmp.employeeCode])
    expect((await balances.getRegister(teamOnly, { scope: 'DEPARTMENT', year, salesGroup: 'NONE' })).rows.map((r) => r.employeeCode)).toEqual([unknownEmp.employeeCode])
  })
})
