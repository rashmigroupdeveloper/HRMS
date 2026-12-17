import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '#core/db/prisma'
import { SYSTEM_SCOPE } from '#core/auth/scope'
import { employeesService } from '#modules/employees'
import { approvalsService } from '#modules/approvals'
import { today } from '#shared/utils/dates'
import { addDays, zonedInstant } from '#shared/utils/time'
import * as days from '../src/modules/attendance/days/days.service.js'
import * as daysRepository from '../src/modules/attendance/days/days.repository.js'
import * as locks from '../src/modules/attendance/locks/locks.service.js'
import * as locksRepository from '../src/modules/attendance/locks/locks.repository.js'
import * as punches from '../src/modules/attendance/punches/punches.service.js'
import * as regularizations from '../src/modules/attendance/regularizations/regularizations.service.js'
import * as shifts from '../src/modules/attendance/shifts/shifts.service.js'
import * as chains from '../src/modules/approvals/chains/chains.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { row, userWith } from './helpers/users.js'
import { testRegularizationPolicyId } from './helpers/regularization.js'

// Synthetic reproductions from the 2026-12-03 punch-flow review. Gates force the actual transaction interleavings;
// tests use the dedicated *_test database and always unlock their month. No application data or device is involved.
const hr = userWith({ id: 0, employeeCode: 'PUNCH-FLOW' }, [{ access: { ATTENDANCE_SETUP: 'WRITE', ATTENDANCE: 'WRITE', APPROVAL_CHAINS: 'WRITE', PAYROLL_MONTH_LOCK: 'WRITE' }, rows: [row(null, null, null)] }])
// These tests are about locking atomically, not about the regularization windows a lock waits for (2026-12-17): the
// fixture's shifts follow the tests' window open for years, which would keep the month from being locked - here every
// window counts as closed.
beforeAll(() => { vi.spyOn(regularizations, 'windowsCloseAt').mockResolvedValue(null) })
const monday = new Date('2026-11-16T00:00:00Z')
const by = { createdById: 0, updatedById: 0 }
function deferred() { let resolve!: () => void; const promise = new Promise<void>(r => { resolve = r }); return { promise, resolve } }
async function fixture(night = false) {
  const company = await createCompany(), plant = await createPlant(company.id)
  const employee = await createEmployee({ companyId: company.id, plantId: plant.id })
  const tag = employee.employeeCode.slice(-7)
  const shift = await shifts.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `AF${tag}`, name: `Audit ${tag}`, start: night ? 1320 : 540, end: night ? 360 : 1080, breakMinutes: 0 }, hr)
  const morning = night ? await shifts.createShift({ regularizationPolicyId: await testRegularizationPolicyId(), code: `AM${tag}`, name: `Morning ${tag}`, start: 360, end: 840, breakMinutes: 0 }, hr) : shift
  const pattern = await shifts.createPattern({ name: `Audit ${tag}`, days: night ? [shift.id, morning.id, 0, 0, 0, 0, 0] : Array(7).fill(shift.id), halfDays: [] }, hr)
  await shifts.assignShift({ employeeCodes: [employee.employeeCode], patternId: pattern.id, startWeek: 1, effectiveFrom: new Date('2026-01-01') }, hr)
  const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [employee.id], from: monday, to: monday })
  return { employee, person: person!, self: userWith(employee, []) }
}
const readDay = (id: number, date = monday) => prisma.attendanceDay.findUniqueOrThrow({ where: { employeeId_date: { employeeId: id, date } } })
async function seedPair(f: Awaited<ReturnType<typeof fixture>>) {
  const at = (m: number) => zonedInstant(monday, m, f.person.timezone)
  await prisma.punch.createMany({ data: [{ punchedAt: at(540), direction: 'IN' as const }, { punchedAt: at(1080), direction: 'OUT' as const }].map(r => ({ ...r, employeeId: f.employee.id, employeeCode: f.employee.employeeCode, source: 'UPLOAD' as const, ...by })) })
  await days.recompute([f.employee.id], monday, monday)
  return at
}
// Isolate the selected workforce, not the lock/calculation implementations, from older fixtures retained in this DB.
function onlyFixture(f: Awaited<ReturnType<typeof fixture>>) {
  const list = employeesService.listAttendancePeople
  return vi.spyOn(employeesService, 'listAttendancePeople').mockImplementation((filter, db) => list({ ...filter, ids: filter.ids ?? [f.employee.id] }, db))
}
async function cleanupMonth(month: { year: number; month: number }) {
  if (await locksRepository.findOpenLock(month.year, month.month)) await locks.unlockMonth(hr, { ...month, reason: 'Punch flow regression complete' })
}
afterAll(() => prisma.$disconnect())

