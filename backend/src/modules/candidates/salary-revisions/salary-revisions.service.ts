import { ORPCError } from '@orpc/server'
import { z } from 'zod'
import { serializeAuditedDecision } from '#core/audit/capture'
import { hasLevelAt } from '#core/auth/scope'
import { prisma, type ActorId, type CandidateStatus, type DbClient, type EmploymentStage } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { salaryStructuresService } from '#modules/organization'
import * as candidatesRepository from '../candidates.repository.js'
import { assertOfferPay, getCandidate, getCandidateFor } from '../candidates.service.js'
import * as recruitment from '../recruitment-approvals/recruitment-approvals.service.js'
import * as salaryRevisionsRepository from './salary-revisions.repository.js'
import type { raiseRevisionInput } from './salary-revisions.schema.js'

// A salary revision for a candidate (the user, 2027-01-02): once the CEO has approved the offer HR cannot change its pay,
// so they ask for new pay here - whether or not the Letter of Intent has gone out, until the candidate joins. The same
// four approvers decide; until then the offer keeps its pay. On the last approval the new pay goes onto the offer, and a
// letter already sent is sent and accepted again (the joining form is closed until then).

type Candidate = Awaited<ReturnType<typeof getCandidate>>
type Revision = NonNullable<Awaited<ReturnType<typeof salaryRevisionsRepository.findByRequest>>>
type Pay = { stage: EmploymentStage; annualCtc: number; performancePayAnnual: number | null; lines: { name: string; monthlyAmount: number }[] }

const OPEN: CandidateStatus[] = ['DRAFT', 'OFFERED', 'LOI_ACCEPTED', 'ACCEPTED']
const STAGES: EmploymentStage[] = ['TRAINEE', 'PROBATION', 'CONFIRMED']
// what of an offer the new pay was worked out against - it may not change while a revision waits
const LOCKED_WHILE_WAITING = new Set(['annualCtc', 'performancePayAnnual', 'ctcCurrency', 'salaryLines', 'stagePays', 'employmentType', 'companyId', 'plantId', 'departmentId', 'approvedPositionId'])

function conflict(message: string): never {
  throw new ORPCError('CONFLICT', { message })
}

const firstStage = (c: Pick<Candidate, 'employmentType'>): EmploymentStage => (c.employmentType === 'TRAINEE' ? 'TRAINEE' : 'PROBATION')
const byStage = <T extends { stage: EmploymentStage }>(rows: T[]) => [...rows].sort((a, b) => STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage))

// The offer's pay now, one entry per stage
function payOf(c: Candidate) {
  return byStage([{ stage: firstStage(c), annualCtc: c.annualCtc, performancePayAnnual: c.performancePayAnnual, lines: c.salaryLines }, ...c.stagePays])
}
const view = (pays: { stage: EmploymentStage; annualCtc: number; performancePayAnnual: number | null; lines: { monthlyAmount: number; salaryComponent: { name: string } }[] }[]): Pay[] =>
  byStage(pays).map((p) => ({ stage: p.stage, annualCtc: p.annualCtc, performancePayAnnual: p.performancePayAnnual, lines: p.lines.map((l) => ({ name: l.salaryComponent.name, monthlyAmount: l.monthlyAmount })) }))

// The same pay gives the same key, whatever the order of its lines
type KeyPay = { stage: EmploymentStage; annualCtc: number; performancePayAnnual: number | null; lines: { id: number; amount: number }[] }
const keyOf = (currency: string, pays: KeyPay[]) =>
  JSON.stringify([currency, byStage(pays).map((p) => [p.stage, p.annualCtc, p.performancePayAnnual ?? 0, p.lines.map((l) => `${l.id}:${Math.round(l.amount * 100)}`).sort()])])
const offerKey = (c: Candidate) =>
  keyOf(c.ctcCurrency, payOf(c).map((p) => ({ ...p, lines: p.lines.map((l) => ({ id: l.salaryComponent.id, amount: l.monthlyAmount })) })))

