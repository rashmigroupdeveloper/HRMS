import { assertGroupWide } from '#core/auth/scope'
import { assertAccess } from '#core/auth/access'
import { ORPCError } from '@orpc/server'
import { serializeAuditedDecision } from '#core/audit/capture'
import { prisma, type ActorId, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { inUseMessage } from '#shared/utils/in-use'
import type { z } from 'zod'
import * as departmentsRepository from './departments.repository.js'
import type { createDepartmentInput, deleteDepartmentInput, listDepartmentsInput, updateDepartmentInput } from './departments.schema.js'

// HR sheets vary in spacing and hyphens. Preserve the display spelling and significant punctuation.
export function departmentNameKey(name: string) {
  return name.toLowerCase().replace(/[\s\p{Pd}]+/gu, '') || name.trim()
}

// Serialize the check with the write so concurrent imports cannot introduce another spelling.
function withUniqueName<T>(name: string, id: number | undefined, save: (tx: DbClient) => Promise<T>) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const key = departmentNameKey(name)
    const existing = (await departmentsRepository.list({ includeInactive: true }, tx))
      .find(d => d.id !== id && departmentNameKey(d.name) === key)
    if (existing) throw new ORPCError('CONFLICT', { message: `Department already exists as ${existing.name} (${existing.code})` })
    return save(tx)
  })
}


// `plantId`: only the departments that run at that plant (company -> plant -> department, 2026-11-18)
export function listDepartments(includeInactive = false, plantId?: number) {
  return departmentsRepository.list({ includeInactive, plantId })
}

// For the API: active entries are for everyone (every form needs them); inactive ones need ORGANIZATION READ.
export function listDepartmentsFor(viewer: CurrentUser, input: z.infer<typeof listDepartmentsInput>) {
  if (input?.includeInactive) assertAccess(viewer.access, 'ORGANIZATION', 'READ')
  return listDepartments(input?.includeInactive ?? false, input?.plantId)
}

export function createDepartment(input: z.infer<typeof createDepartmentInput>, actorId: ActorId) {
  return withUniqueName(input.name, undefined, tx => departmentsRepository.create(input, actorId, tx))
}

export function updateDepartment({ id, ...changes }: z.infer<typeof updateDepartmentInput>, actorId: ActorId) {
  if (changes.name === undefined) return departmentsRepository.update(id, changes, actorId)
  return withUniqueName(changes.name, id, tx => departmentsRepository.update(id, changes, actorId, tx))
}

const USED_IN = {
  employees: 'employees', hodEmployees: 'employees', oumisEmployees: 'employees', candidates: 'candidates', approvedPositions: 'approved vacancies',
  oumisVacancies: 'approved vacancies', jobRecords: 'job history', oumisJobRecords: 'job history', jobChanges: 'job changes', oumisJobChanges: 'job changes',
  approvalTargets: 'approvals', reviewPlacements: 'probation reviews', hodAppointments: 'HOD appointments', payrollSegments: 'pay runs', oumisPayroll: 'pay runs',
  roleScopes: 'data access of roles', announcementAudiences: 'announcements', canteenPolicies: 'canteen', canteenBookings: 'canteen', guestHouseCharges: 'guest houses',
}

// A wrong department is deleted only while nothing ever used it (the user, 2027-01-02) - with its ticks at plants; one in
// use is retired instead, so nobody placed in it changes.
export function deleteDepartment({ id }: z.infer<typeof deleteDepartmentInput>) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const department = await departmentsRepository.findById(id, tx)
    if (!department) throw new ORPCError('NOT_FOUND', { message: 'Department not found' })
    const message = inUseMessage(department.name, await departmentsRepository.countUses(id, tx), USED_IN)
    if (message) throw new ORPCError('CONFLICT', { message })
    return departmentsRepository.remove(id, tx)
  })
}

// --- From the API (data access, A4 2026-11-18): one list for every company - Organization Edit for all companies ---
export async function createDepartmentFor(viewer: CurrentUser, input: z.infer<typeof createDepartmentInput>) {
  assertGroupWide(viewer, 'ORGANIZATION', 'The list of departments')
  return createDepartment(input, viewer.employeeId)
}
export async function updateDepartmentFor(viewer: CurrentUser, input: z.infer<typeof updateDepartmentInput>) {
  assertGroupWide(viewer, 'ORGANIZATION', 'The list of departments')
  return updateDepartment(input, viewer.employeeId)
}
export async function deleteDepartmentFor(viewer: CurrentUser, input: z.infer<typeof deleteDepartmentInput>) {
  assertGroupWide(viewer, 'ORGANIZATION', 'The list of departments')
  return deleteDepartment(input)
}
