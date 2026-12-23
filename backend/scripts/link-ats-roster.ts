// One-time operator import. Read [{subject,employeeCode}] for the approved cohort on stdin.
// Check the HRMS identity and live ATS account independently. Never replace, unlink or grant roles.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { prisma, createdBy, SYSTEM_ACTOR, type DbClient } from '#core/db/prisma'
import { env } from '#core/config/env'
import { serializeAuditedDecision } from '#core/audit/capture'
import { today } from '#shared/utils/dates'

const roster = z.array(z.strictObject({ subject: z.string().regex(/^[1-9]\d*$/), employeeCode: z.string().trim().min(1) })).min(1).max(500).parse(JSON.parse(readFileSync(0, 'utf8')))
const apply = process.argv.includes('--apply')
const expected = Number(process.argv[2])
if (!env.ATS_SSO_ORIGIN || !env.ATS_SSO_SECRET || expected !== roster.length ||
    new Set(roster.map(r => r.subject)).size !== expected ||
    new Set(roster.map(r => r.employeeCode.toUpperCase())).size !== expected) throw Error('Check ATS configuration, count and duplicate identities')

async function resolve(db: DbClient) {
  const records = await db.userAccount.findMany({
    where: { employee: { employeeCode: { in: roster.map(r => r.employeeCode), mode: 'insensitive' } } },
    select: { id: true, disabledAt: true, mustChangePassword: true, requiresResetOtp: true, lockedUntil: true,
      employee: { select: { employeeCode: true, workEmail: true, dateOfLeaving: true, status: true } },
      atsLink: { select: { subject: true, identityHash: true } } },
  })
  return roster.map(({ subject, employeeCode }) => {
    const matches = records.filter(r => r.employee.employeeCode.toUpperCase() === employeeCode.toUpperCase())
    const a = matches[0]
    if (matches.length !== 1 || !a || a.disabledAt || a.requiresResetOtp || (a.lockedUntil && a.lockedUntil > new Date()) ||
        !['ACTIVE', 'ON_NOTICE'].includes(a.employee.status) || (a.employee.dateOfLeaving && a.employee.dateOfLeaving < today()) ||
        !a.employee.workEmail?.trim()) throw Error('Unavailable HRMS identity for ATS #' + subject)
    // A first-password change remains mandatory. The normal session gate rejects use until it is completed.
    const identity = { employeeCode: employeeCode.toUpperCase(), email: a.employee.workEmail.trim().toLowerCase() }
    const identityHash = createHash('sha256').update(JSON.stringify(identity)).digest('hex')
    if (a.atsLink && (a.atsLink.subject !== subject || a.atsLink.identityHash !== identityHash)) throw Error('Conflicting link for ATS #' + subject)
    return { accountId: a.id, subject, identityHash, identity, linked: !!a.atsLink, temporary: a.mustChangePassword }
  })
}

try {
  const verified = await resolve(prisma)
  if (new Set(verified.map(r => r.identity.email)).size !== expected) throw Error('Duplicate work email')
  for (const row of verified) {
    const response = await fetch(env.ATS_SSO_ORIGIN + '/api/hrms/sso/account', {
      method: 'POST', headers: { Authorization: 'Bearer ' + env.ATS_SSO_SECRET, 'Content-Type': 'application/json' },
      body: JSON.stringify(row.identity), redirect: 'error', signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw Error('ATS verification failed for #' + row.subject + ' HTTP ' + response.status)
    const result = z.object({ subject: z.string(), email: z.string(), employeeCode: z.string() }).parse(await response.json())
    if (row.subject !== result.subject || result.email.trim().toLowerCase() !== row.identity.email ||
        result.employeeCode.trim().toUpperCase() !== row.identity.employeeCode) throw Error('Identity changed for ATS #' + row.subject)
  }
  if (apply) await prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const current = await resolve(tx)
    if (JSON.stringify(current) !== JSON.stringify(verified)) throw Error('Roster changed during review')
    for (const { accountId, subject, identityHash, linked } of current) {
      if (!linked) await tx.atsAccountLink.create({ data: { accountId, subject, identityHash, ...createdBy(SYSTEM_ACTOR) }, select: { id: true } })
    }
  }, { timeout: 120000 })
  console.log({ verified: verified.length, previouslyLinked: verified.filter(r => r.linked).length,
    pendingPasswordChange: verified.filter(r => r.temporary).length, applied: apply })
} finally { await prisma.$disconnect() }
