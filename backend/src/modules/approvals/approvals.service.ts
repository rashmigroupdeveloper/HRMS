import { serializeAuditedDecision } from '#core/audit/capture'
import { encrypt, decrypt } from '#core/crypto/encryption'
import * as delegationsService from './delegations/delegations.service.js'
import * as reportsService from './reports/reports.service.js'
import { assertAccess, assertSelfService, inSelfService } from '#core/auth/access'
import { reportFile, reportSheet } from '#core/excel/report'
import { hasLevelAt, levelOver, type Placement } from '#core/auth/scope'
import { env } from '#core/config/env'
import { ApprovalFeature, prisma, SYSTEM_ACTOR, type AccessArea, type ActorId, type ApprovalKind, type ApproverType, type DbClient } from '#core/db/prisma'
import { sendMail } from '#core/mail/mailer'
import type { ApprovalNotice, MailKind } from '#core/mail/types'
import type { CurrentUser } from '#core/rpc/procedures'
import { accountsService } from '#modules/accounts'
import { companiesService } from '#modules/organization'
import { employeesService, hodsService } from '#modules/employees'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as approvalsRepository from './approvals.repository.js'
import type { RequestRow, StepRow } from './approvals.repository.js'
import type { cancelApprovalInput, decideApprovalInput, exportApprovalsInput, listAllPendingInput, overrideApprovalInput } from './approvals.schema.js'
import * as chainsService from './chains/chains.service.js'

// The approval service (the user, 2026-11-20): a feature raises a request about an employee; it follows the chain(s) of
// its kind(s) one step at a time; the final decision goes back to the feature, in the same transaction.
// - A manager / functional manager / HOD step with nobody to decide it (none, the employee themselves, the requester,
//   cannot sign in) is SKIPPED with the reason.
// - A role / access step nobody holds for the employee goes to the FALLBACK approver (the role marked as fallback -
//   seeded "Admin" - covering the employee); when every step was skipped, a fallback step is added: never approved by
//   nobody.
// - If even the fallback approver has nobody, the request is HELD - not approved - until the routing is repaired and it
//   is sent through again ("vacancy is not consent", as the old HRMS). The daily job retries held requests itself.
// - Nobody decides a request about themselves or one they raised.
// - A request about a whole COMPANY (a pay run - payroll stage 5, approved by the user 2026-11-27) has role / access steps
//   only, decided by holders covering the whole company; it has no fallback approver: with nobody to decide a step it is
//   held. Its approvers are paid in the run they approve - the one exception to "nobody decides about themselves".

// --- What a feature gives the service (registerFeature) ---

export type ClosedStatus = 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED'
export type FeatureHandler = {
  // how a request of this feature is called ("Job change")
  label: string
  candidate?: {
    canView: (viewer: CurrentUser, placement: Placement) => boolean
    canCancel: (viewer: CurrentUser, placement: Placement) => boolean
    link: (candidateId: number, request: { id: number; kinds: ApprovalKind[] }) => string
    namedApprover: (candidateId: number, type: ApproverType, id: number | null, db?: DbClient) => Promise<{id:number}|{vacant:string}>
  }
  poolArea?: (kinds: ApprovalKind[]) => AccessArea
  lockSubject?: (employeeId: number, tx: DbClient) => Promise<unknown>
  canDecide?: (viewer: CurrentUser, requestId: number, db?: DbClient) => Promise<boolean>
  // the later steps (numbers) a named approver's approval also signs, inside the deciding transaction - hiring (the user,
  // 2026-12-13): a Reporting Manager / HOD who also holds the HR Head or CEO role approves once
  alsoSigns?: (requestId: number, deciderId: number, tx: DbClient) => Promise<number[]>
  // a check before a step is approved, inside the deciding transaction - throwing refuses the approval (hiring: the HR Head
  // approves the review's documents before the HR Head / CEO step, 2026-12-18)
  beforeApprove?: (requestId: number, stepNo: number, tx: DbClient) => Promise<void>
  beforeSendBack?: (requestId: number, stepNo: number, tx: DbClient) => Promise<void>
  // an override (Super Admin / Master Control) approved these steps (numbers), inside its transaction, before the request
  // moves on or closes - hiring: overriding the HR Head step approves the review's documents too (the user, 2026-12-19)
  onOverrideApproved?: (requestId: number, stepNos: number[], actorId: ActorId, tx: DbClient) => Promise<void>
  // the final decision, inside the deciding transaction - throwing undoes the decision too
  onApproved: (requestId: number, actorId: ActorId, tx: DbClient) => Promise<void>
  onRejected: (requestId: number, actorId: ActorId, tx: DbClient) => Promise<void>
  onCancelled: (requestId: number, actorId: ActorId, tx: DbClient, reason: string | null) => Promise<void>
  // Only features with a real correction/validation path offer Send back. Snapshots are encrypted at the engine boundary.
  timeLimit?: (requestId:number,tx:DbClient) => Promise<{hours:number;onBreach:'WAIT'|'EXPIRE'|'AUTO_REJECT'}>
  revision?: {
    kinds?: ApprovalKind[]
    snapshot: (requestId: number, tx: DbClient) => Promise<unknown>
    correct: (
      requestId: number,
      viewer: CurrentUser,
      input: Record<string, unknown>,
      tx: DbClient,
    ) => Promise<
      | string
      | {
          summary: string
          kinds?: ApprovalKind[]
          target?: { companyId: number | null; plantId: number | null; departmentId: number | null }
        }
    >
  }
  // after the decision is saved (e-mails); a failure here never undoes it
  afterClosed?: (requestId: number, status: ClosedStatus) => Promise<void>
  // who else may see a request (e.g. Employees View covering the employee) and cancel one still waiting
  canView: (viewer: CurrentUser, placement: Placement) => boolean
  canCancel: (viewer: CurrentUser, placement: Placement) => boolean
  // where it is seen in the app, e.g. /employees/RML035384?tab=job
  link: (employeeCode: string) => string
  // a feature whose requests are about a whole company (payroll stage 5): the same, by the company / the request
  company?: {
    canView: (viewer: CurrentUser, companyId: number) => boolean
    canCancel: (viewer: CurrentUser, companyId: number) => boolean
    link: (requestId: number) => Promise<string>
  }
}
const handlers = new Map<ApprovalFeature, FeatureHandler>()

// A feature tells the service how to act on its requests - once, when its service module loads
export function registerFeature(feature: ApprovalFeature, handler: FeatureHandler) {
  handlers.set(feature, handler)
}
function handlerOf(feature: ApprovalFeature) {
  const handler = handlers.get(feature)
  if (!handler) throw new Error(`No approval handler registered for ${feature}`)
  return handler
}

// --- Who decides a step ---

const NAMED: Partial<Record<ApproverType, string>> = { REPORTING_MANAGER: 'reporting manager', FUNCTIONAL_MANAGER: 'functional manager', HOD: 'HOD' }
// named to one person: a manager / functional manager / HOD step, or an escalation to the late approver's manager.
// The Approvals page shows the same in both portals (the user, 2026-12-09 - replaces the split of 2026-11-25), but each
// step is decided where it belongs: a named step - not a role's - by its person in Employee self-service only (the role
// portal lists it with a switch to self-service); a role / access / fallback step with that role active only (self-service
// lists it with the switch to the role).
const NAMED_TYPES: ApproverType[] = ['REPORTING_MANAGER', 'FUNCTIONAL_MANAGER', 'HOD', 'ESCALATION']
const isNamed = (step: Pick<StepRow, 'approverType'>) => NAMED_TYPES.includes(step.approverType)
const HOUR_MS = 60 * 60 * 1000
// a fallback step the service adds itself waits, its approvers reminded every 3 days
const FALLBACK_REMIND_HOURS = 72
// when an opening step must be decided by (none without a time limit)
const dueFrom = (step: Pick<StepRow, 'slaHours'>, from: Date) => (step.slaHours ? new Date(from.getTime() + step.slaHours * HOUR_MS) : null)

// How a step is shown: "Reporting manager", "HR" (a role), "Approve job & salary changes" (an access), "Fallback approver"
export function stepLabel(step: Pick<StepRow, 'approverType' | 'roleName' | 'accessArea'>) {
  switch (step.approverType) {
    case 'REPORTING_MANAGER':
      return 'Reporting manager'
    case 'FUNCTIONAL_MANAGER':
      return 'Functional manager'
    case 'HOD':
      return 'HOD'
    case 'ROLE':
      return step.roleName ?? 'A role (deleted)'
    case 'ACCESS':
      return step.accessArea ? accountsService.areaLabel(step.accessArea) : 'An access'
    case 'FALLBACK':
      return 'Fallback approver'
    case 'ESCALATION':
      return "The late approver's manager"
  }
}

const fullName = employeesService.fullName

// Where the request's employee is - and the second place a move touches: ROLE / ACCESS / FALLBACK approvers cover both.
// None for a request about a whole company (coverOf checks it as the whole company).
function placementsOf(request: RequestRow): Placement[] {
  if (request.candidate) return [{ companyId: request.candidate.companyId, plantId: request.candidate.plantId, departmentId: request.candidate.departmentId }]
  if (!request.employee) return []
  const here = { companyId: request.employee.companyId, plantId: request.employee.plantId, departmentId: request.employee.departmentId }
  if (request.targetCompanyId === null || request.targetPlantId === null) return [here]
  return [here, { companyId: request.targetCompanyId, plantId: request.targetPlantId, departmentId: request.targetDepartmentId }]
}
const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
// The viewer holds the area at this level over what the request is about: the employee's place(s), or one data-access
// row covering the whole company (never stitched together from plant rows)
function covers(viewer: CurrentUser, area: AccessArea, level: 'READ' | 'WRITE', request: RequestRow) {
  if (request.companyId !== null) {
    const found = levelOver(viewer, area, companySlice(request.companyId))
    return found === 'WRITE' || (level === 'READ' && found === 'READ')
  }
  return placementsOf(request).every((where) => hasLevelAt(viewer, area, where, level))
}
// Who the request is about, in words: "Neha Das (RML035384)", or the company "RML · Rashmi Metaliks Limited"
const whoOf = (request: RequestRow) => (request.candidate ? fullName(request.candidate) : request.employee ? `${fullName(request.employee)} (${request.employee.employeeCode})` : `${request.company?.code ?? ''} · ${request.company?.name ?? ''}`)
// The feature lets the viewer see / cancel the request
function featureAllows(viewer: CurrentUser, request: RequestRow, what: 'canView' | 'canCancel') {
  const handler = handlerOf(request.feature)
  if (request.candidate) return !!handler.candidate?.[what](viewer, placementsOf(request)[0]!)
  if (request.companyId !== null) return !!handler.company?.[what](viewer, request.companyId)
  return handler[what](viewer, placementsOf(request)[0]!)
}
// Where the request is seen in the app
async function linkOf(request: RequestRow) {
  const handler = handlerOf(request.feature)
  if (request.candidate) return handler.candidate?.link(request.candidate.id, request) ?? ''
  if (request.companyId !== null) return handler.company ? handler.company.link(request.id) : ''
  return handler.link(request.employee!.employeeCode)
}
// A company request has no fallback approver (the user, 2026-11-27: a payroll is never approved by whoever happens to be
// the fallback) - with nobody to decide a step it is held
const hasFallback = (request: RequestRow) => request.companyId === null && !['SEPARATION', 'EXIT_CLEARANCE', 'HIRING', 'TRAVEL_BUDGET'].includes(request.feature)

// The person a manager / functional manager / HOD step is named to now - or why there is nobody
async function namedApprover(step: StepRow, request: RequestRow, db?: DbClient): Promise<{ id: number } | { vacant: string }> {
  if (request.feature === 'TRAVEL_BUDGET') {
    return step.approverId && (await accountsService.listSignInIds([step.approverId])).has(step.approverId)
      ? { id: step.approverId } : { vacant: 'The named travel reviewer can no longer sign in' }
  }
  if (request.candidate) return handlerOf(request.feature).candidate!.namedApprover(request.candidate.id, step.approverType, step.approverId, db)
  if (request.employeeId === null) return { vacant: 'A request about a whole company has no manager or HOD' }
  return namedPersonOf(step.approverType, request.employeeId, request.requestedById)
}
// (one rule for a request in flight and for the route shown before one is raised - previewRoute)
async function namedPersonOf(approverType: ApproverType, employeeId: number, requestedById: number): Promise<{ id: number } | { vacant: string }> {
  const subject = await employeesService.findApprovalSubject(employeeId)
  const label = NAMED[approverType]!
  const id =
    approverType === 'REPORTING_MANAGER'
      ? subject?.reportingManagerId
      : approverType === 'FUNCTIONAL_MANAGER'
        ? subject?.functionalManagerId
        : subject
          ? await hodsService.hodOf(subject)
          : null
  if (!id) return { vacant: approverType === 'HOD' ? 'The place has no HOD' : `No ${label}` }
  if (id === employeeId) return { vacant: `The employee is their own ${label}` }
  if (id === requestedById) return { vacant: `The ${label} raised the request` }
  if (!(await accountsService.listSignInIds([id])).has(id)) return { vacant: `The ${label} cannot sign in (no login, or has left)` }
  return { id }
}

// Who a request an employee raises about themselves would go to, before it is raised (the user, 2026-12-17 - the form
// says who will approve, as greytHR's "Reviewer"): the steps of its kinds' chain in order, each as it would open - a
// manager / functional manager / HOD step with its person now (through their delegation, when the step allows one), a
// role / access step by its name (or the one holder it is named to). A named step with nobody to decide it is left out,
// as raising skips it; with no step left the fallback approver decides. Null: the kind is switched off (its chain is
// inactive) - raising would be refused. A forecast only: the request is routed for real when it is raised.
export async function previewRoute(input: { kinds: ApprovalKind[]; employeeId: number }) {
  const subject = await employeesService.findApprovalSubject(input.employeeId)
  if (!subject) return null
  let steps: Awaited<ReturnType<typeof chainsService.stepsFor>>
  try {
    steps = await chainsService.stepsFor(input.kinds, subject.companyId)
  } catch (error) {
    if (error instanceof ORPCError && error.code === 'CONFLICT') return null
    throw error
  }
  const route: { who: string; approverId: number | null; delegatedFromId: number | null }[] = []
  for (const step of steps) {
    if (!isNamed(step)) {
      route.push({ who: stepLabel(step), approverId: step.approverId ?? null, delegatedFromId: null })
      continue
    }
    const found = await namedPersonOf(step.approverType, input.employeeId, input.employeeId)
    if ('vacant' in found) continue
    const delegation = step.allowDelegation && !step.seesConfidential ? await delegationsService.routeFor(found.id, subject.companyId, input.employeeId, input.employeeId) : null
    route.push({ who: stepLabel(step), approverId: delegation?.toEmployeeId ?? found.id, delegatedFromId: delegation ? found.id : null })
  }
  if (!route.length) route.push({ who: stepLabel({ approverType: 'FALLBACK', roleName: null, accessArea: null }), approverId: null, delegatedFromId: null })
  const person = await employeesService.lookupPeople(route.flatMap((r) => [r.approverId, r.delegatedFromId]))
  return route.map((r) => ({ who: r.who, approver: person(r.approverId), delegatedFrom: person(r.delegatedFromId) }))
}

