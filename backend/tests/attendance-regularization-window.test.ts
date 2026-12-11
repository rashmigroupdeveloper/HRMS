import { SYSTEM_SCOPE } from '#core/auth/scope'
import { prisma } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { today } from '#shared/utils/dates'
import { addDays, zonedInstant } from '#shared/utils/time'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import '#modules/leave'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import * as regularizationPoliciesService from '../src/modules/attendance/regularization-policies/regularization-policies.service.js'
import { createRegularizationPolicyInput } from '../src/modules/attendance/regularization-policies/regularization-policies.schema.js'
import * as regularizationsService from '../src/modules/attendance/regularizations/regularizations.service.js'
import * as shiftsService from '../src/modules/attendance/shifts/shifts.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

// The regularization window (the user, 2026-12-11 - replaces "at most 30 days back"): a day may be regularized or asked
// on duty only from some time after its own shift ends until the policy of its shift closes it; a request sent back
// keeps its dates after the window closed.

const tz = 'Asia/Kolkata'
const day = (iso: string) => new Date(`${iso}T00:00:00Z`)
const rules = (r: Partial<Parameters<typeof regularizationPoliciesService.windowOf>[0]>) => ({ opensAfterMinutes: 0, closeRule: 'FIXED_TIME' as const, openForMinutes: null, closeDaysAfter: null, closeAtMinute: null, ...r })

describe('the regularization window, worked out', () => {
  it("the company's rule: at the shift's end until 04:00 two days later", () => {
    const window = regularizationPoliciesService.windowOf(rules({ closeDaysAfter: 2, closeAtMinute: 240 }), zonedInstant(day('2026-12-03'), 1080, tz), tz)
    expect(window).toEqual({ opensAt: zonedInstant(day('2026-12-03'), 1080, tz), closesAt: zonedInstant(day('2026-12-05'), 240, tz) })
  })

  it('counts the days from the day the window opens - a night shift ending in the morning', () => {
    // 22:00 on 3 Dec to 06:00 on 4 Dec
    const window = regularizationPoliciesService.windowOf(rules({ closeDaysAfter: 2, closeAtMinute: 240 }), zonedInstant(day('2026-12-03'), 1440 + 360, tz), tz)
    expect(window.closesAt).toEqual(zonedInstant(day('2026-12-06'), 240, tz))
  })

  it('opens some hours after the shift ends and stays open for a number of hours', () => {
    const window = regularizationPoliciesService.windowOf(rules({ opensAfterMinutes: 180, closeRule: 'AFTER_OPENING', openForMinutes: 1440 }), zonedInstant(day('2026-12-03'), 1080, tz), tz)
    expect(window).toEqual({ opensAt: zonedInstant(day('2026-12-03'), 1260, tz), closesAt: zonedInstant(day('2026-12-04'), 1260, tz) })
  })

  it('says each rule in words, and a policy needs exactly one way of closing', () => {
    expect(regularizationPoliciesService.describe(rules({ closeDaysAfter: 2, closeAtMinute: 240 }))).toBe("Opens at the shift's end · closes at 04:00 two days later")
    expect(regularizationPoliciesService.describe(rules({ opensAfterMinutes: 180, closeRule: 'AFTER_OPENING', openForMinutes: 2160 }))).toBe("Opens 3h after the shift's end · open for 36h")
    const base = { name: 'Any', opensAfterMinutes: 0 }
    expect(createRegularizationPolicyInput.safeParse({ ...base, closeRule: 'FIXED_TIME', openForMinutes: null, closeDaysAfter: 2, closeAt: null }).success).toBe(false)
    expect(createRegularizationPolicyInput.safeParse({ ...base, closeRule: 'AFTER_OPENING', openForMinutes: 1440, closeDaysAfter: 2, closeAt: '04:00' }).success).toBe(false)
    expect(createRegularizationPolicyInput.safeParse({ ...base, closeRule: 'FIXED_TIME', openForMinutes: null, closeDaysAfter: 2, closeAt: '04:00' }).success).toBe(true)
  })
})