// Kept in the request's encrypted snapshot: the pay the approvers compare with, and what it was worked out against
const snapshotSchema = z.object({
  payKey: z.string(),
  before: z.array(
    z.object({
      stage: z.enum(['TRAINEE', 'PROBATION', 'CONFIRMED']),
      annualCtc: z.number(),
      performancePayAnnual: z.number().nullable(),
      lines: z.array(z.object({ name: z.string(), monthlyAmount: z.number() })),
    }),
  ),
})
async function snapshotOf(requestId: number, db: DbClient) {
  const parsed = snapshotSchema.safeParse(await approvalsService.featureSnapshot(requestId, db))
  return parsed.success ? parsed.data : null
}

// The approved vacancy's pay range, when the pay finally reached is outside it - allowed, every approver is warned
function outsideRange(c: Candidate, pays: { stage: EmploymentStage; annualCtc: number }[]) {
  const range = c.approvedPosition
  const final = byStage(pays).at(-1)
  if (!range || !final || (final.annualCtc >= range.annualCtcMin && final.annualCtc <= range.annualCtcMax && c.ctcCurrency === range.currency)) return null
  return { min: range.annualCtcMin, max: range.annualCtcMax, currency: range.currency }
}

// What the offer becomes when its pay changes: a letter already sent goes out again, as for any changed term. Before a
// formal offer that is the Letter of Intent; after one, the formal offer (the accepted LOI stays).
export function sentAgain(c: Pick<Candidate, 'status' | 'loiAcceptedAt' | 'offerNumber'>) {
  const loiAgain = !!c.loiAcceptedAt && !c.offerNumber
  if (c.status === 'DRAFT' || (c.status === 'LOI_ACCEPTED' && !loiAgain)) return null
  return {
    status: c.loiAcceptedAt && !loiAgain ? ('LOI_ACCEPTED' as const) : ('DRAFT' as const),
    offerSentAt: null,
    offerSentById: null,
    ...(loiAgain && { loiAcceptedAt: null, loiAcceptedById: null }),
    ...(c.status === 'ACCEPTED' && { acceptedAt: null, acceptedById: null, joiningFormOpenedAt: null, joiningFormOpenedById: null }),
  }
}

// Why a revision cannot be asked for now, or null
async function whyNot(c: Candidate, db: DbClient = prisma) {
  if (!OPEN.includes(c.status)) return c.status === 'JOINED' ? 'The candidate has joined - change the salary with a job change on the employee.' : 'This candidate is closed.'
  if (await salaryRevisionsRepository.findWaiting(c.id, db)) return 'A salary revision is already waiting for approval.'
  if (!(await recruitment.isApproved(c, db))) return 'The CEO has not approved this offer yet - change the pay with Edit.'
  return null
}

export async function listRevisions(viewer: CurrentUser, candidateId: number) {
  const c = await getCandidateFor(viewer, candidateId)
  const rows = await salaryRevisionsRepository.listForCandidate(candidateId)
  const blocked = await whyNot(c)
  const mayRaise = !blocked && hasLevelAt(viewer, 'ONBOARDING', recruitment.place(c), 'WRITE')
  const again = sentAgain(c)
  return {
    blocked,
    // who decides it: HR names the HR Head / CEO only where `null` is returned
    route: mayRaise ? await recruitment.revisionRoute(c) : null,
    letterAgain: again ? (again.status === 'LOI_ACCEPTED' ? ('OFFER' as const) : ('LOI' as const)) : null,
    closesJoiningForm: c.status === 'ACCEPTED',
    items: await Promise.all(rows.map((row) => revisionView(c, row, true))),
  }
}

async function revisionView(c: Candidate, row: Revision, seesPay: boolean) {
  const snapshot = seesPay ? await snapshotOf(row.approvalRequestId, prisma) : null
  const person = await employeesService.lookupPeople([row.createdById, ...row.request.steps.map((s) => s.decidedById)])
  const rejected = row.request.steps.findLast((s) => s.status === 'REJECTED')
  return {
    requestId: row.approvalRequestId,
    candidateId: c.id,
    designation: c.designation.name,
    company: c.company.name,
    status: row.request.status,
    held: row.request.heldReason,
    reason: row.reason,
    raisedAt: row.createdAt,
    raisedBy: person(row.createdById),
    closedAt: row.request.closedAt,
    decisionNote: rejected?.comment ?? row.request.cancelReason,
    currency: c.ctcCurrency,
    // the range itself is a pay figure: its amounts go with the rest
    outsideRange: !!outsideRange(c, row.pays),
    pay: seesPay ? { before: snapshot?.before ?? [], after: view(row.pays), range: outsideRange(c, row.pays) } : null,
  }
}