// --- The colleagues copied on a request's first e-mail (the user, 2026-12-17 - ApprovalRequestCc) ---

export const MAX_CC = 5
// Who may be copied: up to MAX_CC colleagues still employed, each with an e-mail address on record (work, else personal),
// never the raiser themselves. Refused with the reason - a request is never raised with a copy that cannot be sent.
async function ccContacts(employeeIds: number[], requestedById: number, db?: DbClient) {
  const ids = [...new Set(employeeIds)]
  if (!ids.length) return []
  if (ids.length > MAX_CC) throw new ORPCError('BAD_REQUEST', { message: `At most ${MAX_CC} people can be copied on a request` })
  if (ids.includes(requestedById)) throw new ORPCError('BAD_REQUEST', { message: 'You need not copy yourself - you are told of every step' })
  const contacts = (await employeesService.listMailContacts(ids, db)).filter((c) => c.status === 'ACTIVE' || c.status === 'ON_NOTICE')
  const missing = ids.filter((id) => !contacts.some((c) => c.id === id))
  if (missing.length) {
    const person = await employeesService.lookupPeople(missing)
    throw new ORPCError('BAD_REQUEST', { message: `${missing.map((id) => person(id)?.name ?? 'Someone').join(', ')} cannot be copied - no e-mail address on record, or no longer employed` })
  }
  return contacts
}

// Who is copied on each of these requests, by name - for those who see the request
export async function ccOf(requestIds: number[]) {
  const rows = requestIds.length ? await approvalsRepository.listCcs([...new Set(requestIds)]) : []
  const person = await employeesService.lookupPeople(rows.map((r) => r.employeeId))
  const byRequest = new Map<number, NonNullable<ReturnType<typeof person>>[]>()
  for (const row of rows) {
    const who = person(row.employeeId)
    if (!who) continue
    const list = byRequest.get(row.approvalRequestId)
    if (list) list.push(who)
    else byRequest.set(row.approvalRequestId, [who])
  }
  return byRequest
}

// Who may decide each of these role / access / fallback steps: the holders covering the employee (and the place a move
// goes to), never the employee themselves nor the requester - for a step named to one holder (the user, 2026-11-20),
// only them, while they still qualify
async function poolsOf(items: { step: Pick<StepRow, 'approverType' | 'roleId' | 'accessArea' | 'byFallback' | 'approverId'>; request: RequestRow }[]) {
  const roleIds = [...new Set(items.flatMap(({ step, request }) => step.approverType === 'ROLE' && step.roleId && handlerOf(request.feature).poolArea ? [step.roleId] : []))]
  const authorityRoles = new Map(await Promise.all(roleIds.map(async id => [id, await approvalsRepository.roleDefinition(id)] as const)))
  const lists = await accountsService.listApprovers(
    items.map(({ step, request }) => {
      const placements = placementsOf(request)
      const wholeCompanyId = request.companyId ?? undefined
      if (step.approverType === 'FALLBACK' || step.byFallback) return { fallback: true, placements, wholeCompanyId }
      if (step.approverType === 'ROLE') return { roleId: step.roleId, placements, wholeCompanyId }
      return { area: step.accessArea, placements, wholeCompanyId }
    }),
  )
  return lists.map((ids, n) => {
    const { step, request } = items[n]!
    const area = handlerOf(request.feature).poolArea?.(request.kinds)
    if (area && step.approverType === 'ROLE') {
      const role = step.roleId ? authorityRoles.get(step.roleId) : null
      if (!role || !role.isSuperAdmin && !role.permissions.some(p => p.area === area && p.level === 'WRITE')) return []
    }
    const named = !(step.approverType === 'FALLBACK' || step.byFallback) && step.approverId ? step.approverId : null
    const prior = request.feature === 'HIRING' ? request.steps.filter(s => s.status === 'APPROVED').map(s => s.decidedById) : []
    // hiring: a Reporting Manager / HOD who decides their own step never decides a role step too - but one whose step was
    // skipped decides at their role step (one approval a person, at the highest - 2026-12-18)
    const namedReviewers = request.feature === 'HIRING' ? request.steps.filter(s => isNamed(s) && s.status !== 'SKIPPED').map(s => s.approverId) : []
    return ids.filter((id) => id !== request.employeeId && (id !== request.requestedById || requesterMaySign(request)) && !prior.includes(id) && !namedReviewers.includes(id) && (named === null || id === named))
  })
}

// Resolve opted-in named ownership at read/decision time. Ended/revoked/unavailable delegation restores the original
// owner; a changed manager/HOD must be refreshed by normal routing first. No chained delegation or role-pool transfer.
async function routeOf(request: RequestRow, step: StepRow, db?: DbClient) {
  if (step.status !== 'OPEN' || !step.allowDelegation || step.seesConfidential || !['REPORTING_MANAGER', 'FUNCTIONAL_MANAGER', 'HOD'].includes(step.approverType) || request.employeeId === null || !step.approverId) return { approverId: step.approverId, delegation: null }
  const current = await namedApprover(step, request, db)
  if (!('id' in current) || current.id !== step.approverId) return { approverId: null, delegation: null }
  const delegation = await delegationsService.routeFor(step.approverId, request.employee!.companyId, request.employeeId, request.requestedById, db)
  return { approverId: delegation?.toEmployeeId ?? step.approverId, delegation }
}

// The viewer in Employee self-service - no role - to tell whether a named step waits for them there (2026-12-09)
const asPerson = (viewer: CurrentUser): CurrentUser => ({ ...viewer, activeRoleId: null, activeRoleIsFallback: false, isSuperAdmin: false, roles: [], access: {}, grants: [] })

async function overrideAuthority(viewer: CurrentUser) {
  if (viewer.mustChangePassword || viewer.isFormerEmployee) return { isMaster: false, isSuperAdmin: false, allowed: false }
  const isMaster = await accountsService.canUseMasterControl(viewer)
  const isSuperAdmin = viewer.isSuperAdmin
  return { isMaster, isSuperAdmin, allowed: isMaster || isSuperAdmin }
}
// Super Admin (active) or verified Master Control - also who may edit an approved vacancy a candidate uses (2026-12-18)
export async function hasOverrideAuthority(viewer: CurrentUser) { return (await overrideAuthority(viewer)).allowed }
const blocksOwnOverride = (authority: Awaited<ReturnType<typeof overrideAuthority>>, isOwn: boolean) =>
  authority.allowed && isOwn && !authority.isMaster

const isOwnRequest = (viewer: CurrentUser, request: Pick<RequestRow, 'employeeId' | 'requestedById'>) =>
  request.employeeId === viewer.employeeId || request.requestedById === viewer.employeeId

async function overriddenFor(request: RequestRow, step: StepRow, db: DbClient): Promise<number | null> {
  if (step.status === 'OPEN' && isNamed(step)) return (await routeOf(request, step, db)).approverId ?? step.approverId ?? null
  if (isNamed(step)) {
    const found = await namedApprover(step, request, db)
    return 'id' in found ? found.id : (step.approverId ?? null)
  }
  return step.approverId ?? null
}

// Hiring: the person who sends a hiring review may be in its chain and decides their step like anyone - the named
// Reporting Manager / HOD in Employee self-service (the user, 2026-12-11: a hiring manager hires under themselves), and
// since 2026-12-13 (the user: "allow the person to send the review even though they are in approval chain") the HR Head /
// CEO role step too, with that role active (poolsOf keeps them in its pool)
const requesterMaySign = (request: Pick<RequestRow, 'feature'>) => request.feature === 'HIRING'

// The viewer may decide this open step - here, as they are now (a named step only in Employee self-service)
async function mayDecide(viewer: CurrentUser, request: RequestRow, step: StepRow, db?: DbClient) {
  if (viewer.employeeId === request.employeeId || (viewer.employeeId === request.requestedById && !requesterMaySign(request))) return false
  if (handlerOf(request.feature).canDecide && !await handlerOf(request.feature).canDecide!(viewer, request.id, db)) return false
  if (isNamed(step)) return inSelfService(viewer) && (await routeOf(request, step, db)).approverId === viewer.employeeId
  if (!activeRoleCoversStep(viewer, request, step)) return false
  const [pool] = await poolsOf([{ step, request }])
  return pool!.includes(viewer.employeeId)
}

export async function mayReviewFeatureStep(viewer: CurrentUser, requestId: number, stepId: number, tx?: DbClient) {
  const request = await approvalsRepository.findRequest(requestId, tx)
  const step = request?.steps.find(step => step.id === stepId && step.status === 'OPEN')
  return !!request && request.status === 'PENDING' && !!step && mayDecide(viewer, request, step, tx)
}

function activeRoleCoversStep(viewer: CurrentUser, request: RequestRow, step: StepRow) {
  if (isNamed(step)) return true
  if (step.approverType === 'FALLBACK' || step.byFallback) return !!viewer.activeRoleIsFallback
  if (step.approverType === 'ROLE') return step.roleId === viewer.activeRoleId
  return !!step.accessArea && covers(viewer, step.accessArea, 'WRITE', request)
}

// The roles with which the viewer could decide this open role / access / fallback step (the active one too, if it fits) -
// each held role on its own (`asRoles`: accountsService.asEachRole), never combined. Empty for a named step. `inPool`: the
// viewer is in the step's pool (poolsOf - which already leaves out the employee, the requester and earlier deciders).
async function switchRolesFor(asRoles: CurrentUser[], request: RequestRow, step: StepRow, inPool: boolean, db?: DbClient) {
  if (isNamed(step) || !inPool) return []
  const canDecide = handlerOf(request.feature).canDecide
  const fits = await Promise.all(asRoles.map(async (asRole) =>
    asRole.activeRoleId !== null && activeRoleCoversStep(asRole, request, step) && (!canDecide || (await canDecide(asRole, request.id, db)))))
  return asRoles.filter((_, n) => fits[n]).map((asRole) => asRole.availableRoles.find((r) => r.id === asRole.activeRoleId)!)
}

// Where else the viewer decides this open step (2026-12-09): `selfService` - a named step of theirs, opened with a role
// active; `roles` - a role step, with these of their other roles. Both empty / false when it is decided here or not theirs.
async function decideElsewhere(viewer: CurrentUser, request: RequestRow, step: StepRow, db?: DbClient) {
  const none = { selfService: false, roles: [] as { id: number; name: string }[] }
  if (request.status !== 'PENDING' || request.heldAt || (await mayDecide(viewer, request, step, db))) return none
  if (isNamed(step)) return { ...none, selfService: !inSelfService(viewer) && (await mayDecide(asPerson(viewer), request, step, db)) }
  if (!viewer.availableRoles.length) return none
  const [pool] = await poolsOf([{ step, request }])
  const roles = await switchRolesFor(await accountsService.asEachRole(viewer), request, step, pool!.includes(viewer.employeeId), db)
  return { ...none, roles: roles.filter((r) => r.id !== viewer.activeRoleId) }
}

// Refuses deciding (or returning) a step that is not the viewer's here - saying where it is theirs (2026-12-09): their
// named step with a role active -> "Switch to Employee self-service" (selfServiceOnly); a role step another of their
// roles decides -> "Switch to <role>" with data.switchTo
async function refuseHere(viewer: CurrentUser, request: RequestRow, step: StepRow, message: string, db?: DbClient): Promise<never> {
  const where = await decideElsewhere(viewer, request, step, db)
  if (where.selfService) throw new ORPCError('FORBIDDEN', { message: 'Switch to Employee self-service to decide this step - it is yours as a person, not a role', data: { selfServiceOnly: true } })
  if (where.roles.length) throw new ORPCError('FORBIDDEN', { message: `Switch to ${where.roles.map((r) => r.name).join(' or ')} to decide this step`, data: { switchTo: where.roles } })
  throw new ORPCError('FORBIDDEN', { message })
}

// The open step waits for the viewer in the other portal: they may read it here too, to know it waits for them - never its
// confidential part, which needs it opened where it is decided
async function waitsElsewhere(viewer: CurrentUser, request: RequestRow, db?: DbClient) {
  const step = request.steps.find((s) => s.status === 'OPEN')
  if (!step) return false
  const where = await decideElsewhere(viewer, request, step, db)
  return where.selfService || where.roles.length > 0
}

// --- Moving a request along ---

type Outcome = { opened?: number; closed?: ClosedStatus; held?: string }

// Opens a role / access / fallback step - or, when nobody can decide it, holds the request
async function openPoolStep(request: RequestRow, step: StepRow, actorId: ActorId, tx: DbClient, why?: string): Promise<Outcome> {
  const now = new Date()
  let byFallback = step.byFallback || step.approverType === 'FALLBACK'
  let note = why ?? step.note
  let [pool] = await poolsOf([{ step: { ...step, byFallback }, request }])
  if (!pool!.length && !byFallback && !hasFallback(request)) {
    const reason = `Nobody holds "${stepLabel(step)}" over this request’s placement - configure an eligible role holder; this request has no fallback approver`
    await approvalsRepository.updateRequest(request.id, { heldAt: now, heldById: actorId, heldReason: reason }, actorId, tx)
    return { held: reason }
  }
  if (!pool!.length && !byFallback) {
    byFallback = true
    const named = step.approverId ? (await employeesService.lookupPeople([step.approverId], tx))(step.approverId) : null
    note = named
      ? `${named.name} cannot decide "${stepLabel(step)}" for this employee (left, no login, or their role / data access changed) - the fallback approver decides it`
      : `Nobody holds "${stepLabel(step)}" for this employee - the fallback approver decides it`
    ;[pool] = await poolsOf([{ step: { ...step, byFallback }, request }])
  }
  if (!pool!.length) {
    const reason = `Nobody can decide step ${step.stepNo} (${stepLabel(step)}) - not even the fallback approver covers this employee`
    await approvalsRepository.updateStep(step.id, { byFallback, note }, actorId, tx)
    await approvalsRepository.updateRequest(request.id, { heldAt: now, heldById: actorId, heldReason: reason }, actorId, tx)
    return { held: reason }
  }
  await approvalsRepository.updateStep(step.id, { status: 'OPEN', byFallback, note, openedAt: now, openedById: actorId, dueAt: dueFrom(step, now) }, actorId, tx)
  return { opened: step.id }
}