describe('direction-labelled shift hand-over', () => {
  it.each(['OUT', 'IN'] as const)('keeps repeated %s taps on their owning shift while ignoring Unknown at hand-over', async repeated => {
    const f = await fixture(true), code = f.employee.employeeCode
    const middle = repeated === 'OUT' ? '17/11/2026,06:04,out' : '17/11/2026,06:01,in'
    const file = new File([`Employee ID,Date,Time,Attendance Type\n${code},16/11/2026,22:00,in\n${code},17/11/2026,06:00,out\n${code},${middle}\n${code},17/11/2026,06:02,UNKNOWN\n${code},17/11/2026,06:05,in\n${code},17/11/2026,14:05,out`], 'synthetic-recognition.csv')
    const preview = await punches.previewPunches({ file }, hr)
    expect(preview.daily.items).toHaveLength(2)
    expect(preview.daily.items.every(r => r.status === 'READY')).toBe(true)
    expect(preview.daily.items[0]).toMatchObject({ date: '2026-11-16', inAt: '22:00', outAt: repeated === 'OUT' ? '06:04' : '06:00', outNextDay: true })
    expect(preview.daily.items[1]).toMatchObject({ date: '2026-11-17', inAt: repeated === 'IN' ? '06:01' : '06:05', outAt: '14:05' })
    expect(await punches.uploadPunches({ file, reviewToken: preview.reviewToken }, hr)).toMatchObject({ added: 6, recalculated: true })
    expect((await readDay(f.employee.id)).status).toBe('PRESENT')
    expect((await readDay(f.employee.id, addDays(monday, 1))).status).toBe('PRESENT')
    const raw = await days.getDayPunches(hr, { employeeCode: code, date: monday })
    expect(raw.map(p => p.direction)).toEqual(repeated === 'OUT' ? ['IN', 'OUT', 'OUT'] : ['IN', 'OUT'])
    const next = await days.getDayPunches(hr, { employeeCode: code, date: addDays(monday, 1) })
    expect(next.map(p => p.direction)).toEqual(repeated === 'IN' ? ['IN', 'UNKNOWN', 'IN', 'OUT'] : ['UNKNOWN', 'IN', 'OUT'])
  })
})

it.each(['OUT', 'IN'] as const)('assigns a single labelled %s at hand-over without borrowing a missing counterpart', async direction => {
  const f = await fixture(true), code = f.employee.employeeCode
  const file = new File([`Employee ID,Date,Time,Attendance Type\n${code},16/11/2026,22:00,in\n${code},17/11/2026,06:05,${direction}\n${code},17/11/2026,14:05,out`], 'synthetic-missing-counterpart.csv')
  const preview = await punches.previewPunches({ file }, hr)
  const first = preview.daily.items.find(r => r.date === '2026-11-16')!
  const second = preview.daily.items.find(r => r.date === '2026-11-17')!
  expect(first.status).toBe(direction === 'OUT' ? 'READY' : 'REVIEW')
  expect(second.status).toBe(direction === 'IN' ? 'READY' : 'REVIEW')
  await punches.uploadPunches({ file, reviewToken: preview.reviewToken }, hr)
  expect((await readDay(f.employee.id)).status).toBe(direction === 'OUT' ? 'PRESENT' : 'MISSED_PUNCH')
  expect((await readDay(f.employee.id, addDays(monday, 1))).status).toBe(direction === 'IN' ? 'PRESENT' : 'MISSED_PUNCH')
})