// One revision for whoever sees its request. The amounts: Onboarding View over the candidate (they see the offer's pay
// anyway), or - while it waits - the person deciding it now and whoever may override it.
export async function getRevision(viewer: CurrentUser, requestId: number) {
  const row = await salaryRevisionsRepository.findByRequest(requestId)
  if (!row || !(await approvalsService.canSeeRequest(viewer, requestId))) throw new ORPCError('NOT_FOUND', { message: 'No salary revision found' })
  const c = await getCandidate(row.candidateId)
  const seesPay =
    hasLevelAt(viewer, 'ONBOARDING', recruitment.place(c), 'READ') ||
    (row.request.status === 'PENDING' && ((await mayDecide(viewer, requestId)) || (await approvalsService.hasOverrideAuthority(viewer))))
  return revisionView(c, row, seesPay)
}

export async function raiseRevision(input: z.infer<typeof raiseRevisionInput>, viewer: CurrentUser) {
  const seen = await getCandidateFor(viewer, input.candidateId, 'WRITE')
  const stagePays = input.stagePays.map((s) => ({ ...s, performancePayAnnual: s.performancePayAnnual ?? null, salaryLines: s.salaryLines ?? [] }))
  await assertOfferPay(seen, { annualCtc: input.annualCtc, salaryLines: input.salaryLines, stagePays })
  if (seen.salaryLines.length && !input.salaryLines.length) throw new ORPCError('BAD_REQUEST', { message: 'Enter the salary breakup - the letter prints it' })
  const pays: salaryRevisionsRepository.NewPay[] = [
    {
      stage: firstStage(seen),
      annualCtc: input.annualCtc,
      performancePayAnnual: input.performancePayAnnual ?? null,
      salaryStructureId: await salaryStructuresService.structureUsed(input.salaryStructureId ?? null, input.annualCtc, input.salaryLines),
      lines: input.salaryLines,
    },
    // (an offer records no structure for its later stages)
    ...stagePays.map((s) => ({ stage: s.stage, annualCtc: s.annualCtc, performancePayAnnual: s.performancePayAnnual, salaryStructureId: null, lines: s.salaryLines })),
  ]
  const nextKey = keyOf(seen.ctcCurrency, pays.map((p) => ({ ...p, lines: p.lines.map((l) => ({ id: l.salaryComponentId, amount: l.monthlyAmount })) })))
  if (nextKey === offerKey(seen)) throw new ORPCError('BAD_REQUEST', { message: 'This is the pay the offer already has - change an amount first' })

  const raised = await prisma.$transaction(async (tx) => {
    await serializeAuditedDecision(tx)
    const c = await getCandidateFor(viewer, input.candidateId, 'WRITE', tx)
    if (c.updatedAt.getTime() !== input.expectedUpdatedAt.getTime() || c.updatedAt.getTime() !== seen.updatedAt.getTime()) conflict('This candidate changed. Reload before asking for the revision.')
    const blocked = await whyNot(c, tx)
    if (blocked) conflict(blocked)
    const namedApprovers = await recruitment.nameRevisionApprovers(c, input, tx)
    const request = await approvalsService.raiseRequest(
      {
        feature: 'HIRING',
        kinds: ['CANDIDATE_SALARY_REVISION'],
        candidateId: c.id,
        requestedById: viewer.employeeId,
        // never an amount: lists and e-mails show it
        summary: `Salary revision for ${recruitment.fullName(c)} · ${c.designation.name}${outsideRange(c, pays) ? ' · outside the approved pay range' : ''}`,
        namedApprovers,
        submissionSnapshot: { payKey: offerKey(c), before: view(payOf(c)) },
      },
      tx,
    )
    await salaryRevisionsRepository.create({ candidateId: c.id, approvalRequestId: request.id, reason: input.reason, pays }, viewer.employeeId, tx)
    return request
  })
  await approvalsService.finishAndNotify(raised.id, raised.outcome, { raised: true })
  return { requestId: raised.id }
}

