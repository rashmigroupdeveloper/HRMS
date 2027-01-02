import { today } from '#shared/utils/dates'
import { accountsService } from '#modules/accounts'
import { assertAccess } from '#core/auth/access'
import { setAuditActor } from '#core/audit/request'
import * as intakeDrafts from '../intake-drafts/intake-drafts.service.js'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import { serializeAuditedDecision } from '#core/audit/capture'
import { hasLevelAt, scopeOf } from '#core/auth/scope'
import { prisma, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { plantsService } from '#modules/organization'
import * as repository from './approved-positions.repository.js'
import * as recruitment from '../recruitment-approvals/recruitment-approvals.service.js'
import { approvalsService } from '#modules/approvals'
import type * as schema from './approved-positions.schema.js'

type Position = NonNullable<Awaited<ReturnType<typeof repository.find>>>
const closed = ['DECLINED', 'EXPIRED', 'WITHDRAWN', 'BACKED_OUT', 'NO_SHOW']
export const personName = (p: { firstName: string; middleName: string | null; lastName: string | null }) => [p.firstName, p.middleName, p.lastName].filter(Boolean).join(' ')
function bad(message: string): never { throw new ORPCError('BAD_REQUEST', { message }) }
function conflict(message: string): never { throw new ORPCError('CONFLICT', { message }) }
const place = (p: { companyId: number; plantId: number; departmentId: number }) => ({ companyId: p.companyId, plantId: p.plantId, departmentId: p.departmentId })
function view(p: Position, person: (id: number | null | undefined) => { employeeCode: string | null; name: string } | null) {
  const { candidates, manager, hod, createdById, ...row } = p
  const filled = candidates.filter(c => c.status === 'JOINED').length
  const reserved = candidates.filter(c => c.status !== 'JOINED' && !closed.includes(c.status) && c.loiNumber !== null).length
  return { ...row, createdBy: person(createdById), manager: { id: manager.id, employeeCode: manager.employeeCode, name: personName(manager) }, hod: { id: hod.id, employeeCode: hod.employeeCode, name: personName(hod) }, filled, reserved, available: Math.max(0, p.openings - filled - reserved), editable: candidates.length === 0 }
}
async function present(rows: Position[], db?: DbClient) {
  const person = await employeesService.lookupPeople(rows.map(p => p.createdById), db)
  return rows.map(p => view(p, person))
}
async function presentOne(p: Position, db?: DbClient) {
  return (await present([p], db))[0]!
}
export async function getPositionFor(viewer: CurrentUser, id: number, level: 'READ' | 'WRITE' = 'READ', db: DbClient = prisma) {
  const p = await repository.find(id, db)
  if (!p || !hasLevelAt(viewer, 'ONBOARDING', place(p), 'READ')) throw new ORPCError('NOT_FOUND', { message: 'Approved vacancy not found' })
  if (!hasLevelAt(viewer, 'ONBOARDING', place(p), level)) throw new ORPCError('FORBIDDEN', { message: 'Onboarding Edit is required at this placement' })
  return p
}
export async function listPositions(viewer: CurrentUser, input: z.infer<typeof schema.listPositionsInput>) {
  const rows = await repository.list(scopeOf(viewer, 'ONBOARDING', 'READ'), input?.includeClosed ?? false)
  return present(rows)
}
// Reuse the vacancy ledger in the same snapshot as the selected candidate.
export async function getAtsCapacity(viewer: CurrentUser, id: number, db: DbClient) {
  const position = view(await getPositionFor(viewer, id, 'READ', db), () => null)
  return { openings: position.openings, reserved: position.reserved, joined: position.filled, closed: position.closedAt !== null }
}
export async function getPosition(viewer: CurrentUser, id: number) { return presentOne(await getPositionFor(viewer, id)) }
async function validate(viewer: CurrentUser, input: z.infer<typeof schema.positionFields>, db: DbClient, latestApproval = new Date()) {
  if (!hasLevelAt(viewer, 'ONBOARDING', place(input), 'WRITE')) throw new ORPCError('FORBIDDEN', { message: 'Choose a legal placement within your Onboarding Edit access' })
  await plantsService.assertPlacement(input, { plant: true, department: true })
  await employeesService.assertMastersInUse(input, db)
  if (input.costCenterId) await employeesService.assertCostCenter(input.costCenterId, db)
  await employeesService.assertOumisMatches(input.oumisPostId ?? null, input.companyId, input.costCenterId ?? null, true, db)
  if (!await repository.manager(input.managerId, db)) bad('Choose an active employee with a login')
  if (!await repository.appointedHod(input.hodId, db)) bad('Choose a current appointed HOD with an active login')
  if (input.approvedOn > latestApproval) bad('Approval date cannot be in the future')
}
export async function createPosition(viewer: CurrentUser, { draftRevision, ...input }: z.infer<typeof schema.createPositionInput>) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    await validate(viewer, input, tx)
    if (draftRevision) await intakeDrafts.consume(viewer, { kind: 'VACANCY' }, draftRevision, tx)
    return presentOne(await repository.create(input, viewer.employeeId, tx), tx)
  })
}
// A vacancy a candidate uses is changed only by a Super Admin or Master Control (the user, 2026-12-18 - replaces "used
// approved terms are immutable"); its reporting manager and HOD only by Master Control (the user, 2026-12-29 - they stayed
// before): a review already sent keeps the people it names, a review sent later follows the vacancy. The candidates' hiring reviews keep their place and
// their approvers who already approved are e-mailed; a candidate that no longer fits is flagged, never blocked by the edit.
export async function updatePosition(viewer: CurrentUser, { id, expectedUpdatedAt, ...input }: z.infer<typeof schema.updatePositionInput>) {
  const result = await prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const p = await getPositionFor(viewer, id, 'WRITE', tx)
    if (p.updatedAt.getTime() !== expectedUpdatedAt.getTime()) conflict('This vacancy changed. Reload before saving.')
    if (p.candidates.length) {
      if (!(await approvalsService.hasOverrideAuthority(viewer))) conflict('A candidate already uses these approved terms - only a Super Admin or Master Control can change them.')
      if ((input.managerId !== p.managerId || input.hodId !== p.hodId) && (viewer.mustChangePassword || !(await accountsService.canUseMasterControl(viewer))))
        conflict('Only Master Control can change the reporting manager or HOD while candidates use this vacancy.')
    }
    await validate(viewer, input, tx)
    const lines = vacancyChanges(p, input)
    const updated = await presentOne(await repository.update(id, input, viewer.employeeId, tx), tx)
    return { updated, mails: p.candidates.length && lines.length ? await recruitment.vacancyChanged(id, lines, viewer, tx) : [] }
  })
  await recruitment.afterVacancyChange(result.mails, viewer.employeeId)
  return result.updated
}
// What changed on the vacancy, never an amount (the CTC range only "raised" / "lowered")
function vacancyChanges(p: Position, input: z.infer<typeof schema.positionFields>) {
  const out: string[] = []
  const field = (label: string, a: unknown, b: unknown) => { if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) out.push(label) }
  field('title', p.title, input.title); field('approval reference', p.approvalReference, input.approvalReference)
  field('approval date', p.approvedOn.toISOString().slice(0, 10), input.approvedOn.toISOString().slice(0, 10))
  field('company, plant or department', [p.companyId, p.plantId, p.departmentId], [input.companyId, input.plantId, input.departmentId])
  field('cost centre', p.costCenterId, input.costCenterId); field('OUMIS working post', p.oumisPostId, input.oumisPostId)
  field('work location', p.workLocationId, input.workLocationId); field('position', p.positionId, input.positionId); field('grade', p.gradeId, input.gradeId)
  field('reporting manager', p.managerId, input.managerId); field('HOD', p.hodId, input.hodId)
  field('currency', p.currency, input.currency); field('openings', p.openings, input.openings)
  const range = (a: number, b: number) => (b > a ? 'raised' : 'lowered')
  if (p.annualCtcMin !== input.annualCtcMin) out.push(`minimum CTC ${range(p.annualCtcMin, input.annualCtcMin)}`)
  if (p.annualCtcMax !== input.annualCtcMax) out.push(`maximum CTC ${range(p.annualCtcMax, input.annualCtcMax)}`)
  return out
}
export async function closePosition(viewer: CurrentUser, input: z.infer<typeof schema.closePositionInput>) {
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const p = await getPositionFor(viewer, input.id, 'WRITE', tx)
    if (p.updatedAt.getTime() !== input.expectedUpdatedAt.getTime()) conflict('This vacancy changed. Reload before continuing.')
    if (input.closed && view(p, () => null).reserved > 0) conflict('Complete or withdraw candidates with issued letters before closing this vacancy.')
    return presentOne(await repository.update(p.id, { closedAt: input.closed ? new Date() : null, closedById: input.closed ? viewer.employeeId : null }, viewer.employeeId, tx), tx)
  })
}
// Candidate reviewers may head any active post in the group. The vacancy stores the HOD HR chose; the post's HOD is only the default.
export function currentHodFilter(at = new Date()) {
  return { hodAppointments: { some: {
    post: { isActive: true }, startsAt: { lte: at }, OR: [{ endsAt: null }, { endsAt: { gt: at } }],
  } } }
}
export function searchAppointedHods(search: string) {
  return repository.people(search, currentHodFilter())
}

