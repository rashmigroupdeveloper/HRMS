import ExcelJS from 'exceljs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { scopeOf } from '#core/auth/scope'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { writeWorkbook } from '#core/excel/workbook'
import { today } from '#shared/utils/dates'
import { addDays, dayKey, zonedInstant } from '#shared/utils/time'
import { attendanceJobs } from '../src/modules/attendance/attendance.jobs.js'
import * as attendanceService from '../src/modules/attendance/attendance.service.js'
import * as daysService from '../src/modules/attendance/days/days.service.js'
import * as policiesService from '../src/modules/attendance/policies/policies.service.js'
import * as punchesService from '../src/modules/attendance/punches/punches.service.js'
import * as shiftsService from '../src/modules/attendance/shifts/shifts.service.js'
import { companiesService, plantsService } from '#modules/organization'
import { employeesService } from '#modules/employees'
import * as importsService from '../src/modules/employees/imports/imports.service.js'
import * as settlementsService from '../src/modules/payroll/settlements/settlements.service.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'
import { testRegularizationPolicyId } from './helpers/regularization.js'

const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
const csv = (name: string, text: string) => new File([text], name, { type: 'text/csv' })
const fmtDmy = (d: Date) =>
  `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`

async function uploadCsvPunches(name: string, text: string, viewer: Parameters<typeof punchesService.uploadPunches>[1]) {
  const file = csv(name, text)
  const preview = await punchesService.previewPunches({ file }, viewer)
  if (!preview.ready) throw new Error(`Preview failed: ${JSON.stringify(preview.issues)}`)
  return punchesService.uploadPunches({ file, reviewToken: preview.reviewToken }, viewer)
}