describe('asking inside the window', () => {
  const tag = Math.random().toString(36).slice(2, 7).toUpperCase()
  const hr = userWith({ id: 0, employeeCode: 'WINDOW-HR' }, [{ access: { ATTENDANCE_SETUP: 'WRITE', APPROVAL_CHAINS: 'WRITE' }, rows: [row(null, null, null)] }])
  let self: ReturnType<typeof userWith>
  let reviewer: ReturnType<typeof userWith>
  let policyId: number
  let shiftId: number
  let timeZone: string
  // a working day every day of the week (no weekly off in the way): yesterday's shift is over, five days ago's window has
  // closed (72 h after its end), tomorrow's has not opened
  const yesterday = addDays(today(), -1)

  beforeAll(async () => {
    const companyId = (await createCompany()).id
    const plantId = (await createPlant(companyId)).id
    const employee = await createEmployee({ companyId, plantId })
    self = userWith(employee, [])
    const role = await createRole()
    const reviewerEmployee = await createEmployee({ companyId, plantId })
    await giveLogin(reviewerEmployee.id, [{ roleId: role.id, companyId }])
    reviewer = { ...userWith(reviewerEmployee, [{ access: {}, rows: [row(companyId, null, null)] }]), activeRoleId: role.id }
    for (const kind of ['REGULARIZATION', 'ON_DUTY'] as const) await chainsService.saveChain(hr, { kind, companyId, steps: [{ approverType: 'ROLE', roleId: role.id, seesConfidential: false }] })
    policyId = (await regularizationPoliciesService.createPolicy({ name: `Window ${tag}`, opensAfterMinutes: 0, closeRule: 'AFTER_OPENING', openForMinutes: 72 * 60, closeDaysAfter: null, closeAt: null }, hr)).id
    const shift = await shiftsService.createShift({ code: `RW${tag}`, name: `Window ${tag}`, start: 540, end: 1080, breakMinutes: 30, regularizationPolicyId: policyId }, hr)
    shiftId = shift.id
    const pattern = await shiftsService.createPattern({ name: `Window ${tag}`, days: Array(7).fill(shift.id), halfDays: [] }, hr)
    await shiftsService.assignShift({ employeeCodes: [employee.employeeCode], patternId: pattern.id, startWeek: 1, effectiveFrom: new Date('2026-01-01') }, hr)
    const [person] = await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, ids: [employee.id], from: yesterday, to: yesterday })
    timeZone = person!.timezone
  })
  afterAll(async () => {
    await prisma.$disconnect()
  })

  const ask = (date: Date, kind: 'MISSED_PUNCH' | 'ON_DUTY' = 'MISSED_PUNCH') => regularizationsService.createRequest(self, { kind, fromDate: date, toDate: date, portion: 'FULL_DAY', reason: 'Forgot my card at the gate' })

  it("lists each day's window and refuses a day before it opens or after it closes", async () => {
    const windows = await regularizationsService.listWindows(self, addDays(today(), -5), addDays(today(), 1))
    expect(windows).toHaveLength(7)
    expect(windows.find((w) => w.date.getTime() === yesterday.getTime())).toEqual({ date: yesterday, opensAt: zonedInstant(yesterday, 1080, timeZone), closesAt: zonedInstant(addDays(yesterday, 3), 1080, timeZone) })
    await expect(ask(addDays(today(), 1), 'ON_DUTY')).rejects.toThrow('after its shift ends')
    await expect(ask(addDays(today(), -5))).rejects.toThrow('contact HR')
    // several days at once: each inside its own window
    await expect(regularizationsService.createRequest(self, { kind: 'ON_DUTY', fromDate: addDays(today(), -5), toDate: yesterday, portion: 'FULL_DAY', reason: 'Site visit in Pune' })).rejects.toThrow('contact HR')
  })

  it('keeps the dates of a request sent back after its windows closed, or fewer of them - new dates need their own', async () => {
    const dayBefore = addDays(yesterday, -1)
    const asked = await regularizationsService.createRequest(self, { kind: 'ON_DUTY', fromDate: dayBefore, toDate: yesterday, portion: 'FULL_DAY', reason: 'Site visit in Pune' })
    expect(asked.status).toBe('PENDING')
    await approvalsService.sendBack(reviewer, { id: asked.approvalRequestId, reason: 'You were in the office the day before' })
    // the windows shut meanwhile: an hour after the shift's end
    await regularizationPoliciesService.updatePolicy({ id: policyId, openForMinutes: 60 }, hr)
    const correction = { kind: 'ON_DUTY', fromDate: dayBefore, toDate: yesterday, portion: 'FULL_DAY', reason: 'Site visit in Pune, the second day only' }
    // a day it did not have: its own window, closed
    await expect(approvalsService.resubmit(self, { id: asked.approvalRequestId, correction: { ...correction, fromDate: addDays(dayBefore, -1) } })).rejects.toThrow('contact HR')
    // one day dropped: fine
    await approvalsService.resubmit(self, { id: asked.approvalRequestId, correction: { ...correction, fromDate: yesterday } })
    expect(await regularizationsService.getForApproval(self, asked.approvalRequestId)).toMatchObject({ fromDate: yesterday, toDate: yesterday, reason: 'Site visit in Pune, the second day only' })
  })

  it('never leaves a shift without a policy in use', async () => {
    const retired = await regularizationPoliciesService.createPolicy({ name: `Retired ${tag}`, opensAfterMinutes: 0, closeRule: 'FIXED_TIME', openForMinutes: null, closeDaysAfter: 1, closeAt: 240 }, hr)
    await regularizationPoliciesService.updatePolicy({ id: retired.id, isActive: false }, hr)
    await expect(shiftsService.createShift({ code: `RX${tag}`, name: `Retired window ${tag}`, start: 540, end: 1080, breakMinutes: 0, regularizationPolicyId: retired.id }, hr)).rejects.toThrow('retired')
    await expect(shiftsService.updateShift({ id: shiftId, regularizationPolicyId: retired.id }, hr)).rejects.toThrow('retired')
    // the policy an active shift follows stays in use
    await expect(regularizationPoliciesService.updatePolicy({ id: policyId, isActive: false }, hr)).rejects.toThrow(`RW${tag}`)
  })
})