// An escalation whose manager cannot sign in any more becomes a fallback step (no time limit of its own). `asRead`: only
// if the step is still as read then (the daily job) - nothing changes ({}) when it was decided or moved on meanwhile
async function toFallback(request: RequestRow, step: StepRow, actorId: ActorId, tx: DbClient, asRead = false): Promise<Outcome> {
  // back to waiting first: if even the fallback approver has nobody, the request is held at this step and a retry finds it
  const fallback = { approverType: 'FALLBACK' as const, approverId: null, slaHours: FALLBACK_REMIND_HOURS, onBreach: 'WAIT' as const, dueAt: null, status: 'WAITING' as const, openedAt: null, openedById: null }
  if (asRead) {
    if (!(await approvalsRepository.updateStepIfAsRead(step.id, { status: step.status, approverId: step.approverId }, fallback, actorId, tx))) return {}
  } else await approvalsRepository.updateStep(step.id, fallback, actorId, tx)
  return openPoolStep(request, { ...step, ...fallback }, actorId, tx, 'The manager it was escalated to cannot decide it - the fallback approver decides it')
}

// Opens the next step someone can decide - skipping the vacant manager / HOD steps; with no step left, approves the
// request if someone approved it, else adds the fallback step
async function advance(requestId: number, actorId: ActorId, tx: DbClient): Promise<Outcome> {
  const request = (await approvalsRepository.findRequest(requestId, tx))!
  const now = new Date()
  for (const step of request.steps.filter((s) => s.status === 'WAITING')) {
    // an escalation waiting (it was held): its manager if they can still sign in, else the fallback approver
    if (step.approverType === 'ESCALATION') {
      if (step.approverId && (await accountsService.listSignInIds([step.approverId])).has(step.approverId)) {
        await approvalsRepository.updateStep(step.id, { status: 'OPEN', openedAt: now, openedById: actorId, dueAt: dueFrom(step, now) }, actorId, tx)
        return { opened: step.id }
      }
      return toFallback(request, step, actorId, tx)
    }
    if (!isNamed(step)) return openPoolStep(request, step, actorId, tx)
    const found = await namedApprover(step, request, tx)
    if ('vacant' in found) {
      if (['SEPARATION', 'HIRING', 'TRAVEL_BUDGET'].includes(request.feature)) { await approvalsRepository.updateRequest(request.id, { heldAt: now, heldById: actorId, heldReason: found.vacant }, actorId, tx); return { held: found.vacant } }
      await approvalsRepository.updateStep(step.id, { status: 'SKIPPED', note: found.vacant }, actorId, tx)
      continue
    }
    await approvalsRepository.updateStep(step.id, { status: 'OPEN', approverId: found.id, openedAt: now, openedById: actorId, dueAt: dueFrom(step, now) }, actorId, tx)
    return { opened: step.id }
  }
  if (request.steps.some((s) => s.status === 'APPROVED')) {
    await approvalsRepository.updateRequest(request.id, { status: 'APPROVED', closedAt: now, closedById: actorId }, actorId, tx)
    await handlerOf(request.feature).onApproved(request.id, actorId, tx)
    return { closed: 'APPROVED' }
  }
  // every step was skipped - nobody has approved it: the fallback approver decides (and sees what any step would have);
  // a company request is held instead (it has no fallback approver)
  if (!hasFallback(request)) {
    const reason = request.steps.length ? 'Every step was skipped - nobody has approved it' : 'The chain has no step'
    await approvalsRepository.updateRequest(request.id, { heldAt: now, heldById: actorId, heldReason: reason }, actorId, tx)
    return { held: reason }
  }
  const stepNo = (request.steps.at(-1)?.stepNo ?? 0) + 1
  const seesConfidential = request.steps.length === 0 || request.steps.some((s) => s.seesConfidential)
  await approvalsRepository.addStep(
    request.id,
    { stepNo, approverType: 'FALLBACK', roleId: null, roleName: null, accessArea: null, seesConfidential, slaHours: request.feature === 'OVERTIME' ? request.steps[0]!.slaHours : FALLBACK_REMIND_HOURS, onBreach: request.feature === 'OVERTIME' ? request.steps[0]!.onBreach : 'WAIT', escalateRoleId: null, escalateRoleName: null },
    actorId,
    tx,
  )
  const again = (await approvalsRepository.findRequest(request.id, tx))!
  return openPoolStep(again, again.steps.at(-1)!, actorId, tx, request.steps.length ? 'Every step was skipped - nobody has approved it yet' : 'The chain has no step')
}

function validateExitChain(feature: ApprovalFeature, kinds: ApprovalKind[], steps: Awaited<ReturnType<typeof chainsService.stepsFor>>) {
  if (feature === 'SEPARATION' && kinds.includes('SEPARATION')) {
    if (steps.length !== 3 || steps[0]?.approverType !== 'REPORTING_MANAGER' || steps[1]?.approverType !== 'HOD' || !['ROLE', 'ACCESS'].includes(steps[2]?.approverType ?? '') || steps[2]?.approverType === 'ACCESS' && steps[2].accessArea !== 'EXIT_MANAGEMENT') throw new ORPCError('CONFLICT', { message: 'Configure resignation approval as Reporting manager → HOD → an authorised HR role (or Exit management Edit)' })
  }
  if (['SEPARATION', 'EXIT_CLEARANCE'].includes(feature) && steps.some(s => s.onBreach !== 'WAIT')) throw new ORPCError('BAD_REQUEST', { message: 'Exit signatures require a person: use Wait for overdue steps, not automatic decisions' })
}

async function assertExitAuthority(feature: ApprovalFeature, kinds: ApprovalKind[], steps: Awaited<ReturnType<typeof chainsService.stepsFor>>, tx: DbClient) {
  if (feature !== 'SEPARATION' && feature !== 'EXIT_CLEARANCE') return
  const area = feature === 'EXIT_CLEARANCE' ? 'EXIT_CLEARANCE' : kinds.includes('TERMINATION') ? 'EXIT_TERMINATIONS' : 'EXIT_MANAGEMENT'
  const authority = kinds.includes('SEPARATION') ? steps.slice(2) : steps
  if (authority.some(s => !['ROLE', 'ACCESS'].includes(s.approverType) || s.approverType === 'ACCESS' && s.accessArea !== area)) throw new ORPCError('CONFLICT', { message: `Configure the approval authority with ${area.toLowerCase().replaceAll('_', ' ')} Edit roles` })
  for (const s of authority) if (s.approverType === 'ROLE') {
    const role = s.roleId ? await approvalsRepository.roleDefinition(s.roleId, tx) : null
    if (!role || !role.isSuperAdmin && !role.permissions.some(p => p.area === area && p.level === 'WRITE')) throw new ORPCError('CONFLICT', { message: `The configured role needs ${area.toLowerCase().replaceAll('_', ' ')} Edit` })
  }
}

// --- For features ---

// Travel role holders are named, like the EMS route. HRMS rechecks their active role and legal data
// scope when they decide. Freeze the reporting pair in the round and ask any one person only once.
async function seaTravelRole(companyId: number) {
  try {
    const steps = await chainsService.stepsFor(['TRAVEL_BUDGET_SEA'], companyId)
    const manager = steps.findIndex(step => step.approverType === 'REPORTING_MANAGER')
    const regional = manager > 0 ? steps[manager - 1] : undefined
    return regional?.approverType === 'ROLE' && regional.roleId ? regional : null
  } catch (error) {
    if (error instanceof ORPCError && error.code === 'CONFLICT') return null
    throw error
  }
}

export async function isSeaTravelReviewer(employeeId: number, companyId: number) {
  return (await seaTravelRole(companyId))?.approverId === employeeId
}

export async function seaTravelCompanyIds(viewer: CurrentUser) {
  const companies = await companiesService.listCompanies()
  const eligible = await Promise.all(companies.map(async company => {
    const step = await seaTravelRole(company.id)
    return step?.approverId === viewer.employeeId && (!viewer.activeRoleId || viewer.activeRoleId === step.roleId)
      ? { companyId: company.id, roleId: step.roleId } : null
  }))
  const matched = eligible.filter(row => row !== null)
  const pools = await accountsService.listApprovers(matched.map(row => ({ roleId: row.roleId, wholeCompanyId: row.companyId, placements: [] })))
  return matched.filter((_row, index) => pools[index]?.includes(viewer.employeeId)).map(row => row.companyId)
}

async function prepareTravelSteps(steps: chainsService.ChainStep[], kind: ApprovalKind, employeeId: number, companyId: number, tx: DbClient) {
  const company = await companiesService.getCompany(companyId, tx)
  const requireAudit = company.name.trim().toLowerCase() === 'reach dredging limited'
  if (!chainsService.validTravelBudgetSteps(kind, company.name, steps)) {
    throw new ORPCError('CONFLICT', { message: 'Configure the EMS travel budget approval order in Approval rules. Every travel role step needs a named holder.' })
  }
  const people = await Promise.all(steps.map(async step => isNamed(step)
    ? namedPersonOf(step.approverType, employeeId, employeeId)
    : { id: step.approverId! }))
  if (requireAudit) {
    const auditor = people[0]
    if (!auditor || !('id' in auditor) || auditor.id === employeeId || people.slice(1).some(person => 'id' in person && person.id === auditor.id)) {
      throw new ORPCError('CONFLICT', { message: 'Reach Dredging requires an independent Auditor as its first reviewer.' })
    }
  }
  const seen = new Set<number>()
  const prepared = steps.map((step, i) => {
    const person = people[i]!
    const reason = 'vacant' in person ? person.vacant : person.id === employeeId
      ? 'The requester is the configured reviewer' : seen.has(person.id) ? 'Already requested at an earlier step' : null
    if ('id' in person) seen.add(person.id)
    return { ...step, approverId: 'id' in person ? person.id : null, allowDelegation: false,
      slaHours: null, onBreach: 'WAIT' as const, escalateRoleId: null, escalateRoleName: null,
      ...(reason && { status: 'SKIPPED' as const, note: reason }),
    }
  })
  const isTravelAdmin = steps.at(-1)?.approverId === employeeId
  return { steps: prepared, autoApprove: isTravelAdmin && prepared.every(step => step.status === 'SKIPPED') }
}

async function completeTravelAutoApproval(id: number, tx: DbClient): Promise<Outcome> {
  await approvalsRepository.updateRequest(id, { status: 'APPROVED', closedAt: new Date(), closedById: SYSTEM_ACTOR }, SYSTEM_ACTOR, tx)
  return { closed: 'APPROVED' }
}

// Raises a request inside the feature's transaction (the feature saves its own record with the id). Steps: per kind the
// company's own chain or the shared one, merged. Send the notices after the transaction (sendNotices).
export async function raiseRequest(
  input: { feature: ApprovalFeature; kinds: ApprovalKind[]; requestedById: number; summary: string; timeLimit?: {hours:number;onBreach:'WAIT'|'EXPIRE'|'AUTO_REJECT'}; roleId?: number; submissionSnapshot?: unknown; target?: Placement | null ; namedApprovers?: { managerId: number; hodId: number; hrHeadId?: number | null; ceoId?: number | null; /* steps skipped when raised, by step number, with why (hiring: one approval a person, at the highest step - 2026-12-18) */ skipped?: Record<number, string> }; /* the colleagues to copy on its first e-mail (employee ids, at most MAX_CC - 2026-12-17) */ cc?: number[] } & ({ employeeId: number; companyId?: never; candidateId?: never } | { companyId: number; employeeId?: never; candidateId?: never } | { candidateId: number; employeeId?: never; companyId?: never }),
  tx: DbClient,
) {
  if (input.candidateId !== undefined && input.feature !== 'HIRING' || input.feature === 'HIRING' && (input.candidateId === undefined || !input.namedApprovers)) throw new ORPCError('BAD_REQUEST', {message:'Hiring requires a candidate and its validated named reviewers.'})
  let companyId: number
  if (input.candidateId !== undefined) {
    const subject = await approvalsRepository.findCandidateSubject(input.candidateId, tx)
    if (!subject) throw new ORPCError('NOT_FOUND', { message: 'Candidate not found' })
    companyId = subject.companyId
  } else if (input.employeeId !== undefined) {
    const subject = await employeesService.findApprovalSubject(input.employeeId, tx)
    if (!subject) throw new ORPCError('NOT_FOUND', { message: `No employee found with id ${input.employeeId}` })
    companyId = subject.companyId
  } else companyId = input.companyId
  const configured = input.roleId !== undefined
    ? input.feature === 'EXIT_CLEARANCE' ? await clearanceRoleSteps(input.roleId, tx) : []
    : input.feature === 'HIRING' ? await hiringChain(companyId) : await chainsService.stepsFor(input.kinds, companyId)
  const travel = input.feature === 'TRAVEL_BUDGET' && input.employeeId !== undefined
    ? await prepareTravelSteps(configured, input.kinds[0]!, input.employeeId, companyId, tx) : null
  const steps = travel?.steps ?? configured
  validateExitChain(input.feature, input.kinds, steps)
  await assertExitAuthority(input.feature, input.kinds, steps, tx)
  const cc = input.cc?.length ? await ccContacts(input.cc, input.requestedById, tx) : []
  // a request about a whole company needs its chain: it has no fallback approver (the user, 2026-11-27)
  if ((input.employeeId === undefined || ['OVERTIME', 'SEPARATION', 'EXIT_CLEARANCE', 'TRAVEL_BUDGET'].includes(input.feature)) && !steps.length) {
    throw new ORPCError('CONFLICT', { message: `Set up the ${input.kinds.map((kind) => chainsService.KIND_INFO[kind].label.toLowerCase()).join(' + ')} approval chain first (Approvals › Approval rules)` })
  }
  const { id } = await approvalsRepository.createRequest(
    {
      feature: input.feature,
      kinds: input.kinds,
      candidateId: input.candidateId ?? null,
      employeeId: input.employeeId ?? null,
      companyId: input.companyId ?? null,
      requestedById: input.requestedById,
      summary: input.summary,
      targetCompanyId: input.target?.companyId ?? null,
      targetPlantId: input.target?.plantId ?? null,
      targetDepartmentId: input.target?.departmentId ?? null,
      steps: steps.map((step, index) => {
        const named = input.namedApprovers
        const approverId = !named ? step.approverId : [named.managerId, named.hodId, named.hrHeadId ?? step.approverId, named.ceoId ?? step.approverId][index] ?? step.approverId
        const skipped = named?.skipped?.[index + 1]
        return { ...step, stepNo: index + 1, approverId, ...(skipped && { status: 'SKIPPED' as const, note: skipped }), ...(input.timeLimit && {slaHours:input.timeLimit.hours,onBreach:input.timeLimit.onBreach}) }
      }),
    },
    input.requestedById,
    tx,
  )
  if (input.submissionSnapshot !== undefined) await approvalsRepository.saveSubmission(id, 1, input.summary, encrypt(JSON.stringify(input.submissionSnapshot)), input.requestedById, tx)
  if (cc.length) await approvalsRepository.addCcs(id, cc.map((c) => c.id), input.requestedById, tx)
  const outcome = travel?.autoApprove ? await completeTravelAutoApproval(id, tx) : await advance(id, input.requestedById, tx)
  return { id, outcome }
}

