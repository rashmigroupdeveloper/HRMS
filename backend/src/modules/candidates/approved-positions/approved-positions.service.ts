import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import { serializeAuditedDecision } from '#core/audit/capture'
import { hasLevelAt, scopeOf } from '#core/auth/scope'
import { prisma, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { designationsService, plantsService } from '#modules/organization'
import * as repository from './approved-positions.repository.js'
import type * as schema from './approved-positions.schema.js'

type Position = NonNullable<Awaited<ReturnType<typeof repository.find>>>
const closed = ['DECLINED', 'EXPIRED', 'WITHDRAWN', 'BACKED_OUT', 'NO_SHOW']
export const personName = (p: { firstName: string; middleName: string | null; lastName: string | null }) => [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ')
function bad(message: string): never { throw new ORPCError('BAD_REQUEST', { message }) }
function conflict(message: string): never { throw new ORPCError('CONFLICT', { message }) }
const place = (p: { companyId: number; plantId: number; departmentId: number }) => ({ companyId: p.companyId, plantId: p.plantId, departmentId: p.departmentId })
const view = (p: Position, names: {id:number;name:string}[] = []) => {
  const { candidates, manager, hod, ...row } = p
  const filled = candidates.filter(c => c.status === 'JOINED').length
  const reserved = candidates.filter(c => c.status !== 'JOINED' && !closed.includes(c.status) && c.loiNumber !== null).length
  return { ...row, designations:p.designationIds.map(id=>({id,name:names.find(d=>d.id===id)?.name??null})), manager: { id: manager.id, employeeCode: manager.employeeCode, name: personName(manager) }, hod: { id: hod.id, employeeCode: hod.employeeCode, name: personName(hod) }, filled, reserved, available: Math.max(0, p.openings - filled - reserved), editable: candidates.length === 0 }
}
export async function getPositionFor(viewer: CurrentUser, id: number, level: 'READ' | 'WRITE' = 'READ', db: DbClient = prisma) {
  const p = await repository.find(id, db)
  if (!p || !hasLevelAt(viewer, 'ONBOARDING', place(p), 'READ')) throw new ORPCError('NOT_FOUND', { message: 'Approved position not found' })
  if (!hasLevelAt(viewer, 'ONBOARDING', place(p), level)) throw new ORPCError('FORBIDDEN', { message: 'Onboarding Edit is required at this placement' })
  return p
}
export async function listPositions(viewer: CurrentUser, input: z.infer<typeof schema.listPositionsInput>) {
  const [rows,names] = await Promise.all([repository.list(scopeOf(viewer, 'ONBOARDING', 'READ'), input?.includeClosed ?? false),designationsService.listDesignations(true)])
  return rows.map(p=>view(p,names))
}
async function viewWithNames(p:Position) { return view(p,await designationsService.listDesignations(true)) }
export async function getPosition(viewer: CurrentUser, id: number) { return viewWithNames(await getPositionFor(viewer, id)) }
async function validate(viewer: CurrentUser, input: z.infer<typeof schema.positionFields>, db: DbClient) {
  if (!hasLevelAt(viewer, 'ONBOARDING', place(input), 'WRITE')) throw new ORPCError('FORBIDDEN', { message: 'Choose a legal placement within your Onboarding Edit access' })
  await plantsService.assertPlacement(input, { plant: true, department: true })
  await employeesService.assertMastersInUse(input, db)
  if (input.costCenterId) await employeesService.assertCostCenter(input.costCenterId, db)
  const working = await employeesService.assertOumisMatches(input.oumisPostId ?? null, input.companyId, input.costCenterId ?? null, true, db)
  const ds = await designationsService.listDesignations()
  if (input.designationIds.some(id => !ds.some(d => d.id === id))) bad('Choose active designations from the HRMS master')
  if (!await repository.manager(input.managerId, input.companyId, input.plantId, db)) bad('Choose an active reporting manager with a login at the legal site')
  const hod = await repository.hod(working?.plant.id ?? input.plantId, working?.department.id ?? input.departmentId, db)
  if (!hod || hod.id !== input.hodId) bad('Choose the currently appointed HOD for the selected working/department post')
  if (input.approvedOn > new Date()) bad('Approval date cannot be in the future')
}
export async function createPosition(viewer: CurrentUser, input: z.infer<typeof schema.createPositionInput>) {
  return prisma.$transaction(async tx => { await serializeAuditedDecision(tx); await validate(viewer, input, tx); return viewWithNames(await repository.create(input, viewer.employeeId, tx)) })
}
export async function updatePosition(viewer: CurrentUser, { id, expectedUpdatedAt, ...input }: z.infer<typeof schema.updatePositionInput>) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const p = await getPositionFor(viewer, id, 'WRITE', tx)
    if (p.updatedAt.getTime() !== expectedUpdatedAt.getTime()) conflict('This position changed. Reload before saving.')
    if (p.candidates.length) conflict('A candidate already uses these approved terms. Close this position and record a revised approval instead.')
    await validate(viewer, input, tx)
    return viewWithNames(await repository.update(id, input, viewer.employeeId, tx))
  })
}
export async function closePosition(viewer: CurrentUser, input: z.infer<typeof schema.closePositionInput>) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const p = await getPositionFor(viewer, input.id, 'WRITE', tx)
    if (p.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) conflict('This position changed. Reload before continuing.')
    if (input.closed && view(p).reserved > 0) conflict('Complete or withdraw candidates with issued letters before closing this position.')
    return viewWithNames(await repository.update(p.id, { closedAt: input.closed ? new Date() : null, closedById: input.closed ? viewer.employeeId : null }, viewer.employeeId, tx))
  })
}
export async function peopleOptions(viewer: CurrentUser, input: z.infer<typeof schema.peopleInput>) {
  if (!hasLevelAt(viewer, 'ONBOARDING', place(input), 'WRITE')) throw new ORPCError('NOT_FOUND', { message: 'Placement not found' })
  const cc = input.costCenterId ? await employeesService.assertCostCenter(input.costCenterId) : null
  const workingPosts = (await plantsService.listAllPlantDepartments()).filter(p => p.isActive && p.plant.isActive && p.department.isActive && p.plant.company.id === (cc?.company.id ?? input.companyId) && (!cc?.plant || p.plant.id === cc.plant.id))
  const post = input.oumisPostId ? workingPosts.find(p => p.id === input.oumisPostId) : null
  if (input.oumisPostId && !post) bad('Choose an active OUMIS post within the selected cost centre')
  const [people, hod] = await Promise.all([repository.people(input.companyId, input.plantId, input.search), repository.hod(post?.plant.id ?? input.plantId, post?.department.id ?? input.departmentId)])
  return { workingPosts, people: people.map(p => ({ id: p.id, employeeCode: p.employeeCode, name: personName(p) })), hod: hod ? { id: hod.id, employeeCode: hod.employeeCode, name: personName(hod) } : null }
}
export async function validateCandidate(viewer: CurrentUser, input: { approvedPositionId?: number | null; companyId: number; plantId: number; departmentId?: number | null; designationId: number; gradeId?: number | null; workLocationId?: number | null; annualCtc: number; ctcCurrency?: string; hiringReason?: string | null; replacementEmployeeCode?: string | null }, db: DbClient = prisma) {
  if (!input.approvedPositionId) bad('Select an approved position before creating or reviewing a candidate')
  const p = await getPositionFor(viewer, input.approvedPositionId, 'WRITE', db)
  if (p.closedAt) conflict('This approved position is closed')
  if (input.companyId !== p.companyId || input.plantId !== p.plantId || input.departmentId !== p.departmentId) bad('Candidate legal company, plant and department must match the approved position')
  if (!p.designationIds.includes(input.designationId)) bad('Candidate designation is outside the approved designation choices')
  if (p.workLocationId && p.workLocationId !== input.workLocationId) bad('Candidate work location must match the approved position')
  if (p.gradeId && p.gradeId !== input.gradeId) bad('Candidate grade must match the approved position')
  if (input.annualCtc < p.annualCtcMin || input.annualCtc > p.annualCtcMax || (input.ctcCurrency ?? 'INR') !== p.currency) bad('Candidate annual fixed CTC must be within the approved pay range and currency')
  if (!['NEW_POSITION', 'REPLACEMENT'].includes(input.hiringReason ?? '')) bad('Choose new position or replacement')
  if (input.hiringReason === 'REPLACEMENT' && !input.replacementEmployeeCode) bad('Enter the replaced employee ID')
  if (input.hiringReason !== 'REPLACEMENT' && input.replacementEmployeeCode) bad('A new position cannot name a replacement employee')
  const replacement = input.hiringReason === 'REPLACEMENT' ? await employeesService.findHiringReplacement(input.replacementEmployeeCode!, scopeOf(viewer, 'ONBOARDING', 'WRITE'), db) : null
  if (input.hiringReason === 'REPLACEMENT' && (!replacement || replacement.company.id !== p.companyId)) throw new ORPCError('NOT_FOUND', { message: 'Replacement employee not found within this legal company and your access' })
  return { position: p, replacementEmployeeId: replacement?.id ?? null }
}
export async function replacementPreview(viewer: CurrentUser, input: z.infer<typeof schema.replacementInput>) {
  const p = await getPositionFor(viewer, input.positionId, 'WRITE')
  const employee = await employeesService.findHiringReplacement(input.employeeCode, scopeOf(viewer, 'ONBOARDING', 'WRITE'))
  if (!employee || employee.company.id !== p.companyId) throw new ORPCError('NOT_FOUND', { message: 'Replacement employee not found within this legal company and your access' })
  const { salary, ...person } = employee
  return { ...person, salary: hasLevelAt(viewer, 'SALARY', person.placement, 'READ') ? salary : null }
}
// Called only inside the serialized LOI/joining transaction, after candidate/approval authorization.
export async function assertCapacity(positionId: number | null, candidateId: number, db: DbClient) {
  if (!positionId) conflict('Link this candidate to an approved position before proceeding')
  const p = await repository.find(positionId, db)
  if (!p || p.closedAt) conflict('The approved position is closed or unavailable')
  const others = p.candidates.filter(c => c.id !== candidateId && (c.status === 'JOINED' || (c.loiNumber !== null && !closed.includes(c.status))))
  if (others.length >= p.openings) conflict('All approved openings are reserved or filled')
}
