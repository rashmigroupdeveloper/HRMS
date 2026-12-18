import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { afterAll, describe, expect, it, vi } from 'vitest'
import * as daysService from '../src/modules/attendance/days/days.service.js'
import * as holidaysService from '../src/modules/attendance/holidays/holidays.service.js'
import * as locksService from '../src/modules/attendance/locks/locks.service.js'
import * as regularizationsService from '../src/modules/attendance/regularizations/regularizations.service.js'
import { holidaySetup } from './helpers/holidays.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// The attendance month lock (the user, 2026-11-22): one lock for the whole group - Payroll month lock for all companies
// since 2026-12-17 (it was Attendance setup Edit); the attendance month runs from the 26th (the seeded start day); a locked
// month refuses changes; it opens again with a reason; a month waits until every day of it has had its whole
// regularization window (2026-12-17). The test database is shared and never wiped: it locks months long past (June 2025,
// May 2024) and always opens them again.

const hr = userWith({ id: 0, employeeCode: 'HRLOCK' }, [{ access: { ATTENDANCE: 'WRITE', ATTENDANCE_SETUP: 'WRITE', PAYROLL_MONTH_LOCK: 'WRITE' }, rows: [row(null, null, null)] }])
const d = (y: number, m: number, day: number) => new Date(Date.UTC(y, m - 1, day))

