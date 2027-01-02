import { reportFile, reportSheet } from '#core/excel/report'
import { assertGroupWide, assertWholeSlice } from '#core/auth/scope'
import type { AccessArea, ApprovalBreachAction, ApprovalKind, ApproverType } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { accountsService } from '#modules/accounts'
import { employeesService } from '#modules/employees'
import { companiesService } from '#modules/organization'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as chainsRepository from './chains.repository.js'
import type { removeChainInput, saveChainInput } from './chains.schema.js'

// The approval chains (the user, 2026-11-20): for each kind of request, the steps it goes through in order - free-form
// (any steps, any order, any number: "manager only", "manager -> HOD -> HR -> HR Head"...). Chains are settings shared by
// every company, with a company's own chain winning over the shared one - their own access area, "Approval chains"
// (the user, 2026-11-20): Edit for all companies for the shared chain, for the whole company for its own.

// What each kind is, and what its confidential part is (shown only to steps set to see it)
export const KIND_INFO: Record<ApprovalKind, { label: string; confidential: string | null }> = {
  TRAVEL_BUDGET: { label: 'Travel budget', confidential: null },
  TRAVEL_BUDGET_SEA: { label: 'Travel budget · South East Asia', confidential: null },
  TRAVEL_BUDGET_AFRICA: { label: 'Travel budget · Africa', confidential: null },
  HIRING: { label: 'Hiring / LOI', confidential: 'salary figures, only with Salary access' },
  // new pay for a candidate the CEO approved (the user, 2027-01-02): follows the HIRING chain, never one of its own
  CANDIDATE_SALARY_REVISION: { label: 'Candidate salary revision', confidential: 'the salary figures' },
  TERMINATION: { label: 'HR-initiated termination', confidential: null },
  EXIT_CLEARANCE: { label: 'Exit clearance', confidential: null },
  PROBATION_REVIEW: { label: 'Probation review', confidential: 'the proposed salary figures' },
  // a trainee's move into probation (the user, 2026-12-12 - its own chain)
  TRAINING_REVIEW: { label: 'Training review', confidential: 'the proposed salary figures' },
  OVERTIME: { label: 'Working-day overtime', confidential: 'the overtime pay valuation' },
  LEAVE_ENCASHMENT: { label: 'Leave encashment', confidential: 'the encashment valuation' },
  SEPARATION: { label: 'Resignation', confidential: null },
  NOTICE_WAIVER: { label: 'Notice waiver', confidential: null },
  JOB_CHANGE: { label: 'Job / position change', confidential: null },
  SALARY_REVISION: { label: 'Salary revision', confidential: 'the salary figures' },
  SHIFT_CHANGE: { label: 'Shift change', confidential: null },
  LEAVE: { label: 'Leave', confidential: null },
  LEAVE_CANCEL: { label: 'Cancelling approved leave', confidential: null },
  REGULARIZATION: { label: 'Regularization (missed punch)', confidential: null },
  ON_DUTY: { label: 'On duty', confidential: null },
  COMP_OFF: { label: 'Comp-off claim', confidential: null },
  // about a whole company (payroll stage 5): its approvers open the run itself, with their own Payroll and Salary access
  PAY_RUN: { label: 'Pay run', confidential: null },
  // employee self-service request for family details, nominees and Form F declarations (2026-11-30)
  FAMILY_NOMINEE_CHANGE: { label: 'Family & nominee change', confidential: null },
  // an employee's loan or advance (payroll stage 7, 2026-12-02): the amount is the request itself - nothing hidden
  LOAN: { label: 'Loan or advance', confidential: null },
  // writing off what is still owed on a loan (the user, 2026-12-03) - its own chain, e.g. finance
  LOAN_WRITE_OFF: { label: 'Loan write-off', confidential: null },
  // signing off a practice month's register comparison (the cut-over, the user 2026-12-09) - about a whole company,
  // like a pay run: its approvers open the comparison with their own Payroll and Salary access
  REGISTER_COMPARISON: { label: 'Register comparison sign-off', confidential: null },
  // recovering an approved month that turned out overpaid, as instalments (the user, 2026-12-09) - its own chain
  OVERPAYMENT_RECOVERY: { label: 'Overpayment recovery', confidential: null },
}

export type ChainStep = {
  approverType: ApproverType
  roleId: number | null
  roleName: string | null
  accessArea: AccessArea | null
  // a ROLE / ACCESS step named to one holder (null: anyone holding it - the user, 2026-11-20)
  approverId: number | null
  allowDelegation?: boolean
  seesConfidential: boolean
  // the time limit (2026-11-20): hours (null: none), what happens when it passes, the role to escalate to
  slaHours: number | null
  onBreach: ApprovalBreachAction
  escalateRoleId: number | null
  escalateRoleName: string | null
}

