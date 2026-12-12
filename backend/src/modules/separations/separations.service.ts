import { reportFile, reportSheet } from '#core/excel/report'
import { ORPCError } from '@orpc/server'
import { z } from 'zod'
import { assertAccess, assertSelfService } from '#core/auth/access'
import { SYSTEM_SCOPE, assertGroupWide, assertWholeSlice, hasLevelAt, levelOver, scopeOf } from '#core/auth/scope'
import { prisma, SYSTEM_ACTOR, type DbClient, type ActorId } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { companiesService } from '#modules/organization'
import { accountsService } from '#modules/accounts'
import { payrollService } from '#modules/payroll'
import { assetsService } from '#modules/assets'
import { employeeLettersService } from '#modules/employee-letters'
import { employeesService } from '#modules/employees'
import { today, formatDate } from '#shared/utils/dates'
import * as repository from './separations.repository.js'
import { createForCase as createInterview } from './interviews/interviews.service.js'
import * as schema from './separations.schema.js'
import { submitInput, type savePolicyInput, type listInput, type resolveNoticeInput } from './separations.schema.js'

const slice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
// Calendar-month notice: clamp to the final day of the target month (31 Jan + one month = 28/29 Feb).
export function noticeEnd(filedOn: Date, months: number) {
  const end = new Date(Date.UTC(filedOn.getUTCFullYear(), filedOn.getUTCMonth() + months + 1, 0))
  return new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), Math.min(filedOn.getUTCDate(), end.getUTCDate())))
}
const missing = () => new ORPCError('NOT_FOUND', { message: 'Exit case not found' })
const noticeOf = (p: NonNullable<Awaited<ReturnType<typeof repository.findSubject>>>, on: Date) => p.confirmationDate && p.confirmationDate <= on ? p.noticeMonthsConfirmed : p.noticeMonthsProbation
export async function setup(viewer: CurrentUser) {
  assertAccess(viewer.access, 'EXIT_MANAGEMENT', 'READ')
  const scope = scopeOf(viewer, 'EXIT_MANAGEMENT')
  const companies = (await companiesService.listCompanies()).filter(c => scope.slices === 'ALL' || scope.slices.some(s => s.companyId === null || s.companyId === c.id)).map(c => ({ id: c.id, code: c.code, name: c.name, canViewPolicy: levelOver(viewer, 'EXIT_MANAGEMENT', slice(c.id)) !== undefined, canEdit: levelOver(viewer, 'EXIT_MANAGEMENT', slice(c.id)) === 'WRITE' }))
  const [roles, hrRoles, reviewerRoles] = await Promise.all([repository.listClearanceRoles(), repository.listRolesFor('EXIT_MANAGEMENT'), repository.listRolesFor('EXIT_INTERVIEWS')])
  return { companies, roles, hrRoles, reviewerRoles, canConfigureGroup: levelOver(viewer, 'EXIT_MANAGEMENT', { companyId: null, plantId: null, departmentId: null }) === 'WRITE' }
}
export async function getPolicy(viewer: CurrentUser, companyId: number | null) {
  assertAccess(viewer.access, 'EXIT_MANAGEMENT', 'READ')
  if (!levelOver(viewer, 'EXIT_MANAGEMENT', { companyId, plantId: null, departmentId: null })) throw new ORPCError('NOT_FOUND', { message: 'Policy not found within your access' })
  const company = companyId === null ? null : await companiesService.getCompany(companyId)
  const [policy, own] = await Promise.all([repository.findPolicy(companyId), repository.findOwnPolicy(companyId)])
  return { company: company ? { id: company.id, code: company.code, name: company.name } : null, inherited: !!policy && policy.companyId !== companyId, updatedAt: own?.updatedAt ?? null, rules: policy?.clearanceRules ?? [], hrFinaliserRoleId: policy?.hrFinaliserRoleId ?? null, terminationApprovalRequired: policy?.terminationApprovalRequired ?? null, interviewEnabled: policy?.interviewEnabled ?? false, interviewReviewerRoleId: policy?.interviewReviewerRoleId ?? null, canEdit: levelOver(viewer, 'EXIT_MANAGEMENT', { companyId, plantId: null, departmentId: null }) === 'WRITE' }
}
export async function savePolicy(viewer: CurrentUser, input: z.infer<typeof savePolicyInput>) {
  assertAccess(viewer.access, 'EXIT_MANAGEMENT', 'WRITE')
  const targets = input.targets ?? [{ companyId: input.companyId, updatedAt: input.updatedAt }]
  if (new Set(targets.map(t => t.companyId)).size !== targets.length) throw new ORPCError('BAD_REQUEST', { message: 'Choose each company once' })
  for (const t of targets) {
    if (t.companyId === null) assertGroupWide(viewer, 'EXIT_MANAGEMENT', 'Shared exit policy')
    else { assertWholeSlice(viewer, 'EXIT_MANAGEMENT', slice(t.companyId), 'Exit policy'); if (!(await companiesService.getCompany(t.companyId)).isActive) throw new ORPCError('CONFLICT', { message: 'This company is inactive' }) }
  }
  const [roles, hrRoles, reviewers] = await Promise.all([repository.listClearanceRoles(), repository.listRolesFor('EXIT_MANAGEMENT'), repository.listRolesFor('EXIT_INTERVIEWS')])
  if (input.rules.some(r => r.isActive && (!r.stage || !roles.some(role => role.id === r.roleId)))) throw new ORPCError('BAD_REQUEST', { message: 'Every active check needs a stage and a role with Exit clearance Edit' })
  if (input.hrFinaliserRoleId && !hrRoles.some(r => r.id === input.hrFinaliserRoleId)) throw new ORPCError('BAD_REQUEST', { message: 'HR finalisation needs Exit management Edit' })
  if (input.interviewEnabled && (!input.interviewReviewerRoleId || !reviewers.some(r => r.id === input.interviewReviewerRoleId))) throw new ORPCError('BAD_REQUEST', { message: 'Choose an Exit interviews Edit role before enabling feedback' })
  await prisma.$transaction(async tx => {
    for (const t of targets) if (!await repository.savePolicy(t.companyId, t.updatedAt, input.rules, viewer.employeeId, tx, { hrFinaliserRoleId: input.hrFinaliserRoleId, terminationApprovalRequired: input.terminationApprovalRequired, interviewEnabled: input.interviewEnabled, interviewReviewerRoleId: input.interviewReviewerRoleId })) throw new ORPCError('CONFLICT', { message: 'A policy changed. Reopen settings; no policies were saved.' })
  })
  return getPolicy(viewer, input.companyId)
}
export async function mine(viewer: CurrentUser) {
  assertSelfService(viewer)
  const subject = await repository.findSubject(viewer.employeeId)
  if (!subject) throw missing()
  return { employee: { name: employeesService.fullName(subject), employeeCode: subject.employeeCode }, noticeMonths: noticeOf(subject, today()), canSubmit: subject.status === 'ACTIVE' && !subject.dateOfLeaving, items: await decorate(await repository.listOwn(viewer.employeeId), viewer) }
}
async function visible(viewer: CurrentUser, id: number) {
  const record = await repository.findCase(id)
  if (!record) throw missing()
  if (
    record.employeeId !== viewer.employeeId &&
    !hasLevelAt(viewer, 'EXIT_MANAGEMENT', record.employee, 'READ') &&
    !(record.approvalRequestId && await approvalsService.canSeeRequest(viewer, record.approvalRequestId)) &&
    !(record.waiverApprovalRequestId && await approvalsService.canSeeRequest(viewer, record.waiverApprovalRequestId)) &&
    !record.clearances.some(c => c.roleId === viewer.activeRoleId && hasLevelAt(viewer, 'EXIT_CLEARANCE', record.employee, 'READ'))
  ) throw missing()
  return record
}
async function decorate(rows: Awaited<ReturnType<typeof repository.listOwn>>, viewer: CurrentUser) {
  const states = await approvalsService.statusOf(rows.flatMap(r => [r.approvalRequestId, r.waiverApprovalRequestId].filter((id): id is number => id !== null)))
  return rows.map(r => {
    const approval = r.approvalRequestId ? states.get(r.approvalRequestId) ?? null : null
    const ownOpen = r.kind === 'RESIGNATION' && r.employeeId === viewer.employeeId && viewer.activeRoleId === null && r.state === 'SUBMITTED' && r.approvalRequestId !== null
    return { phase: r.finalisedAt ? 'CLOSED' as const : ['APPROVED', 'EXITED'].includes(r.state) ? r.clearances.length && r.clearances.every(c => !c.isRequired || assessed(c.state)) ? 'POST_CLEARANCE' as const : 'CLEARANCE' as const : 'APPROVAL' as const, id: r.id, employee: { name: employeesService.fullName(r.employee), employeeCode: r.employee.employeeCode }, company: r.company, kind: r.kind, state: r.state, reason: r.reason, filedOn: r.filedOn, requestedLwd: r.requestedLwd, approvedLwd: r.approvedLwd, noticeMonths: r.noticeMonths, noticeResolutionReason: r.noticeResolutionReason, finalisedAt: r.finalisedAt, finalisationNote: r.finalisationNote, accessClosedAt: r.accessClosedAt, interview: r.interview, waiverApprovalRequestId: r.waiverApprovalRequestId, waiverAppliedAt: r.waiverAppliedAt, waiverStatus: r.waiverApprovalRequestId ? states.get(r.waiverApprovalRequestId)?.status ?? null : null, waivedNoticeDays: r.waivedNoticeDays, clearances: r.clearances.map(c => ({ id: c.id, stage: c.stage, roleId: c.roleId, approvalRequestId: c.approvalRequestId, label: c.label, roleName: c.role.name, isRequired: c.isRequired, state: c.state, note: c.note })), approvalRequestId: r.approvalRequestId, approval, canResolveNotice: r.employeeId !== viewer.employeeId && r.state === 'SUBMITTED' && r.noticeMonths === null && hasLevelAt(viewer, 'EXIT_MANAGEMENT', r.employee, 'WRITE'), canWithdraw: ownOpen, canCorrect: ownOpen && approval?.status === 'SENT_BACK' }
  })
}
export async function getBy(viewer: CurrentUser, input: { id: number } | { approvalRequestId: number }) {
  if ('id' in input) return getCase(viewer, input.id)
  const check = await repository.findClearanceByApproval(input.approvalRequestId)
  const record = await repository.findByApproval(input.approvalRequestId) ?? await repository.findByWaiver(input.approvalRequestId) ?? (check ? await repository.findCase(check.separationCaseId) : null)
  if (!record) throw missing()
  return getCase(viewer, record.id)
}
export async function getCase(viewer: CurrentUser, id: number) {
  const r = await visible(viewer, id)
  const policy = await repository.findPolicy(r.companyId)
  const canManage = r.employeeId !== viewer.employeeId && hasLevelAt(viewer, 'EXIT_MANAGEMENT', r.employee, 'WRITE')
  const settlement = r.approvedLwd ? await payrollService.exitSettlementStatus(r.employeeId, r.approvedLwd) : { runId: null, status: 'NOT_PREPARED' as const }
  const payrollVisible = levelOver(viewer, 'PAYROLL', slice(r.companyId)) !== undefined
  const canFinalise = canManage && (viewer.isSuperAdmin || !!policy?.hrFinaliserRoleId && viewer.activeRoleId === policy.hrFinaliserRoleId)
  const base = (await decorate([r], viewer))[0]!
  const clearances = await Promise.all(base.clearances.map(async c => ({ ...c, canOpenReview: c.approvalRequestId !== null && await approvalsService.canSeeRequest(viewer, c.approvalRequestId) })))
  return { ...base, clearances, canOpenApproval: r.approvalRequestId !== null && await approvalsService.canSeeRequest(viewer, r.approvalRequestId), canOpenDocuments: hasLevelAt(viewer, 'EMPLOYEES', r.employee, 'READ') && hasLevelAt(viewer, 'EMPLOYEE_DOCUMENTS', r.employee, 'READ'), canIssueLetters: canManage && hasLevelAt(viewer, 'EMPLOYEES', r.employee, 'READ') && hasLevelAt(viewer, 'EMPLOYEE_DOCUMENTS', r.employee, 'WRITE'), canFinaliseNow: canFinalise && base.phase === 'POST_CLEARANCE' && r.approvedLwd !== null && r.approvedLwd < today() && !r.finalisedAt, settlement: { status: settlement.status, runId: payrollVisible ? settlement.runId : null, canOpenPayroll: payrollVisible }, canManage, canFinalise, canReadFeedback: !!r.interview && r.interview.reviewerRoleId === viewer.activeRoleId && hasLevelAt(viewer, 'EXIT_INTERVIEWS', r.employee, 'READ'), own: r.employeeId === viewer.employeeId }
}
export async function list(viewer: CurrentUser, input: z.infer<typeof listInput>) {
  assertAccess(viewer.access, 'EXIT_MANAGEMENT', 'READ')
  const result = await repository.list(scopeOf(viewer, 'EXIT_MANAGEMENT'), input)
  return { items: await decorate(result.items, viewer), total: result.total, page: input.page }
}
export async function submit(viewer: CurrentUser, input: z.infer<typeof submitInput>) {
  assertSelfService(viewer)
  const filedOn = today()
  if (input.requestedLwd < filedOn) throw new ORPCError('BAD_REQUEST', { message: 'Requested last working day cannot be before today (India time)' })
  const result = await prisma.$transaction(async tx => {
    await assetsService.lockCustody(viewer.employeeId, tx)
    const subject = await repository.findSubject(viewer.employeeId, tx)
    if (!subject || subject.status !== 'ACTIVE' || subject.dateOfLeaving) throw new ORPCError('CONFLICT', { message: 'Only an active employee without an existing leaving date can submit a resignation' })
    if (input.requestedLwd < subject.dateOfJoining) throw new ORPCError('BAD_REQUEST', { message: 'Last working day cannot be before joining' })
    const company = await companiesService.getCompany(subject.companyId, tx)
    if (!company.isActive) throw new ORPCError('CONFLICT', { message: 'Your company is inactive. Contact HR.' })
    const policy = await repository.findPolicy(subject.companyId, tx)
    const record = await repository.create({ employeeId: subject.id, companyId: subject.companyId, kind: 'RESIGNATION', reason: input.reason, filedOn, requestedLwd: input.requestedLwd, noticeMonths: noticeOf(subject, filedOn) }, viewer.employeeId, tx)
    const request = await approvalsService.raiseRequest({ employeeId: subject.id, requestedById: viewer.employeeId, feature: 'SEPARATION', kinds: ['SEPARATION'], summary: `Resignation · requested LWD ${formatDate(input.requestedLwd)}. ${input.reason}` }, tx)
    await repository.update(record.id, { approvalRequestId: request.id }, viewer.employeeId, tx)
    for (const rule of policy?.clearanceRules ?? []) if (rule.isActive) await repository.createClearance({ separationCaseId: record.id, label: rule.label, stage: rule.stage, roleId: rule.roleId, isRequired: rule.isRequired }, viewer.employeeId, tx)
    return { caseId: record.id, request }
  })
  await approvalsService.finishAndNotify(result.request.id, result.request.outcome)
  return getCase(viewer, result.caseId)
}
export async function withdraw(viewer: CurrentUser, id: number) {
  assertSelfService(viewer)
  const record = await visible(viewer, id)
  if (record.employeeId !== viewer.employeeId) throw missing()
  if (record.kind !== 'RESIGNATION' || record.state !== 'SUBMITTED' || !record.approvalRequestId) throw new ORPCError('CONFLICT', { message: 'Only a resignation still awaiting approval can be withdrawn' })
  await approvalsService.cancel(viewer, { id: record.approvalRequestId, reason: 'Employee withdrew resignation' })
  return getCase(viewer, id)
}
export async function resolveNotice(viewer: CurrentUser, input: z.infer<typeof resolveNoticeInput>) {
  const record = await visible(viewer, input.id)
  if (record.employeeId === viewer.employeeId || !hasLevelAt(viewer, 'EXIT_MANAGEMENT', record.employee, 'WRITE')) throw new ORPCError('FORBIDDEN', { message: 'Resolving notice needs Exit management Edit covering another employee' })
  if (!await repository.resolveNotice(input.id, { noticeMonths: input.noticeMonths, noticeResolutionReason: input.reason, noticeResolvedAt: new Date(), noticeResolvedById: viewer.employeeId }, viewer.employeeId)) throw new ORPCError('CONFLICT', { message: 'Notice is already resolved or the case is no longer awaiting approval' })
  return getCase(viewer, input.id)
}
async function onClosed(requestId: number, state: 'APPROVED' | 'REJECTED' | 'WITHDRAWN', actorId: ActorId, tx: DbClient) {
  const record = await repository.findByApproval(requestId, tx)
  if (!record || record.state !== 'SUBMITTED') throw new ORPCError('CONFLICT', { message: 'This resignation is no longer awaiting a decision' })
  if (state === 'APPROVED') {
    if (record.kind === 'RESIGNATION' && record.noticeMonths === null) throw new ORPCError('CONFLICT', { message: 'HR must resolve the missing appointment notice terms in the exit case before approval' })
    if (record.kind === 'RESIGNATION' && record.requestedLwd < noticeEnd(record.filedOn, record.noticeMonths!) && !record.waiverAppliedAt) throw new ORPCError('CONFLICT', { message: 'Requested LWD is shorter than the recorded notice. HR must obtain a separate notice waiver approval first.' })
    if (record.requestedLwd < today()) throw new ORPCError('CONFLICT', { message: 'The requested LWD has passed. Withdraw this request and submit a current date.' })
    const subject = await repository.findSubject(record.employeeId, tx)
    if (!subject || subject.status !== 'ACTIVE' || subject.dateOfLeaving || subject.companyId !== record.companyId) throw new ORPCError('CONFLICT', { message: 'Employment or company has changed. HR must review this case.' })
  }
  if (state === 'APPROVED') await employeesService.applyExitNotice(record.employeeId, record.companyId, record.requestedLwd, actorId, tx)
  await repository.update(record.id, { state, ...(state === 'APPROVED' ? { approvedLwd: record.requestedLwd } : {}) }, actorId, tx)
  if (state === 'APPROVED') { await startNext(record.id, actorId, tx); await createInterview(record.id, actorId, tx) }
}
approvalsService.registerFeature('SEPARATION', {
  label: 'Exit approval',
  poolArea: kinds => kinds.includes('TERMINATION') ? 'EXIT_TERMINATIONS' : 'EXIT_MANAGEMENT',
  lockSubject: assetsService.lockCustody,
  canDecide: async (viewer, id, db) => {
    const r = await repository.findByApproval(id, db) ?? await repository.findByWaiver(id, db)
    if (!r) return false
    if (viewer.activeRoleId === null) return r.kind === 'RESIGNATION' && r.waiverApprovalRequestId !== id
    return hasLevelAt(viewer, r.kind === 'TERMINATION' ? 'EXIT_TERMINATIONS' : 'EXIT_MANAGEMENT', r.employee, 'WRITE')
  },
  onApproved: (id, actor, tx) => closeExitApproval(id, 'APPROVED', actor, tx),
  onRejected: (id, actor, tx) => closeExitApproval(id, 'REJECTED', actor, tx),
  onCancelled: (id, actor, tx) => closeExitApproval(id, 'WITHDRAWN', actor, tx),
  canView: (viewer, placement) => hasLevelAt(viewer, 'EXIT_MANAGEMENT', placement, 'READ'),
  canCancel: (viewer, placement) => hasLevelAt(viewer, 'EXIT_MANAGEMENT', placement, 'WRITE'),
  link: () => '/exits',
  revision: {
    kinds: ['SEPARATION'],
    snapshot: async (requestId, tx) => {
      const r = (await repository.findByApproval(requestId, tx))!
      return { requestedLwd: r.requestedLwd, reason: r.reason, noticeMonths: r.noticeMonths, filedOn: r.filedOn }
    },
    correct: async (requestId, viewer, input, tx) => {
      const r = await repository.findByApproval(requestId, tx)
      if (!r || r.employeeId !== viewer.employeeId) throw new ORPCError('FORBIDDEN')
      if (r.kind !== 'RESIGNATION' || r.state !== 'SUBMITTED') throw new ORPCError('CONFLICT', { message: 'Only a resignation awaiting approval can be corrected' })
      const v = submitInput.parse(input)
      if (v.requestedLwd < today()) throw new ORPCError('BAD_REQUEST', { message: 'Requested last working day cannot be before today (India time)' })
      const subject = await repository.findSubject(r.employeeId, tx)
      if (!subject || subject.status !== 'ACTIVE' || subject.dateOfLeaving) throw new ORPCError('CONFLICT', { message: 'Only an active employee without an existing leaving date can resubmit a resignation' })
      if (v.requestedLwd < subject.dateOfJoining) throw new ORPCError('BAD_REQUEST', { message: 'Last working day cannot be before joining' })
      const company = await companiesService.getCompany(subject.companyId, tx)
      if (!company.isActive) throw new ORPCError('CONFLICT', { message: 'Your company is inactive. Contact HR.' })
      if (r.waiverApprovalRequestId && r.requestedLwd.getTime() !== v.requestedLwd.getTime()) throw new ORPCError('CONFLICT', { message: 'Withdraw this resignation and file again to change a date with a notice waiver request' })
      await repository.update(r.id, { requestedLwd: v.requestedLwd, reason: v.reason }, viewer.employeeId, tx)
      return `Resignation · requested LWD ${formatDate(v.requestedLwd)}. ${v.reason}`
    },
  },
})

