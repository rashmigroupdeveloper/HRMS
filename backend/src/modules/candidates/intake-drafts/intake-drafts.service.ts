import { randomUUID } from 'node:crypto'
import { ORPCError } from '@orpc/server'
import { serializeAuditedDecision } from '#core/audit/capture'
import { scopeOf } from '#core/auth/scope'
import { decrypt, encrypt } from '#core/crypto/encryption'
import { prisma, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import * as vacancies from '../approved-positions/approved-positions.repository.js'
import { getCandidateFor } from '../candidates.service.js'
import * as repository from './intake-drafts.repository.js'
import { draftDetails, type DraftDetails, type DraftKey } from './intake-drafts.schema.js'

const storedKind = (key: DraftKey) => key.kind === 'JOINING' ? `JOINING:${key.candidateId}` : key.kind

async function assertJoiningCandidate(viewer: CurrentUser, candidateId: number, db: DbClient) {
  const candidate = await getCandidateFor(viewer, candidateId, 'WRITE', db)
  if (candidate.status !== 'ACCEPTED')
    throw new ORPCError('CONFLICT', { message: 'Complete joining drafts are available for accepted candidates.' })
}

async function assertPlacement(viewer: CurrentUser, kind: 'CANDIDATE' | 'VACANCY', { values }: DraftDetails, db: DbClient) {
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
export async function get(viewer: CurrentUser, key: DraftKey) {
  if (key.kind === 'JOINING') await assertJoiningCandidate(viewer, key.candidateId, prisma)
  const row = await repository.find(viewer.accountId, storedKind(key))
  if (!row) return null
  const details = decode(row.detailsEncrypted)
  if (key.kind !== 'JOINING') await assertPlacement(viewer, key.kind, details, prisma)
  return { revision: row.revision, updatedAt: row.updatedAt, details }
}
export async function save(viewer: CurrentUser, key: DraftKey, details: DraftDetails, expected: string | null) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    if (key.kind === 'JOINING') await assertJoiningCandidate(viewer, key.candidateId, tx)
    const kind = storedKind(key)
    const row = await repository.find(viewer.accountId, kind, tx)
    assertRevision(row?.revision ?? null, expected)
    if (key.kind !== 'JOINING') {
      if (row) await assertPlacement(viewer, key.kind, decode(row.detailsEncrypted), tx)
      await assertPlacement(viewer, key.kind, details, tx)
    }
    const result = await repository.save(viewer.accountId, kind, randomUUID(), encrypt(JSON.stringify(details)), viewer.employeeId, tx)
    return { revision: result.revision, updatedAt: result.updatedAt }
  })
}
// The caller holds the audit lock. Consume atomically with final creation, so failed validation keeps the draft.
export async function consume(viewer: CurrentUser, key: DraftKey, expected: string | null, tx: DbClient) {
  if (key.kind === 'JOINING') await assertJoiningCandidate(viewer, key.candidateId, tx)
  const kind = storedKind(key)
  const row = await repository.find(viewer.accountId, kind, tx)
  assertRevision(row?.revision ?? null, expected)
  if (row) {
    if (key.kind !== 'JOINING') await assertPlacement(viewer, key.kind, decode(row.detailsEncrypted), tx)
    await repository.remove(viewer.accountId, kind, tx)
  }
}
export async function discard(viewer: CurrentUser, key: DraftKey, expected: string) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    await consume(viewer, key, expected, tx)
    return { discarded: true }
  })
}