// Two steps decided by the same people (the same role, the same access, the same manager, the same named holder...) -
// asked once
type ApproverOf = Pick<ChainStep, 'approverType' | 'roleId' | 'accessArea'> & { approverId?: number | null }
export const sameApprover = (a: ApproverOf, b: ApproverOf) =>
  a.approverType === b.approverType &&
  (a.roleId ?? null) === (b.roleId ?? null) &&
  (a.accessArea ?? null) === (b.accessArea ?? null) &&
  (a.approverId ?? null) === (b.approverId ?? null)

// The steps of a request that follows several chains (a promotion with a hike: the job and the salary chain): every step
// once, in an order that keeps each chain's own order - a step both chains have is asked once, and sees the
// confidential part if either chain says so
export function mergeChains(chains: ChainStep[][]): ChainStep[] {
  const merged: ChainStep[] = []
  for (const chain of chains) {
    let at = 0
    for (const step of chain) {
      const found = merged.findIndex((m) => sameApprover(m, step))
      if (found >= 0) {
        merged[found] = { ...merged[found]!, allowDelegation: !!merged[found]!.allowDelegation && !!step.allowDelegation && !merged[found]!.seesConfidential && !step.seesConfidential, seesConfidential: merged[found]!.seesConfidential || step.seesConfidential }
        at = Math.max(at, found + 1)
      } else {
        merged.splice(at, 0, step)
        at++
      }
    }
  }
  return merged
}

const toSteps = (chain: chainsRepository.ChainRow): ChainStep[] =>
  chain.steps.map((s) => ({
    approverType: s.approverType,
    roleId: s.roleId,
    roleName: s.role?.name ?? null,
    accessArea: s.accessArea,
    approverId: s.approverId,
    allowDelegation: s.allowDelegation,
    seesConfidential: s.seesConfidential,
    slaHours: s.slaHours,
    onBreach: s.onBreach,
    escalateRoleId: s.escalateRoleId,
    escalateRoleName: s.escalateRole?.name ?? null,
  }))

// The steps a new request follows: per kind, the company's own chain or else the shared one, merged. A kind with no
// chain adds no step (the request then goes to the fallback approver). A kind whose chain is switched off refuses it.
export async function stepsFor(kinds: ApprovalKind[], companyId: number) {
  const chains = await chainsRepository.listFor(kinds, companyId)
  return mergeChains(
    kinds.map((kind) => {
      const chain = chains.find((c) => c.kind === kind && c.companyId === companyId) ?? chains.find((c) => c.kind === kind && c.companyId === null)
      if (chain && !chain.isActive) {
        throw new ORPCError('CONFLICT', {
          message: `${KIND_INFO[kind].label} requests are switched off${chain.companyId ? ` for ${chain.company?.name ?? 'this company'}` : ''} - its approval chain is inactive (Approval rules page)`,
        })
      }
      return chain ? toSteps(chain) : []
    }),
  )
}

// --- Settings (the Approval rules page) ---

// Every kind with its shared chain and the companies' own chains - and what a step can name: the roles (which one is the
// fallback approver) and the access areas (whoever sets chains need not have Roles & access), each with its holders - a
// step can be named to one of them (the user, 2026-11-20)
export async function listChains() {
  const chains = await chainsRepository.list()
  const person = await employeesService.lookupPeople(chains.flatMap((c) => [c.updatedById, ...c.steps.map((s) => s.approverId)]))
  const holders = await accountsService.listChainApproverChoices()
  return {
    kinds: (Object.keys(KIND_INFO) as ApprovalKind[]).filter((kind) => kind !== 'CANDIDATE_SALARY_REVISION').map((kind) => ({
      kind,
      ...KIND_INFO[kind],
      chains: chains
        .filter((c) => c.kind === kind)
        .map((c) => ({
          companyId: c.companyId,
          company: c.company,
          isActive: c.isActive,
          steps: toSteps(c).map((s) => ({ ...s, approver: person(s.approverId) })),
          updatedAt: c.updatedAt,
          updatedBy: person(c.updatedById),
        })),
    })),
    roles: (await accountsService.listRoleChoices()).map((role) => ({ ...role, holders: holders.byRole[role.id] ?? [] })),
    areas: accountsService.listAreaChoices().map((area) => ({ ...area, holders: holders.byArea[area.area] ?? [] })),
  }
}

