import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import { ALL_OF_GROUP, assertGroupWide, levelOver } from '#core/auth/scope'
import { ApprovalFeature, prisma } from '#core/db/prisma'
import { addressKey } from '#core/mail/switches'
import { MAIL_GROUPS, MAIL_TYPES, isSwitchable, type MailType } from '#core/mail/types'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import * as mailSettingsRepository from './mail-settings.repository.js'
import type { blockAddressInput, setSwitchesInput, unblockAddressInput } from './mail-settings.schema.js'

// E-mail settings (the user, 2026-12-22): every kind of e-mail the system sends has a switch, and an address can be
// kept off every e-mail. Switched off = not sent, not kept to be tried again, and an e-mail of that kind already waiting
// is dropped by the worker (core/mail reads the switch at every send). The approval service's notices are switched for
// each kind of request on its own. The sign-in e-mails (a password reset code, a candidate's one-time code, a new
// login) have no switch and still reach an address on the list.
// Data access: one set for the whole group - reading and changing both need the area for all companies.

const WHAT = 'The e-mail settings'

// What a request's feature is called on the page (the approval notices have a switch per feature)
const FEATURE_LABEL: Record<ApprovalFeature, string> = {
  HIRING: 'Hiring / LOI',
  JOB_CHANGE: 'Job & salary change',
  PROBATION_REVIEW: 'Probation / training review',
  LEAVE: 'Leave',
  LEAVE_ENCASHMENT: 'Leave encashment',
  COMP_OFF: 'Comp-off',
  REGULARIZATION: 'Regularization / on duty',
  SHIFT_CHANGE: 'Shift change',
  OVERTIME: 'Overtime',
  FAMILY_NOMINEE_CHANGE: 'Family & nominee change',
  LOANS: 'Loans & advances',
  TRAVEL_BUDGET: 'Travel budget',
  PAYROLL: 'Pay run & register comparison',
  SEPARATION: 'Resignation / separation',
  EXIT_CLEARANCE: 'Exit clearance',
}

function assertSeesAll(viewer: CurrentUser) {
  if (levelOver(viewer, 'EMAIL_SETTINGS', ALL_OF_GROUP) === undefined) {
    throw new ORPCError('FORBIDDEN', { message: `${WHAT} are shared by every company - seeing them needs View access for all companies` })
  }
}

// The page: every kind of e-mail (the list in code), the switches someone has set (a kind without one is on) and the
// addresses that never get e-mail
export async function getSettings(viewer: CurrentUser) {
  assertSeesAll(viewer)
  const [switches, blocked] = await Promise.all([mailSettingsRepository.listSwitches(), mailSettingsRepository.listBlocked()])
  const person = await employeesService.lookupPeople([...switches.map((s) => s.updatedById), ...blocked.map((b) => b.createdById)])
  return {
    mayChange: levelOver(viewer, 'EMAIL_SETTINGS', ALL_OF_GROUP) === 'WRITE',
    groups: [...MAIL_GROUPS],
    types: (Object.keys(MAIL_TYPES) as MailType[]).map((type) => {
      const info: { group: (typeof MAIL_GROUPS)[number]; label: string; about: string; alwaysOn?: true; perFeature?: true } = MAIL_TYPES[type]
      return { type, group: info.group, label: info.label, about: info.about, alwaysOn: info.alwaysOn === true, perFeature: info.perFeature === true }
    }),
    // (in the order the page lists them)
    features: (Object.keys(FEATURE_LABEL) as ApprovalFeature[]).map((feature) => ({ feature, label: FEATURE_LABEL[feature] })),
    switches: switches.map((s) => ({ key: s.key, enabled: s.enabled, changedAt: s.updatedAt, changedBy: person(s.updatedById) ?? null })),
    blocked: blocked.map((b) => ({ id: b.id, email: b.email, note: b.note, addedAt: b.createdAt, addedBy: person(b.createdById) ?? null })),
  }
}

// Switches one kind or several on or off - all of them or none
export async function setSwitches(viewer: CurrentUser, input: z.infer<typeof setSwitchesInput>) {
  assertGroupWide(viewer, 'EMAIL_SETTINGS', WHAT)
  const keys = [...new Set(input.keys)]
  const unknown = keys.filter((key) => !isSwitchable(key))
  if (unknown.length) {
    throw new ORPCError('BAD_REQUEST', { message: `No switch for ${unknown.join(', ')} - the sign-in e-mails are always on` })
  }
  await prisma.$transaction(async (tx) => {
    for (const key of keys) await mailSettingsRepository.setSwitch(key, input.enabled, viewer.employeeId, tx)
  })
  return { keys, enabled: input.enabled }
}

export async function blockAddress(viewer: CurrentUser, input: z.infer<typeof blockAddressInput>) {
  assertGroupWide(viewer, 'EMAIL_SETTINGS', WHAT)
  // kept as the sending compares it: trimmed, lower case
  const email = addressKey(input.email)
  if (await mailSettingsRepository.findBlockedByEmail(email)) {
    throw new ORPCError('CONFLICT', { message: `${email} is already on the list` })
  }
  const row = await mailSettingsRepository.createBlocked({ email, note: input.note || null }, viewer.employeeId)
  return { id: row.id, email: row.email }
}

// Taken off the list: the address gets e-mails again from now on (what was not sent meanwhile is not sent later)
export async function unblockAddress(viewer: CurrentUser, input: z.infer<typeof unblockAddressInput>) {
  assertGroupWide(viewer, 'EMAIL_SETTINGS', WHAT)
  const row = await mailSettingsRepository.findBlocked(input.id)
  if (!row) throw new ORPCError('NOT_FOUND', { message: 'This address is not on the list any more' })
  await mailSettingsRepository.deleteBlocked(row.id)
  return { id: row.id, email: row.email }
}
