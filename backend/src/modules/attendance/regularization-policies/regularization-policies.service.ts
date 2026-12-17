import { assertAccess } from '#core/auth/access'
import { assertGroupWide } from '#core/auth/scope'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { localDay, MINUTE_MS, zonedInstant } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as policiesRepository from './regularization-policies.repository.js'
import { RULES_MESSAGE, rulesComplete, type createRegularizationPolicyInput, type updateRegularizationPolicyInput } from './regularization-policies.schema.js'

// Regularization policies (the user, 2026-12-11 - replaces "at most 30 days back", the old HRMS's att.ar_max_past_days;
// greytHR's regularization window): when a day may be regularized (missed punch) or asked on duty - one window for both.
// It opens `opensAfterMinutes` after that day's own shift ends and closes either some hours after it opens, or at a clock
// time some days after the day it opens (the company's rule: at the shift's end, until 04:00 two days later). Every shift
// names one (compulsory - a shift is not created or saved without it). The same for every company, like shifts: set up
// with Attendance setup Edit for all companies. Not dated: a change applies to requests asked from then on.

const DAY = 1440
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`
const hoursText = (minutes: number) => {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return [h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '0h'
}
const DAYS_TEXT = ['', 'the next day', 'two days later', 'three days later']

// "Opens at the shift's end · closes at 04:00 two days later" / "Opens 3h after the shift's end · open for 24h"
export function describe(p: policiesRepository.Rules) {
  const opens = p.opensAfterMinutes === 0 ? "Opens at the shift's end" : `Opens ${hoursText(p.opensAfterMinutes)} after the shift's end`
  const closes =
    p.closeRule === 'AFTER_OPENING'
      ? `open for ${hoursText(p.openForMinutes!)}`
      : `closes at ${clock(p.closeAtMinute!)} ${DAYS_TEXT[p.closeDaysAfter!] ?? `${p.closeDaysAfter} days later`}`
  return `${opens} · ${closes}`
}

// When a day's window is open, from the end of that day's shift on the employee's work-location clock. FIXED_TIME counts
// its days from the day the window opens (the user, 2026-12-11 - a night shift ending in the morning keeps its full time)
export function windowOf(p: policiesRepository.Rules, shiftEnd: Date, timeZone: string) {
  const opensAt = new Date(shiftEnd.getTime() + p.opensAfterMinutes * MINUTE_MS)
  const closesAt =
    p.closeRule === 'AFTER_OPENING'
      ? new Date(opensAt.getTime() + p.openForMinutes! * MINUTE_MS)
      : zonedInstant(localDay(opensAt, timeZone), p.closeDaysAfter! * DAY + p.closeAtMinute!, timeZone)
  return { opensAt, closesAt }
}

// For the API: the rules (the closing time as "04:00"), a sentence for the screens, the shifts that follow it, who changed
// it last
async function toPolicies(rows: policiesRepository.PolicyRow[]) {
  const person = await employeesService.lookupPeople(rows.map((r) => r.updatedById))
  return rows.map(({ updatedById, updatedAt, ...p }) => ({ ...p, closeAt: p.closeAtMinute === null ? null : clock(p.closeAtMinute), summary: describe(p), by: person(updatedById), at: updatedAt }))
}

// Read on Attendance setup (retired ones too with includeInactive)
export async function listPolicies(viewer: CurrentUser, includeInactive = false) {
  assertAccess(viewer.access, 'ATTENDANCE_SETUP', 'READ')
  return toPolicies(await policiesRepository.list(includeInactive))
}

async function getPolicy(id: number) {
  const policy = await policiesRepository.find(id)
  if (!policy) throw new ORPCError('NOT_FOUND', { message: `No regularization policy with id ${id}` })
  return policy
}

// A policy a shift may name: there and in use
export async function assertActivePolicy(id: number) {
  const policy = await getPolicy(id)
  if (!policy.isActive) throw new ORPCError('BAD_REQUEST', { message: `${policy.name} is retired - choose a regularization policy in use` })
}