function assertMayChange(viewer: CurrentUser, companyId: number | null) {
  if (companyId === null) assertGroupWide(viewer, 'APPROVAL_CHAINS', 'The shared approval chain')
  else assertWholeSlice(viewer, 'APPROVAL_CHAINS', { companyId, plantId: null, departmentId: null }, "The company's own approval chain")
}

// (the input as sent: the defaults - no time limit, wait - are filled in here too)
export function isTravelBudgetKind(kind: ApprovalKind) {
  return kind === 'TRAVEL_BUDGET' || kind === 'TRAVEL_BUDGET_SEA' || kind === 'TRAVEL_BUDGET_AFRICA'
}

export function travelBudgetRoute(kind: ApprovalKind, companyName?: string | null): ApproverType[] {
  const reach = companyName?.trim().toLowerCase() === 'reach dredging limited'
  return [
    ...(reach ? ['ROLE' as const] : []),
    ...(kind === 'TRAVEL_BUDGET_SEA' ? ['ROLE' as const] : []),
    'REPORTING_MANAGER', 'HOD',
    ...(kind === 'TRAVEL_BUDGET_AFRICA' ? ['ROLE' as const] : []),
    'ROLE',
  ]
}

export function validTravelBudgetSteps(kind: ApprovalKind, companyName: string | null | undefined, steps: { approverType: ApproverType; approverId?: number | null }[], isActive = true) {
  const route = travelBudgetRoute(kind, companyName)
  return route.length === steps.length && steps.every((step, index) =>
    step.approverType === route[index] && (!isActive || step.approverType !== 'ROLE' || !!step.approverId))
}