export async function exportCases(viewer: CurrentUser, input: z.infer<typeof listInput>) {
  assertAccess(viewer.access, 'EXIT_MANAGEMENT', 'READ')
  const result = await repository.list(scopeOf(viewer, 'EXIT_MANAGEMENT'), { ...input, page: 1, take: 20000 })
  if (result.total > result.items.length) throw new ORPCError('BAD_REQUEST', { message: 'More than 20,000 cases. Narrow the company or status filter.' })
  return reportFile([reportSheet('Exit cases', result.items, [
    { header: 'Employee code', width: 18, value: r => r.employee.employeeCode },
    { header: 'Name', width: 28, value: r => employeesService.fullName(r.employee) },
    { header: 'Company', width: 30, value: r => r.company.name },
    { header: 'Kind', width: 18, value: r => ({RESIGNATION:'Resignation',TERMINATION:'Termination',ABSCONDING:'Absconding',RETIREMENT:'Retirement',CONTRACT_END:'Contract end',DEATH:'Death'})[r.kind] },
    { header: 'Status', width: 18, value: r => ({SUBMITTED:'Awaiting approval',APPROVED:'Approved',REJECTED:'Rejected',WITHDRAWN:'Withdrawn',EXITED:'Exited'})[r.state] },
    { header: 'Filed on', width: 15, date: true, value: r => r.filedOn },
    { header: 'Requested LWD', width: 18, date: true, value: r => r.requestedLwd },
    { header: 'Approved LWD', width: 18, date: true, value: r => r.approvedLwd },
    { header: 'Notice (months)', width: 20, value: r => r.noticeMonths ?? 'Unresolved' },
    { header: 'Reason', width: 50, value: r => r.reason },
    { header: 'Clearances', width: 60, value: r => r.clearances.map(c => `${c.label}: ${{ PENDING: 'Pending', CLEARED: 'Cleared', BLOCKED: 'Needs HR review', WAIVED: 'Waived', REFERRED_TO_FINANCE: 'Referred to Finance' }[c.state]}`).join('; ') },
    { header: 'HR finalised', width: 22, dateTime: true, value: r => r.finalisedAt },
    { header: 'Business access ended', width: 22, dateTime: true, value: r => r.accessClosedAt },
  ])], { title: 'Exit case register', preparedBy: viewer.name, coverage: 'Cases within the active role Exit management View scope; current employee placement. No salary or payment figures.', filters: [{ label: 'Company', value: input.companyId ? result.items[0]?.company.name ?? 'Selected company (no records)' : 'All within scope' }, { label: 'Status', value: input.state ?? 'All' }] }, `exit-cases-${formatDate(today())}`)
}