describe('the attendance month lock', () => {
  afterAll(async () => {
    // never leave June 2025 or May 2024 locked
    await prisma.attendanceMonthLock.updateMany({ where: { OR: [{ year: 2025, month: 6 }, { year: 2024, month: 5 }], unlockedAt: null }, data: { unlockedAt: new Date(), unlockedById: 0, unlockReason: 'Test clean-up', updatedById: 0 } })
    await prisma.$disconnect()
  })

  it('the attendance month runs from the 26th to the 25th', () => {
    expect(daysService.cycleOf(d(2026, 11, 25), 26)).toEqual({ year: 2026, month: 11 })
    expect(daysService.cycleOf(d(2026, 11, 26), 26)).toEqual({ year: 2026, month: 12 })
    expect(daysService.cycleOf(d(2025, 12, 28), 26)).toEqual({ year: 2026, month: 1 })
    expect(daysService.cycleRange(2026, 11, 26)).toEqual({ from: d(2026, 10, 26), to: d(2026, 11, 25) })
    expect(daysService.cycleRange(2026, 1, 26)).toEqual({ from: d(2025, 12, 26), to: d(2026, 1, 25) })
    expect(daysService.cycleRange(2026, 2, 1)).toEqual({ from: d(2026, 2, 1), to: d(2026, 2, 28) })
  })

  it('locks a month that is over; a locked month refuses changes; it opens again with a reason', async () => {
    const checklist = await locksService.getChecklist(hr, { year: 2025, month: 6 })
    expect(checklist).toMatchObject({ locked: false, from: d(2025, 5, 26), to: d(2025, 6, 25) })
    const locked = await locksService.lockMonth(hr, { year: 2025, month: 6 })
    expect(locked.locked).toBe(true)
    await expect(locksService.lockMonth(hr, { year: 2025, month: 6 })).rejects.toThrow('already locked')
    // a change to one of its days is refused
    await expect(daysService.assertOpenDays([d(2025, 6, 10)])).rejects.toThrow('locked attendance month')
    await expect(daysService.correctDay({ employeeCode: 'HRLOCK', date: d(2025, 6, 10), firstHalf: 'PRESENT', reason: 'Test' }, hr)).rejects.toThrow('locked attendance month')
    // a day of the next month is not
    await expect(daysService.assertOpenDays([d(2025, 6, 26)])).resolves.toBeUndefined()
    // found in the 2026-11-23 review: a holiday, or a schedule from an earlier date, changed the locked month's plan
    const lists = await holidaySetup(null)
    await expect(
      holidaysService.createHoliday({ date: d(2025, 6, 12), name: 'Test holiday', categoryId: lists.categoryId, holidayListIds: [lists.holidayListId] }, hr),
    ).rejects.toThrow('locked attendance month')
    await expect(daysService.assertNothingLockedFrom(d(2025, 6, 1))).rejects.toThrow('June 2025 is a locked attendance month')
    await expect(daysService.assertNothingLockedFrom(d(2025, 6, 26))).resolves.toBeUndefined()
    // a holiday list given from a joining day before it ("fill in", 2026-11-24) starts the day after the locked month
    expect(await daysService.firstOpenDayFrom(d(2025, 3, 1))).toEqual(d(2025, 6, 26))
    expect(await daysService.firstOpenDayFrom(d(2025, 7, 1))).toEqual(d(2025, 7, 1))
    // the start day cannot change while a month is locked
    await expect(locksService.setCycleStart(hr, { cycleStartDay: 1 })).rejects.toThrow('Open the locked months again first')
    const months = await locksService.listMonths(hr, 2025)
    expect(months.cycleStartDay).toBe(26)
    expect(months.months[5]).toMatchObject({ month: 6, name: 'June 2025', ended: true })
    expect(months.months[5]!.locked).not.toBeNull()
    // opened again: changes are allowed; the opening is kept
    await locksService.unlockMonth(hr, { year: 2025, month: 6, reason: 'A missed punch to fix' })
    await expect(daysService.assertOpenDays([d(2025, 6, 10)])).resolves.toBeUndefined()
    const after = await locksService.listMonths(hr, 2025)
    expect(after.months[5]!.locked).toBeNull()
    expect(after.months[5]!.reopened[0]).toMatchObject({ reason: 'A missed punch to fix' })
  })

  it('refuses a month not over yet, and anyone without Payroll month lock for all companies', async () => {
    const now = new Date()
    const current = daysService.cycleOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())), 26)
    await expect(locksService.lockMonth(hr, current)).rejects.toThrow('not over yet')
    const companyHr = userWith({ id: 0, employeeCode: 'HRCO' }, [{ access: { ATTENDANCE: 'WRITE', ATTENDANCE_SETUP: 'WRITE', PAYROLL_MONTH_LOCK: 'WRITE' }, rows: [row((await createCompany()).id, null, null)] }])
    await expect(locksService.lockMonth(companyHr, { year: 2025, month: 7 })).rejects.toThrow('shared by every company')
    await expect(locksService.listMonths(companyHr, 2025)).rejects.toThrow('shared by every company')
  })

  // the user, 2026-12-17: the lock moved into Payroll with an area of its own - it alone locks; Attendance setup Edit no
  // longer does; View sees the months but does not lock; the month's start day stays Attendance setup's
  it('is locked with Payroll month lock - not with Attendance setup', async () => {
    const all = [row(null, null, null)]
    const lockOnly = userWith({ id: 0, employeeCode: 'LOCKONLY' }, [{ access: { PAYROLL_MONTH_LOCK: 'WRITE' }, rows: all }])
    const viewOnly = userWith({ id: 0, employeeCode: 'LOCKVIEW' }, [{ access: { PAYROLL_MONTH_LOCK: 'READ' }, rows: all }])
    const setupOnly = userWith({ id: 0, employeeCode: 'SETUPONLY' }, [{ access: { ATTENDANCE: 'WRITE', ATTENDANCE_SETUP: 'WRITE' }, rows: all }])
    const month = { year: 2024, month: 5 }
    await expect(locksService.listMonths(setupOnly, 2024)).rejects.toThrow('Payroll month lock')
    await expect(locksService.getChecklist(setupOnly, month)).rejects.toThrow('Payroll month lock')
    await expect(locksService.lockMonth(setupOnly, month)).rejects.toThrow('shared by every company')
    expect((await locksService.listMonths(viewOnly, 2024)).months[4]).toMatchObject({ month: 5, ended: true, lockableFrom: null, locked: null })
    await expect(locksService.lockMonth(viewOnly, month)).rejects.toThrow('shared by every company')
    expect((await locksService.lockMonth(lockOnly, month)).locked).toBe(true)
    await expect(locksService.unlockMonth(viewOnly, { ...month, reason: 'Not allowed' })).rejects.toThrow('shared by every company')
    expect((await locksService.unlockMonth(lockOnly, { ...month, reason: 'Test over' })).locked).toBe(false)
    await expect(locksService.setCycleStart(lockOnly, { cycleStartDay: 26 })).rejects.toThrow('shared by every company')
  })

  // the refusal itself (2026-12-17): while a last day's window is still open, the screens say until when and the lock
  // refuses - August 2022, a month no test locks (the windows are stubbed: only the waiting is tested here)
  it('refuses to lock while the last days can still be regularized', async () => {
    const until = new Date(Date.now() + 3 * 86_400_000)
    const spy = vi.spyOn(regularizationsService, 'windowsCloseAt').mockResolvedValue(until)
    try {
      const month = { year: 2022, month: 8 }
      expect((await locksService.listMonths(hr, 2022)).months[7]).toMatchObject({ month: 8, ended: true, locked: null, lockableFrom: until })
      expect((await locksService.getChecklist(hr, month)).lockableFrom).toEqual(until)
      await expect(locksService.lockMonth(hr, month)).rejects.toThrow('August 2022 can be locked from')
      expect(await prisma.attendanceMonthLock.count({ where: { ...month, unlockedAt: null } })).toBe(0)
    } finally {
      spy.mockRestore()
    }
  })

  // the user, 2026-12-17: a month is locked only once every day of it has had its whole regularization window - here one
  // employee working 09:00-18:00 every day on a window from the shift's end until 04:00 two days later: June 2026 (26 May
  // - 25 Jun) waits until 27 Jun 04:00 India time
  it('waits until the regularization windows of the month\'s last days have closed', async () => {
    const company = await createCompany(), plant = await createPlant(company.id)
    const employee = await createEmployee({ companyId: company.id, plantId: plant.id })
    const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
    const policy = await prisma.regularizationPolicy.upsert({ where: { name: 'Tests - lock: until 04:00 two days later' }, create: { name: 'Tests - lock: until 04:00 two days later', opensAfterMinutes: 0, closeRule: 'FIXED_TIME', closeDaysAfter: 2, closeAtMinute: 240, ...by }, update: {}, select: { id: true } })
    const shift = await prisma.shift.upsert({ where: { code: 'TESTLOCKW' }, create: { code: 'TESTLOCKW', name: 'Tests - lock window, 09:00-18:00', regularizationPolicyId: policy.id, ...by }, update: {}, select: { id: true } })
    const since = new Date(Date.UTC(2020, 0, 6))
    await prisma.shiftVersion.upsert({ where: { shiftId_effectiveFrom: { shiftId: shift.id, effectiveFrom: since } }, create: { shiftId: shift.id, effectiveFrom: since, startMinute: 540, endMinute: 1080, breakMinutes: 0, ...by }, update: {} })
    const pattern = (await prisma.rosterPattern.findFirst({ where: { name: 'Tests - lock window, every day' }, select: { id: true } })) ?? (await prisma.rosterPattern.create({ data: { name: 'Tests - lock window, every day', ...by }, select: { id: true } }))
    await prisma.rosterPatternVersion.upsert({ where: { patternId_effectiveFrom: { patternId: pattern.id, effectiveFrom: since } }, create: { patternId: pattern.id, effectiveFrom: since, days: Array(7).fill(shift.id), halfDays: [], ...by }, update: {} })
    await prisma.shiftAssignment.create({ data: { employeeId: employee.id, patternId: pattern.id, patternDay: 1, policyId: null, effectiveFrom: since, ...by } })
    // only this employee is "everyone" here - the shared test database holds thousands on other windows
    const list = employeesService.listAttendancePeople
    const only = vi.spyOn(employeesService, 'listAttendancePeople').mockImplementation((filter, db) => list({ ...filter, ids: [employee.id] }, db))
    try {
      const june = daysService.cycleRange(2026, 6, 26)
      const closes = new Date('2026-06-26T22:30:00Z') // 27 Jun 2026 04:00 India time
      expect(await regularizationsService.windowsCloseAt(june.from, june.to, new Date('2026-06-26T06:00:00Z'))).toEqual(closes)
      expect(await regularizationsService.windowsCloseAt(june.from, june.to, new Date('2026-06-27T06:00:00Z'))).toEqual(closes)
      // long after: nothing is worked out any more
      expect(await regularizationsService.windowsCloseAt(june.from, june.to, new Date('2026-09-01T00:00:00Z'))).toBeNull()
    } finally {
      only.mockRestore()
    }
  })

  // the user, 2026-12-18: locking opens a review page - everyone's month, each day's two sessions, with filters - and
  // Payroll month lock over every company is enough to see it (no Attendance View); attendance only. February 2026
  // (26 Jan - 25 Feb); one employee with a missed punch and a late arrival on 10 Feb, found by their code.
  it('shows everyone\'s month to Payroll month lock alone, each day\'s two sessions, with the filters', async () => {
    const all = [row(null, null, null)]
    const lockView = userWith({ id: 0, employeeCode: 'LOCKREVIEW' }, [{ access: { PAYROLL_MONTH_LOCK: 'READ' }, rows: all }])
    const company = await createCompany(), plant = await createPlant(company.id)
    const employee = await createEmployee({ companyId: company.id, plantId: plant.id })
    const code = (await prisma.employee.findUniqueOrThrow({ where: { id: employee.id }, select: { employeeCode: true } })).employeeCode
    await prisma.attendanceDay.create({
      data: { employeeId: employee.id, date: d(2026, 2, 10), status: 'MISSED_PUNCH', firstHalf: 'MISSED_PUNCH', secondHalf: 'PRESENT', autoStatus: 'MISSED_PUNCH', punchCount: 1, workedMinutes: 0, lateMinutes: 15, earlyMinutes: 0, createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR },
    })
    const month = { year: 2026, month: 2 }
    const review = await locksService.getReview(lockView, { ...month, search: code, page: 1, pageSize: 50 })
    expect(review).toMatchObject({ name: 'February 2026', from: d(2026, 1, 26), to: d(2026, 2, 25), total: 1 })
    expect(review.days).toHaveLength(31)
    const day = review.rows[0]!.cells[15]!
    expect(review.days[15]).toEqual(d(2026, 2, 10))
    expect(day).toMatchObject({ first: 'MP', second: 'P', late: true })
    // the filters narrow before paging; "only people with" a mark on a day of the month
    expect((await locksService.getReview(lockView, { ...month, search: code, onlyWith: 'MISSED_PUNCH', page: 1, pageSize: 50 })).total).toBe(1)
    expect((await locksService.getReview(lockView, { ...month, search: code, onlyWith: 'LATE', page: 1, pageSize: 50 })).total).toBe(1)
    expect((await locksService.getReview(lockView, { ...month, search: code, onlyWith: 'ABSENT', page: 1, pageSize: 50 })).total).toBe(0)
    expect((await locksService.getReview(lockView, { ...month, search: code, companyIds: [company.id], employmentTypes: ['PERMANENT'], page: 1, pageSize: 50 })).total).toBe(1)
    expect((await locksService.getReview(lockView, { ...month, search: code, employmentTypes: ['CONSULTANT'], page: 1, pageSize: 50 })).total).toBe(0)
    // the extra filters (the same day): the OUMIS placement - no OUMIS post or cost centre: the legal company - and the masters
    expect((await locksService.getReview(lockView, { ...month, search: code, misCompanyIds: [company.id], misPlantIds: [plant.id], workforceCategories: ['WHITE_COLLAR'], page: 1, pageSize: 50 })).total).toBe(1)
    expect((await locksService.getReview(lockView, { ...month, search: code, misCompanyIds: [(await createCompany()).id], page: 1, pageSize: 50 })).total).toBe(0)
    expect((await locksService.getReview(lockView, { ...month, search: code, designationIds: [2_000_000_000], page: 1, pageSize: 50 })).total).toBe(0)
    // the sessions card follows the filters (the user, same day): this one person's sessions; a chip's count is what the
    // review lists with that mark, and the others keep their counts while one is chosen
    expect(review.sessions).toMatchObject({ halves: { MISSED_PUNCH: 1, PRESENT: 1, ABSENT: 0 }, peopleWith: { MISSED_PUNCH: 1, LATE: 1, ABSENT: 0 } })
    const chosen = await locksService.getReview(lockView, { ...month, search: code, onlyWith: 'ABSENT', page: 1, pageSize: 50 })
    expect(chosen.sessions).toMatchObject({ halves: { MISSED_PUNCH: 0 }, peopleWith: { MISSED_PUNCH: 1, ABSENT: 0 } })
    // the readiness card's people are the whole group's
    const { summary } = await locksService.getChecklist(lockView, { ...month, withSummary: true })
    expect(summary!.people).toBe((await locksService.getReview(lockView, { ...month, page: 1, pageSize: 1 })).total)
    expect((await locksService.getChecklist(lockView, month)).summary).toBeNull()
    // leave waiting for approval over the month is counted (the user, same day) - a made-up application, written directly
    const waitingBefore = (await locksService.getChecklist(lockView, month)).leaveWaiting
    const by = { createdById: SYSTEM_ACTOR, updatedById: SYSTEM_ACTOR }
    const type = await prisma.leaveType.create({ data: { ...by, code: `LW${employee.id}`, name: `Leave waiting ${employee.id}`, isPaid: true, creditsFrom: d(2026, 1, 1) }, select: { id: true } })
    const request = await prisma.approvalRequest.create({ data: { ...by, employeeId: employee.id, requestedById: employee.id, feature: 'LEAVE', kinds: ['LEAVE'], status: 'PENDING', summary: 'Leave' }, select: { id: true } })
    await prisma.leaveApplication.create({ data: { ...by, employeeId: employee.id, leaveTypeId: type.id, fromDate: d(2026, 2, 12), toDate: d(2026, 2, 12), days: 1, reason: 'Made-up leave', status: 'PENDING', approvalRequestId: request.id } })
    expect((await locksService.getChecklist(lockView, month)).leaveWaiting).toBe(waitingBefore + 1)
    // the Excel: two columns a day, "*" on the first session of a late day
    const file = await locksService.exportReview(lockView, { ...month, search: code })
    expect(file.name).toBe('attendance-review-2026-02.xlsx')
    // Attendance View alone does not open it, nor Payroll month lock for one company; and the lock alone gives no
    // attendance list of everyone elsewhere
    const attendanceOnly = userWith({ id: 0, employeeCode: 'ATTVIEW' }, [{ access: { ATTENDANCE: 'READ' }, rows: all }])
    await expect(locksService.getReview(attendanceOnly, { ...month, page: 1, pageSize: 50 })).rejects.toThrow('Payroll month lock')
    const companyLock = userWith({ id: 0, employeeCode: 'LOCKCO' }, [{ access: { PAYROLL_MONTH_LOCK: 'WRITE' }, rows: [row(company.id, null, null)] }])
    await expect(locksService.getReview(companyLock, { ...month, page: 1, pageSize: 50 })).rejects.toThrow('shared by every company')
    await expect(locksService.exportReview(companyLock, month)).rejects.toThrow('shared by every company')
    await expect(daysService.getMuster(lockView, { scope: 'ALL', ...month, page: 1, pageSize: 50 })).rejects.toThrow()
  })

  // found in the 2026-11-23 review: two locks at once both passed "already locked" - one unlock left the month locked
  it('makes one lock of two at the same moment', async () => {
    const month = { year: 2024, month: 3 }
    const results = await Promise.allSettled([locksService.lockMonth(hr, month), locksService.lockMonth(hr, month)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(await prisma.attendanceMonthLock.count({ where: { ...month, unlockedAt: null } })).toBe(1)
    await locksService.unlockMonth(hr, { ...month, reason: 'Test over' })
    expect((await locksService.getChecklist(hr, month)).locked).toBe(false)
  })
})