export async function saveChain(viewer: CurrentUser, { kind, companyId, isActive = true, steps }: z.input<typeof saveChainInput>) {
  assertMayChange(viewer, companyId)
  if (kind === 'CANDIDATE_SALARY_REVISION') throw new ORPCError('BAD_REQUEST', { message: 'A candidate salary revision follows the Hiring / LOI chain - change that one.' })
  if (kind === 'HIRING') assertHiringChain(steps)
  const company = companyId !== null ? await companiesService.getCompany(companyId) : null
  if (isTravelBudgetKind(kind) && !validTravelBudgetSteps(kind, company?.name, steps, isActive)) {
    throw new ORPCError('BAD_REQUEST', { message: 'Use the EMS travel step order and name every role holder before turning the rule on.' })
  }
  if (isTravelBudgetKind(kind) && steps.some(step => step.allowDelegation || step.slaHours || step.onBreach && step.onBreach !== 'WAIT')) {
    throw new ORPCError('BAD_REQUEST', { message: 'EMS travel rules do not use delegation or time-based decisions.' })
  }
  const roles = await accountsService.roleNames()
  const holders = steps.some((s) => s.approverId) ? await accountsService.listChainApproverChoices() : null
  // a pay-run chain (the user, 2026-11-27): role steps only, each role (and a role it escalates to) with Payroll View and
  // Salary View - its approvers open the run with their own access, none is widened; never approved by a timer, never
  // escalated to a manager (who may have no payroll access)
  // (the same for a register comparison's sign-off - the cut-over, 2026-12-09: it is all salary figures of a company)
  const payRunRoles = kind === 'PAY_RUN' || kind === 'REGISTER_COMPARISON' ? await payRunRoleIds() : null
  if (payRunRoles) {
    const what = kind === 'PAY_RUN' ? 'a pay run' : 'a register comparison'
    steps.forEach((step, index) => {
      const at = `Step ${index + 1}`
      if (step.approverType !== 'ROLE') throw new ORPCError('BAD_REQUEST', { message: `${at}: ${what} is approved by roles only (e.g. Payroll head, then Finance head)` })
      if (step.roleId && !payRunRoles.has(step.roleId)) throw new ORPCError('BAD_REQUEST', { message: `${at}: the role needs Payroll View and Salary View to see ${kind === 'PAY_RUN' ? 'the run' : 'the comparison'} it approves` })
      if (step.onBreach === 'AUTO_APPROVE') throw new ORPCError('BAD_REQUEST', { message: `${at}: ${what} is never approved by a time limit` })
      if (step.onBreach === 'ESCALATE' && !step.escalateRoleId) throw new ORPCError('BAD_REQUEST', { message: `${at}: name the role it escalates to (${what} never goes to a manager)` })
      if (step.onBreach === 'ESCALATE' && step.escalateRoleId && !payRunRoles.has(step.escalateRoleId)) {
        throw new ORPCError('BAD_REQUEST', { message: `${at}: the role it escalates to needs Payroll View and Salary View` })
      }
    })
  }
  const clean = steps.map((step, index) => {
    const at = `Step ${index + 1}`
    if (step.allowDelegation && (!['REPORTING_MANAGER', 'FUNCTIONAL_MANAGER', 'HOD'].includes(step.approverType) || step.seesConfidential)) throw new ORPCError('BAD_REQUEST', { message: `${at}: delegation is only available on non-confidential manager, functional manager or HOD steps` })
    const pool = step.approverType === 'ROLE' || step.approverType === 'ACCESS'
    // a named holder must hold the role / access over the chain's whole reach (the user, 2026-11-20)
    if (pool && step.approverId) {
      const list = step.approverType === 'ROLE' ? holders!.byRole[step.roleId ?? 0] : holders!.byArea[step.accessArea!]
      const holder = list?.find((h) => h.employeeId === step.approverId)
      if (!holder || !(holder.everyCompany || (companyId !== null && holder.companyIds.includes(companyId)))) {
        throw new ORPCError('BAD_REQUEST', {
          message: `${at}: the person picked must hold this ${step.approverType === 'ROLE' ? 'role' : 'access'} for ${companyId === null ? 'every company' : 'the whole company'} and be able to sign in`,
        })
      }
    }
    if (step.approverType === 'ROLE' && (!step.roleId || !roles.has(step.roleId))) throw new ORPCError('BAD_REQUEST', { message: `${at}: pick the role that decides it` })
    if (step.approverType === 'ACCESS' && !step.accessArea) throw new ORPCError('BAD_REQUEST', { message: `${at}: pick the access that decides it` })
    if (step.escalateRoleId && !roles.has(step.escalateRoleId)) throw new ORPCError('BAD_REQUEST', { message: `${at}: the role to escalate to does not exist` })
    if (step.escalateRoleId && step.approverType === 'ROLE' && step.escalateRoleId === step.roleId) {
      throw new ORPCError('BAD_REQUEST', { message: `${at}: it escalates to its own role - pick another, or leave it empty` })
    }
    const slaHours = step.slaHours ?? null
    const onBreach = step.onBreach ?? 'WAIT'
    // "wait" without SLA hours: no reminder; every other action needs the hours it waits
    if (onBreach !== 'WAIT' && slaHours === null) throw new ORPCError('BAD_REQUEST', { message: `${at}: set the SLA hours after which it is done` })
    return {
      stepNo: index + 1,
      approverType: step.approverType,
      roleId: step.approverType === 'ROLE' ? step.roleId! : null,
      accessArea: step.approverType === 'ACCESS' ? step.accessArea! : null,
      approverId: pool ? (step.approverId ?? null) : null,
      allowDelegation: step.allowDelegation ?? false,
      seesConfidential: step.seesConfidential ?? false,
      slaHours,
      onBreach,
      escalateRoleId: onBreach === 'ESCALATE' ? (step.escalateRoleId ?? null) : null,
    }
  })
  clean.forEach((step, index) => {
    if (clean.slice(0, index).some((earlier) => sameApprover(earlier, step))) {
      throw new ORPCError('BAD_REQUEST', { message: `Step ${index + 1} is decided by the same people as an earlier step - each is asked once` })
    }
  })
  await chainsRepository.save(kind, companyId, isActive, clean, viewer.employeeId)
  return { kind, companyId, isActive, saved: true }
}

// The roles that may approve a pay run: Payroll View and Salary View (or Edit) - whose data access must still cover the
// whole company when a step opens (approvals service)
async function payRunRoleIds() {
  const [payroll, salary] = await Promise.all([accountsService.listRoleChoicesForAccess('PAYROLL', 'READ'), accountsService.listRoleChoicesForAccess('SALARY', 'READ')])
  const withSalary = new Set(salary.map((r) => r.id))
  return new Set(payroll.filter((r) => withSalary.has(r.id)).map((r) => r.id))
}

export async function removeChain(viewer: CurrentUser, { kind, companyId }: z.infer<typeof removeChainInput>) {
  assertMayChange(viewer, companyId)
  const removed = await chainsRepository.remove(kind, companyId)
  if (!removed.count) throw new ORPCError('NOT_FOUND', { message: 'This company has no chain of its own for that kind' })
  return { kind, companyId, removed: true }
}

