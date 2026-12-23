import { prisma, type DbClient } from '../db/prisma.js'
import type { Mail } from './mailer.js'
import { isAlwaysOn } from './types.js'

// What the E-mail settings page decides, read where an e-mail leaves (the user, 2026-12-22): is this kind switched
// off, and which addresses never get e-mail. Read at every send - never remembered - because the API and the worker
// are two processes and a switch must hold in both at once.

// (kind: missing on an e-mail kept before the switches came - never "off"; the sign-in e-mails have no switch)
export async function isSwitchedOff(kind: string | undefined, db: DbClient = prisma) {
  if (!kind || isAlwaysOn(kind)) return false
  const row = await db.mailSwitch.findUnique({ where: { key: kind }, select: { enabled: true } })
  return row?.enabled === false
}

export const addressKey = (address: string) => address.trim().toLowerCase()

const split = (addresses: string) => addresses.split(',').map((a) => a.trim()).filter(Boolean)

// The e-mail without the addresses on the "never e-mail" list - null when nobody is left. `to` may hold several
// addresses with commas between them (a probation reminder); when only copied people are left, they become the "to".
// A sign-in e-mail goes out whole: someone on the list can still reset their own password.
export async function withoutBlocked<M extends Pick<Mail, 'to' | 'cc'> & { kind?: string }>(mail: M, db: DbClient = prisma): Promise<M | null> {
  if (mail.kind && isAlwaysOn(mail.kind)) return mail
  const blocked = new Set((await db.mailBlockedAddress.findMany({ select: { email: true } })).map((row) => row.email))
  if (!blocked.size) return mail
  const allowed = (address: string) => !blocked.has(addressKey(address))
  const to = split(mail.to).filter(allowed)
  const cc = (mail.cc ?? []).flatMap(split).filter(allowed)
  if (!to.length && !cc.length) return null
  const { cc: _cc, ...rest } = mail
  return to.length ? ({ ...rest, to: to.join(','), ...(cc.length && { cc }) } as M) : ({ ...rest, to: cc.join(',') } as M)
}