export async function peopleOptions(viewer: CurrentUser, input: z.infer<typeof schema.peopleInput>) {
  if (!hasLevelAt(viewer, 'ONBOARDING', place(input), 'WRITE')) throw new ORPCError('NOT_FOUND', { message: 'Placement not found' })
  const cc = input.costCenterId ? await employeesService.assertCostCenter(input.costCenterId) : null
  const workingPosts = (await plantsService.listAllPlantDepartments()).filter(p => p.isActive && p.plant.isActive && p.department.isActive && p.plant.company.id === (cc?.company.id ?? input.companyId) && (!cc?.plant || p.plant.id === cc.plant.id))
  const post = input.oumisPostId ? workingPosts.find(p => p.id === input.oumisPostId) : null
  if (input.oumisPostId && !post) bad('Choose an active OUMIS post within the selected cost centre')
  const [people, hod, hods] = await Promise.all([
    repository.people(input.search, {}),
    repository.hod(post?.plant.id ?? input.plantId, post?.department.id ?? input.departmentId),
    repository.people(input.hodSearch ?? '', currentHodFilter()),
  ])
  const named = (p: { id: number; employeeCode: string; firstName: string; middleName: string | null; lastName: string | null }) => ({ id: p.id, employeeCode: p.employeeCode, name: personName(p) })
  return { workingPosts, people: people.map(named), hods: hods.map(named), hod: hod ? named(hod) : null }
}
// `positionMayDiffer` (the user, 2027-01-02): after the CEO's approval HR may correct the position the vacancy names; the
// difference is shown on the review (vacancyMismatch), never blocking
export async function validateCandidate(viewer: CurrentUser, input: { approvedPositionId?: number | null; companyId: number; plantId: number; departmentId?: number | null; designationId: number; gradeId?: number | null; workLocationId?: number | null; positionId?: number | null; annualCtc: number; ctcCurrency?: string; hiringReason?: string | null; replacementEmployeeCode?: string | null; positionMayDiffer?: boolean; payMayDiffer?: boolean }, db: DbClient = prisma) {
  if (!input.approvedPositionId) bad('Select an approved vacancy before creating or reviewing a candidate')
  const p = await getPositionFor(viewer, input.approvedPositionId, 'WRITE', db)
  if (p.closedAt) conflict('This approved vacancy is closed')
  if (input.companyId !== p.companyId || input.plantId !== p.plantId || input.departmentId !== p.departmentId) bad('Candidate legal company, plant and department must match the approved vacancy')
  // Both compulsory at onboarding, even when the vacancy left them open (the user, 2026-12-18)
  if (!input.workLocationId) bad('Choose the candidate’s work location')
  if (!input.positionId) bad('Choose the candidate’s position')
  if (p.workLocationId && p.workLocationId !== input.workLocationId) bad('Candidate work location must match the approved vacancy')
  if (!input.positionMayDiffer && p.positionId && p.positionId !== input.positionId) bad('Candidate position must match the approved vacancy')
  if (p.gradeId && p.gradeId !== input.gradeId) bad('Candidate grade must match the approved vacancy')
  if (!input.payMayDiffer && (input.annualCtc < p.annualCtcMin || input.annualCtc > p.annualCtcMax || (input.ctcCurrency ?? 'INR') !== p.currency)) bad('Candidate annual fixed CTC must be within the approved pay range and currency')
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
  if (!positionId) conflict('Link this candidate to an approved vacancy before proceeding')
  const p = await repository.find(positionId, db)
  if (!p || p.closedAt) conflict('The approved vacancy is closed or unavailable')
  const others = p.candidates.filter(c => c.id !== candidateId && (c.status === 'JOINED' || (c.loiNumber !== null && !closed.includes(c.status))))
  if (others.length >= p.openings) conflict('All approved openings are reserved or filled')
}