describe('reliable absent marking, backfill, joiner/settlement sync, and muster unsettled cells', () => {
  const now = today()
  const yesterday = addDays(now, -1)
  const twoDaysAgo = addDays(now, -2)
  const threeDaysAgo = addDays(now, -3)

  let companyId: number
  let companyCode: string
  let plantAId: number
  let plantACode: string
  let plantBId: number
  let deptId: number
  let deptName: string
  let policyId: number
  let sevenDayPatternId: number
  let seedEmp: { id: number; employeeCode: string }

  const admin = userWith(
    { id: 0, employeeCode: 'ATTADMIN' },
    [{ access: { ATTENDANCE: 'WRITE', ATTENDANCE_SETUP: 'WRITE', EMPLOYEES: 'WRITE', PAYROLL: 'WRITE' }, rows: [row(null, null, null, 'WRITE')] }],
    { isSuperAdmin: true },
  )

  // The worker's two jobs settle EVERYONE's days. Here they run for this test's own company only: the test database is
  // never wiped, so "everyone" is every made-up employee of every earlier run (22,000 on 2026-12-17 - a group-wide run
  // took over a minute and these tests passed their time limit; the runs left behind then starved the tests after them).
  // The jobs themselves are unchanged - only whose days they are asked to settle.
  const ownCompany = () => scopeOf(userWith({ id: 0, employeeCode: 'ATTJOB' }, [{ access: { ATTENDANCE: 'READ' }, rows: [row(companyId, null, null, 'READ')] }]), 'ATTENDANCE', 'READ')

  const assignSevenDayWork = async (employeeCodes: string[], effectiveFrom: Date) => {
    await shiftsService.assignShift({ employeeCodes, patternId: sevenDayPatternId, startWeek: 1, policyId, effectiveFrom }, admin)
  }

  beforeAll(async () => {
    const co = await createCompany()
    companyId = co.id
    companyCode = co.code
    await companiesService.updateCompany({ id: companyId, isIndiaPayroll: true, pfEstablishmentCode: 'WBCAL0054321', esicEmployerCode: '76543210987654321' }, SYSTEM_ACTOR)
    const plantA = await createPlant(companyId)
    plantAId = plantA.id
    plantACode = plantA.plantCode
    plantBId = (await createPlant(companyId)).id

    const shift = await shiftsService.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `R${tag}`, name: `Reliable ${tag}`, start: 540, end: 1080, breakMinutes: 30, halfSplit: 780 }, admin)
    const policy = await policiesService.createPolicy(
      { name: `Reliable ${tag}`, lateInLimitMinutes: 10, earlyOutLimitMinutes: 0, fullDayMinutes: null, halfDayMinutes: 240, latesPerHalfDayCut: null },
      admin,
    )
    policyId = policy.id
    // Every day of the week is a working day so tests remain deterministic regardless of which weekday they run on.
    const pattern = await shiftsService.createPattern({ name: `AllWork ${tag}`, days: [shift.id, shift.id, shift.id, shift.id, shift.id, shift.id, shift.id], halfDays: [] }, admin)
    sevenDayPatternId = pattern.id

    seedEmp = await createEmployee({ companyId, plantId: plantAId })
    const full = await employeesService.getByCode(seedEmp.employeeCode)
    deptId = full.department.id
    deptName = full.department.name
  })

  afterAll(() => prisma.$disconnect())

  it('configures worker schedules for 04:00 IST daily close and 120-minute intraday refresh', () => {
    const closeJob = attendanceJobs.find((j) => j.name === 'attendance.closeYesterday')
    const refreshJob = attendanceJobs.find((j) => j.name === 'attendance.refreshOpenDays')
    expect(closeJob?.schedule).toEqual({ dailyAt: '04:00' })
    expect(refreshJob?.schedule).toEqual({ everyMinutes: 120 })
  })

  it('punch upload marks 0-punch staff in the uploaded plant ABSENT within Edit scope and leaves other plants untouched', async () => {
    // Use an unlocked past month window in May 2026 (working days even without 7-day pattern, plus explicit pattern)
    const testDay = new Date(Date.UTC(2026, 4, 12)) // Tue 12 May 2026
    const otherDept = await createDepartment()
    await plantsService.addPlantDepartments(plantAId, [otherDept.id], SYSTEM_ACTOR)

    const punched = await createEmployee({ companyId, plantId: plantAId, departmentId: deptId })
    const zeroPunchSameDept = await createEmployee({ companyId, plantId: plantAId, departmentId: deptId })
    const zeroPunchOtherDept = await createEmployee({ companyId, plantId: plantAId, departmentId: otherDept.id })
    const zeroPunchOtherPlant = await createEmployee({ companyId, plantId: plantBId })

    await assignSevenDayWork([punched.employeeCode, zeroPunchSameDept.employeeCode, zeroPunchOtherDept.employeeCode, zeroPunchOtherPlant.employeeCode], new Date(Date.UTC(2026, 0, 1)))
    // Clear rows computed eagerly by assignShift so only the punch upload below calculates testDay
    await prisma.attendanceDay.deleteMany({ where: { employeeId: { in: [punched.id, zeroPunchSameDept.id, zeroPunchOtherDept.id, zeroPunchOtherPlant.id] } } })

    // Importer with ATTENDANCE_SETUP: WRITE scoped only to Plant A + deptId
    const deptScopedUploader = userWith(
      { id: 0, employeeCode: 'PLANTDEPTUP' },
      [{ access: { ATTENDANCE_SETUP: 'WRITE' }, rows: [row(companyId, plantAId, deptId, 'WRITE')] }],
    )

    const uploaded = await uploadCsvPunches(
      'plant-a.csv',
      `Emp Code,Date,Punch Time,Attendance Type\n${punched.employeeCode},${fmtDmy(testDay)},09:05,In\n${punched.employeeCode},${fmtDmy(testDay)},18:10,Out\n`,
      deptScopedUploader,
    )
    expect(uploaded.added).toBe(2)
    expect(uploaded.recalculated).toBe(true)

    const dayOf = (employeeId: number) => prisma.attendanceDay.findUnique({ where: { employeeId_date: { employeeId, date: testDay } }, select: { status: true } })
    expect(await dayOf(punched.id)).toEqual({ status: 'PRESENT' })
    // Zero-punch employee in same plant + uploader's scope gets marked ABSENT
    expect(await dayOf(zeroPunchSameDept.id)).toEqual({ status: 'ABSENT' })
    // Out-of-scope department in same plant and other plant remain untouched
    expect(await dayOf(zeroPunchOtherDept.id)).toBeNull()
    expect(await dayOf(zeroPunchOtherPlant.id)).toBeNull()
  })

  it('refreshRecentOpenDays respects the 04:00 IST cutoff for yesterday and never marks today absent prematurely', async () => {
    const empZero = await createEmployee({ companyId, plantId: plantAId })
    const empLateNight = await createEmployee({ companyId, plantId: plantAId })
    await assignSevenDayWork([empZero.employeeCode, empLateNight.employeeCode], threeDaysAgo)
    // Clear rows created eagerly by assignShift so we isolate refreshRecentOpenDays behavior
    await prisma.attendanceDay.deleteMany({ where: { employeeId: { in: [empZero.id, empLateNight.id] } } })

    // Give empLateNight punches on yesterday, leave empZero unpunched
    await prisma.punch.createMany({
      data: [
        { employeeId: empLateNight.id, employeeCode: empLateNight.employeeCode, punchedAt: zonedInstant(yesterday, 540, 'Asia/Kolkata'), source: 'UPLOAD', ...by },
        { employeeId: empLateNight.id, employeeCode: empLateNight.employeeCode, punchedAt: zonedInstant(yesterday, 1080, 'Asia/Kolkata'), source: 'UPLOAD', ...by },
      ],
    })

    // 02:00 IST run (20:30Z previous UTC day -> 02:00 IST next day)
    const ist0200 = new Date(yesterday.getTime() + (24 + 2) * 3_600_000 - 330 * 60_000)
    await daysService.refreshRecentOpenDays(ist0200, ownCompany())

    const rowOf = (employeeId: number, date: Date) => prisma.attendanceDay.findUnique({ where: { employeeId_date: { employeeId, date } }, select: { status: true } })
    // Yesterday with punches IS updated at 02:00 IST
    expect(await rowOf(empLateNight.id, yesterday)).toEqual({ status: 'PRESENT' })
    // Yesterday with 0 punches is NOT prematurely marked ABSENT at 02:00 IST
    expect(await rowOf(empZero.id, yesterday)).toBeNull()
    // Today with 0 punches stays NOT_IN (null)
    expect(await rowOf(empZero.id, now)).toBeNull()

    // 06:00 IST run (after 04:00 IST close cutoff)
    const ist0600 = new Date(yesterday.getTime() + (24 + 6) * 3_600_000 - 330 * 60_000)
    await daysService.refreshRecentOpenDays(ist0600, ownCompany())

    expect(await rowOf(empZero.id, yesterday)).toEqual({ status: 'ABSENT' })
    expect(await rowOf(empZero.id, now)).toBeNull()
  }, 120_000)

  it('closeOpenDays backfills missed downtime days up to yesterday while respecting dateOfJoining and skipping today', async () => {
    const empJoinedYesterday = await createEmployee({ companyId, plantId: plantAId })
    await prisma.employee.update({ where: { id: empJoinedYesterday.id }, data: { dateOfJoining: yesterday } })
    await assignSevenDayWork([empJoinedYesterday.employeeCode], threeDaysAgo)

    const empJoinedEarlier = await createEmployee({ companyId, plantId: plantAId })
    await prisma.employee.update({ where: { id: empJoinedEarlier.id }, data: { dateOfJoining: twoDaysAgo } })
    await assignSevenDayWork([empJoinedEarlier.employeeCode], threeDaysAgo)

    // Clear auto-computed rows and record an older OK jobRun so closeOpenDays backfills from twoDaysAgo..yesterday
    await prisma.attendanceDay.deleteMany({ where: { employeeId: { in: [empJoinedYesterday.id, empJoinedEarlier.id] } } })
    const fakeRun = await prisma.jobRun.create({
      data: { job: 'attendance.closeYesterday', status: 'OK', startedAt: new Date(twoDaysAgo.getTime() + 4 * 3_600_000 - 330 * 60_000), finishedAt: new Date(), ...by },
      select: { id: true },
    })

    try {
      await attendanceService.closeYesterday(ownCompany())
    } finally {
      await prisma.jobRun.delete({ where: { id: fakeRun.id } })
    }

    const rowOf = (employeeId: number, date: Date) => prisma.attendanceDay.findUnique({ where: { employeeId_date: { employeeId, date } }, select: { status: true } })
    // Never computes before dateOfJoining
    expect(await rowOf(empJoinedYesterday.id, twoDaysAgo)).toBeNull()
    expect(await rowOf(empJoinedYesterday.id, yesterday)).toEqual({ status: 'ABSENT' })
    expect(await rowOf(empJoinedYesterday.id, now)).toBeNull()

    // Backfills both missed day and yesterday from joining date onward, never pre-joining or today
    expect(await rowOf(empJoinedEarlier.id, threeDaysAgo)).toBeNull()
    expect(await rowOf(empJoinedEarlier.id, twoDaysAgo)).toEqual({ status: 'ABSENT' })
    expect(await rowOf(empJoinedEarlier.id, yesterday)).toEqual({ status: 'ABSENT' })
    expect(await rowOf(empJoinedEarlier.id, now)).toBeNull()
  }, 120_000)

  it('syncs open cycles from dateOfJoining on employee add, joining-date update, and Excel import without touching pre-HRMS months', async () => {
    // Assign default 7-day pattern via direct add + shift assignment so working days calculate cleanly
    const added = await employeesService.addEmployee(
      {
        companyId,
        plantId: plantAId,
        departmentId: deptId,
        firstName: `Joiner${tag}`,
        dateOfJoining: twoDaysAgo,
        joiningType: 'OVERSEAS',
        employmentType: 'PERMANENT',
        salesClassification: 'NON_SALES',
        workforceCategory: 'WHITE_COLLAR',
      },
      admin,
    )
    const joiner = await employeesService.getByCode(added.employeeCode)
    const rowsBeforeAssign = await prisma.attendanceDay.findMany({ where: { employeeId: joiner.id }, orderBy: { date: 'asc' }, select: { date: true, status: true } })
    expect(rowsBeforeAssign.some((r) => r.date < twoDaysAgo)).toBe(false)
    expect(rowsBeforeAssign.map((r) => dayKey(r.date))).toEqual(expect.arrayContaining([dayKey(twoDaysAgo), dayKey(yesterday)]))
    expect(rowsBeforeAssign.find((r) => r.date.getTime() === now.getTime())?.status).not.toBe('ABSENT')

    await assignSevenDayWork([added.employeeCode], threeDaysAgo)
    const rowsAfterAdd = await prisma.attendanceDay.findMany({ where: { employeeId: joiner.id }, orderBy: { date: 'asc' }, select: { date: true, status: true } })
    expect(rowsAfterAdd.some((r) => r.date < twoDaysAgo)).toBe(false)
    expect(rowsAfterAdd.some((r) => r.date.getTime() === now.getTime())).toBe(false)
    expect(rowsAfterAdd.map((r) => dayKey(r.date))).toEqual([dayKey(twoDaysAgo), dayKey(yesterday)])
    // Pre-HRMS historical month (Feb 2026) stays completely empty
    expect(await prisma.attendanceDay.count({ where: { employeeId: joiner.id, date: { gte: new Date(Date.UTC(2026, 1, 1)), lte: new Date(Date.UTC(2026, 1, 28)) } } })).toBe(0)

    // Move dateOfJoining forward to yesterday -> twoDaysAgo row must be pruned
    await employeesService.updateEmployee({ employeeCode: added.employeeCode, dateOfJoining: yesterday }, admin)
    const rowsAfterMove = await prisma.attendanceDay.findMany({ where: { employeeId: joiner.id }, select: { date: true } })
    expect(rowsAfterMove.map((r) => dayKey(r.date))).toEqual([dayKey(yesterday)])

    // Excel import adding a new employee joining yesterday immediately syncs yesterday (never before joining, never marking today absent)
    const bytes = await writeWorkbook([
      {
        name: 'Employees',
        columns: [
          { header: 'Employee code', key: 'code' },
          { header: 'First name', key: 'firstName' },
          { header: 'Company code', key: 'companyCode' },
          { header: 'Plant code', key: 'plantCode' },
          { header: 'Department', key: 'department' },
          { header: 'Date of joining', key: 'doj' },
          { header: 'Sales classification', key: 'sales' },
        ],
        rows: [
          {
            code: '',
            firstName: `ImpJoin${tag}`,
            companyCode,
            plantCode: plantACode,
            department: deptName,
            doj: yesterday.toISOString().slice(0, 10),
            sales: 'Non-sales',
          },
        ],
      },
    ])
    const imp = await importsService.uploadImport({ file: new File([new Uint8Array(bytes)], 'joiner.xlsx'), save: true }, admin)
    expect(imp.saved).toBe(true)
    const impCode = imp.rows[0]!.employeeCode!
    const impEmp = await employeesService.getByCode(impCode)
    const impRows = await prisma.attendanceDay.findMany({ where: { employeeId: impEmp.id }, select: { date: true, status: true } })
    expect(impRows.some((r) => r.date < yesterday)).toBe(false)
    expect(impRows.map((r) => dayKey(r.date))).toContain(dayKey(yesterday))
    expect(impRows.find((r) => r.date.getTime() === now.getTime())?.status).not.toBe('ABSENT')
  })

  it('computes open settlement days up to min(leavingDate, yesterday) on createSettlement and before pay calculation', async () => {
    const leaver = await createEmployee({ companyId, plantId: plantAId })
    await prisma.employee.update({
      where: { id: leaver.id },
      data: { dateOfJoining: twoDaysAgo, dateOfLeaving: yesterday, status: 'ON_NOTICE' },
    })
    await assignSevenDayWork([leaver.employeeCode], threeDaysAgo)
    // Simulate uncomputed days before settlement creation
    await prisma.attendanceDay.deleteMany({ where: { employeeId: leaver.id } })

    const created = await settlementsService.createSettlement(admin, { employeeId: leaver.id })
    const afterCreate = await prisma.attendanceDay.findMany({ where: { employeeId: leaver.id }, orderBy: { date: 'asc' }, select: { date: true, status: true } })
    expect(afterCreate.some((r) => r.date < twoDaysAgo)).toBe(false)
    expect(afterCreate.some((r) => r.date > yesterday)).toBe(false)
    expect(afterCreate.map((r) => [dayKey(r.date), r.status])).toEqual(expect.arrayContaining([[dayKey(yesterday), 'ABSENT']]))

    // If a day became uncomputed before work-out, syncOpenAttendanceBeforeRun restores it cleanly
    await prisma.attendanceDay.delete({ where: { employeeId_date: { employeeId: leaver.id, date: yesterday } } })
    await settlementsService.syncOpenAttendanceBeforeRun(admin, created.id)
    const restored = await prisma.attendanceDay.findUnique({ where: { employeeId_date: { employeeId: leaver.id, date: yesterday } }, select: { status: true } })
    expect(restored).toEqual({ status: 'ABSENT' })
  })

  it('flags past uncomputed employed working days as unsettled in getMuster and NS in exportMuster, never today or pre-joining', async () => {
    const unsettledEmp = await createEmployee({ companyId, plantId: plantAId })
    await prisma.employee.update({ where: { id: unsettledEmp.id }, data: { dateOfJoining: twoDaysAgo } })
    await assignSevenDayWork([unsettledEmp.employeeCode], threeDaysAgo)
    // Remove all computed rows so twoDaysAgo & yesterday are genuinely uncomputed
    await prisma.attendanceDay.deleteMany({ where: { employeeId: unsettledEmp.id } })

    const overview = await attendanceService.getOverview(
      userWith(seedEmp, [{ access: { ATTENDANCE: 'READ' }, rows: [row(null, null, null)] }], { isSuperAdmin: true }),
    )
    const { year, month } = overview.currentMonth
    const muster = await daysService.getMuster(admin, { scope: 'ALL', year, month, search: unsettledEmp.employeeCode })
    const rowEmp = muster.rows.find((r) => r.employeeCode === unsettledEmp.employeeCode)
    expect(rowEmp).toBeDefined()

    const idxOf = (d: Date) => muster.days.findIndex((md) => md.getTime() === d.getTime())
    const iBefore = idxOf(threeDaysAgo)
    const iTwo = idxOf(twoDaysAgo)
    const iYday = idxOf(yesterday)
    const iToday = idxOf(now)

    if (iBefore >= 0) expect(rowEmp!.cells[iBefore]!.unsettled).toBe(false)
    if (iTwo >= 0) {
      expect(rowEmp!.cells[iTwo]!.code).toBe('')
      expect(rowEmp!.cells[iTwo]!.unsettled).toBe(true)
    }
    if (iYday >= 0) {
      expect(rowEmp!.cells[iYday]!.code).toBe('')
      expect(rowEmp!.cells[iYday]!.unsettled).toBe(true)
    }
    if (iToday >= 0) {
      expect(rowEmp!.cells[iToday]!.unsettled).toBe(false)
    }

    // Export shows NS for past unsettled working days
    const file = await daysService.exportMuster(admin, { scope: 'ALL', year, month, search: unsettledEmp.employeeCode })
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await file.arrayBuffer())
    const sheet = wb.getWorksheet('Muster')!
    const empRowValues = sheet.getRow(2).values as unknown[]
    if (iYday >= 0) expect(empRowValues).toContain('NS')
  })
})