// --- For the hiring handler of the approval service (recruitment-approvals.service.ts) ---

export async function isRevision(requestId: number, db: DbClient = prisma) {
  return !!(await salaryRevisionsRepository.findByRequest(requestId, db))
}

export async function mayDecide(viewer: CurrentUser, requestId: number, db: DbClient = prisma) {
  const row = await salaryRevisionsRepository.findByRequest(requestId, db)
  if (!row) return false
  const steps = row.request.steps.filter((s) => s.roundNo === row.request.currentRound)
  const named = (n: number) => steps[n]?.approverId ?? 0
  return recruitment.mayDecideStep(
    db,
    await getCandidate(row.candidateId, db),
    { managerId: named(0), hodId: named(1), hrHeadId: named(2), ceoId: named(3), request: { status: row.request.status, steps } },
    viewer,
  )
}

// The last approval: the new pay goes onto the offer, inside the deciding transaction
export async function applyRevision(requestId: number, actorId: ActorId, tx: DbClient) {
  const row = await salaryRevisionsRepository.findByRequest(requestId, tx)
  if (!row) return
  const before = await getCandidate(row.candidateId, tx)
  if (!OPEN.includes(before.status)) conflict(`This candidate is ${before.status} - the salary revision cannot be applied`)
  if ((await snapshotOf(requestId, tx))?.payKey !== offerKey(before)) conflict("The offer's pay changed after this revision was asked for. Reject it, so HR can ask again from the current pay.")
  const first = row.pays.find((p) => p.stage === firstStage(before))
  if (!first) conflict('The employment type of this offer changed. Reject this revision, so HR can ask again.')
  const lines = (p: Revision['pays'][number]) => p.lines.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount }))
  await candidatesRepository.replaceSalaryLines(before.id, lines(first), actorId, tx)
  await candidatesRepository.replaceStagePays(
    before.id,
    row.pays.flatMap((p) => (p === first || p.stage === 'TRAINEE' ? [] : [{ stage: p.stage, annualCtc: p.annualCtc, performancePayAnnual: p.performancePayAnnual, salaryLines: lines(p) }])),
    actorId,
    tx,
  )
  const changed = await candidatesRepository.updateIfStatus(
    before.id,
    before.status,
    { annualCtc: first.annualCtc, performancePayAnnual: first.performancePayAnnual, salaryStructureId: first.salaryStructureId, ...sentAgain(before) },
    actorId,
    tx,
  )
  if (!changed) conflict('This offer was changed a moment ago. Please reload the page and try again.')
  // the hiring review stays approved, now for the new pay
  await recruitment.recordRevision(before, await getCandidate(before.id, tx), actorId, tx)
}

// --- For the candidate's other actions ---

// While a revision waits, what it was worked out against stays as it is
export async function assertNotWaiting(candidateId: number, changed: string[], tx: DbClient) {
  if (changed.some((field) => LOCKED_WHILE_WAITING.has(field)) && (await salaryRevisionsRepository.findWaiting(candidateId, tx))) {
    conflict('A salary revision is waiting for approval - withdraw it before changing the pay, the employment type or where the candidate is placed')
  }
}
export async function isWaiting(candidateId: number, db: DbClient = prisma) {
  return !!(await salaryRevisionsRepository.findWaiting(candidateId, db))
}
// Closing a candidate ends a revision still waiting
export async function cancelWaiting(candidateId: number, actorId: ActorId, tx: DbClient) {
  const waiting = await salaryRevisionsRepository.findWaiting(candidateId, tx)
  if (waiting) await approvalsService.cancelRequest(waiting.approvalRequestId, 'The candidate process was closed.', actorId, tx)
}