const stageOrder = { IT: 0, ADMIN: 1, FINANCE: 2 } as const
const assessed = (state: string) => ['CLEARED', 'WAIVED', 'REFERRED_TO_FINANCE'].includes(state)
async function startNext(caseId: number, actorId: ActorId, tx: DbClient) {
  const r = await repository.findCase(caseId, tx)
  if (!r || r.finalisedAt || !['APPROVED', 'EXITED'].includes(r.state)) return
  const checks = await repository.clearances(caseId, tx)
  if (checks.some(c => !c.stage) || ['IT', 'ADMIN', 'FINANCE'].some(s => !checks.some(c => c.stage === s && c.isRequired))) throw new ORPCError('CONFLICT', { message: 'Configure required IT, Admin and Finance responsibilities before approving this exit' })
  const next = checks.filter(c => !assessed(c.state)).sort((a, b) => stageOrder[a.stage!] - stageOrder[b.stage!])[0]
  if (!next) return
  for (const c of checks.filter(c => c.stage === next.stage && !assessed(c.state) && !c.approvalRequestId)) {
    const request = await approvalsService.raiseRequest({ feature: 'EXIT_CLEARANCE', kinds: ['EXIT_CLEARANCE'], employeeId: r.employeeId, requestedById: r.createdById, roleId: c.roleId, summary: `${c.stage} clearance · ${c.label} · LWD ${formatDate(r.approvedLwd!)}` }, tx)
    await repository.updateClearance(c.id, { approvalRequestId: request.id }, actorId, tx)
  }
}
async function clearanceContext(id: number, tx?: DbClient) {
  const c = await repository.findClearanceByApproval(id, tx)
  const r = c ? await repository.findCase(c.separationCaseId, tx) : null
  if (!c || !r || !c.stage || r.finalisedAt || !['APPROVED', 'EXITED'].includes(r.state)) throw new ORPCError('CONFLICT', { message: 'This clearance is no longer awaiting a decision' })
  const earlier = r.clearances.filter(x => x.stage && stageOrder[x.stage] < stageOrder[c.stage!])
  if (earlier.some(x => !assessed(x.state))) throw new ORPCError('CONFLICT', { message: 'Complete the earlier clearance stages first' })
  return { c, r }
}
approvalsService.registerFeature('EXIT_CLEARANCE', {
  label: 'Exit clearance', poolArea: () => 'EXIT_CLEARANCE', lockSubject: assetsService.lockCustody,
  canView: (v, p) => hasLevelAt(v, 'EXIT_CLEARANCE', p, 'READ'),
  canCancel: () => false,
  canDecide: async (v, id, tx) => {
    try { const { c, r } = await clearanceContext(id, tx); return c.roleId === v.activeRoleId && hasLevelAt(v, 'EXIT_CLEARANCE', r.employee, 'WRITE') } catch { return false }
  },
  onApproved: async (id, actorId, tx) => {
    const { c, r } = await clearanceContext(id, tx)
    const held = await assetsService.heldForExit(r.employeeId, r.createdAt, tx)
    const resolutions = await repository.resolutions(r.id, tx)
    const ownHeld = held.filter(a => a.asset.category.clearanceStage === c.stage)
    if (c.stage !== 'FINANCE' && ownHeld.some(a => !resolutions.some(x => x.assetAssignmentId === a.id))) throw new ORPCError('CONFLICT', { message: 'Receive the equipment or refer each outstanding item to Finance first' })
    if (c.stage === 'FINANCE' && (resolutions.some(x => !x.financeOutcome) || held.some(a => !resolutions.some(x => x.assetAssignmentId === a.id && x.financeOutcome)))) throw new ORPCError('CONFLICT', { message: 'Resolve each recovery item before signing Finance clearance' })
    await repository.updateClearance(c.id, { state: ownHeld.length ? 'REFERRED_TO_FINANCE' : 'CLEARED', decidedAt: new Date(), decidedById: actorId }, actorId, tx)
    await startNext(r.id, actorId, tx)
  },
  onRejected: async (id, actorId, tx) => { const { c } = await clearanceContext(id, tx); await repository.updateClearance(c.id, { state: 'BLOCKED', decidedAt: new Date(), decidedById: actorId, note: 'Clearance rejected. HR must review and reopen with a reason.' }, actorId, tx) },
  onCancelled: async () => { throw new ORPCError('CONFLICT', { message: 'Clearance is managed through the exit case' }) },
  link: () => '/exits',
})
export async function subjects(viewer: CurrentUser, search: string) {
  assertAccess(viewer.access, 'EXIT_TERMINATIONS', 'WRITE')
  return (await repository.subjects(scopeOf(viewer, 'EXIT_TERMINATIONS', 'WRITE'), scopeOf(viewer, 'EXIT_MANAGEMENT', 'WRITE'), search)).map(p => ({ employeeCode: p.employeeCode, name: employeesService.fullName(p) }))
}
export async function terminate(viewer: CurrentUser, input: z.infer<typeof schema.terminationInput>) {
  assertAccess(viewer.access, 'EXIT_TERMINATIONS', 'WRITE')
  const subject = await repository.subjectByCode(scopeOf(viewer, 'EXIT_TERMINATIONS', 'WRITE'), input.employeeCode.toUpperCase())
  if (!subject) throw missing()
  if (subject.id === viewer.employeeId || !hasLevelAt(viewer, 'EXIT_MANAGEMENT', subject, 'WRITE')) throw new ORPCError('FORBIDDEN', { message: 'HR needs Exit management and Terminations Edit covering another employee' })
  if (input.requestedLwd < today() || input.requestedLwd < subject.dateOfJoining) throw new ORPCError('BAD_REQUEST', { message: 'Choose a last working day on or after today and joining' })
  const result = await prisma.$transaction(async tx => {
    await assetsService.lockCustody(subject.id, tx)
    const fresh = await repository.findSubject(subject.id, tx)
    if (!fresh || fresh.status !== 'ACTIVE' || fresh.dateOfLeaving || fresh.companyId !== subject.companyId) throw new ORPCError('CONFLICT', { message: 'Employment changed. Review this employee.' })
    const policy = await repository.findPolicy(subject.companyId, tx)
    if (policy?.terminationApprovalRequired === null || !policy) throw new ORPCError('CONFLICT', { message: 'Enter the termination approval policy first; no default is assumed' })
    const r = await repository.create({ employeeId: subject.id, companyId: subject.companyId, kind: 'TERMINATION', reason: input.reason, filedOn: today(), requestedLwd: input.requestedLwd, noticeMonths: null }, viewer.employeeId, tx)
    for (const rule of policy.clearanceRules.filter(x => x.isActive)) await repository.createClearance({ separationCaseId: r.id, label: rule.label, stage: rule.stage, roleId: rule.roleId, isRequired: rule.isRequired }, viewer.employeeId, tx)
    if (!policy.terminationApprovalRequired) { await onClosedDirect(r.id, viewer.employeeId, tx); return { id: r.id, request: null } }
    const request = await approvalsService.raiseRequest({ feature: 'SEPARATION', kinds: ['TERMINATION'], employeeId: subject.id, requestedById: viewer.employeeId, summary: `HR termination · LWD ${formatDate(input.requestedLwd)}. ${input.reason}` }, tx)
    await repository.update(r.id, { approvalRequestId: request.id }, viewer.employeeId, tx)
    return { id: r.id, request }
  })
  if (result.request) await approvalsService.finishAndNotify(result.request.id, result.request.outcome)
  return getCase(viewer, result.id)
}
async function onClosedDirect(id: number, actorId: ActorId, tx: DbClient) {
  const r = (await repository.findCase(id, tx))!
  await employeesService.applyExitNotice(r.employeeId, r.companyId, r.requestedLwd, actorId, tx)
  await repository.update(id, { state: 'APPROVED', approvedLwd: r.requestedLwd }, actorId, tx)
  await startNext(id, actorId, tx)
  await createInterview(id, actorId, tx)
}
export async function clearance(viewer: CurrentUser, id: number) {
  const r = await visible(viewer, id)
  const own = r.employeeId === viewer.employeeId
  const hr = hasLevelAt(viewer, 'EXIT_MANAGEMENT', r.employee, 'READ')
  const stages = r.clearances.filter(c => c.roleId === viewer.activeRoleId && hasLevelAt(viewer, 'EXIT_CLEARANCE', r.employee, 'READ')).map(c => c.stage)
  if (!own && !hr && !stages.length) throw missing()
  const finance = stages.includes('FINANCE')
  const ready = (stage: 'IT' | 'ADMIN' | 'FINANCE' | null) => stage !== null && r.clearances.some(c => c.stage === stage && c.roleId === viewer.activeRoleId && c.approvalRequestId && !assessed(c.state)) && r.clearances.filter(c => c.stage && stageOrder[c.stage] < stageOrder[stage]).every(c => assessed(c.state))
  const [held, resolutions] = await Promise.all([assetsService.heldForExit(r.employeeId, r.createdAt), repository.resolutions(id)])
  return { items: held.filter(a => own || hr || finance || stages.includes(a.asset.category.clearanceStage)).map(a => ({ assignmentId: a.id, assetId: a.assetId, assetTag: a.asset.assetTag, serialNumber: a.asset.serialNumber, category: a.asset.category.name, stage: a.asset.category.clearanceStage, returnedAt: a.returnedAt, condition: a.returnCondition, state: a.asset.serviceState, canRefer: !own && !r.finalisedAt && (a.returnCondition === 'DAMAGED' || a.asset.serviceState === 'LOST') && stages.includes(a.asset.category.clearanceStage) && ready(a.asset.category.clearanceStage) && hasLevelAt(viewer, 'EXIT_CLEARANCE', r.employee, 'WRITE') })), resolutions: resolutions.filter(x => own || hr || finance || held.some(a => a.id === x.assetAssignmentId && stages.includes(a.asset.category.clearanceStage))).map(x => ({ id: x.id, assignmentId: x.assetAssignmentId, assetTag: x.assignment.asset.assetTag, note: x.note, outcome: x.financeOutcome, ...(finance ? { proposedAmount: x.proposedAmount === null ? null : Number(x.proposedAmount), approvedAmount: x.approvedAmount === null ? null : Number(x.approvedAmount), currency: x.currency, financeNote: x.financeNote } : {}) })), canResolveFinance: !own && !r.finalisedAt && finance && ready('FINANCE') && hasLevelAt(viewer, 'EXIT_CLEARANCE', r.employee, 'WRITE') }
}
export async function referAsset(viewer: CurrentUser, input: z.infer<typeof schema.referAssetInput>) {
  const record = await visible(viewer, input.id)
  await prisma.$transaction(async tx => {
    await assetsService.lockCustody(record.employeeId, tx)
    const r = (await repository.findCase(record.id, tx))!
    if (r.finalisedAt || !['APPROVED', 'EXITED'].includes(r.state) || r.employeeId === viewer.employeeId) throw new ORPCError('CONFLICT')
    const a = (await assetsService.heldForExit(r.employeeId, r.createdAt, tx)).find(x => x.id === input.assignmentId)
    if (!a) throw new ORPCError('NOT_FOUND', { message: 'Outstanding custody not found' })
    if (a.returnCondition !== 'DAMAGED' && a.asset.serviceState !== 'LOST') throw new ORPCError('CONFLICT', { message: 'Record the equipment as missing in Assets before referring a recovery to Finance' })
    if (!r.clearances.some(c => c.roleId === viewer.activeRoleId && c.stage === a.asset.category.clearanceStage) || !hasLevelAt(viewer, 'EXIT_CLEARANCE', r.employee, 'WRITE')) throw new ORPCError('FORBIDDEN')
    const stage = r.clearances.find(c => c.roleId === viewer.activeRoleId && c.stage === a.asset.category.clearanceStage)!
    if (!stage.approvalRequestId) throw new ORPCError('CONFLICT', { message: 'This clearance stage has not opened yet' })
    await clearanceContext(stage.approvalRequestId, tx)
    if ((await repository.resolutions(r.id, tx)).some(x => x.assetAssignmentId === a.id)) throw new ORPCError('CONFLICT', { message: 'This item is already referred' })
    await repository.createResolution({ separationCaseId: r.id, assetAssignmentId: a.id, issueKind: a.returnCondition === 'DAMAGED' ? 'DAMAGE' : 'LOSS', note: input.note, proposedAmount: input.proposedAmount, currency: input.currency }, viewer.employeeId, tx)
  })
  return clearance(viewer, input.id)
}
export async function resolveFinance(viewer: CurrentUser, input: z.infer<typeof schema.financeInput>) {
  const record = await visible(viewer, input.id)
  await prisma.$transaction(async tx => {
    await assetsService.lockCustody(record.employeeId, tx)
    const r = (await repository.findCase(record.id, tx))!
    const c = r.clearances.find(x => x.stage === 'FINANCE' && x.roleId === viewer.activeRoleId)
    if (!c?.approvalRequestId || r.employeeId === viewer.employeeId || !hasLevelAt(viewer, 'EXIT_CLEARANCE', r.employee, 'WRITE')) throw new ORPCError('FORBIDDEN')
    await clearanceContext(c.approvalRequestId, tx)
    if (assessed(c.state)) throw new ORPCError('CONFLICT', { message: 'Finance already signed; HR must reopen clearance before changing a recovery decision' })
    const x = await repository.findResolution(input.resolutionId, tx)
    if (!x || x.separationCaseId !== r.id) throw missing()
    if (input.outcome === 'RECOVERED' && !x.assignment.returnedAt) throw new ORPCError('CONFLICT', { message: 'IT or Admin must physically receive this unit first' })
    if (input.outcome === 'RECOVERY_ACCEPTED' && !input.currency) throw new ORPCError('BAD_REQUEST', { message: 'The proposed recovery needs its currency first' })
    if (input.outcome !== 'RECOVERED') await assetsService.closeAcceptedRecovery(x.assetAssignmentId, `Exit clearance case ${r.id}: Finance ${input.outcome === 'WAIVED' ? 'waived' : 'accepted'} recovery. No physical return recorded.`, viewer.employeeId, tx)
    await repository.updateResolution(x.id, { financeOutcome: input.outcome, currency: input.outcome === 'RECOVERY_ACCEPTED' ? input.currency : x.currency, approvedAmount: input.outcome === 'RECOVERY_ACCEPTED' ? input.amount : null, financeNote: input.note, decidedAt: new Date(), decidedById: viewer.employeeId }, viewer.employeeId, tx)
  })
  return clearance(viewer, input.id)
}
export async function reopenClearance(viewer: CurrentUser, input: z.infer<typeof schema.noteInput>) {
  const r = await visible(viewer, input.id)
  if (r.employeeId === viewer.employeeId || !hasLevelAt(viewer, 'EXIT_MANAGEMENT', r.employee, 'WRITE')) throw new ORPCError('FORBIDDEN')
  await prisma.$transaction(async tx => {
    await assetsService.lockCustody(r.employeeId, tx)
    const fresh = await repository.findCase(r.id, tx)
    if (!fresh || fresh.finalisedAt || !['APPROVED', 'EXITED'].includes(fresh.state) || !fresh.clearances.some(c => c.approvalRequestId)) throw new ORPCError('CONFLICT', { message: 'Only routed clearance before HR finalisation can be reopened' })
    await invalidateClearance(r.employeeId, viewer.employeeId, tx, input.note, r.id)
  })
  return getCase(viewer, r.id)
}
async function invalidateClearance(employeeId: number, actorId: ActorId, tx: DbClient, note = 'Asset custody changed; review current recovery facts', caseId?: number) {
  for (const r of await repository.activeForSubject(employeeId, tx)) {
    if (caseId !== undefined && r.id !== caseId) continue
    for (const c of r.clearances) {
      if (c.approvalRequestId) await approvalsService.restartClearance(c.approvalRequestId, c.roleId, `${c.label} · review again: ${note}`, actorId, tx)
      await repository.updateClearance(c.id, { state: 'PENDING', note, decidedAt: null, decidedById: null }, actorId, tx)
    }
    await startNext(r.id, actorId, tx)
  }
}
assetsService.registerCustodyChanged((id, actor, tx) => invalidateClearance(id, actor, tx))
export async function applyPolicy(viewer: CurrentUser, input: z.infer<typeof schema.noteInput>) {
  const r = await visible(viewer, input.id)
  if (r.employeeId === viewer.employeeId || !hasLevelAt(viewer, 'EXIT_MANAGEMENT', r.employee, 'WRITE')) throw new ORPCError('FORBIDDEN')
  await prisma.$transaction(async tx => {
    await assetsService.lockCustody(r.employeeId, tx)
    const fresh = (await repository.findCase(r.id, tx))!
    if (!['SUBMITTED', 'APPROVED', 'EXITED'].includes(fresh.state) || fresh.finalisedAt || fresh.clearances.some(c => c.approvalRequestId || c.state !== 'PENDING')) throw new ORPCError('CONFLICT', { message: 'Policy can only be applied before clearance routing starts' })
    const policy = await repository.findPolicy(r.companyId, tx)
    if (!policy) throw new ORPCError('CONFLICT', { message: 'Configure an exit policy first' })
    await repository.removeUnroutedClearances(r.id, tx)
    for (const c of policy.clearanceRules.filter(x => x.isActive)) {
      const check = await repository.createClearance({ separationCaseId: r.id, label: c.label, stage: c.stage, roleId: c.roleId, isRequired: c.isRequired }, viewer.employeeId, tx)
      await repository.updateClearance(check.id, { note: `Policy applied: ${input.note}` }, viewer.employeeId, tx)
    }
    await startNext(r.id, viewer.employeeId, tx)
  })
  return getCase(viewer, r.id)
}
export async function requestWaiver(viewer: CurrentUser, input: z.infer<typeof schema.waiverInput>) {
  const record = await visible(viewer, input.id)
  if (record.employeeId === viewer.employeeId || !hasLevelAt(viewer, 'EXIT_MANAGEMENT', record.employee, 'WRITE')) throw new ORPCError('FORBIDDEN')
  const request = await prisma.$transaction(async tx => {
    await assetsService.lockCustody(record.employeeId, tx)
    const r = (await repository.findCase(record.id, tx))!
    if (r.kind !== 'RESIGNATION' || r.state !== 'SUBMITTED' || r.noticeMonths === null || r.waiverApprovalRequestId) throw new ORPCError('CONFLICT', { message: 'Resolve notice first; one waiver request is allowed for this resignation' })
    const shortDays = Math.max(0, Math.round((noticeEnd(r.filedOn, r.noticeMonths).getTime() - r.requestedLwd.getTime()) / 86400000))
    if (input.days !== shortDays || !shortDays) throw new ORPCError('BAD_REQUEST', { message: `This date requires a waiver of ${shortDays} calendar days` })
    const req = await approvalsService.raiseRequest({ feature: 'SEPARATION', kinds: ['NOTICE_WAIVER'], employeeId: r.employeeId, requestedById: viewer.employeeId, summary: `Notice waiver · ${input.days} days · ${input.reason}`, submissionSnapshot: { caseId: r.id, requestedLwd: r.requestedLwd.toISOString(), days: input.days } }, tx)
    await repository.update(r.id, { waivedNoticeDays: input.days, waiverReason: input.reason, waiverApprovalRequestId: req.id }, viewer.employeeId, tx)
    return req
  })
  await approvalsService.finishAndNotify(request.id, request.outcome)
  return getCase(viewer, record.id)
}
async function closeExitApproval(id: number, state: 'APPROVED' | 'REJECTED' | 'WITHDRAWN', actor: ActorId, tx: DbClient) {
  const waiver = await repository.findByWaiver(id, tx)
  if (!waiver) return onClosed(id, state, actor, tx)
  if (waiver.state !== 'SUBMITTED') throw new ORPCError('CONFLICT', { message: 'The resignation is no longer awaiting approval' })
  const snapshot = await approvalsService.featureSnapshot(id, tx)
  const v = z.object({ caseId: z.number(), requestedLwd: z.string(), days: z.number() }).parse(snapshot)
  if (v.caseId !== waiver.id || v.requestedLwd !== waiver.requestedLwd.toISOString() || v.days !== waiver.waivedNoticeDays) throw new ORPCError('CONFLICT', { message: 'The resignation changed after this waiver was proposed' })
  if (state === 'APPROVED') await repository.update(waiver.id, { waiverAppliedAt: new Date(), waiverAppliedById: actor }, actor, tx)
}
export async function finalise(viewer: CurrentUser, input: z.infer<typeof schema.noteInput>) {
  const record = await visible(viewer, input.id)
  if (record.employeeId === viewer.employeeId || !hasLevelAt(viewer, 'EXIT_MANAGEMENT', record.employee, 'WRITE')) throw new ORPCError('FORBIDDEN')
  await prisma.$transaction(async tx => {
    await assetsService.lockCustody(record.employeeId, tx)
    const r = (await repository.findCase(record.id, tx))!
    const policy = await repository.findPolicy(r.companyId, tx)
    if (!viewer.isSuperAdmin && (!policy?.hrFinaliserRoleId || viewer.activeRoleId !== policy.hrFinaliserRoleId)) throw new ORPCError('FORBIDDEN', { message: 'Switch to the configured HR finalisation role' })
    if (r.finalisedAt || !r.approvedLwd || r.approvedLwd >= today() || !['APPROVED', 'EXITED'].includes(r.state)) throw new ORPCError('CONFLICT', { message: 'Finalise only after the approved last working day' })
    if (!r.clearances.length || r.clearances.some(c => c.isRequired && !assessed(c.state))) throw new ORPCError('CONFLICT', { message: 'Complete all required clearance signatures first' })
    const resolutions = await repository.resolutions(r.id, tx)
    const held = await assetsService.heldForExit(r.employeeId, r.createdAt, tx)
    if (resolutions.some(x => !x.financeOutcome) || held.some(a => !resolutions.some(x => x.assetAssignmentId === a.id && x.financeOutcome))) throw new ORPCError('CONFLICT', { message: 'An asset recovery remains unresolved' })
    await repository.update(r.id, { finalisedAt: new Date(), finalisedById: viewer.employeeId, finalisationNote: input.note }, viewer.employeeId, tx)
  })
  return getCase(viewer, record.id)
}