describe('month lock versus attendance writes', () => {
  it('preserves a pre-policy locked missed-punch snapshot until the test month is explicitly reopened', async () => {
    const f = await fixture(), at = await seedPair(f)
    await prisma.punch.create({ data: { employeeId: f.employee.id, employeeCode: f.employee.employeeCode, punchedAt: at(720), direction: 'UNKNOWN', source: 'UPLOAD', ...by } })
    // A saved result from before Unknown taps were ignored. Do not recalculate it when adding the test lock.
    await prisma.attendanceDay.update({ where: { employeeId_date: { employeeId: f.employee.id, date: monday } }, data: { status: 'MISSED_PUNCH', firstHalf: 'MISSED_PUNCH', secondHalf: 'MISSED_PUNCH', workedMinutes: 0, lastOut: null, punchCount: 3 } })
    const before = await readDay(f.employee.id)
    const state = await days.loadLockState(), month = days.cycleOf(monday, state.startDay)
    expect(await locksRepository.findOpenLock(month.year, month.month)).toBeNull()
    await locksRepository.createLock({ ...month, lockedAt: new Date(), lockedById: 0 }, 0)
    try {
      await days.recompute([f.employee.id], monday, monday)
      expect(await readDay(f.employee.id)).toEqual(before)
    } finally { await cleanupMonth(month) }
    await days.recompute([f.employee.id], monday, monday)
    expect(await readDay(f.employee.id)).toMatchObject({ status: 'PRESENT', workedMinutes: 540, punchCount: 3 })
    expect((await days.getDayPunches(hr, { employeeCode: f.employee.employeeCode, date: monday })).map(p => p.direction)).toEqual(['IN', 'UNKNOWN', 'OUT'])
  })

  it('rereads state after a lock wins; preserves every saved day field until explicit unlock', async () => {
    const f = await fixture(), at = await seedPair(f)
    const role = await createRole({ ATTENDANCE: 'READ' })
    const approver = await createEmployee({ companyId: f.person.companyId, plantId: f.person.plantId })
    await giveLogin(approver.id, [{ roleId: role.id, companyId: f.person.companyId }])
    const reviewer = { ...userWith(approver, [{ access: { ATTENDANCE: 'READ' }, rows: [row(f.person.companyId, null, null)] }]), activeRoleId: role.id }
    await chains.saveChain(hr, { kind: 'REGULARIZATION', companyId: f.person.companyId, steps: [{ approverType: 'ROLE', roleId: role.id, seesConfidential: false }] })
    const asked = await regularizations.createRequest(f.self, { kind: 'MISSED_PUNCH', date: monday, fromTime: '09:00', toTime: '18:00', reason: 'Synthetic request awaiting approval' })
    await days.correctDay({ employeeCode: f.employee.employeeCode, date: monday, secondHalf: 'PRESENT', reason: 'Synthetic existing HR correction' }, hr)
    const state = await days.loadLockState(), month = days.cycleOf(monday, state.startDay)
    const workforce = onlyFixture(f), entered = deferred(), release = deferred()
    const hold = locksRepository.holdState
    let first = true
    const spy = vi.spyOn(locksRepository, 'holdState').mockImplementation(async (tx, exclusive) => {
      if (!exclusive && first) { first = false; entered.resolve(); await release.promise }
      return hold(tx, exclusive)
    })
    const pending = days.recompute([f.employee.id], monday, monday)
    try {
      await entered.promise
      // New evidence exists before HR's final calculation.
      await prisma.punch.updateMany({ where: { employeeId: f.employee.id, direction: 'OUT' }, data: { punchedAt: at(1020), updatedById: 0 } })
      expect((await locks.lockMonth(hr, month)).locked).toBe(true)
      const frozen = await readDay(f.employee.id)
      expect(frozen.workedMinutes).toBe(480)
      // Even evidence arriving later cannot rewrite a locked day.
      await prisma.punch.updateMany({ where: { employeeId: f.employee.id, direction: 'OUT' }, data: { punchedAt: at(960), updatedById: 0 } })
      release.resolve(); await pending
      await days.recompute([f.employee.id], monday, monday)
      expect(await readDay(f.employee.id)).toEqual(frozen)
      await expect(days.correctDay({ employeeCode: f.employee.employeeCode, date: monday, firstHalf: 'ABSENT', reason: 'Must not change a locked day' }, hr)).rejects.toMatchObject({ code: 'CONFLICT' })
      await expect(days.removeCorrection({ employeeCode: f.employee.employeeCode, date: monday }, hr)).rejects.toMatchObject({ code: 'CONFLICT' })
      await expect(regularizations.createRequest(f.self, { kind: 'MISSED_PUNCH', date: monday, fromTime: '09:00', toTime: '18:00', reason: 'Must not change a locked day' })).rejects.toMatchObject({ code: 'CONFLICT' })
      await expect(approvalsService.decide(reviewer, { id: asked.approvalRequestId, approve: true })).rejects.toMatchObject({ code: 'CONFLICT' })
      expect((await approvalsService.getRequest(f.self, asked.approvalRequestId)).status).toBe('PENDING')
      await expect(locks.setCycleStart(hr, { cycleStartDay: 1 })).rejects.toMatchObject({ code: 'CONFLICT' })
      expect(await readDay(f.employee.id)).toEqual(frozen)
      await prisma.employee.update({ where: { id: f.employee.id }, data: { dateOfLeaving: addDays(monday, -1), updatedById: 0 } })
      await days.recompute([f.employee.id], monday, today())
      expect(await readDay(f.employee.id)).toEqual(frozen)
      await prisma.employee.update({ where: { id: f.employee.id }, data: { dateOfLeaving: null, updatedById: 0 } })
      await locks.unlockMonth(hr, { ...month, reason: 'Explicit authorised correction' })
      await days.recompute([f.employee.id], monday, monday)
      expect((await readDay(f.employee.id)).workedMinutes).toBe(420)
    } finally { release.resolve(); await pending.catch(() => {}); spy.mockRestore(); workforce.mockRestore(); await cleanupMonth(month) }
  })

  it('waits for an in-flight calculation before publishing the month lock', async () => {
    const f = await fixture(), at = await seedPair(f)
    const month = days.cycleOf(monday, (await days.loadLockState()).startDay)
    const workforce = onlyFixture(f), entered = deferred(), release = deferred(), lockEntered = deferred()
    const replace = daysRepository.replaceBatchDays, hold = locksRepository.holdState
    const spy = vi.spyOn(daysRepository, 'replaceBatchDays').mockImplementationOnce(async (...args) => { entered.resolve(); await release.promise; return replace(...args) })
    let exclusiveAcquired = false
    const gate = vi.spyOn(locksRepository, 'holdState').mockImplementation(async (tx, exclusive) => { if (exclusive) lockEntered.resolve(); await hold(tx, exclusive); if (exclusive) exclusiveAcquired = true })
    await prisma.punch.updateMany({ where: { employeeId: f.employee.id, direction: 'OUT' }, data: { punchedAt: at(1020), updatedById: 0 } })
    const calculation = days.recompute([f.employee.id], monday, monday)
    let locking: ReturnType<typeof locks.lockMonth> | undefined
    try {
      await entered.promise
      locking = locks.lockMonth(hr, month)
      await lockEntered.promise
      expect(exclusiveAcquired).toBe(false)
      expect(await locksRepository.findOpenLock(month.year, month.month)).toBeNull()
      release.resolve(); await calculation; await locking
      const frozen = await readDay(f.employee.id)
      expect(frozen.workedMinutes).toBe(480)
      await days.recompute([f.employee.id], monday, monday)
      expect(await readDay(f.employee.id)).toEqual(frozen)
    } finally { release.resolve(); await calculation.catch(() => {}); await locking?.catch(() => {}); spy.mockRestore(); gate.mockRestore(); workforce.mockRestore(); await cleanupMonth(month) }
  })
})