// Cancels a request still waiting, from a feature's own step (e.g. the employee left) - inside its transaction
export async function cancelRequest(requestId: number, reason: string, actorId: ActorId, tx: DbClient) {
  const request = await approvalsRepository.findRequest(requestId, tx)
  if (!request || !['PENDING', 'SENT_BACK'].includes(request.status)) return false
  return closeAsCancelled(request, reason, actorId, tx)
}

// Cancels the request if it is still waiting (false: it was decided or cancelled in the meantime - nothing is written)
async function closeAsCancelled(request: RequestRow, reason: string | null, actorId: ActorId, tx: DbClient) {
  const closed = await approvalsRepository.closeRequestIfPending(
    request.id,
    { status: 'CANCELLED', closedAt: new Date(), closedById: actorId, cancelReason: reason, heldAt: null, heldById: null, heldReason: null },
    actorId,
    tx,
  )
  if (!closed) return false
  await approvalsRepository.cancelOpenSteps(request.id, actorId, tx)
  await handlerOf(request.feature).onCancelled(request.id, actorId, tx, reason)
  return true
}


// Whether the viewer sees the confidential part of a request (e.g. the proposed salary): they may decide now a step set
// to see it
export async function seesConfidential(viewer: CurrentUser, requestId: number) {
  const request = await approvalsRepository.findRequest(requestId)
  return request ? confidentialFor(viewer, request) : false
}
// Only while approving (the user, 2026-11-21 - P2): the step set to see it is open and the viewer may decide it. Once they
// have decided, the figures are hidden again (unless their own salary access shows them) - before, an approver kept seeing
// the salary for good, also once in force.
async function confidentialFor(viewer: CurrentUser, request: RequestRow) {
  for (const step of request.steps.filter((s) => s.seesConfidential)) {
    if (step.status === 'OPEN' && (await mayDecide(viewer, request, step))) return true
  }
  if (request.status === 'PENDING' && request.steps.some((s) => s.seesConfidential)) {
    const authority = await overrideAuthority(viewer)
    if (authority.allowed) return true
  }
  return false
}

// What a request is, in words: its kinds ("Salary revision", "Job / position change + Salary revision") - not the
// feature's name, which called a salary revision a "Job change" (2026-11-21 - P3)
const labelOf = (request: Pick<RequestRow, 'kinds'>) => request.kinds.map((kind) => chainsService.KIND_INFO[kind].label).join(' + ')

// Past its time limit, still waiting
const isLate = (step: Pick<StepRow, 'status' | 'dueAt'>) => step.status === 'OPEN' && !!step.dueAt && step.dueAt.getTime() <= Date.now()

// Where a request stands, as a feature shows it ("Waiting - step 2 of 3: HR")
export async function statusOf(requestIds: number[]) {
  const rows = await approvalsRepository.findRequests([...new Set(requestIds)])
  const routes = await Promise.all(rows.map(r => { const open = r.steps.find(s => s.status === 'OPEN'); return open ? routeOf(r, open) : null }))
  const named = await employeesService.lookupPeople([...rows.flatMap((r) => r.steps.map((s) => s.approverId)), ...routes.flatMap(r => [r?.approverId, r?.delegation?.fromEmployeeId])])
  return new Map(
    rows.flatMap((r, index) => {
      const open = r.steps.find((s) => s.status === 'OPEN')
      return [[r.id, { status: r.status, held: r.heldReason, raisedAt: r.createdAt, requestedById: r.requestedById, closedAt: r.closedAt, closedById: r.closedById, step: open ? { stepNo: open.stepNo, of: r.steps.length, who: stepLabel(open), approver: named(routes[index]?.approverId), delegatedFrom: named(routes[index]?.delegation?.fromEmployeeId), byFallback: open.byFallback, late: isLate(open) } : null }] as const]
    }),
  )
}

// --- Notices (after the transaction - an e-mail never undoes a decision) ---

// `portal`: where the link opens the Approvals page - Employee self-service for a step named to them and one's own request,
// the role portal for a role / access / fallback step, repairing routing and a request raised for someone else (2026-11-25)
// `kind`: the notice and the request's feature - each has a switch of its own on the E-mail settings page (2026-12-22)
async function mail(kind: MailKind, to: { email: string | null; name: string } | null | undefined, subject: string, lines: string[], portal: 'ess' | 'manage', cc?: string[]) {
  if (!to?.email) return
  await sendMail({ kind, to: to.email, ...(cc?.length && { cc }), subject, text: [`Dear ${to.name},`, '', ...lines.filter(Boolean), '', `Approvals: ${env.APP_URL}/${portal}/approvals`].join('\n') }).catch((error: unknown) =>
    console.error('[mail] approval e-mail failed:', error),
  )
}

// `cc`: copied on ONE of the e-mails - the first (a role step has several approvers, each with an e-mail of their own:
// a copy on each would reach the copied people several times); an approver is never copied on their own e-mail
async function mailApprovers(notice: Extract<ApprovalNotice, 'APPROVAL_TO_APPROVE' | 'APPROVAL_REMINDER'>, request: RequestRow, step: StepRow, subject: string, lines: string[], cc: string[] = []) {
  const recipient = isNamed(step) ? (await routeOf(request, step)).approverId : null
  const ids = isNamed(step) ? (recipient ? [recipient] : []) : (await poolsOf([{ step, request }]))[0]!
  const people = await employeesService.listMailContacts(ids)
  const copies = cc.filter((address) => !people.some((p) => p.email === address))
  for (const [n, person] of people.entries()) await mail(`${notice}:${request.feature}`, person, subject, lines, isNamed(step) ? 'ess' : 'manage', n === 0 ? copies : undefined)
}

// After a step of a request: the e-mails, then the feature's own step once it is closed (e.g. a job change whose day has
// come is applied) - both waited for (the background jobs)
export async function sendNotices(requestId: number, outcome: Outcome) {
  await mailNotices(requestId, outcome)
  await afterClose(requestId, outcome)
}

// The same for a person's own action (raise, decide, cancel, repair): the feature's step is waited for (the approver sees
// the change in force), the e-mails are not - so the screen answers at once; a failed e-mail is logged and kept in the
// outbox for the worker to send again (2026-11-21: raising a change waited ~4 s for the approver's e-mail)
// `raised`: the request was raised just now - its first "to approve" e-mail is the one the colleagues its raiser named are
// copied on (the user, 2026-12-17: only when sent - never a later step, a resubmission or the result)
export async function finishAndNotify(requestId: number, outcome: Outcome, options?: { raised?: boolean }) {
  await afterClose(requestId, outcome)
  void mailNotices(requestId, outcome, options).catch((error: unknown) => console.error('[approvals] notices not sent:', error))
}

async function afterClose(requestId: number, outcome: Outcome) {
  if (!outcome.closed) return
  const request = await approvalsRepository.findRequest(requestId)
  if (!request) return
  await handlerOf(request.feature).afterClosed?.(request.id, outcome.closed).catch((error: unknown) => console.error('[approvals] after-close failed:', error))
}

async function mailNotices(requestId: number, outcome: Outcome, options?: { raised?: boolean }) {
  const request = await approvalsRepository.findRequest(requestId)
  if (!request) return
  // the colleagues copied on the first e-mail of a request raised just now
  const copied = options?.raised && outcome.opened ? await employeesService.listMailContacts((await approvalsRepository.listCcs([request.id])).map((c) => c.employeeId)) : []
  const who = whoOf(request)
  const about = `${labelOf(request)} of ${who}: ${request.summary}`
  // the requester follows their own request in self-service, one raised for someone else in the role portal
  const requesterPortal = request.employeeId === request.requestedById ? 'ess' : 'manage'
  try {
    if (outcome.opened) {
      const step = request.steps.find((s) => s.id === outcome.opened)!
      await mailApprovers(
        'APPROVAL_TO_APPROVE',
        request,
        step,
        `To approve: ${labelOf(request).toLowerCase()} of ${who}`,
        [
          about,
          step.byFallback ? `You decide it as the fallback approver - ${step.note}` : '',
          'Please approve or reject it on the Approvals page.',
          copied.length ? `Copied for information at the request of ${who}: ${copied.map((c) => c.name).join(', ')}.` : '',
        ],
        copied.map((c) => c.email),
      )
    }
    if (outcome.held) {
      const requester = await employeesService.findMailContact(request.requestedById)
      // (a company request: everyone who edits approval chains - it is not about a person)
      const repairers = await accountsService.mailRecipients('APPROVAL_CHAINS', 'WRITE', placementsOf(request)[0])
      for (const person of [requester, ...repairers]) {
        await mail(`APPROVAL_HELD:${request.feature}`, person, `Held: ${labelOf(request).toLowerCase()} of ${who}`, [about, `It is held - not approved: ${outcome.held}.`, 'Repair the approval routing (give the role, appoint the HOD, change the chain), then send it through again from the held list.'], person === requester ? requesterPortal : 'manage')
      }
    }
    if (outcome.closed === 'APPROVED' || outcome.closed === 'REJECTED' || outcome.closed === 'EXPIRED') {
      const rejected = request.steps.find((s) => s.status === 'REJECTED')
      const word = { APPROVED: 'Approved', REJECTED: 'Rejected', EXPIRED: 'Expired' }[outcome.closed]
      await mail(`APPROVAL_RESULT:${request.feature}`, await employeesService.findMailContact(request.requestedById), `${word}: ${labelOf(request).toLowerCase()} of ${who}`, [
        about,
        outcome.closed === 'APPROVED'
          ? 'It is approved.'
          : outcome.closed === 'EXPIRED'
            ? `It expired: ${request.cancelReason ?? 'not decided in time'}.`
            : `It was rejected (${stepLabel(rejected!)}): ${rejected?.comment ?? ''}`,
      ], requesterPortal)
    }
  } catch (error) {
    console.error('[approvals] notice failed:', error)
  }
}

// --- The API ---

// The viewer may see the request: they raised it, decided or are named to a step, may decide the open step, may repair
// it while held (Approval chains Edit covering the employee) - or the feature lets them (e.g. Employees View)
async function canSee(viewer: CurrentUser, request: RequestRow) {
  if (request.requestedById === viewer.employeeId) return true
  // a named approver sees it once their step is reached (opened), never before (the user, 2026-12-18 - hiring names all
  // four reviewers when the review is sent); who decided a step always sees it
  if ([...request.historySteps, ...request.steps].some((s) => s.decidedById === viewer.employeeId || (s.approverId === viewer.employeeId && s.openedAt !== null) || s.delegatedFromId === viewer.employeeId)) return true
  if (request.status === 'PENDING' && (await overrideAuthority(viewer)).allowed) return true
  if (request.heldAt && covers(viewer, 'APPROVAL_CHAINS', 'WRITE', request)) return true
  if (featureAllows(viewer, request, 'canView')) return true
  const open = request.steps.find((s) => s.status === 'OPEN')
  return open ? mayDecide(viewer, request, open) : false
}

// Whether the viewer may see the request (a feature shows its record to the request's people)
export async function canSeeRequest(viewer: CurrentUser, requestId: number) {
  const request = await approvalsRepository.findRequest(requestId)
  return request ? canSee(viewer, request) : false
}

async function getVisible(viewer: CurrentUser, id: number, db?: DbClient) {
  const request = await approvalsRepository.findRequest(id, db)
  // the Approvals page also opens a step to whoever decides it in the other portal (2026-12-09) - only here, never through
  // canSeeRequest, which features use to show their own records
  if (!request || !((await canSee(viewer, request)) || (await waitsElsewhere(viewer, request, db)))) throw new ORPCError('NOT_FOUND', { message: `No approval request found with id ${id}` })
  return request
}

