import { createHash, randomBytes } from 'node:crypto'
import { SignJWT } from 'jose'
import { z } from 'zod'
import { ORPCError } from '@orpc/server'
import { serializeAuditedDecision } from '#core/audit/capture'
import { assertGroupWide } from '#core/auth/scope'
import { assertPasswordConfirmed } from '#core/auth/confirm'
import { env } from '#core/config/env'
import { prisma } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { today } from '#shared/utils/dates'
import * as repo from './ats-signin.repository.js'
import { deleteSession } from './accounts.repository.js'
import type * as schema from './accounts.schema.js'

const denied = () => new ORPCError('FORBIDDEN', { message: 'Check your ATS account link with the access administrator and restart sign-in.' })
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
type Account = NonNullable<Awaited<ReturnType<typeof repo.own>>>['account']
type Grant = NonNullable<Awaited<ReturnType<typeof repo.byCode>>>

function config() {
  const { ATS_SSO_ORIGIN: origin, ATS_SSO_CLIENT_ID: clientId, ATS_SSO_SECRET: secret } = env
  if (!origin || !clientId || !secret) throw new ORPCError('NOT_FOUND', { message: 'ATS sign-in is not configured.' })
  const root = origin + '/api/hrms/sso'
  return { clientId, secret, root, redirectUri: root + '/callback' }
}
function identity(a: Account) {
  const e = a.employee
  if (a.disabledAt || a.requiresResetOtp || a.mustChangePassword || (a.lockedUntil && a.lockedUntil > new Date()) ||
      !['ACTIVE', 'ON_NOTICE'].includes(e.status) || (e.dateOfLeaving && e.dateOfLeaving < today()) || !e.workEmail?.trim()) return null
  return { employeeCode: e.employeeCode.trim().toUpperCase(), email: e.workEmail.trim().toLowerCase() }
}
const identityHash = (a: Account) => hash(JSON.stringify(identity(a)))

async function match(a: Account) {
  const expected = identity(a)
  if (!expected) throw new ORPCError('CONFLICT', { message: 'Check the active login, password status and work email first.' })
  const { root, secret } = config()
  const response = await fetch(root + '/account', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret },
    body: JSON.stringify(expected),
  }).catch(() => null)
  if (response?.status === 404) throw new ORPCError('CONFLICT', { message: 'No unique active ATS account matches both the employee code and work email.' })
  if (!response?.ok) throw new ORPCError('SERVICE_UNAVAILABLE', { message: 'Cannot verify the ATS account. Check the sign-in connection.' })
  const result = z.object({ subject: z.string().regex(/^[1-9]\d*$/), name: z.string(), email: z.string(), employeeCode: z.string() }).parse(await response.json())
  if (result.email.trim().toLowerCase() !== expected.email || result.employeeCode.trim().toUpperCase() !== expected.employeeCode) throw denied()
  return result
}

export async function status(user: CurrentUser) {
  if (!env.ATS_SSO_ORIGIN) return { enabled: false, start: null }
  const link = await repo.own(user.accountId)
  return { enabled: true, start: link && identityHash(link.account) === link.identityHash ? config().root + '/start' : null }
}
export async function inspect(user: CurrentUser, employeeCode: string) {
  assertGroupWide(user, 'ACCESS', 'ATS account links')
  const a = await repo.target(employeeCode)
  if (!a || a.id === user.accountId) throw denied()
  // An administrator can revoke a stale link even while ATS is offline.
  if (a.atsLink) return { linkId: a.atsLink.id, subject: a.atsLink.subject, name: null, email: null }
  return { linkId: null, ...await match(a) }
}
export async function change(user: CurrentUser, input: z.infer<typeof schema.atsLinkChange>) {
  assertGroupWide(user, 'ACCESS', 'ATS account links')
  assertPasswordConfirmed(user)
  const before = await repo.target(input.employeeCode)
  if (!before || before.id === user.accountId) throw denied()
  if (input.action === 'link' && (await match(before)).subject !== input.subject) throw denied()
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const a = await repo.target(input.employeeCode, tx)
    if (!a || a.id !== before.id || (a.atsLink?.id ?? null) !== input.expectedLinkId) throw denied()
    if (input.action === 'unlink') {
      if (!a.atsLink || a.atsLink.subject !== input.subject) throw denied()
      await repo.disconnect(a.atsLink.id, tx)
    } else {
      if (a.atsLink || !identity(a) || identityHash(a) !== identityHash(before)) throw denied()
      await repo.connect(a.id, input.subject, identityHash(a), user.employeeId, tx)
    }
    return { linked: input.action === 'link' }
  })
}

function client(input: { clientId: string; redirectUri: string }) {
  const c = config()
  if (input.clientId !== c.clientId || input.redirectUri !== c.redirectUri) throw denied()
  return c
}
export async function authorize(user: CurrentUser, input: z.infer<typeof schema.atsAuthorize>) {
  const url = new URL(client(input).redirectUri)
  const link = await repo.own(user.accountId)
  if (!link || identityHash(link.account) !== link.identityHash || (await match(link.account)).subject !== link.subject) throw denied()
  const code = randomBytes(32).toString('base64url')
  await repo.issue(user.sessionId, link.id, hash(code), input.challenge, new Date(Date.now() + 120_000), user.employeeId, prisma)
  url.searchParams.set('code', code)
  url.searchParams.set('state', input.state)
  return { redirect: url.href }
}
function live(g: Grant) {
  return g.session.expiresAt > new Date() && g.link.accountId === g.session.account.id && identityHash(g.session.account) === g.link.identityHash
}
export async function token(input: z.infer<typeof schema.atsExchange>) {
  const c = client(input)
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const g = await repo.byCode(hash(input.code), tx)
    if (!g || g.consumedAt || !live(g) || g.challengeHash !== createHash('sha256').update(input.verifier).digest('base64url')) throw denied()
    if ((await repo.consume(g.id, new Date(), g.session.account.employeeId, tx)).count !== 1) throw denied()
    const assertion = await new SignJWT({
      hrmsSession: g.handleToken, linkId: g.link.id, linkNonce: g.link.nonceToken,
      sessionExpiresAt: g.session.expiresAt.toISOString(), ...identity(g.session.account),
    }).setProtectedHeader({ alg: 'HS256' }).setSubject(g.link.subject).setIssuer(env.APP_URL)
      .setAudience(c.clientId).setIssuedAt().setExpirationTime('60s').sign(Buffer.from(c.secret))
    return { assertion }
  })
}
export async function introspect(input: z.infer<typeof schema.atsSession>) {
  const g = await repo.byHandle(input.sid)
  if (!g?.consumedAt || g.link.id !== input.linkId || g.link.nonceToken !== input.linkNonce || !live(g)) return { active: false, subject: null }
  return { active: true, subject: g.link.subject, ...identity(g.session.account) }
}
export async function logout(input: z.infer<typeof schema.atsSession>) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const g = await repo.byHandle(input.sid, tx)
    if (!g?.consumedAt || g.link.id !== input.linkId || g.link.nonceToken !== input.linkNonce || !live(g)) throw denied()
    await deleteSession(g.sessionId, tx)
    return { success: true }
  })
}
