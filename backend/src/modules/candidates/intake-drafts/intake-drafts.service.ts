import { randomUUID } from 'node:crypto'
import { ORPCError } from '@orpc/server'
import { serializeAuditedDecision } from '#core/audit/capture'
import { scopeOf } from '#core/auth/scope'
import { decrypt, encrypt } from '#core/crypto/encryption'
import { prisma, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import * as vacancies from '../approved-positions/approved-positions.repository.js'
import * as repository from './intake-drafts.repository.js'
import { draftDetails, type DraftDetails, type DraftKind } from './intake-drafts.schema.js'

async function assertPlacement(viewer: CurrentUser, kind: DraftKind, { values }: DraftDetails, db: DbClient) {
  const scope = scopeOf(viewer, 'ONBOARDING', 'WRITE').slices
  let companyId = Number(values.companyId) || null
  let plantId = Number(values.plantId) || null
  let departmentId = Number(values.departmentId) || null
  if (kind === 'CANDIDATE' && values.approvedPositionId) {
    const vacancy = await vacancies.find(Number(values.approvedPositionId), db)
    if (!vacancy) throw new ORPCError('NOT_FOUND', { message: 'The selected vacancy is unavailable.' })
    ;({ companyId, plantId, departmentId } = vacancy)
  }
  if (scope === 'ALL' || scope.some(slice =>
    (!companyId || !slice.companyId || companyId === slice.companyId) &&
    (!plantId || !slice.plantId || plantId === slice.plantId) &&
    (!departmentId || !slice.departmentId || departmentId === slice.departmentId),
  )) return
  throw new ORPCError('FORBIDDEN', { message: 'Onboarding Edit is required for this draft placement.' })
}
const decode = (body: string) => draftDetails.parse(JSON.parse(decrypt(body)))
function assertRevision(saved: string | null, expected: string | null) {
  if (saved !== expected) throw new ORPCError('CONFLICT', { message: 'This draft changed on another device. Reopen the form to load the latest version.' })
}
export async function get(viewer: CurrentUser, kind: DraftKind) {
  const row = await repository.find(viewer.accountId, kind)
  if (!row) return null
  const details = decode(row.detailsEncrypted)
  await assertPlacement(viewer, kind, details, prisma)
  return { revision: row.revision, updatedAt: row.updatedAt, details }
}
export async function save(viewer: CurrentUser, kind: DraftKind, details: DraftDetails, expected: string | null) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const row = await repository.find(viewer.accountId, kind, tx)
    assertRevision(row?.revision ?? null, expected)
    if (row) await assertPlacement(viewer, kind, decode(row.detailsEncrypted), tx)
    await assertPlacement(viewer, kind, details, tx)
    const result = await repository.save(viewer.accountId, kind, randomUUID(), encrypt(JSON.stringify(details)), viewer.employeeId, tx)
    return { revision: result.revision, updatedAt: result.updatedAt }
  })
}
// The caller holds the audit lock. Consume atomically with final creation, so failed validation keeps the draft.
export async function consume(viewer: CurrentUser, kind: DraftKind, expected: string, tx: DbClient) {
  const row = await repository.find(viewer.accountId, kind, tx)
  assertRevision(row?.revision ?? null, expected)
  if (row) {
    await assertPlacement(viewer, kind, decode(row.detailsEncrypted), tx)
    await repository.remove(viewer.accountId, kind, tx)
  }
}
export async function discard(viewer: CurrentUser, kind: DraftKind, expected: string) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    await consume(viewer, kind, expected, tx)
    return { discarded: true }
  })
}