it('refuses an HR correction whose preliminary check preceded the month lock', async () => {
  const f = await fixture(); await seedPair(f)
  const month = days.cycleOf(monday, (await days.loadLockState()).startDay)
  const workforce = onlyFixture(f), entered = deferred(), release = deferred(), hold = locksRepository.holdState
  let first = true
  const spy = vi.spyOn(locksRepository, 'holdState').mockImplementation(async (tx, exclusive) => {
    if (!exclusive && first) { first = false; entered.resolve(); await release.promise }
    return hold(tx, exclusive)
  })
  const correction = days.correctDay({ employeeCode: f.employee.employeeCode, date: monday, firstHalf: 'ABSENT', reason: 'Synthetic correction racing with lock' }, hr)
  // Attach the rejection observer before releasing the transaction gate.
  const refused = expect(correction).rejects.toMatchObject({ code: 'CONFLICT' })
  try {
    await entered.promise
    await locks.lockMonth(hr, month)
    const frozen = await readDay(f.employee.id)
    release.resolve(); await refused
    expect(await readDay(f.employee.id)).toEqual(frozen)
    expect(await prisma.attendanceCorrection.count({ where: { employeeId: f.employee.id, date: monday } })).toBe(0)
  } finally { release.resolve(); await correction.catch(() => {}); spy.mockRestore(); workforce.mockRestore(); await cleanupMonth(month) }
})