async function atsViewer() {
  const viewer = await accountsService.resolveAtsBridgeUser()
  assertAccess(viewer.access, 'ONBOARDING', 'WRITE')
  setAuditActor(viewer.employeeId)
  return viewer
}

export async function atsMasters({ requesterEmail }: z.infer<typeof schema.atsMastersInput>) {
  const viewer = await atsViewer()
  const scope = scopeOf(viewer, 'ONBOARDING', 'WRITE')
  return prisma.$transaction(async tx => {
    const catalog = await repository.atsCatalog(tx)
    const managers = requesterEmail ? await repository.atsManager(requesterEmail, tx) : []
    const manager = managers.length === 1 ? managers[0] : undefined
    const rows = manager ? await repository.atsPlacements(scope, manager.id, tx) : []
    const hods = await repository.atsHods([...new Set(rows.map(r => (r.oumisPost ?? r.plantDepartment).id))], tx)
    const label = (x: { id: number; name: string }) => ({ id: x.id, label: x.name })
    const placements = rows.flatMap(({ company, plantDepartment: legal, oumisPost, costCenter }) => {
      const working = oumisPost ?? legal
      const appointments = hods.filter(h => h.postId === working.id)
      const head = appointments.length === 1 ? appointments[0]?.employee : undefined
      if (!manager || !head?.workEmail || !working.isActive || !working.plant.isActive || !working.department.isActive ||
          (costCenter && !costCenter.isActive)) return []
      if (oumisPost && (working.plant.companyId !== (costCenter?.companyId ?? company.id) ||
          (costCenter?.plantId && costCenter.plantId !== working.plant.id))) return []
      return [{
        key: [legal.id, working.id, costCenter?.id ?? 0, manager.id, head.id, oumisPost?.id ?? 0].join('-'),
        company: label(company), plant: label(legal.plant), department: label(legal.department),
        manager: { id: manager.id, label: personName(manager) }, hod: { id: head.id, label: personName(head) },
        hodEmail: head.workEmail,
        ...(costCenter && { costCenter: { id: costCenter.id, label: costCenter.code + ' · ' + costCenter.name } }),
        ...(oumisPost && { oumisPost: { id: working.id, label: working.plant.name + ' · ' + working.department.name } }),
      }]
    })
    const issue = !requesterEmail || placements.length ? null : !manager ? 'identity' : !rows.length ? 'scope' : 'appointment'
    return { catalog, placements, issue, observedAt: new Date().toISOString() }
  }, { isolationLevel: 'RepeatableRead' })
}

export async function registerAtsVacancy(input: z.infer<typeof schema.atsVacancyInput>) {
  const viewer = await atsViewer()
  return prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    if (!hasLevelAt(viewer, 'ONBOARDING', place(input), 'WRITE')) throw new ORPCError('FORBIDDEN')
    const { approvalReference } = input
    const match = await repository.atsReference(approvalReference, tx)
    if (match.ambiguous) conflict('Reconcile the HRMS vacancy reference before retrying')
    if (match.id) {
      const existing = await getPositionFor(viewer, match.id, 'WRITE', tx)
      if (existing.closedAt || vacancyChanges(existing, input).length) conflict('The registered vacancy differs from the sanction')
      return { approvalReference, approvedPositionId: existing.id }
    }
    // ATS sanctions use the Indian calendar day even before UTC midnight.
    await validate(viewer, input, tx, today())
    const saved = await repository.create(input, viewer.employeeId, tx)
    return { approvalReference, approvedPositionId: saved.id }
  })
}
