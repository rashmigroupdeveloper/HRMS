import { ORPCError } from '@orpc/server'
import { assertGroupWide, levelOver, ALL_OF_GROUP } from '#core/auth/scope'
import { assertAccess, hasAccess } from '#core/auth/access'
import { serializeAuditedDecision } from '#core/audit/capture'
import { prisma, type ActorId, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import type { z } from 'zod'
import * as positionsRepository from './positions.repository.js'
import type { createPositionInput, updatePositionInput } from './positions.schema.js'

// Duplicate name -> 409 and unknown id -> 404 are mapped centrally (core/rpc/errors.ts).

export function listPositions(includeInactive = false) {
  return positionsRepository.list(includeInactive)
}

// For the API: active entries are for everyone (every form needs them); inactive ones need ORGANIZATION READ.
export function listPositionsFor(viewer: CurrentUser, includeInactive = false) {
  if (includeInactive) assertAccess(viewer.access, 'ORGANIZATION', 'READ')
  return listPositions(includeInactive)
}

// Case and spacing never tell two positions apart ("Plant engineer" = "Plant  Engineer"); the spelling shown is kept.
export function positionNameKey(name: string) {
  return name.toLowerCase().replace(/\s+/g, '')
}

// The name check and the write are serialized, so two people adding the same position at once get one.
function withUniqueName<T>(name: string | undefined, id: number | undefined, save: (tx: DbClient) => Promise<T>) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    if (name !== undefined) {
      const key = positionNameKey(name)
      const existing = (await positionsRepository.list(true, tx)).find(p => p.id !== id && positionNameKey(p.name) === key)
      if (existing) {
        throw new ORPCError('CONFLICT', {
          message: existing.isActive ? `Position already exists as ${existing.name}` : `Position ${existing.name} exists but is retired - ask Organization to re-activate it`,
        })
      }
    }
    return save(tx)
  })
}

export function createPosition(input: z.infer<typeof createPositionInput>, actorId: ActorId) {
  return withUniqueName(input.name, undefined, tx => positionsRepository.create(input, actorId, tx))
}

export function updatePosition({ id, ...changes }: z.infer<typeof updatePositionInput>, actorId: ActorId) {
  return withUniqueName(changes.name, id, tx => positionsRepository.update(id, changes, actorId, tx))
}

// --- From the API (data access, A4 2026-11-18): one list for every company - Organization Edit for all companies ---
// Adding one is also open to Onboarding Edit (the user, 2026-12-18): HR picks the candidate's position on the offer and
// adds a missing one there. Renaming and retiring stay with Organization Edit for all companies.
export async function createPositionFor(viewer: CurrentUser, input: z.infer<typeof createPositionInput>) {
  if (levelOver(viewer, 'ORGANIZATION', ALL_OF_GROUP) !== 'WRITE' && !hasAccess(viewer.access, 'ONBOARDING', 'WRITE')) {
    assertGroupWide(viewer, 'ORGANIZATION', 'The list of positions')
  }
  return createPosition(input, viewer.employeeId)
}
export async function updatePositionFor(viewer: CurrentUser, input: z.infer<typeof updatePositionInput>) {
  assertGroupWide(viewer, 'ORGANIZATION', 'The list of positions')
  return updatePosition(input, viewer.employeeId)
}

// An active position, for a form that names one (candidates)
export async function assertActivePosition(id: number, db: DbClient = prisma) {
  if (!(await positionsRepository.list(false, db)).some(p => p.id === id)) {
    throw new ORPCError('BAD_REQUEST', { message: 'Choose an active position' })
  }
}