// Internal worker operation for one case. Shared by scheduled batches and explicit operational retries.
export async function closeAccessForCase(id: number) {
  const row = await repository.findCase(id)
  if (!row || row.accessClosedAt || !row.approvedLwd || row.approvedLwd >= today() || !['APPROVED', 'EXITED'].includes(row.state)) return
  await prisma.$transaction(async tx => {
    await assetsService.lockCustody(row.employeeId, tx)
    const r = (await repository.findCase(row.id, tx))!
    if (r.accessClosedAt || !r.approvedLwd || r.approvedLwd >= today()) return
    await employeesService.closeExitEmployment(r.employeeId, r.approvedLwd, SYSTEM_ACTOR, tx)
    await accountsService.closeBusinessSessions(r.employeeId, tx)
    await repository.update(r.id, { state: 'EXITED', accessClosedAt: new Date(), accessClosedById: SYSTEM_ACTOR, closeError: null }, SYSTEM_ACTOR, tx)
  })
}
export async function closeDueAccess() {
  const rows = await repository.due(SYSTEM_SCOPE, today())
  for (const row of rows) {
    try { await closeAccessForCase(row.id) }
    catch (error) { await repository.update(row.id, { closeError: error instanceof Error ? error.message.slice(0, 500) : 'Access closure needs HR review' }, SYSTEM_ACTOR) }
  }
  return `Processed ${rows.length} due exit cases`
}

