import { reportFile, reportSheet } from '#core/excel/report'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import { assertAccess, assertSelfService } from '#core/auth/access'
import { assertWholeSlice, hasLevelAt, levelOver, scopeOf } from '#core/auth/scope'
import { prisma, type DbClient, type ActorId } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { companiesService } from '#modules/organization'
import { employeesService } from '#modules/employees'
import { today, formatDate } from '#shared/utils/dates'
import * as repository from './separations.repository.js'
import type { savePolicyInput, submitInput, listInput, resolveNoticeInput } from './separations.schema.js'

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
  return { companies, roles: companies.some(c => c.canEdit) ? await repository.listClearanceRoles() : [] }
}
export async function getPolicy(viewer: CurrentUser, companyId: number) {
  assertAccess(viewer.access, 'EXIT_MANAGEMENT', 'READ')
  if (!levelOver(viewer, 'EXIT_MANAGEMENT', slice(companyId))) throw new ORPCError('NOT_FOUND', { message: 'Company policy not found within your whole-company access' })
  const company = await companiesService.getCompany(companyId)
  const policy = await repository.findPolicy(companyId)
  return { company: { id: company.id, code: company.code, name: company.name }, updatedAt: policy?.updatedAt ?? null, rules: policy?.clearanceRules ?? [], canEdit: levelOver(viewer, 'EXIT_MANAGEMENT', slice(companyId)) === 'WRITE' }
}
export async function savePolicy(viewer: CurrentUser, input: z.infer<typeof savePolicyInput>) {
  assertAccess(viewer.access, 'EXIT_MANAGEMENT', 'WRITE')
  assertWholeSlice(viewer, 'EXIT_MANAGEMENT', slice(input.companyId), 'Exit policy')
  const company = await companiesService.getCompany(input.companyId)
  if (!company.isActive) throw new ORPCError('CONFLICT', { message: 'This company is inactive' })
  const roles = await repository.listClearanceRoles()
  if (input.rules.some(r => r.isActive && !roles.some(role => role.id === r.roleId))) throw new ORPCError('BAD_REQUEST', { message: 'Every active responsibility needs a role with Exit clearance Edit. Configure it in Roles & access first.' })
  const saved = await prisma.$transaction(tx => repository.savePolicy(input.companyId, input.updatedAt, input.rules, viewer.employeeId, tx))
  if (!saved) throw new ORPCError('CONFLICT', { message: 'This policy changed while you were editing. Close and reopen it to review the latest version.' })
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
  if (record.employeeId !== viewer.employeeId && !hasLevelAt(viewer, 'EXIT_MANAGEMENT', record.employee, 'READ') && !(record.approvalRequestId && await approvalsService.canSeeRequest(viewer, record.approvalRequestId))) throw missing()
  return record
}
async function decorate(rows: Awaited<ReturnType<typeof repository.listOwn>>, viewer: CurrentUser) {
  const states = await approvalsService.statusOf(rows.flatMap(r => r.approvalRequestId ? [r.approvalRequestId] : []))
  return rows.map(r => ({ id: r.id, employee: { name: employeesService.fullName(r.employee), employeeCode: r.employee.employeeCode }, company: r.company, kind: r.kind, state: r.state, reason: r.reason, filedOn: r.filedOn, requestedLwd: r.requestedLwd, approvedLwd: r.approvedLwd, noticeMonths: r.noticeMonths, noticeResolutionReason: r.noticeResolutionReason, clearances: r.clearances.map(c => ({ label: c.label, roleName: c.role.name, isRequired: c.isRequired, state: c.state })), approvalRequestId: r.approvalRequestId, approval: r.approvalRequestId ? states.get(r.approvalRequestId) ?? null : null, canResolveNotice: r.employeeId !== viewer.employeeId && r.state === 'SUBMITTED' && r.noticeMonths === null && hasLevelAt(viewer, 'EXIT_MANAGEMENT', r.employee, 'WRITE'), canWithdraw: r.kind === 'RESIGNATION' && r.employeeId === viewer.employeeId && viewer.activeRoleId === null && r.state === 'SUBMITTED' && r.approvalRequestId !== null }))
}
export async function getBy(viewer: CurrentUser, input: { id: number } | { approvalRequestId: number }) {
  if ('id' in input) return getCase(viewer, input.id)
  const record = await repository.findByApproval(input.approvalRequestId)
  if (!record) throw missing()
  return getCase(viewer, record.id)
}
export async function getCase(viewer: CurrentUser, id: number) { return (await decorate([await visible(viewer, id)], viewer))[0]! }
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
    const subject = await repository.findSubject(viewer.employeeId, tx)
    if (!subject || subject.status !== 'ACTIVE' || subject.dateOfLeaving) throw new ORPCError('CONFLICT', { message: 'Only an active employee without an existing leaving date can submit a resignation' })
    if (input.requestedLwd < subject.dateOfJoining) throw new ORPCError('BAD_REQUEST', { message: 'Last working day cannot be before joining' })
    const company = await companiesService.getCompany(subject.companyId, tx)
    if (!company.isActive) throw new ORPCError('CONFLICT', { message: 'Your company is inactive. Contact HR.' })
    const policy = await repository.findPolicy(subject.companyId, tx)
    const record = await repository.create({ employeeId: subject.id, companyId: subject.companyId, kind: 'RESIGNATION', reason: input.reason, filedOn, requestedLwd: input.requestedLwd, noticeMonths: noticeOf(subject, filedOn) }, viewer.employeeId, tx)
    const request = await approvalsService.raiseRequest({ employeeId: subject.id, requestedById: viewer.employeeId, feature: 'SEPARATION', kinds: ['SEPARATION'], summary: `Resignation · requested LWD ${formatDate(input.requestedLwd)}. ${input.reason}` }, tx)
    await repository.update(record.id, { approvalRequestId: request.id }, viewer.employeeId, tx)
    for (const rule of policy?.clearanceRules ?? []) if (rule.isActive) await repository.createClearance({ separationCaseId: record.id, label: rule.label, roleId: rule.roleId, isRequired: rule.isRequired }, viewer.employeeId, tx)
    return { caseId: record.id, request }
  })
  await approvalsService.finishAndNotify(result.request.id, result.request.outcome)
  return getCase(viewer, result.caseId)
}
export async function withdraw(viewer: CurrentUser, id: number) {
  assertSelfService(viewer)
  const record = await visible(viewer, id)
  if (record.employeeId !== viewer.employeeId) throw missing()
  if (record.state !== 'SUBMITTED' || !record.approvalRequestId) throw new ORPCError('CONFLICT', { message: 'Only a resignation still awaiting approval can be withdrawn' })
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
  if (!record || record.kind !== 'RESIGNATION' || record.state !== 'SUBMITTED') throw new ORPCError('CONFLICT', { message: 'This resignation is no longer awaiting a decision' })
  if (state === 'APPROVED') {
    if (record.noticeMonths === null) throw new ORPCError('CONFLICT', { message: 'HR must resolve the missing appointment notice terms in the exit case before approval' })
    if (record.requestedLwd < noticeEnd(record.filedOn, record.noticeMonths)) throw new ORPCError('CONFLICT', { message: 'Requested LWD is shorter than the recorded notice. A separately approved notice waiver is required; waiver processing is a later stage. Withdraw and submit a date covering notice, or contact HR.' })
    if (record.requestedLwd < today()) throw new ORPCError('CONFLICT', { message: 'The requested LWD has passed. Withdraw this request and submit a current date.' })
    const subject = await repository.findSubject(record.employeeId, tx)
    if (!subject || subject.status !== 'ACTIVE' || subject.dateOfLeaving || subject.companyId !== record.companyId) throw new ORPCError('CONFLICT', { message: 'Employment or company has changed. HR must review this case.' })
  }
  await repository.update(record.id, { state, ...(state === 'APPROVED' ? { approvedLwd: record.requestedLwd } : {}) }, actorId, tx)
}
approvalsService.registerFeature('SEPARATION', {
  label: 'Resignation',
  onApproved: (id, actor, tx) => onClosed(id, 'APPROVED', actor, tx),
  onRejected: (id, actor, tx) => onClosed(id, 'REJECTED', actor, tx),
  onCancelled: (id, actor, tx) => onClosed(id, 'WITHDRAWN', actor, tx),
  canView: (viewer, placement) => hasLevelAt(viewer, 'EXIT_MANAGEMENT', placement, 'READ'),
  canCancel: (viewer, placement) => hasLevelAt(viewer, 'EXIT_MANAGEMENT', placement, 'WRITE'),
  link: () => '/exits',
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
    { header: 'Clearances', width: 60, value: r => r.clearances.map(c => `${c.label}: ${c.state}`).join('; ') },
  ])], { title: 'Exit case register', preparedBy: viewer.name, coverage: 'Cases within the active role Exit management View scope; current employee placement. No salary or payment figures.', filters: [{ label: 'Company', value: input.companyId ? result.items[0]?.company.name ?? 'Selected company (no records)' : 'All within scope' }, { label: 'Status', value: input.state ?? 'All' }] }, `exit-cases-${formatDate(today())}`)
}