export async function exportChains(viewer:CurrentUser){
  const data=await listChains()
  const rows=data.kinds.flatMap(k=>(k.chains.length?k.chains:[null]).flatMap(c=>(c?.steps.length?c.steps:[null]).map((step,index)=>({kind:k.label,chain:c,step,number:step?index+1:null}))))
  return reportFile([reportSheet('Approval steps',rows,[
    {header:'Request kind',value:r=>r.kind},{header:'Company',value:r=>r.chain ? r.chain.company?.code??'Shared' : 'No chain configured'},
    {header:'Status',value:r=>r.chain ? (r.chain.isActive?'Active':'Inactive') : 'Not configured'},{header:'Step',value:r=>r.number},
    {header:'Approver type',value:r=>r.step?.approverType},{header:'Role',value:r=>r.step?.roleName},
    {header:'Access area',value:r=>r.step?.accessArea},{header:'Named approver',value:r=>r.step?.approver?.name},
    {header:'Delegation allowed',value:r=>r.step ? (r.step.allowDelegation?'Yes':'No') : null},
    {header:'Confidential data',value:r=>r.step ? (r.step.seesConfidential?'Yes':'No') : null},
    {header:'Time limit (hours)',value:r=>r.step?.slaHours},{header:'When overdue',value:r=>r.step?.onBreach},
    {header:'Updated by',value:r=>r.chain?.updatedBy?.name},{header:'Updated at',dateTime:true,value:r=>r.chain?.updatedAt},
  ])],{title:'Approval chains',preparedBy:`${viewer.name} (${viewer.employeeCode})`,
    coverage:'Shared and company approval-chain settings visible on this page; one row per configured step, with explicit rows for empty or unconfigured chains. Exporting does not decide requests.'},'approval-chains')
}

// Which Hiring / LOI chain a company's reviews follow - its own, else the shared one - for the candidate page's timeline
// (the user, 2026-12-12: show the real flow, and ask to set the chain up when there is none). `usable` = a review can be
// sent with it (on, and of the fixed shape); `roles` = the two final role steps' names, in order, and `approvers` = the
// person each is named to, when the chain names one (null = anyone holding the role).
export async function hiringRouteOf(companyId: number) {
  const chains = await chainsRepository.listFor(['HIRING'], companyId)
  const chain = chains.find((c) => c.companyId === companyId) ?? chains.find((c) => c.companyId === null)
  if (!chain) return { source: 'NONE' as const, isActive: false, usable: false, roles: [] as string[], approvers: [] as ({ employeeCode: string | null; name: string } | null)[] }
  const steps = toSteps(chain)
  let shaped = true
  try { assertHiringChain(steps) } catch { shaped = false }
  return {
    source: chain.companyId === null ? ('SHARED' as const) : ('COMPANY' as const),
    isActive: chain.isActive,
    usable: chain.isActive && shaped,
    roles: steps.filter((s) => s.approverType === 'ROLE').map((s) => s.roleName ?? 'A removed role'),
    approvers: await namedOf(steps.filter((s) => s.approverType === 'ROLE').map((s) => s.approverId)),
  }
}
async function namedOf(ids: (number | null)[]) {
  const person = await employeesService.lookupPeople(ids)
  return ids.map((id) => person(id))
}
export function assertHiringChain(steps: { approverType: ApproverType; roleId?: number | null; approverId?: number | null; onBreach?: string; allowDelegation?: boolean }[]): asserts steps is typeof steps {
  // the fixed shape of a hiring review - refused with the exact step and what is wrong (the user, 2026-12-12: the one
  // general message did not say why)
  const shape = 'Hiring / LOI needs exactly 4 steps: Reporting manager → HOD → a role → a different role (e.g. HR Head, then CEO).'
  const refuse = (problem: string): never => { throw new ORPCError('BAD_REQUEST', { message: `${problem} ${shape}` }) }
  if (steps.length !== 4) refuse(`It has ${steps.length} step${steps.length === 1 ? '' : 's'}.`)
  if (steps[0]?.approverType !== 'REPORTING_MANAGER') refuse('Step 1 must be Reporting manager.')
  if (steps[1]?.approverType !== 'HOD') refuse('Step 2 must be HOD.')
  if (steps[2]?.approverType !== 'ROLE' || !steps[2].roleId) refuse('Step 3 must be "Anyone with a role", with the role picked.')
  if (steps[3]?.approverType !== 'ROLE' || !steps[3].roleId) refuse('Step 4 must be "Anyone with a role", with the role picked.')
  if (steps[2]!.roleId === steps[3]!.roleId) refuse('Steps 3 and 4 use the same role - pick two different roles.')
  steps.forEach((s, n) => {
    if (s.allowDelegation) refuse(`Step ${n + 1}: untick "Allow dated delegation" - hiring steps are never delegated.`)
    if (s.onBreach && s.onBreach !== 'WAIT') refuse(`Step ${n + 1}: set "If not decided" to Wait - hiring steps never act on a time limit.`)
  })
}