function shortNoticeDays(r: NonNullable<Awaited<ReturnType<typeof repository.findForSettlement>>>) {
  if (r.kind !== 'RESIGNATION' || r.noticeMonths === null || r.waiverAppliedAt) return null
  const days = Math.max(0, Math.round((noticeEnd(r.filedOn, r.noticeMonths).getTime() - r.approvedLwd!.getTime()) / 86400000))
  return days || null
}
payrollService.registerExitLifecycle({
  detach: async (employeeId, lwd, runId, actorId, tx) => {
    await assetsService.lockCustody(employeeId, tx)
    const r = await repository.findForSettlement(employeeId, lwd, tx)
    if (r?.settlementRunId === runId) await repository.update(r.id, { settlementRunId: null }, actorId, tx)
  },
  handoff: async (employeeId, lwd, runId, actorId, tx) => {
    await assetsService.lockCustody(employeeId, tx)
    const r = await repository.findForSettlement(employeeId, lwd, tx)
    if (!r) {
      if (await repository.latestLifecycle(employeeId, tx)) throw new ORPCError('CONFLICT', { message: 'The payroll leaving date does not match the exit case. HR must reconcile it first.' })
      return null
    }
    if (!r.finalisedAt || r.finalisedById === null) throw new ORPCError('CONFLICT', { message: 'Complete exit clearance and HR finalisation before sending this F&F settlement' })
    if (r.settlementRunId !== null && r.settlementRunId !== runId) throw new ORPCError('CONFLICT', { message: 'This exit is already linked to another F&F run' })
    await repository.update(r.id, { settlementRunId: runId }, actorId, tx)
    return { finalisedAt: r.finalisedAt, finalisedById: r.finalisedById, noticeDaysShort: shortNoticeDays(r), note: r.finalisationNote ?? 'Exit clearance and HR finalisation complete' }
  },
})

employeeLettersService.registerExitLetterGate(async (employeeCode, lastWorkingDay) => {
  const subject = await employeesService.findSummaryByCode(employeeCode)
  if (!subject) return
  const r = await repository.latestLifecycle(subject.id)
  if (!r) return // Explicit HR issuance for a historical leaver without a lifecycle case remains available.
  if (!r.finalisedAt) throw new ORPCError('CONFLICT', { message: 'Complete clearance and HR finalisation before issuing this exit letter' })
  if (subject.companyId !== r.companyId) throw new ORPCError('CONFLICT', { message: 'The employee changed company after this exit; HR must review historical letter issuance' })
  if (!lastWorkingDay || lastWorkingDay.getTime() !== r.approvedLwd!.getTime()) throw new ORPCError('CONFLICT', { message: 'Use the exit case’s approved last working day for this letter' })
})
