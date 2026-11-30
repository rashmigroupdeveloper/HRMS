import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { hodsService } from '#modules/employees'
import { addDays } from '#shared/utils/time'
import * as days from '../src/modules/attendance/days/days.service.js'
import * as reports from '../src/modules/attendance/reports/reports.service.js'
import { reportInput } from '../src/modules/attendance/reports/reports.schema.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

const by = { createdById: 0, updatedById: 0 }
const day = new Date('2026-10-14T00:00:00Z')

async function loadBook(file: File) {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(await file.arrayBuffer())
  return book
}

describe('attendance reports, day board and muster Sales filtering', () => {
  let companyA: number
  let companyB: number
  let plantA: number
  let manager: Awaited<ReturnType<typeof createEmployee>>
  let salesEmp: Awaited<ReturnType<typeof createEmployee>>
  let nonSalesEmp: Awaited<ReturnType<typeof createEmployee>>
  let unknownEmp: Awaited<ReturnType<typeof createEmployee>>
  let outsideSales: Awaited<ReturnType<typeof createEmployee>>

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

    const daysData = [
      { person: salesEmp, status: 'PRESENT', firstHalf: 'PRESENT', secondHalf: 'PRESENT', lateMinutes: 12, workedMinutes: 480, punchCount: 2 },
      { person: nonSalesEmp, status: 'HALF_DAY', firstHalf: 'PRESENT', secondHalf: 'ABSENT', lateMinutes: 0, workedMinutes: 240, punchCount: 2 },
      { person: unknownEmp, status: 'MISSED_PUNCH', firstHalf: 'MISSED_PUNCH', secondHalf: 'MISSED_PUNCH', lateMinutes: 0, workedMinutes: 0, punchCount: 1 },
      { person: outsideSales, status: 'PRESENT', firstHalf: 'PRESENT', secondHalf: 'PRESENT', lateMinutes: 0, workedMinutes: 510, punchCount: 2 },
    ] as const
    for (const d of daysData) {
      await prisma.attendanceDay.create({
        data: {
          ...by,
          employeeId: d.person.id,
          date: day,
          status: d.status,
          autoStatus: d.status,
          firstHalf: d.firstHalf,
          secondHalf: d.secondHalf,
          lateMinutes: d.lateMinutes,
          earlyMinutes: 0,
          workedMinutes: d.workedMinutes,
          punchCount: d.punchCount,
        },
      })
    }
  })

  afterAll(() => prisma.$disconnect())

  it('filters attendance reports, summaries and Excel within scope while keeping unclassified separate', async () => {
    const viewer = userWith(manager, [{ access: { ATTENDANCE: 'READ' }, rows: [row(companyA, plantA, null, 'READ')] }])
    const base = reportInput.parse({ scope: 'ALL', from: day, to: addDays(day, 1) })

    for (const [salesGroup, target, label, worked, late] of [
      ['SALES', salesEmp, 'Sales', 480, 1],
      ['NON_SALES', nonSalesEmp, 'Non-sales', 240, 0],
      ['NONE', unknownEmp, 'Not classified', 0, 0],
    ] as const) {
      const res = await reports.getReport(viewer, { ...base, salesGroup })
      expect(res.total).toBe(1)
      expect(res.items.map((r) => r.employeeCode)).toEqual([target.employeeCode])
      expect(res.items[0]?.salesClassification).toBe(label)
      expect(res.summary).toMatchObject({ days: 1, people: 1, workedMinutes: worked, late })

      const book = await loadBook(await reports.exportReport(viewer, { ...base, salesGroup }))
      const sheet = book.getWorksheet('Attendance detail')!
      expect(sheet.rowCount - 1).toBe(1)
      const rowValues = sheet.getRow(2).values as unknown[]
      expect(rowValues).toContain(target.employeeCode)
      expect(rowValues).toContain(label)
      const notes = book.getWorksheet('Review notes')!.getSheetValues().flat(2).join(' ')
      expect(notes).toContain(label)
    }

    // Outside company remains inaccessible even with Sales filter
    const outsideRes = await reports.getReport(viewer, { ...base, salesGroup: 'SALES', companyIds: [companyB] })
    expect(outsideRes.total).toBe(0)
    expect(outsideRes.summary.people).toBe(0)

    // TEAM and DEPARTMENT scopes preserve Sales filtering without ATTENDANCE role
    const teamOnly = userWith(manager, [])
    const teamSales = await reports.getReport(teamOnly, { ...base, scope: 'TEAM', salesGroup: 'SALES' })
    expect(teamSales.items.map((r) => r.employeeCode)).toEqual([salesEmp.employeeCode])
    const deptUnknown = await reports.getReport(teamOnly, { ...base, scope: 'DEPARTMENT', salesGroup: 'NONE' })
    expect(deptUnknown.items.map((r) => r.employeeCode)).toEqual([unknownEmp.employeeCode])
  })

  it('filters day board, muster and their Excel exports by Sales classification within scope', async () => {
    const viewer = userWith(manager, [{ access: { ATTENDANCE: 'READ' }, rows: [row(companyA, plantA, null, 'READ')] }])

    for (const [salesGroup, target, label] of [
      ['SALES', salesEmp, 'Sales'],
      ['NON_SALES', nonSalesEmp, 'Non-sales'],
      ['NONE', unknownEmp, 'Not classified'],
    ] as const) {
      const board = await days.getBoard(viewer, { scope: 'ALL', date: day, salesGroup })
      expect(board.total).toBe(1)
      expect(board.summary.total).toBe(1)
      expect(board.items.map((i) => i.employeeCode)).toEqual([target.employeeCode])
      expect(board.items[0]?.salesClassification).toBe(label)

      const boardBook = await loadBook(await days.exportBoard(viewer, { scope: 'ALL', date: day, salesGroup }))
      const boardSheet = boardBook.getWorksheet('Day board')!
      expect(boardSheet.rowCount - 1).toBe(1)
      expect(boardSheet.getRow(2).values as unknown[]).toContain(target.employeeCode)
      expect(boardSheet.getRow(2).values as unknown[]).toContain(label)

      const muster = await days.getMuster(viewer, { scope: 'ALL', year: 2026, month: 10, salesGroup })
      expect(muster.total).toBe(1)
      expect(muster.rows.map((r) => r.employeeCode)).toEqual([target.employeeCode])
      expect(muster.rows[0]?.salesClassification).toBe(label)

      const musterBook = await loadBook(await days.exportMuster(viewer, { scope: 'ALL', year: 2026, month: 10, salesGroup }))
      const musterSheet = musterBook.getWorksheet('Muster')!
      expect(musterSheet.rowCount - 1).toBe(1)
      expect(musterSheet.getRow(2).values as unknown[]).toContain(target.employeeCode)
      expect(musterSheet.getRow(2).values as unknown[]).toContain(label)
    }

    const outBoard = await days.getBoard(viewer, { scope: 'ALL', date: day, salesGroup: 'SALES', companyIds: [companyB] })
    expect(outBoard.total).toBe(0)
  })
})
