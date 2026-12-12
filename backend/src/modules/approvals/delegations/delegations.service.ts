import { reportFile, reportSheet } from '#core/excel/report'
import { ORPCError } from '@orpc/server'
import { assertAccess, assertSelfService, inSelfService } from '#core/auth/access'
import { assertWholeSlice, hasLevelAt, levelOver, SYSTEM_SCOPE, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma, type ActorId, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { accountsService } from '#modules/accounts'
import { employeesService } from '#modules/employees'
import { companiesService } from '#modules/organization'
import { today, indiaDayStart } from '#shared/utils/dates'
import type { z } from 'zod'
import type { delegationListInput, saveDelegationInput } from './delegations.schema.js'
import * as repository from './delegations.repository.js'
const slice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const missing = () => new ORPCError('NOT_FOUND', { message: 'Delegation not found within your access' })
export async function options(viewer: CurrentUser) {
  if (!inSelfService(viewer)) assertAccess(viewer.access, 'APPROVAL_CHAINS', 'READ')
  return { selfService: inSelfService(viewer), companies: (await companiesService.listCompanies()).filter(c => inSelfService(viewer) || levelOver(viewer, 'APPROVAL_CHAINS', slice(c.id)) !== undefined).map(c => ({ id: c.id, code: c.code, name: c.name, canEdit: inSelfService(viewer) || levelOver(viewer, 'APPROVAL_CHAINS', slice(c.id)) === 'WRITE' })) }
}
async function getList(viewer: CurrentUser, input: z.infer<typeof delegationListInput>, take: number) {
  const own = inSelfService(viewer)
  if (!own) assertAccess(viewer.access, 'APPROVAL_CHAINS', 'READ')
  const result = await repository.list(own ? SYSTEM_SCOPE : wholeCompanyScopeOf(viewer, 'APPROVAL_CHAINS'), { ...input, take, ...(own ? { participantId: viewer.employeeId } : {}) })
  const on = today()
  const people = await employeesService.lookupPeople(result.items.flatMap(r => [r.createdById, r.revokedById]))
  return { total: result.total, page: input.page, items: result.items.map(r => ({ id: r.id, from: { employeeCode: r.fromEmployee.employeeCode, name: employeesService.fullName(r.fromEmployee) }, to: { employeeCode: r.toEmployee.employeeCode, name: employeesService.fullName(r.toEmployee) }, company: r.company, fromDate: r.fromDate, toDate: r.toDate, createdAt: r.createdAt, createdBy: people(r.createdById), revokedBy: people(r.revokedById), revokedAt: r.revokedAt, state: r.revokedAt && r.revokedAt < indiaDayStart(new Date(r.toDate.getTime() + 86400000)) ? 'REVOKED' as const : r.toDate < on ? 'ENDED' as const : r.fromDate > on ? 'SCHEDULED' as const : 'ACTIVE' as const, canRevoke: !r.revokedAt && (own ? r.fromEmployeeId === viewer.employeeId : r.fromEmployeeId !== viewer.employeeId && levelOver(viewer, 'APPROVAL_CHAINS', slice(r.companyId)) === 'WRITE' && hasLevelAt(viewer, 'APPROVAL_CHAINS', r.fromEmployee, 'READ')) })) }
}
async function assertChange(viewer: CurrentUser, owner: { id: number; companyId: number; plantId: number; departmentId: number | null }, companyId: number) {
  if (owner.id === viewer.employeeId) { assertSelfService(viewer); return }
  if (inSelfService(viewer) || !hasLevelAt(viewer, 'APPROVAL_CHAINS', owner, 'READ')) throw missing()
  assertWholeSlice(viewer, 'APPROVAL_CHAINS', slice(companyId), 'Approval delegation')
}
export async function save(viewer: CurrentUser, input: z.infer<typeof saveDelegationInput>) {
  const owner = await employeesService.findSummaryByCode(input.fromEmployeeCode ?? viewer.employeeCode)
  if (!owner) throw missing()
  // several companies at once (the user, 2026-12-12): one delegation per company, each checked as before, saved all or none
  const companies: Awaited<ReturnType<typeof companiesService.getCompany>>[] = []
  for (const companyId of input.companyIds) {
    await assertChange(viewer, owner, companyId)
    const company = await companiesService.getCompany(companyId)
    if (!company.isActive) throw new ORPCError('CONFLICT', { message: `${company.name} is not active - leave it out` })
    companies.push(company)
  }
  if (input.fromDate > input.toDate || input.toDate < today()) throw new ORPCError('BAD_REQUEST', { message: 'Choose an ordered date window ending today or later (India time)' })
  // the delegate may work in any group company (the user, 2026-12-12 - replaces "a colleague in the selected company")
  const target = await employeesService.findSummaryByCode(input.toEmployeeCode)
  if (!target || target.id === owner.id || target.status !== 'ACTIVE' || owner.status !== 'ACTIVE' || (await accountsService.listSignInIds([owner.id, target.id])).size !== 2) throw new ORPCError('BAD_REQUEST', { message: 'Choose a different active colleague. Both people need an available login.' })
  const ids = await prisma.$transaction(async tx => {
    const made: number[] = []
    for (const company of companies) {
      const existing = await repository.findUnrevoked(owner.id, company.id, tx)
      if (existing && existing.toDate >= today()) throw new ORPCError('CONFLICT', { message: `End the existing delegation for ${company.name} before scheduling another` })
      if (existing) await repository.revoke(existing.id, viewer.employeeId, tx)
      made.push((await repository.create({ fromEmployeeId: owner.id, toEmployeeId: target.id, companyId: company.id, fromDate: input.fromDate, toDate: input.toDate }, viewer.employeeId, tx)).id)
    }
    return made
  })
  return { ids, saved: true }
}
export async function revoke(viewer: CurrentUser, id: number) {
  const record = await repository.find(id)
  if (!record) throw missing()
  await assertChange(viewer, record.fromEmployee, record.companyId)
  if (!await repository.revoke(id, viewer.employeeId)) throw new ORPCError('CONFLICT', { message: 'This delegation has already ended' })
  return { revoked: true }
}
// Internal routing of a named step. The caller must first check live original ownership and the step's opt-in.
export async function routeFor(fromEmployeeId: number, companyId: number, employeeId: number, requestedById: number, db?: DbClient) {
  const row = await repository.findCurrent(fromEmployeeId, companyId, today(), db)
  if (!row || row.toEmployeeId === employeeId || row.toEmployeeId === requestedById || row.toEmployee.status !== 'ACTIVE' || row.fromEmployee.status !== 'ACTIVE') return null
  if ((await accountsService.listSignInIds([row.fromEmployeeId, row.toEmployeeId])).size !== 2) return null
  return { id: row.id, fromEmployeeId: row.fromEmployeeId, toEmployeeId: row.toEmployeeId }
}
export function originsFor(employeeId: number) { return repository.listOrigins(employeeId, today()) }
export function claim(id: number, actorId: ActorId, db: DbClient) { return repository.claim(id, actorId, today(), db) }

export function list(viewer: CurrentUser, input: z.infer<typeof delegationListInput>) { return getList(viewer, input, 25) }
export async function exportDelegations(viewer: CurrentUser, input: z.infer<typeof delegationListInput>) {
  const result = await getList(viewer, { ...input, page: 1 }, 20000)
  if (result.total > result.items.length) throw new ORPCError('BAD_REQUEST', { message: 'More than 20,000 delegations. Narrow the company filter.' })
  return reportFile([reportSheet('Delegations', result.items, [
    { header: 'From employee code', width: 20, value: r => r.from.employeeCode },
    { header: 'From', width: 28, value: r => r.from.name },
    { header: 'Delegate code', width: 18, value: r => r.to.employeeCode },
    { header: 'Delegate', width: 28, value: r => r.to.name },
    { header: 'Company', width: 32, value: r => r.company.name },
    { header: 'From date (IST)', date: true, width: 18, value: r => r.fromDate },
    { header: 'Through date (IST)', date: true, width: 18, value: r => r.toDate },
    { header: 'State', width: 18, value: r => ({ ACTIVE: 'Active window', SCHEDULED: 'Scheduled', ENDED: 'Ended', REVOKED: 'Revoked' })[r.state] },
    { header: 'Scheduled by', width: 28, value: r => r.createdBy?.name ?? 'System' },
    { header: 'Revoked by', width: 28, value: r => r.revokedBy?.name },
    { header: 'Revoked at', dateTime: true, width: 24, value: r => r.revokedAt },
  ])], { title: 'Approval delegation register', preparedBy: viewer.name, coverage: inSelfService(viewer) ? 'Delegations given or received by you; no approval authority or salary data is exported.' : 'Company delegations within whole-company Approval chains View; no approval authority or salary data is exported.' }, 'approval-delegations')
}