// One request with its whole trail: who was to decide each step, what they decided, when and why
export async function getRequest(viewer: CurrentUser, id: number) {
  const request = await getVisible(viewer, id)
  const open = request.steps.find((s) => s.status === 'OPEN')
  const route = open ? await routeOf(request, open) : null
  const canDecide = request.status === 'PENDING' && !!open && (await mayDecide(viewer, request, open))
  // where else the viewer decides it (2026-12-09): Employee self-service for their named step, or another of their roles
  const elsewhere = open ? await decideElsewhere(viewer, request, open) : { selfService: false, roles: [] }
  const correctable = request.feature !== 'HIRING' && request.status === 'SENT_BACK' && request.requestedById === viewer.employeeId && !!handlerOf(request.feature).revision && (!handlerOf(request.feature).revision?.kinds || request.kinds.every(k => handlerOf(request.feature).revision!.kinds!.includes(k)))
  // correcting one's own request is one's own action - Employee self-service (withdrawing it works in both portals)
  const ownCorrection = request.employeeId === viewer.employeeId
  const authority = await overrideAuthority(viewer)
  const isOwn = isOwnRequest(viewer, request)
  const overrideBlockedOwn = request.status === 'PENDING' && blocksOwnOverride(authority, isOwn)
  const canOverride = request.status === 'PENDING' && authority.allowed && !overrideBlockedOwn
  const person = await employeesService.lookupPeople([request.requestedById, request.closedById, route?.approverId, route?.delegation?.fromEmployeeId, ...[...request.historySteps, ...request.steps].flatMap((s) => [s.approverId, s.decidedById, s.delegatedFromId, s.overriddenForId])])
  return {
    id: request.id,
    feature: request.feature,
    label: labelOf(request),
    kinds: request.kinds.map((kind) => ({ kind, label: chainsService.KIND_INFO[kind].label })),
    status: request.status,
    summary: request.summary,
    candidate: request.candidate ? { id: request.candidate.id, name: fullName(request.candidate), canView: featureAllows(viewer, request, 'canView') } : null,
    employee: request.employee ? { employeeCode: request.employee.employeeCode, name: fullName(request.employee) } : null,
    // a request about a whole company (a pay run - payroll stage 5)
    company: request.company ? { code: request.company.code, name: request.company.name } : null,
    requestedBy: person(request.requestedById),
    // the colleagues copied on its first e-mail (2026-12-17) - by name, to everyone who sees the request
    cc: (await ccOf([request.id])).get(request.id) ?? [],
    raisedAt: request.createdAt,
    closedAt: request.closedAt,
    closedBy: person(request.closedById),
    cancelReason: request.cancelReason,
    held: request.heldAt ? { at: request.heldAt, reason: request.heldReason } : null,
    submissions: request.submissions,
    currentRound: request.currentRound,
    steps: [...request.historySteps, ...request.steps].map((s) => ({
      roundNo: s.roundNo,
      stepNo: s.stepNo,
      who: stepLabel(s),
      approverType: s.approverType,
      status: s.status,
      byFallback: s.byFallback,
      note: s.note,
      seesConfidential: s.seesConfidential,
      approver: person(s.id === open?.id ? route?.approverId : s.approverId),
      delegatedFrom: person(s.delegatedFromId ?? (s.id === open?.id ? route?.delegation?.fromEmployeeId : null)),
      openedAt: s.openedAt,
      decidedAt: s.decidedAt,
      decidedBy: person(s.decidedById),
      comment: s.comment,
      // the time limit (2026-11-20): hours, the action when it passes, the role to escalate to, the day it is due, late
      slaHours: s.slaHours,
      onBreach: s.onBreach,
      escalateRoleName: s.escalateRoleName,
      dueAt: s.dueAt,
      breachedAt: s.breachedAt,
      autoDecided: s.autoDecided,
      isOverride: s.isOverride,
      overrideScope: s.overrideScope,
      overriddenFor: person(s.overriddenForId),
      late: isLate(s),
    })),
    canDecide,
    canOverride,
    overrideBlockedOwn,
    isOwn,
    expectedStepId: open?.id ?? null,
    // where to switch to for deciding it (none when it is decided here or is not the viewer's): Employee self-service for
    // their named step opened with a role active, or the roles for a role step
    decideInSelfService: elsewhere.selfService,
    decideWith: elsewhere.roles,
    canSendBack: canDecide && !!handlerOf(request.feature).revision && (!handlerOf(request.feature).revision?.kinds || request.kinds.every(k => handlerOf(request.feature).revision!.kinds!.includes(k))),
    canResubmit: correctable && (!ownCorrection || inSelfService(viewer)),
    // one's own request sent back, opened with a role active: corrected after switching to Employee self-service
    resubmitInSelfService: correctable && ownCorrection && !inSelfService(viewer),
    canCancel: ['PENDING', 'SENT_BACK'].includes(request.status) && (request.requestedById === viewer.employeeId || featureAllows(viewer, request, 'canCancel')),
    canRetry: request.status === 'PENDING' && !!request.heldAt && covers(viewer, 'APPROVAL_CHAINS', 'WRITE', request),
    seesConfidential: await confidentialFor(viewer, request),
    link: await linkOf(request),
  }
}

// A list row: the request and the step it is at
async function toRows(requests: RequestRow[]) {
  const routes = await Promise.all(requests.map(r => { const open = r.steps.find(s => s.status === 'OPEN'); return open ? routeOf(r, open) : null }))
  const person = await employeesService.lookupPeople([...requests.flatMap((r) => [r.requestedById, ...r.steps.flatMap((s) => [s.approverId, s.delegatedFromId])]), ...routes.flatMap(r => [r?.approverId, r?.delegation?.fromEmployeeId])])
  const links = await Promise.all(requests.map(linkOf))
  return requests.map((r, n) => {
    const open = r.steps.find((s) => s.status === 'OPEN')
    return {
      id: r.id,
      feature: r.feature,
      label: labelOf(r),
      // what it is, for the screens (one feature can have several kinds: a hiring review, a candidate's salary revision)
      kinds: r.kinds,
      status: r.status,
      summary: r.summary,
      candidate: r.candidate ? { id: r.candidate.id, name: fullName(r.candidate) } : null,
      employee: r.employee ? { employeeCode: r.employee.employeeCode, name: fullName(r.employee) } : null,
      company: r.company ? { code: r.company.code, name: r.company.name } : null,
      requestedBy: person(r.requestedById),
      raisedAt: r.createdAt,
      closedAt: r.closedAt,
      held: r.heldAt ? { at: r.heldAt, reason: r.heldReason } : null,
      step: open
        ? { stepNo: open.stepNo, of: r.steps.length, who: stepLabel(open), approver: person(routes[n]?.approverId), delegatedFrom: person(routes[n]?.delegation?.fromEmployeeId), byFallback: open.byFallback, note: open.note, openedAt: open.openedAt, dueAt: open.dueAt, late: isLate(open) }
        : null,
      link: links[n]!,
    }
  })
}

// What waits for the viewer's decision - oldest first - shown the same in both portals (the user, 2026-12-09 - replaces
// the split of 2026-11-25): the steps named to them (manager, HOD, escalation, or delegated to them), decided in Employee
// self-service only (`switchToSelfService` when listed with a role active); and the role / access / fallback steps they
// may decide with one of their roles - `switchTo` empty when the active role decides it here, otherwise the roles to
// switch to (each role on its own, never combined)
async function waitingFor(viewer: CurrentUser) {
  const open = (await approvalsRepository.listPending())
    .filter((r) => !r.heldAt && r.employeeId !== viewer.employeeId)
    .flatMap((request) => {
      const step = request.steps.find((s) => s.status === 'OPEN')
      return step && (request.requestedById !== viewer.employeeId || requesterMaySign(request)) ? [{ request, step }] : []
    })
  const origins = await delegationsService.originsFor(viewer.employeeId)
  const candidates = open.filter(({ request, step }) => isNamed(step) && (step.approverId === viewer.employeeId || origins.some(d => d.fromEmployeeId === step.approverId && d.companyId === request.employee?.companyId)))
  // judged as in Employee self-service, where they are decided
  const permitted = await Promise.all(candidates.map(({ request, step }) => mayDecide(asPerson(viewer), request, step)))
  const named = candidates.filter((_, index) => permitted[index]).map((item) => ({ ...item, switchToSelfService: !inSelfService(viewer), switchTo: [] as { id: number; name: string }[] }))
  // role steps: the active role as it is now, and each other role held on its own - only the steps one of them covers
  const asRoles = (await accountsService.asEachRole(viewer)).filter((asRole) => asRole.activeRoleId !== viewer.activeRoleId)
  const pooled = open.filter(({ request, step }) => !isNamed(step) && ((viewer.activeRoleId !== null && activeRoleCoversStep(viewer, request, step)) || asRoles.some((asRole) => activeRoleCoversStep(asRole, request, step))))
  const pools = pooled.length ? await poolsOf(pooled) : []
  const canDecide = (request: RequestRow) => handlerOf(request.feature).canDecide
  const roleSteps = await Promise.all(pooled.map(async ({ request, step }, n) => {
    const inPool = pools[n]!.includes(viewer.employeeId)
    const decideHere = inPool && viewer.activeRoleId !== null && activeRoleCoversStep(viewer, request, step) && (!canDecide(request) || (await canDecide(request)!(viewer, request.id)))
    return { request, step, decideHere, switchTo: decideHere ? [] : await switchRolesFor(asRoles, request, step, inPool) }
  }))
  return [...named, ...roleSteps.filter((s) => s.decideHere || s.switchTo.length).map(({ request, step, switchTo }) => ({ request, step, switchToSelfService: false, switchTo }))]
    .sort((a, b) => (a.step.openedAt?.getTime() ?? 0) - (b.step.openedAt?.getTime() ?? 0))
}

export async function listToDecide(viewer: CurrentUser) {
  const waiting = await waitingFor(viewer)
  const rows = await toRows(waiting.map(({ request }) => request))
  // where to switch to for deciding it (2026-12-09): switchToSelfService - a named step listed with a role active;
  // switchTo - the roles for a role step; neither when it is decided here
  return rows.map((row, n) => ({ ...row, switchToSelfService: waiting[n]!.switchToSelfService, switchTo: waiting[n]!.switchTo }))
}

export async function countToDecide(viewer: CurrentUser) {
  return (await waitingFor(viewer)).length
}

// The requests the viewer raised, the latest first - their own (leave, regularizations...) and those raised for others
// (job and salary changes, a pay run), in both portals (the user, 2026-12-09)
export async function listMine(viewer: CurrentUser) {
  return toRows(await approvalsRepository.listRaisedBy(viewer.employeeId, 100))
}

// The requests in which the viewer decided a step - with their own decision (the last, if they decided more than one
// step) and where the request stands now - the latest decision first (the user, 2026-11-22: "Decided by me"). Every
// decision, named or with a role, in both portals (the user, 2026-12-09).
export async function listDecided(viewer: CurrentUser) {
  const requests = await approvalsRepository.listDecidedBy(viewer.employeeId, 200)
  const rows = await toRows(requests)
  return rows
    .map((row, n) => {
      const mine = [...requests[n]!.historySteps, ...requests[n]!.steps].filter((s) => s.decidedById === viewer.employeeId).at(-1)!
      return { ...row, decision: { status: mine.status, decidedAt: mine.decidedAt, comment: mine.comment, isOverride: mine.isOverride, overrideScope: mine.overrideScope } }
    })
    .sort((a, b) => (b.decision.decidedAt?.getTime() ?? 0) - (a.decision.decidedAt?.getTime() ?? 0))
}

// Group-wide pending approval queue for active Super Admin or verified Master Control overrides.
export async function listAllPending(viewer: CurrentUser, input?: z.infer<typeof listAllPendingInput>) {
  const authority = await overrideAuthority(viewer)
  if (!authority.allowed) throw new ORPCError('FORBIDDEN', { message: 'Only Super Admin or Master Control can view all pending approvals' })
  const filter = input ?? { filter: 'ALL' as const, page: 1, pageSize: 50 }
  const { items, total, counts } = await approvalsRepository.listAllPending(filter, { skip: (filter.page - 1) * filter.pageSize, take: filter.pageSize }, new Date())
  const rows = await toRows(items)
  return {
    items: rows.map((row, n) => {
      const req = items[n]!
      const isOwn = isOwnRequest(viewer, req)
      return { ...row, isOwn, canOverride: authority.allowed && !blocksOwnOverride(authority, isOwn), expectedStepId: req.steps.find(s => s.status === 'OPEN')?.id ?? null, late: req.steps.some((s) => isLate(s)) }
    }),
    total,
    page: filter.page,
    pageSize: filter.pageSize,
    counts,
  }
}

// The held requests the viewer may repair (Approval chains Edit covering the employee)
export async function listHeld(viewer: CurrentUser) {
  const held = (await approvalsRepository.listPending()).filter((r) => r.heldAt && covers(viewer, 'APPROVAL_CHAINS', 'WRITE', r))
  return toRows(held)
}

export function decide(viewer: CurrentUser, input: z.infer<typeof decideApprovalInput>): Promise<Awaited<ReturnType<typeof getRequest>>>
export function decide(viewer: CurrentUser, input: z.infer<typeof decideApprovalInput>, db: DbClient): Promise<{outcome: Outcome}>
export async function decide(viewer: CurrentUser, { id, approve, comment, expectedStepId }: z.infer<typeof decideApprovalInput>, db?: DbClient) {
  if (!approve && !comment) throw new ORPCError('BAD_REQUEST', { message: 'Give the reason for rejecting it' })
  const execute = async (tx: DbClient): Promise<Outcome> => {
    const peek = await getVisible(viewer, id, tx)
    if (peek.candidateId !== null) await serializeAuditedDecision(tx)
    if (peek.employeeId !== null) await handlerOf(peek.feature).lockSubject?.(peek.employeeId, tx)
    await approvalsRepository.lockRequest(id, tx)
    const request = await getVisible(viewer, id, tx)
    if (request.status !== 'PENDING') throw new ORPCError('CONFLICT', { message: 'This request is already decided' })
    const step = request.steps.find((s) => s.status === 'OPEN')
    if ((['HIRING', 'TRAVEL_BUDGET'].includes(request.feature) || expectedStepId !== undefined) && step?.id !== expectedStepId) throw new ORPCError('CONFLICT', {message:'The approval step changed. Reload before deciding.'})
    if (!step) throw new ORPCError('CONFLICT', { message: 'This request is held - nobody can decide it until its approval routing is repaired' })
    if (!(await mayDecide(viewer, request, step, tx))) await refuseHere(viewer, request, step, 'This step is not yours to decide', tx)
    const route = isNamed(step) ? await routeOf(request, step, tx) : null
    if (isNamed(step) && route?.approverId !== viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'Approval ownership changed. Reload the request.' })
    if (approve) await handlerOf(request.feature).beforeApprove?.(id, step.stepNo, tx)
    if (route?.delegation && !await delegationsService.claim(route.delegation.id, viewer.employeeId, tx)) throw new ORPCError('CONFLICT', { message: 'This delegation ended while you were deciding. Reload the request.' })
    const decided = await approvalsRepository.decideStepIfOpen(
      step.id,
      { status: approve ? 'APPROVED' : 'REJECTED', decidedAt: new Date(), decidedById: viewer.employeeId, comment: comment ?? null, ...(route?.delegation ? { approverId: viewer.employeeId, delegatedFromId: route.delegation.fromEmployeeId, delegationId: route.delegation.id } : {}) },
      viewer.employeeId,
      tx,
    )
    if (!decided) throw new ORPCError('CONFLICT', { message: 'Someone decided this step a moment ago - reload' })
    // a later step this approval also signs (hiring, 2026-12-13); it stays signed while the steps before it are decided
    if (approve && isNamed(step)) for (const stepNo of await handlerOf(request.feature).alsoSigns?.(id, viewer.employeeId, tx) ?? []) {
      const later = request.steps.find(s => s.stepNo === stepNo && s.status === 'WAITING')
      if (later) await approvalsRepository.updateStep(later.id, { status: 'APPROVED', openedAt: new Date(), openedById: viewer.employeeId, decidedAt: new Date(), decidedById: viewer.employeeId, comment: comment ?? null, note: `One decision covers ${stepLabel(step)} and ${stepLabel(later)}.` }, viewer.employeeId, tx)
    }
    if (approve) return advance(id, viewer.employeeId, tx)
    await approvalsRepository.cancelOpenSteps(id, viewer.employeeId, tx)
    await approvalsRepository.updateRequest(id, { status: 'REJECTED', closedAt: new Date(), closedById: viewer.employeeId }, viewer.employeeId, tx)
    await handlerOf(request.feature).onRejected(id, viewer.employeeId, tx)
    return { closed: 'REJECTED' }
  }
  const outcome = db ? await execute(db) : await prisma.$transaction(execute)
  if (db) return { outcome }
  await finishAndNotify(id, outcome)
  return getRequest(viewer, id)
}