// A failed final calculation must not publish a lock or a partly refreshed month.
it('rolls back both the final calculation and lock if a batch fails', async () => {
  const f = await fixture(), at = await seedPair(f)
  const month = days.cycleOf(monday, (await days.loadLockState()).startDay)
  const workforce = onlyFixture(f), frozen = await readDay(f.employee.id)
  await prisma.punch.updateMany({ where: { employeeId: f.employee.id, direction: 'OUT' }, data: { punchedAt: at(1020), updatedById: 0 } })
  const replace = daysRepository.replaceBatchDays
  const spy = vi.spyOn(daysRepository, 'replaceBatchDays').mockImplementationOnce(async (...args) => { await replace(...args); throw new Error('Synthetic final calculation failure') })
  try {
    await expect(locks.lockMonth(hr, month)).rejects.toThrow('Synthetic final calculation failure')
    expect(await locksRepository.findOpenLock(month.year, month.month)).toBeNull()
    expect(await readDay(f.employee.id)).toEqual(frozen)
  } finally { spy.mockRestore(); workforce.mockRestore(); await cleanupMonth(month) }
})

describe('regularization reservation races', () => {
  // by time since 2026-12-16: one request of a day waits at a time, whatever its kind or time
  it('accepts only one concurrent request for the same day but permits another day', async () => {
    const f = await fixture(), date = addDays(today(), -4)
    const request = { date, fromTime: '09:00', toTime: '13:00', reason: 'Synthetic overlapping request' }
    const results = await Promise.allSettled([regularizations.createRequest(f.self, { ...request, kind: 'MISSED_PUNCH' }), regularizations.createRequest(f.self, { ...request, kind: 'ON_DUTY' })])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } })
    await expect(regularizations.createRequest(f.self, { ...request, kind: 'ON_DUTY', fromTime: '14:00', toTime: '18:00' })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(regularizations.createRequest(f.self, { ...request, kind: 'ON_DUTY', date: addDays(date, -1) })).resolves.toMatchObject({ status: 'PENDING' })
  })

  it('serializes resubmission with new requests on the revised dates', async () => {
    const f = await fixture(), date = addDays(today(), -4), target = addDays(date, 1)
    const role = await createRole({ ATTENDANCE: 'READ' })
    const approver = await createEmployee({ companyId: f.person.companyId, plantId: f.person.plantId })
    await giveLogin(approver.id, [{ roleId: role.id, companyId: f.person.companyId }])
    const reviewer = { ...userWith(approver, [{ access: { ATTENDANCE: 'READ' }, rows: [row(f.person.companyId, null, null)] }]), activeRoleId: role.id }
    await chains.saveChain(hr, { kind: 'REGULARIZATION', companyId: f.person.companyId, steps: [{ approverType: 'ROLE', roleId: role.id, seesConfidential: false }] })
    const request = { kind: 'MISSED_PUNCH' as const, date, fromTime: '09:00', toTime: '18:00', reason: 'Synthetic original request' }
    const asked = await regularizations.createRequest(f.self, request)
    await approvalsService.sendBack(reviewer, { id: asked.approvalRequestId, reason: 'Correct the work date' })
    const correction = { ...request, date: target }
    const results = await Promise.allSettled([approvalsService.resubmit(f.self, { id: asked.approvalRequestId, correction }), regularizations.createRequest(f.self, correction)])
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.find(r => r.status === 'rejected')).toMatchObject({ reason: { code: 'CONFLICT' } })
  })
})