// The rules as saved: only the close rule's own fields
const rulesOf = (v: { opensAfterMinutes: number; closeRule: 'AFTER_OPENING' | 'FIXED_TIME'; openForMinutes: number | null; closeDaysAfter: number | null; closeAt: number | null }): policiesRepository.Rules => ({
  opensAfterMinutes: v.opensAfterMinutes,
  closeRule: v.closeRule,
  openForMinutes: v.closeRule === 'AFTER_OPENING' ? v.openForMinutes : null,
  closeDaysAfter: v.closeRule === 'FIXED_TIME' ? v.closeDaysAfter : null,
  closeAtMinute: v.closeRule === 'FIXED_TIME' ? v.closeAt : null,
})

export async function createPolicy({ name, ...rules }: z.infer<typeof createRegularizationPolicyInput>, viewer: CurrentUser) {
  assertGroupWide(viewer, 'ATTENDANCE_SETUP', 'A regularization policy')
  const id = await policiesRepository.create({ name, ...rulesOf(rules) }, viewer.employeeId)
  const [policy] = await toPolicies([await getPolicy(id)])
  return policy!
}

// The name, the rules (all of them, or none) and retired. A policy an active shift follows cannot be retired - every shift
// needs one in use.
export async function updatePolicy({ id, name, isActive, ...changes }: z.infer<typeof updateRegularizationPolicyInput>, viewer: CurrentUser) {
  assertGroupWide(viewer, 'ATTENDANCE_SETUP', 'A regularization policy')
  const current = await getPolicy(id)
  let rules: policiesRepository.Rules | null = null
  if (Object.values(changes).some((v) => v !== undefined)) {
    const merged = {
      opensAfterMinutes: changes.opensAfterMinutes ?? current.opensAfterMinutes,
      closeRule: changes.closeRule ?? current.closeRule,
      openForMinutes: changes.openForMinutes === undefined ? current.openForMinutes : changes.openForMinutes,
      closeDaysAfter: changes.closeDaysAfter === undefined ? current.closeDaysAfter : changes.closeDaysAfter,
      closeAt: changes.closeAt === undefined ? current.closeAtMinute : changes.closeAt,
    }
    // switching the close rule leaves the other rule's fields behind - they are dropped, the new ones must be there
    const own = rulesOf(merged)
    if (!rulesComplete({ closeRule: own.closeRule, openForMinutes: own.openForMinutes, closeDaysAfter: own.closeDaysAfter, closeAt: own.closeAtMinute })) {
      throw new ORPCError('BAD_REQUEST', { message: RULES_MESSAGE })
    }
    rules = own
  }
  if (isActive === false) {
    const using = current.shifts.filter((s) => s.isActive)
    if (using.length) throw new ORPCError('CONFLICT', { message: `${current.name} is followed by ${using.map((s) => s.code).join(', ')} - give ${using.length === 1 ? 'that shift' : 'those shifts'} another policy first` })
  }
  await policiesRepository.update(id, { ...(name !== undefined && { name }), ...(isActive !== undefined && { isActive }), ...rules }, viewer.employeeId)
  const [policy] = await toPolicies([await getPolicy(id)])
  return policy!
}

// The policy of each of these shifts (for the windows of their days)
export function policiesOfShifts(shiftIds: number[]) {
  return policiesRepository.listForShifts([...new Set(shiftIds)])
}

// How long after the start of its day a day's window can stay open at most, in minutes, over every policy (retired ones
// too - a shift may still name one): a shift ends at most the next day, then the window opens and closes by its rule. The
// month lock works out only the days whose windows could still be open (the user, 2026-12-17). At most what the policy
// form allows (regularization-policies.schema.ts: opening up to 7 days after the shift, then open up to 31 days or until a
// time up to 31 days later) - a longer one, written straight into the database for tests, counts as that.
const LONGEST_REACH = 2 * DAY + 7 * DAY + 32 * DAY
export async function longestReachMinutes() {
  const rules = await policiesRepository.list(true)
  return Math.max(
    0,
    ...rules.map((p) => Math.min(LONGEST_REACH, 2 * DAY + p.opensAfterMinutes + (p.closeRule === 'AFTER_OPENING' ? p.openForMinutes! : (p.closeDaysAfter! + 1) * DAY + p.closeAtMinute!))),
  )
}