export async function override(viewer: CurrentUser, { id, approve, scope, reason, expectedStepId }: z.infer<typeof overrideApprovalInput>) {
  const authority = await overrideAuthority(viewer)
  if (!authority.allowed) throw new ORPCError('FORBIDDEN', { message: 'Only Super Admin or Master Control can override approvals' })
  const outcome = await prisma.$transaction(async (tx): Promise<Outcome> => {
    const peek = await approvalsRepository.findRequest(id, tx)
    if (!peek) throw new ORPCError('NOT_FOUND', { message: `No approval request found with id ${id}` })
    if (peek.candidateId !== null) await serializeAuditedDecision(tx)
    if (peek.employeeId !== null) await handlerOf(peek.feature).lockSubject?.(peek.employeeId, tx)
    await approvalsRepository.lockRequest(id, tx)
    const request = await approvalsRepository.findRequest(id, tx)
    if (!request) throw new ORPCError('NOT_FOUND', { message: `No approval request found with id ${id}` })
    const isOwn = isOwnRequest(viewer, request)
    if (blocksOwnOverride(authority, isOwn)) throw new ORPCError('FORBIDDEN', { message: 'Only Master Control can override requests about you or raised by you.' })
    if (request.status === 'SENT_BACK') {
      throw new ORPCError('CONFLICT', { message: 'This request was sent back for correction and is waiting for the requester to resubmit' })
    }
    if (request.status !== 'PENDING') throw new ORPCError('CONFLICT', { message: 'This request is already decided' })
    const open = request.steps.find((s) => s.status === 'OPEN')
    if (expectedStepId !== undefined && (open?.id ?? null) !== expectedStepId) {
      throw new ORPCError('CONFLICT', { message: 'The approval step changed. Reload before overriding.' })
    }
    if (request.heldAt && !(await approvalsRepository.releaseHoldIfHeld(request.id, viewer.employeeId, tx))) {
      throw new ORPCError('CONFLICT', { message: 'This request changed a moment ago - reload' })
    }
    const now = new Date()
    const usedMaster = authority.isMaster
    const actorLabel = (usedMaster ? 'Master Control' : 'Super Admin') + (isOwn ? ' (own request)' : '')
    const prefix = scope === 'FULL_REQUEST' ? `Full-request override by ${actorLabel}` : `Overridden by ${actorLabel}`
    const noteOf = (existingNote: string | null) => (existingNote ? `${prefix} · ${existingNote}` : prefix)
    const pendingSteps = request.steps.filter((s) => s.status === 'OPEN' || s.status === 'WAITING')
    const target = open ?? pendingSteps[0]

    if (!target) {
      const stepNo = (request.steps.at(-1)?.stepNo ?? 0) + 1
      await approvalsRepository.addOverrideStep(
        request.id,
        {
          stepNo,
          roleId: usedMaster ? null : viewer.activeRoleId,
          roleName: actorLabel,
          status: approve ? 'APPROVED' : 'REJECTED',
          overrideScope: scope,
          decidedAt: now,
          decidedById: viewer.employeeId,
          comment: reason,
          note: prefix,
        },
        viewer.employeeId,
        tx,
      )
      const closedStatus = approve ? 'APPROVED' : 'REJECTED'
      if (!(await approvalsRepository.closeRequestIfPending(request.id, { status: closedStatus, closedAt: now, closedById: viewer.employeeId }, viewer.employeeId, tx))) {
        throw new ORPCError('CONFLICT', { message: 'This request was decided a moment ago - reload' })
      }
      if (approve) await handlerOf(request.feature).onApproved(request.id, viewer.employeeId, tx)
      else await handlerOf(request.feature).onRejected(request.id, viewer.employeeId, tx)
      return { closed: closedStatus }
    }

    if (!approve) {
      const forId = await overriddenFor(request, target, tx)
      const updated = await approvalsRepository.updateStepIfAsRead(
        target.id,
        { status: target.status },
        {
          status: 'REJECTED',
          openedAt: target.openedAt ?? now,
          openedById: target.openedById ?? viewer.employeeId,
          decidedAt: now,
          decidedById: viewer.employeeId,
          comment: reason,
          isOverride: true,
          overrideScope: scope,
          overriddenForId: forId,
          note: noteOf(target.note),
        },
        viewer.employeeId,
        tx,
      )
      if (!updated) throw new ORPCError('CONFLICT', { message: 'Someone decided this step a moment ago - reload' })
      await approvalsRepository.cancelOpenSteps(request.id, viewer.employeeId, tx)
      if (!(await approvalsRepository.closeRequestIfPending(request.id, { status: 'REJECTED', closedAt: now, closedById: viewer.employeeId }, viewer.employeeId, tx))) {
        throw new ORPCError('CONFLICT', { message: 'This request was decided a moment ago - reload' })
      }
      await handlerOf(request.feature).onRejected(request.id, viewer.employeeId, tx)
      return { closed: 'REJECTED' }
    }

    if (scope === 'STEP') {
      const forId = await overriddenFor(request, target, tx)
      const updated = await approvalsRepository.updateStepIfAsRead(
        target.id,
        { status: target.status },
        {
          status: 'APPROVED',
          openedAt: target.openedAt ?? now,
          openedById: target.openedById ?? viewer.employeeId,
          decidedAt: now,
          decidedById: viewer.employeeId,
          comment: reason,
          isOverride: true,
          overrideScope: 'STEP',
          overriddenForId: forId,
          note: noteOf(target.note),
        },
        viewer.employeeId,
        tx,
      )
      if (!updated) throw new ORPCError('CONFLICT', { message: 'Someone decided this step a moment ago - reload' })
      await handlerOf(request.feature).onOverrideApproved?.(request.id, [target.stepNo], viewer.employeeId, tx)
      return advance(request.id, viewer.employeeId, tx)
    }

    for (const step of pendingSteps) {
      const forId = await overriddenFor(request, step, tx)
      const updated = await approvalsRepository.updateStepIfAsRead(
        step.id,
        { status: step.status },
        {
          status: 'APPROVED',
          openedAt: step.openedAt ?? now,
          openedById: step.openedById ?? viewer.employeeId,
          decidedAt: now,
          decidedById: viewer.employeeId,
          comment: reason,
          isOverride: true,
          overrideScope: 'FULL_REQUEST',
          overriddenForId: forId,
          note: noteOf(step.note),
        },
        viewer.employeeId,
        tx,
      )
      if (!updated) throw new ORPCError('CONFLICT', { message: 'Someone decided this step a moment ago - reload' })
    }
    await handlerOf(request.feature).onOverrideApproved?.(request.id, pendingSteps.map((s) => s.stepNo), viewer.employeeId, tx)
    if (!(await approvalsRepository.closeRequestIfPending(request.id, { status: 'APPROVED', closedAt: now, closedById: viewer.employeeId }, viewer.employeeId, tx))) {
      throw new ORPCError('CONFLICT', { message: 'This request was decided a moment ago - reload' })
    }
    await handlerOf(request.feature).onApproved(request.id, viewer.employeeId, tx)
    return { closed: 'APPROVED' }
  })
  await finishAndNotify(id, outcome)
  return getRequest(viewer, id)
}

export async function cancel(viewer: CurrentUser, { id, reason }: z.infer<typeof cancelApprovalInput>) {
  await prisma.$transaction(async (tx) => {
    const peek = await getVisible(viewer, id, tx)
    if (peek.candidateId !== null) await serializeAuditedDecision(tx)
    if (peek.employeeId !== null) await handlerOf(peek.feature).lockSubject?.(peek.employeeId, tx)
    await approvalsRepository.lockRequest(id, tx)
    const request = await getVisible(viewer, id, tx)
    // withdrawing one's own request works in both portals (the user, 2026-12-09 - was self-service only since 2026-11-25)
    if (!['PENDING', 'SENT_BACK'].includes(request.status)) throw new ORPCError('CONFLICT', { message: 'This request is already decided' })
    if (request.requestedById !== viewer.employeeId && !featureAllows(viewer, request, 'canCancel')) {
      throw new ORPCError('FORBIDDEN', { message: 'Only the person who raised it (or HR for the employee) can cancel it' })
    }
    if (!(await closeAsCancelled(request, reason ?? null, viewer.employeeId, tx))) {
      throw new ORPCError('CONFLICT', { message: 'This request was decided a moment ago - it cannot be cancelled now' })
    }
  })
  await finishAndNotify(id, { closed: 'CANCELLED' })
  return getRequest(viewer, id)
}

// Sends a held request through its chain again, after its routing was repaired - never approves anything by itself. Only
// while it is still held - null when it was cancelled or sent on a moment before (2026-11-23, the review: the daily job sent
// a request cancelled meanwhile through again, which approved it if a step had been approved)
async function retry(request: RequestRow, actorId: ActorId, tx: DbClient): Promise<Outcome | null> {
  if (!(await approvalsRepository.releaseHoldIfHeld(request.id, actorId, tx))) return null
  // the step it stopped at is worked out afresh (the role may be held by someone now)
  const fresh = (await approvalsRepository.findRequest(request.id, tx))!
  const stuck = fresh.steps.find((s) => s.status === 'WAITING' && s.approverType !== 'FALLBACK')
  if (stuck) await approvalsRepository.updateStep(stuck.id, { byFallback: false, note: null }, actorId, tx)
  return advance(request.id, actorId, tx)
}

export async function retryRouting(viewer: CurrentUser, id: number) {
  const outcome = await prisma.$transaction(async (tx) => {
    const request = await getVisible(viewer, id, tx)
    if (request.status !== 'PENDING' || !request.heldAt) throw new ORPCError('CONFLICT', { message: 'This request is not held' })
    if (!covers(viewer, 'APPROVAL_CHAINS', 'WRITE', request)) throw new ORPCError('FORBIDDEN', { message: 'Repairing approval routing needs Approval chains: Edit' })
    const outcome = await retry(request, viewer.employeeId, tx)
    if (!outcome) throw new ORPCError('CONFLICT', { message: 'This request is not held' })
    return outcome
  })
  await finishAndNotify(id, outcome)
  return getRequest(viewer, id)
}

// --- The daily job (approvals.daily) ---

// a held request the daily job tried again, still with nobody to decide it (its transaction is undone)
class StillHeld extends Error {}

// Every request still waiting: cancelled if the employee left; a held one sent through again; a manager / HOD step given
// to the new manager / HOD (or skipped when there is none now); a fallback step given back to the role once someone holds
// it (reminders follow each step's SLA - the hourly job, runTimeLimits). Each change is made only if the request / step is
// still as read at the start (2026-11-23, the review: a step decided a moment before was given to the new manager, skipped
// or moved on) - otherwise it is left alone. `only`: just these requests - for the tests, so
// they do not go through every request earlier runs left in the test database (the job itself passes nothing)
export type JobFilter = { requestIds: number[] }
export function runDaily(only?: JobFilter) {
  return accountsService.withSignInsReadOnce(() => daily(only))
}
async function daily(only?: JobFilter) {
  const counts = { cancelled: 0, moved: 0 }
  const failures: string[] = []
  for (const request of await approvalsRepository.listPending(only?.requestIds)) {
    try {
      if (request.employee?.status === 'EXITED') {
        const cancelled = await prisma.$transaction((tx) => closeAsCancelled(request, 'The employee has left', SYSTEM_ACTOR, tx))
        if (cancelled) {
          await sendNotices(request.id, { closed: 'CANCELLED' })
          counts.cancelled++
        }
        continue
      }
      if (request.heldAt) {
        // tried again - and undone when still nobody can decide it, so a held request writes nothing night after night
        try {
          const outcome = await prisma.$transaction(async (tx) => {
            const tried = await retry(request, SYSTEM_ACTOR, tx)
            if (tried?.held) throw new StillHeld()
            return tried
          })
          if (outcome) {
            await sendNotices(request.id, outcome)
            counts.moved++
          }
        } catch (error) {
          if (!(error instanceof StillHeld)) throw error
        }
        continue
      }
      const step = request.steps.find((s) => s.status === 'OPEN')
      if (!step) continue
      if (step.approverType in NAMED) {
        const found = await namedApprover(step, request)
        if ('vacant' in found) {
          if (request.feature === 'HIRING') {
            await prisma.$transaction(async tx => { await serializeAuditedDecision(tx); const fresh = await approvalsRepository.findRequest(request.id, tx); if (fresh?.status === 'PENDING') await approvalsRepository.updateRequest(request.id, { heldAt: new Date(), heldById: SYSTEM_ACTOR, heldReason: found.vacant }, SYSTEM_ACTOR, tx) }); continue
          }
          const outcome = await prisma.$transaction(async (tx) => {
            const skipped = await approvalsRepository.updateStepIfAsRead(step.id, { status: 'OPEN', approverId: step.approverId }, { status: 'SKIPPED', note: found.vacant, approverId: null }, SYSTEM_ACTOR, tx)
            return skipped ? advance(request.id, SYSTEM_ACTOR, tx) : null
          })
          if (outcome) {
            await sendNotices(request.id, outcome)
            counts.moved++
          }
          continue
        }
        if (found.id !== step.approverId) {
          const moved = await approvalsRepository.updateStepIfAsRead(
            step.id,
            { status: 'OPEN', approverId: step.approverId },
            { approverId: found.id, openedAt: new Date(), openedById: SYSTEM_ACTOR, remindedAt: null, remindedById: null, dueAt: dueFrom(step, new Date()), breachedAt: null, breachedById: null },
            SYSTEM_ACTOR,
          )
          if (moved) {
            await sendNotices(request.id, { opened: step.id })
            counts.moved++
          }
          continue
        }
      } else if (step.approverType === 'ESCALATION') {
        if (!step.approverId || !(await accountsService.listSignInIds([step.approverId])).has(step.approverId)) {
          const outcome = await prisma.$transaction(async (tx) => toFallback((await approvalsRepository.findRequest(request.id, tx))!, step, SYSTEM_ACTOR, tx, true))
          if (outcome.opened || outcome.held) {
            await sendNotices(request.id, outcome)
            counts.moved++
          }
          continue
        }
      } else if (step.byFallback && step.approverType !== 'FALLBACK') {
        const [pool] = await poolsOf([{ step: { ...step, byFallback: false }, request }])
        if (pool!.length) {
          const given = await approvalsRepository.updateStepIfAsRead(
            step.id,
            { status: 'OPEN', approverId: step.approverId, byFallback: true },
            { byFallback: false, note: null, openedAt: new Date(), openedById: SYSTEM_ACTOR },
            SYSTEM_ACTOR,
          )
          if (given) {
            await sendNotices(request.id, { opened: step.id })
            counts.moved++
          }
          continue
        }
      }
      // a role / access / fallback step whose approvers are all gone (left, lost the login, the role or the data access)
      // waited for nobody, unseen (2026-11-23): opened again - the fallback approver, or the request is held (the step
      // back to waiting first, so "send through again" finds it)
      if (!(step.approverType in NAMED) && step.approverType !== 'ESCALATION') {
        const [pool] = await poolsOf([{ step, request }])
        if (!pool!.length) {
          const outcome = await prisma.$transaction(async (tx) => {
            const fresh = await approvalsRepository.findRequest(request.id, tx)
            const open = fresh?.status === 'PENDING' && !fresh.heldAt ? fresh.steps.find((s) => s.id === step.id && s.status === 'OPEN') : undefined
            if (!fresh || !open) return {}
            const waiting = { status: 'WAITING' as const, openedAt: null, openedById: null, dueAt: null }
            // (the step as its approvers were worked out - a decision a moment before wins)
            if (!(await approvalsRepository.updateStepIfAsRead(open.id, { status: 'OPEN', approverId: step.approverId, byFallback: step.byFallback }, waiting, SYSTEM_ACTOR, tx))) return {}
            return openPoolStep(fresh, { ...open, ...waiting }, SYSTEM_ACTOR, tx)
          })
          if (outcome.opened || outcome.held) {
            await sendNotices(request.id, outcome)
            counts.moved++
          }
          continue
        }
      }
    } catch (error) {
      failures.push(`#${request.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const done = `${counts.cancelled} cancelled (employee left), ${counts.moved} moved on`
  return failures.length ? `${done}; ${failures.length} failed - ${failures.join('; ')}` : done
}

// --- Time limits (the user, 2026-11-20 - the old HRMS's SLA, plus "wait") ---

// The step after a late one that escalates: the role named on the step; else the late approver's own reporting manager
// (a named step) - who must be able to sign in and not be the employee nor the requester; else the fallback approver
async function escalationOf(request: RequestRow, step: StepRow): Promise<approvalsRepository.NewStep> {
  const base = { stepNo: step.stepNo + 1, roleName: null, accessArea: null, seesConfidential: step.seesConfidential, escalateRoleId: null, escalateRoleName: null }
  // a role deleted since the request was raised: as if none was named
  if (step.escalateRoleId && (await accountsService.roleNames()).has(step.escalateRoleId)) {
    return { ...base, approverType: 'ROLE', roleId: step.escalateRoleId, roleName: step.escalateRoleName, slaHours: step.slaHours, onBreach: 'WAIT' }
  }
  // a company request: escalates only to the role its chain names (checked when the chain is saved) - never to a manager
  // or the fallback approver; with that role deleted since, it goes on waiting for its own role
  if (!hasFallback(request)) return { ...base, approverType: 'ROLE', roleId: step.roleId, roleName: step.roleName, slaHours: null, onBreach: 'WAIT' }
  if (isNamed(step) && step.approverId) {
    const managerId = (await employeesService.findApprovalSubject(step.approverId))?.reportingManagerId ?? null
    const usable =
      managerId !== null && managerId !== request.employeeId && managerId !== request.requestedById && (await accountsService.listSignInIds([managerId])).has(managerId)
    // the manager's step escalates again when late - up the reporting line, as the old HRMS
    if (usable) return { ...base, approverType: 'ESCALATION', roleId: null, approverId: managerId, slaHours: step.slaHours, onBreach: 'ESCALATE' }
  }
  return { ...base, approverType: 'FALLBACK', roleId: null, slaHours: FALLBACK_REMIND_HOURS, onBreach: 'WAIT' }
}

// What the chain says happens when a step passes its time limit - null when it was decided a moment ago
async function breach(request: RequestRow, step: StepRow, tx: DbClient): Promise<Outcome | null> {
  const now = new Date()
  const limit = `not decided within ${step.slaHours} hours`
  const marked = { breachedAt: now, breachedById: SYSTEM_ACTOR }
  // the first change of each action is made only while the step is still open
  const stillOpen = (data: Parameters<typeof approvalsRepository.breachStepIfDue>[2]) => approvalsRepository.breachStepIfDue(step.id, now, data, SYSTEM_ACTOR, tx)
  switch (step.onBreach) {
    case 'WAIT':
      // nothing moves - its approver is reminded instead (remind)
      return {}
    case 'AUTO_APPROVE':
      if (!(await stillOpen({ ...marked, status: 'APPROVED', decidedAt: now, decidedById: SYSTEM_ACTOR, autoDecided: true, comment: `Approved automatically - ${limit}` }))) return null
      return advance(request.id, SYSTEM_ACTOR, tx)
    case 'AUTO_REJECT':
      if (!(await stillOpen({ ...marked, status: 'REJECTED', decidedAt: now, decidedById: SYSTEM_ACTOR, autoDecided: true, comment: `Rejected automatically - ${limit}` }))) return null
      await approvalsRepository.cancelOpenSteps(request.id, SYSTEM_ACTOR, tx)
      await approvalsRepository.updateRequest(request.id, { status: 'REJECTED', closedAt: now, closedById: SYSTEM_ACTOR }, SYSTEM_ACTOR, tx)
      await handlerOf(request.feature).onRejected(request.id, SYSTEM_ACTOR, tx)
      return { closed: 'REJECTED' }
    case 'EXPIRE': {
      const reason = `Expired - step ${step.stepNo} (${stepLabel(step)}) ${limit}`
      if (!(await stillOpen(marked))) return null
      await approvalsRepository.cancelOpenSteps(request.id, SYSTEM_ACTOR, tx)
      await approvalsRepository.updateRequest(request.id, { status: 'EXPIRED', closedAt: now, closedById: SYSTEM_ACTOR, cancelReason: reason }, SYSTEM_ACTOR, tx)
      // the feature records it as it records a cancellation, with the reason
      await handlerOf(request.feature).onCancelled(request.id, SYSTEM_ACTOR, tx, reason)
      return { closed: 'EXPIRED' }
    }
    case 'ESCALATE': {
      const next = await escalationOf(request, step)
      if (!(await stillOpen({ ...marked, status: 'ESCALATED', note: `${limit[0]!.toUpperCase()}${limit.slice(1)} - escalated` }))) return null
      await approvalsRepository.shiftStepsAfter(request.id, step.stepNo, SYSTEM_ACTOR, tx)
      await approvalsRepository.addStep(request.id, next, SYSTEM_ACTOR, tx)
      return advance(request.id, SYSTEM_ACTOR, tx)
    }
  }
}

// "Wait": nothing moves - only its approver decides, even late; they are reminded each time its SLA hours pass (the user,
// 2026-11-20: with "wait" the SLA is only for the reminder). The first reminder marks the step late.
async function remind(request: RequestRow, step: StepRow) {
  const now = new Date()
  if (step.remindedAt && now.getTime() - step.remindedAt.getTime() < step.slaHours! * HOUR_MS) return false
  // only while it is still open and not reminded meanwhile (2026-11-23, the review: a step decided a moment before was
  // still marked late and its approver reminded)
  const marked = await approvalsRepository.updateStepIfAsRead(
    step.id,
    { status: 'OPEN', remindedAt: step.remindedAt },
    { remindedAt: now, remindedById: SYSTEM_ACTOR, ...(step.breachedAt ? {} : { breachedAt: now, breachedById: SYSTEM_ACTOR }) },
    SYSTEM_ACTOR,
  )
  if (!marked) return false
  const who = whoOf(request)
  await mailApprovers('APPROVAL_REMINDER', request, step, `Reminder - to approve: ${labelOf(request).toLowerCase()} of ${who}`, [
    `${labelOf(request)} of ${who}: ${request.summary}`,
    `It has waited for your decision since ${step.openedAt?.toISOString().slice(0, 10)} - it was to be decided within ${step.slaHours} hours.`,
  ])
  return true
}

// The hourly job (approvals.timeLimits): every open step past its SLA - "wait" reminds (again every SLA hours), any other
// action is taken once, each in a transaction of its own. `only`: as runDaily. Both jobs read the logins once per run.
export function runTimeLimits(only?: JobFilter) {
  return accountsService.withSignInsReadOnce(() => timeLimits(only))
}
async function timeLimits(only?: JobFilter) {
  const counts: Record<string, number> = {}
  const failures: string[] = []
  for (const request of await approvalsRepository.listLate(new Date(), only?.requestIds)) {
    const step = request.steps.find((s) => s.status === 'OPEN')
    if (!step?.dueAt) continue
    try {
      if (step.onBreach === 'WAIT') {
        if (await remind(request, step)) counts.reminded = (counts.reminded ?? 0) + 1
        continue
      }
      const outcome = await prisma.$transaction((tx) => breach(request, step, tx))
      if (!outcome) continue
      await sendNotices(request.id, outcome)
      counts[step.onBreach] = (counts[step.onBreach] ?? 0) + 1
    } catch (error) {
      failures.push(`#${request.id}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const done = Object.entries(counts).map(([action, n]) => `${n} ${action.toLowerCase()}`).join(', ') || 'none late'
  return failures.length ? `${done}; ${failures.length} failed - ${failures.join('; ')}` : done
}

// Reuse the inbox readers: selected-role pools, named relationships, own requests and held-request scopes stay intact.
export async function exportApprovals(viewer: CurrentUser, input: z.infer<typeof exportApprovalsInput>) {
  if (input.mode === 'team') return reportsService.exportReport(viewer,input)
  if (input.mode === 'held') assertAccess(viewer.access, 'APPROVAL_CHAINS', 'WRITE')
  if (input.mode === 'override') {
    const authority = await overrideAuthority(viewer)
    if (!authority.allowed) throw new ORPCError('FORBIDDEN', { message: 'Only Super Admin or Master Control can export all pending approvals' })
  }
  const title = { waiting: 'Waiting for me', decided: 'Decided by me', mine: 'Raised by me', held: 'Held requests', override: 'All pending (override)' }[input.mode]
  let base: Awaited<ReturnType<typeof toRows>>
  if (input.mode === 'override') {
    const validFeature = !input.feature || Object.values(ApprovalFeature).includes(input.feature as ApprovalFeature)
    if (!validFeature) base = []
    else {
      const feature = input.feature as ApprovalFeature | undefined
      const pending = await approvalsRepository.listAllPending({ feature }, { skip: 0, take: 20_000 }, new Date())
      if (pending.total > pending.items.length) throw new ORPCError('BAD_REQUEST', { message: 'More than 20,000 pending requests match. Narrow the request kind filter and export again.' })
      base = await toRows(pending.items)
    }
  } else {
    base = input.mode === 'waiting' ? await listToDecide(viewer) : input.mode === 'decided' ? await listDecided(viewer) : input.mode === 'mine' ? await listMine(viewer) : await listHeld(viewer)
  }
  const rows = (input.mode !== 'override' && input.feature ? base.filter((r) => r.feature === input.feature) : base).map(r=>({...r,decision:'decision' in r ? r.decision as {status:string;decidedAt:Date|null;comment:string|null;isOverride?:boolean} : null}))
  const sheet = reportSheet(title, rows, [
    { header: 'Request number', value: r => String(r.id), text: true }, { header: 'Employee code', value: r => r.employee?.employeeCode ?? r.company?.code, text: true },
    { header: 'Employee', value: r => r.candidate?.name ?? r.employee?.name ?? r.company?.name, width: 30 }, { header: 'Request', value: r => r.label, width: 25 },
    { header: 'Summary', value: r => r.summary, width: 48 }, { header: 'Status', value: r => r.status },
    { header: 'Raised by', value: r => r.requestedBy?.name, width: 28 }, { header: 'Raised at', value: r => r.raisedAt, dateTime: true, width: 22 },
    { header: 'Current step', value: r => r.step ? `${r.step.stepNo} of ${r.step.of} · ${r.step.who}` : '', width: 32 },
    { header: 'Current approver', value: r => r.step?.approver?.name, width: 28 }, { header: 'On behalf of', value: r => r.step?.delegatedFrom?.name, width: 28 },
    { header: 'Due at', value: r => r.step?.dueAt, dateTime: true, width: 22 }, { header: 'Held reason', value: r => r.held?.reason, width: 40 },
    { header: 'Closed at', value: r => r.closedAt, dateTime: true, width: 22 },
    { header:'Your decision',value:r=>r.decision?.status }, { header:'Decided at',dateTime:true,value:r=>r.decision?.decidedAt }, { header:'Decision comment',width:40,value:r=>r.decision?.comment },
  ])
  const coverage = input.mode === 'mine' ? 'The latest 100 requests raised by you, as on this tab, then narrowed by request kind.' : input.mode === 'decided' ? 'The latest 200 requests you decided, as on this tab, then narrowed by request kind.' : 'The current authorized tab, narrowed by request kind. This file does not decide any request.'
  return reportFile([sheet], { title: `Approvals · ${title}`, preparedBy: `${viewer.name} (${viewer.employeeCode})`, coverage, filters: [{ label: 'Request kind', value: input.feature ?? 'All kinds' }] }, `approvals-${input.mode}`)
}

// Return is a decision by the CURRENT approver, with the same live delegation and portal checks as Approve.
type SendBackInput = { id: number; reason: string; expectedStepId?: number }
export function sendBack(viewer: CurrentUser, input: SendBackInput): Promise<Awaited<ReturnType<typeof getRequest>>>
export function sendBack(viewer: CurrentUser, input: SendBackInput, db: DbClient): Promise<void>
export async function sendBack(viewer: CurrentUser, input: SendBackInput, db?: DbClient) {
  const execute = async (tx: DbClient) => {
    const peek = await approvalsRepository.findRequest(input.id, tx)
    if (peek?.candidateId) await serializeAuditedDecision(tx)
    if (peek?.employeeId) await handlerOf(peek.feature).lockSubject?.(peek.employeeId, tx)
    await approvalsRepository.lockRequest(input.id, tx)
    const request = await getVisible(viewer, input.id, tx)
    const revision = handlerOf(request.feature).revision
    if (!revision || revision.kinds && !request.kinds.every(k => revision.kinds!.includes(k))) throw new ORPCError('BAD_REQUEST', { message: 'This request does not support corrections yet' })
    if (request.status !== 'PENDING') throw new ORPCError('CONFLICT', { message: 'This request is no longer waiting' })
    const step = request.steps.find(s => s.status === 'OPEN')
    if ((['HIRING', 'TRAVEL_BUDGET'].includes(request.feature) || input.expectedStepId !== undefined) && step?.id !== input.expectedStepId) throw new ORPCError('CONFLICT', {message:'The approval step changed. Reload before deciding.'})
    if (!step) throw new ORPCError('FORBIDDEN', { message: 'This step is not yours to return' })
    if (!await mayDecide(viewer, request, step, tx)) await refuseHere(viewer, request, step, 'This step is not yours to return', tx)
    await handlerOf(request.feature).beforeSendBack?.(request.id, step.stepNo, tx)
    const route = isNamed(step) ? await routeOf(request, step, tx) : null
    if (route?.delegation && !await delegationsService.claim(route.delegation.id, viewer.employeeId, tx)) throw new ORPCError('CONFLICT', { message: 'The delegation ended. Reload.' })
    if (!await approvalsRepository.decideStepIfOpen(step.id, { status: 'SENT_BACK', comment: input.reason, decidedAt: new Date(), decidedById: viewer.employeeId,
      ...(route?.delegation ? { approverId: viewer.employeeId, delegatedFromId: route.delegation.fromEmployeeId, delegationId: route.delegation.id } : {}) }, viewer.employeeId, tx)) throw new ORPCError('CONFLICT', { message: 'This step changed. Reload.' })
    await approvalsRepository.saveSubmission(request.id, request.currentRound, request.summary, encrypt(JSON.stringify(await revision.snapshot(request.id, tx))), viewer.employeeId, tx)
    await approvalsRepository.cancelOpenSteps(request.id, viewer.employeeId, tx)
    await approvalsRepository.updateRequest(request.id, { status: 'SENT_BACK', heldAt: null, heldById: null, heldReason: null }, viewer.employeeId, tx)
  }
  if (db) return execute(db)
  await prisma.$transaction(execute)
  await notifyReturned(input.id, input.reason)
  return getRequest(viewer, input.id)
}

// EMS lets the named Travel Admin return or reject a budget after final approval.
export async function reviseApprovedTravel(requestId: number, viewer: CurrentUser, status: 'SENT_BACK' | 'REJECTED', reason: string, tx: DbClient) {
  await approvalsRepository.lockRequest(requestId, tx)
  const request = await approvalsRepository.findRequest(requestId, tx)
  const last = request?.steps.at(-1)
  if (!request || request.feature !== 'TRAVEL_BUDGET' || request.status !== 'APPROVED' || !last) {
    throw new ORPCError('CONFLICT', { message: 'This budget is no longer approved.' })
  }
  if (last.approverId !== viewer.employeeId || last.roleId !== viewer.activeRoleId || !covers(viewer, 'TRAVEL_BUDGETS', 'WRITE', request)) {
    throw new ORPCError('FORBIDDEN', { message: 'Only its configured Travel Admin can revise the approval.' })
  }
  const now = new Date()
  const event = await approvalsRepository.addStep(requestId, {
    stepNo: last.stepNo + 1, approverType: 'ROLE', roleId: last.roleId, roleName: last.roleName,
    approverId: viewer.employeeId, accessArea: null, seesConfidential: false, slaHours: null, onBreach: 'WAIT',
    escalateRoleId: null, escalateRoleName: null,
  }, viewer.employeeId, tx)
  await approvalsRepository.updateStep(event.id, { status, openedAt: now, openedById: viewer.employeeId, decidedAt: now, decidedById: viewer.employeeId, comment: reason }, viewer.employeeId, tx)
  await approvalsRepository.updateRequest(requestId, {
    status, closedAt: status === 'REJECTED' ? now : null, closedById: status === 'REJECTED' ? viewer.employeeId : null,
  }, viewer.employeeId, tx)
}

export async function notifyReturned(id: number, reason: string) {
  const request = await approvalsRepository.findRequest(id)
  const contact = request ? await employeesService.findMailContact(request.requestedById) : null
  if (contact?.email) await sendMail({ kind: `APPROVAL_SENT_BACK:${request!.feature}`, to: contact.email, subject: 'Your request needs a correction', text: `${request!.summary}\n\n${reason}\n\n${request?.feature === 'HIRING' ? 'Review and resubmit from the candidate page.' : 'Open Approvals → Raised by me to correct and resubmit.'} ${env.APP_URL}/${request?.feature === 'HIRING' ? 'manage' : 'ess'}/approvals?tab=mine` }).catch(error => console.error('[mail] returned approval:', error))
}

type ResubmitInput = { id: number; correction: Record<string, unknown> }
export function resubmit(viewer: CurrentUser, input: ResubmitInput): Promise<Awaited<ReturnType<typeof getRequest>>>
export function resubmit(viewer: CurrentUser, input: ResubmitInput, db: DbClient): Promise<Outcome>
export async function resubmit(viewer: CurrentUser, input: ResubmitInput, db?: DbClient) {
  const execute = async (tx: DbClient) => {
    const peek = await approvalsRepository.findRequest(input.id, tx)
    if (peek?.candidateId) await serializeAuditedDecision(tx)
    if (peek?.employeeId) await handlerOf(peek.feature).lockSubject?.(peek.employeeId, tx)
    await approvalsRepository.lockRequest(input.id, tx)
    const request = await getVisible(viewer, input.id, tx)
    if (request.requestedById !== viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'Only the requester can correct and resubmit' })
    // correcting one's own request is one's own action: Employee self-service (withdrawing it works in both - 2026-12-09)
    if (request.employeeId === viewer.employeeId) assertSelfService(viewer)
    const travelPending = db !== undefined && request.feature === 'TRAVEL_BUDGET' && request.status === 'PENDING'
    if (!travelPending && request.status !== 'SENT_BACK') throw new ORPCError('CONFLICT', { message: 'This request is not waiting for a correction' })
    const revision = handlerOf(request.feature).revision
    if (!revision || revision.kinds && !request.kinds.every(k => revision.kinds!.includes(k))) throw new ORPCError('BAD_REQUEST', { message: 'This feature does not support corrections' })
    if (request.feature === 'HIRING') throw new ORPCError('BAD_REQUEST', { message: 'Review and resubmit from the candidate page.' })
    const companyId = request.companyId ?? (await employeesService.findApprovalSubject(request.employeeId!, tx))?.companyId
    if (!companyId) throw new ORPCError('CONFLICT', { message: 'The subject is no longer available' })
    const stepsFor=(kinds:ApprovalKind[])=>chainsService.stepsFor(kinds,companyId)
    const corrected = await revision.correct(request.id, viewer, input.correction, tx)
    const nextKinds = typeof corrected === 'string' ? undefined : corrected.kinds
    const nextTarget = typeof corrected === 'string' ? undefined : corrected.target
    const summary = typeof corrected === 'string' ? corrected : corrected.summary
    const configured = await stepsFor(nextKinds ?? request.kinds)
    const travel = request.feature === 'TRAVEL_BUDGET' && request.employeeId !== null
      ? await prepareTravelSteps(configured, (nextKinds ?? request.kinds)[0]!, request.employeeId, companyId, tx) : null
    const steps = travel?.steps ?? configured
    validateExitChain(request.feature, nextKinds ?? request.kinds, steps)
    await assertExitAuthority(request.feature, nextKinds ?? request.kinds, steps, tx)
    const timeLimit=await handlerOf(request.feature).timeLimit?.(request.id,tx)
    const roundNo = request.currentRound + 1
    if (travelPending) await approvalsRepository.cancelOpenSteps(request.id, viewer.employeeId, tx)
    if (!await approvalsRepository.reopenReturned(
      request.id,
      roundNo,
      summary,
      steps.map((s,i) => ({ ...s, stepNo:i+1, ...(timeLimit && {slaHours:timeLimit.hours,onBreach:timeLimit.onBreach}) })),
      viewer.employeeId,
      tx,
      nextKinds || nextTarget !== undefined || travelPending
        ? { ...(nextKinds ? { kinds: nextKinds } : {}), ...(nextTarget !== undefined ? { target: nextTarget } : {}), travelPending }
        : undefined,
    )) throw new ORPCError('CONFLICT', { message: 'This request changed. Reload.' })
    await approvalsRepository.saveSubmission(request.id, roundNo, summary, encrypt(JSON.stringify(await revision.snapshot(request.id, tx))), viewer.employeeId, tx)
    return travel?.autoApprove ? completeTravelAutoApproval(request.id, tx) : advance(request.id, viewer.employeeId, tx)
  }
  if (db) return execute(db)
  const outcome = await prisma.$transaction(execute)
  await finishAndNotify(input.id, outcome)
  return getRequest(viewer, input.id)
}

// Internal clearance authority, never caller-supplied API steps. All decisions still use the ordinary engine.
async function clearanceRoleSteps(roleId: number, db: DbClient) {
  const role = await approvalsRepository.roleDefinition(roleId, db)
  if (!role) throw new ORPCError('CONFLICT', { message: 'The configured clearance role no longer exists' })
  return [{ approverId: null, approverType: 'ROLE' as const, roleId: role.id, roleName: role.name, accessArea: null, seesConfidential: false, allowDelegation: false, slaHours: null, onBreach: 'WAIT' as const, escalateRoleId: null, escalateRoleName: null }]
}
export async function restartClearance(requestId: number, roleId: number, summary: string, actorId: ActorId, tx: DbClient) {
  await approvalsRepository.lockRequest(requestId, tx)
  const request = await approvalsRepository.findRequest(requestId, tx)
  if (!request || request.feature !== 'EXIT_CLEARANCE') throw new ORPCError('CONFLICT', { message: 'Clearance approval not found' })
  await approvalsRepository.cancelOpenSteps(requestId, actorId, tx)
  await approvalsRepository.saveSubmission(requestId, request.currentRound, request.summary, encrypt(JSON.stringify({ summary: request.summary, status: request.status })), actorId, tx)
  await approvalsRepository.restartReview(requestId, request.currentRound + 1, summary, (await clearanceRoleSteps(roleId, tx)).map(s => ({ ...s, stepNo: 1 })), actorId, tx)
  return advance(requestId, actorId, tx)
}
export async function featureSnapshot(requestId: number, tx: DbClient) { const row = await approvalsRepository.submission(requestId, tx); return row ? JSON.parse(decrypt(row.snapshotEncrypted)) as unknown : null }

// A feature can preserve the material that was actually inspected when its current round closes.
export async function finalizeFeatureSnapshot(requestId: number, roundNo: number, snapshot: unknown, actorId: ActorId, tx: DbClient) {
  await approvalsRepository.updateSubmissionSnapshot(requestId, roundNo, encrypt(JSON.stringify(snapshot)), actorId, tx)
}

// Hiring uses the ordinary engine with four mandatory human checks. Role IDs come from configuration, never names.
export function hiringRoute(companyId: number) { return chainsService.hiringRouteOf(companyId) }
export async function hiringChain(companyId: number) {
  const steps = await chainsService.stepsFor(['HIRING'], companyId)
  chainsService.assertHiringChain(steps)
  return steps
}
// Internal feature access: its service owns candidate scope/eligibility; this does not expose an unguarded API.
export function requestForFeature(requestId: number, db: DbClient = prisma) { return approvalsRepository.findRequest(requestId, db) }
// A hiring review whose terms changed keeps its place (the user, 2026-12-18 - replaces "a change supersedes it"): a new round
// of the same request, the steps before `reopenFromStepNo` carried with their decisions (or skips), the rest waiting again
// (a step skipped when raised stays skipped); the round's snapshot is the changed terms. Inside the feature's transaction;
// send the notices after it (finishAndNotify).
export async function amendRequest(requestId: number, input: { reopenFromStepNo: number; summary: string; snapshot: unknown }, actorId: ActorId, tx: DbClient) {
  await approvalsRepository.lockRequest(requestId, tx)
  const request = await approvalsRepository.findRequest(requestId, tx)
  if (!request || request.status !== 'PENDING') throw new ORPCError('CONFLICT', { message: 'This review is no longer waiting - reload' })
  const roundNo = request.currentRound + 1
  const steps: approvalsRepository.NewStep[] = request.steps.map((s) => {
    const base = { stepNo: s.stepNo, approverType: s.approverType, roleId: s.roleId, roleName: s.roleName, accessArea: s.accessArea, allowDelegation: s.allowDelegation, seesConfidential: s.seesConfidential, slaHours: s.slaHours, onBreach: s.onBreach, escalateRoleId: s.escalateRoleId, escalateRoleName: s.escalateRoleName, approverId: s.approverId }
    if (s.status === 'SKIPPED') return { ...base, status: 'SKIPPED' as const, note: s.note }
    if (s.stepNo < input.reopenFromStepNo && s.status === 'APPROVED') {
      return { ...base, status: 'APPROVED' as const, note: s.note, openedAt: s.openedAt, openedById: s.openedById, decidedAt: s.decidedAt, decidedById: s.decidedById, comment: s.comment, isOverride: s.isOverride, overrideScope: s.overrideScope, overriddenForId: s.overriddenForId, delegatedFromId: s.delegatedFromId, delegationId: s.delegationId }
    }
    return { ...base, status: 'WAITING' as const }
  })
  await approvalsRepository.cancelOpenSteps(requestId, actorId, tx)
  await approvalsRepository.restartReview(requestId, roundNo, input.summary, steps, actorId, tx)
  await approvalsRepository.saveSubmission(requestId, roundNo, input.summary, encrypt(JSON.stringify(input.snapshot)), actorId, tx)
  return { roundNo, outcome: await advance(requestId, actorId, tx) }
}
export async function supersedeRequest(requestId: number, actorId: ActorId, tx: DbClient) {
  const row = await approvalsRepository.findRequest(requestId, tx)
  if (!row || !['PENDING','SENT_BACK','APPROVED'].includes(row.status)) return
  await approvalsRepository.cancelOpenSteps(requestId, actorId, tx)
  await approvalsRepository.updateRequest(requestId, {status:'CANCELLED',cancelReason:'Superseded by revised hiring terms or routing.',closedAt:new Date(),closedById:actorId}, actorId, tx)
}

// Returns true when an active approval chain has at least one step configured for the given kinds on a company.
export async function hasApprovalChainFor(kinds: ApprovalKind[], companyId: number) {
  return (await chainsService.stepsFor(kinds, companyId)).length > 0
}
