import { createHash } from 'node:crypto'
import { assertAccess } from '#core/auth/access'
import { setAuditActor } from '#core/audit/request'
import * as intakeDrafts from './intake-drafts/intake-drafts.service.js'
import { serializeAuditedDecision } from '#core/audit/capture'
import { afterReviewChange, approvalTermsHash, assertMayChange, assertReviewLoiStillWritable, cancelOpenRecruitment, keepReviewInPlace, type ReviewChange } from './recruitment-approvals/recruitment-approvals.service.js'
import { writeReport } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import type { AccessLevel } from '#core/db/prisma'
import { sendMail } from '#core/mail/mailer'
import { env } from '#core/config/env'
import { accountsService } from '#modules/accounts'
import { hasLevelAt, type Placement, scopeAllows, scopeOf } from '#core/auth/scope'
import { prisma, SYSTEM_ACTOR, type ActorId, type CandidateStatus, type DbClient, type EmploymentType, type JoiningType } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { plantsService, positionsService, salaryComponentsService, salaryStructuresService, workLocationsService } from '#modules/organization'
import { formatDate, today } from '#shared/utils/dates'
import { toPaise } from '#shared/utils/money'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as candidatesRepository from './candidates.repository.js'
import * as salaryRevisionsService from './salary-revisions/salary-revisions.service.js'
import * as approvedPositionsService from './approved-positions/approved-positions.service.js'
import * as recruitmentRepository from './recruitment-approvals/recruitment-approvals.repository.js'
import type {
  atsDraftInput,
  closeCandidateInput,
  createCandidateInput,
  listCandidatesInput,
  exportCandidatesInput,
  declareMedicalInput,
  recordMedicalInput,
  stagePaysSchema,
  updateCandidateInput,
} from './candidates.schema.js'

// Business rules for candidates: the offer and its response, up to the joining day.
//   DRAFT -> OFFERED -> ACCEPTED -> JOINED (joining/ sub-folder), or closed as DECLINED / EXPIRED / WITHDRAWN /
//   BACKED_OUT / NO_SHOW.
// Unknown company / master ids -> 409 (mapped centrally).

type CloseOutcome = z.infer<typeof closeCandidateInput>['outcome']

// A closed candidate is history - nothing can change any more
const CLOSED: readonly CandidateStatus[] = ['DECLINED', 'EXPIRED', 'WITHDRAWN', 'BACKED_OUT', 'NO_SHOW']
// Nothing changes once the candidate has joined either - the employee record takes over
const FINAL: readonly CandidateStatus[] = [...CLOSED, 'JOINED']
// Closed without joining (declined, expired, withdrawn, backed out, no-show)
export const isClosed = (status: CandidateStatus) => CLOSED.includes(status)

// The statuses each outcome can be reached from
const CAN_CLOSE_FROM: Record<CloseOutcome, readonly CandidateStatus[]> = {
  DECLINED: ['OFFERED'],
  EXPIRED: ['OFFERED'],
  WITHDRAWN: ['DRAFT', 'OFFERED', 'LOI_ACCEPTED', 'ACCEPTED'],
  BACKED_OUT: ['LOI_ACCEPTED', 'ACCEPTED'],
  NO_SHOW: ['ACCEPTED'],
}

// About the person, not the offer: changing them never means the offer has to be sent again
const PERSON_FIELDS: ReadonlySet<string> = new Set(['salutation', 'firstName', 'middleName', 'lastName', 'mobile', 'personalEmail', 'address',
  // the background at the interview (2026-12-28): a record only, never on a letter
  'dateOfBirth', 'totalExperienceYears', 'lastCompany', 'existingAnnualCtc', 'finalInterviewer', 'recruiterName'])
// Offer settings that are not printed on the letter (changing them while OFFERED keeps the sent letter)
const OFF_LETTER_FIELDS: ReadonlySet<string> = new Set(['joiningFormOnAcceptance', 'extraRequiredDocuments'])

type SalaryLineInput = { salaryComponentId: number; monthlyAmount: number }

function badRequest(message: string): never {
  throw new ORPCError('BAD_REQUEST', { message })
}

function conflict(message: string): never {
  throw new ORPCError('CONFLICT', { message })
}

type Terms = {
  workLocationId?: number | null | undefined
  proposedJoiningDate: Date
  contractEndDate?: Date | null | undefined
  offerValidUntil?: Date | null | undefined
  joiningType: JoiningType
  employmentType: EmploymentType
}

// Which employment types go with which joining pack (decided 2026-11-14):
// - Regular (India, on payroll with PF / ESIC): permanent or contract staff
// - Consultant & Intern (India, no PF / ESIC): consultants, trainees / interns, and apprentices (the Apprentices Act
//   keeps them out of PF and ESIC)
// - Overseas (works outside India): anything but apprentice (an Indian scheme)
const EMPLOYMENT_TYPES_FOR: Record<JoiningType, EmploymentType[]> = {
  REGULAR: ['PERMANENT', 'CONTRACT'],
  CONSULTANT_INTERN: ['CONSULTANT', 'TRAINEE', 'APPRENTICE'],
  OVERSEAS: ['PERMANENT', 'CONTRACT', 'CONSULTANT', 'TRAINEE'],
}
// Engagements for a fixed period - the offer must say when it ends (a consultant's may be open-ended). A trainee's offer
// has training months instead (employment stages, the user 2026-12-12 - training, then probation, then confirmation)
const FIXED_PERIOD: EmploymentType[] = ['CONTRACT', 'APPRENTICE']
// No contract end date: a permanent offer, and a trainee's (2026-12-12)
const NO_CONTRACT_END: EmploymentType[] = ['PERMANENT', 'TRAINEE']
// "a Regular ..." / "an Overseas ..."
const withArticle = (name: string) => `${/^[AEIOU]/i.test(name) ? 'An' : 'A'} ${name}`
const JOINING_TYPE_NAME: Record<JoiningType, string> = { REGULAR: 'Regular', CONSULTANT_INTERN: 'Consultant & Intern', OVERSEAS: 'Overseas' }
const EMPLOYMENT_TYPE_NAME: Record<EmploymentType, string> = {
  PERMANENT: 'Permanent',
  CONTRACT: 'Contract',
  TRAINEE: 'Trainee / Intern',
  CONSULTANT: 'Consultant',
  APPRENTICE: 'Apprentice',
}

// Rules every set of offer terms must follow.
async function checkTerms(terms: Terms, options: { checkLocation: boolean; accepted: boolean }) {
  // Work locations are group-wide: any active one can be offered, whatever the company
  if (options.checkLocation && terms.workLocationId != null) {
    const locations = await workLocationsService.listWorkLocations({})
    if (!locations.some((location) => location.id === terms.workLocationId)) {
      badRequest('workLocationId is not an active work location')
    }
  }
  // (a permanent offer has no contract period - see updateCandidate for an old date left on one)
  if (terms.employmentType !== 'PERMANENT' && terms.contractEndDate && terms.contractEndDate <= terms.proposedJoiningDate) {
    badRequest('contractEndDate must be after proposedJoiningDate')
  }
  // While the offer can still change (an accepted one keeps the terms it was accepted with)
  if (!options.accepted) {
    const allowed = EMPLOYMENT_TYPES_FOR[terms.joiningType]
    if (!allowed.includes(terms.employmentType)) {
      badRequest(
        `${withArticle(JOINING_TYPE_NAME[terms.joiningType])} joining cannot be ${EMPLOYMENT_TYPE_NAME[terms.employmentType]} - choose ` +
          allowed.map((t) => EMPLOYMENT_TYPE_NAME[t]).join(', '),
      )
    }
    if (terms.employmentType === 'PERMANENT' && terms.contractEndDate) badRequest('A permanent offer has no contract end date')
    if (terms.employmentType === 'TRAINEE' && terms.contractEndDate) badRequest('A trainee offer has training months instead of a contract end date')
    if (FIXED_PERIOD.includes(terms.employmentType) && !terms.contractEndDate) {
      badRequest(`${withArticle(EMPLOYMENT_TYPE_NAME[terms.employmentType])} offer needs a contract end date`)
    }
  }
  // Once accepted, the joining date may move past the old validity date - that is fine
  if (!options.accepted && terms.offerValidUntil && terms.offerValidUntil > terms.proposedJoiningDate) {
    badRequest('"Offer valid until" must be on or before the joining date')
  }
}

// The breakup must use active salary components and add up to the fixed CTC: monthly lines x 12 = annualCtc - the same
// rule as a salary revision (salary components' checkBreakup, 2026-11-20)
function checkSalaryLines(lines: SalaryLineInput[], annualCtc: number) {
  return salaryComponentsService.checkBreakup(lines, annualCtc)
}

// --- Employment stages (approved by the user 2026-12-12) ---
// A trainee's offer starts at the trainee stage (its own salary is the training pay), then probation, then confirmation;
// every other offer starts at probation (its own salary is the probation pay). A trainee's probation pay stays optional.
// The confirmed pay is required on an HRMS offer (the user, 2026-12-27). Each stage's fixed CTC is at least the one before.
type StagePayInput = z.infer<typeof stagePaysSchema>[number]
const STAGE_PAY_NAME = { PROBATION: 'probation', CONFIRMED: 'confirmed' } as const
export const hasConfirmedPay = (stagePays: { stage: string }[]) => stagePays.some((s) => s.stage === 'CONFIRMED')
async function checkStages(t: { employmentType: EmploymentType; trainingMonths: number | null | undefined; annualCtc: number; stagePays: StagePayInput[]; requireConfirmed?: boolean }) {
  const trainee = t.employmentType === 'TRAINEE'
  if (!trainee && t.trainingMonths != null) badRequest('Only a trainee offer has training months')
  if (!trainee && t.stagePays.some((s) => s.stage === 'PROBATION')) {
    badRequest("Only a trainee offer has a probation pay of its own - this offer starts at probation, on the offer's salary")
  }
  if (trainee && t.trainingMonths == null) badRequest('A trainee offer needs the training months')
  let previous = { label: trainee ? 'the training pay' : 'the probation pay', annualCtc: t.annualCtc }
  for (const stage of ['PROBATION', 'CONFIRMED'] as const) {
    const row = t.stagePays.find((s) => s.stage === stage)
    if (!row) continue
    if (row.annualCtc < previous.annualCtc) {
      badRequest(`The ${STAGE_PAY_NAME[stage]} pay (${row.annualCtc} a year) cannot be less than ${previous.label} (${previous.annualCtc} a year)`)
    }
    await checkSalaryLines(row.salaryLines ?? [], row.annualCtc)
    previous = { label: `the ${STAGE_PAY_NAME[stage]} pay`, annualCtc: row.annualCtc }
  }
  if (t.requireConfirmed && !hasConfirmedPay(t.stagePays)) badRequest('Enter the pay after confirmation')
}
// The pay of an offer as a salary revision asks for it (2027-01-02), under the offer form's own rules
export async function assertOfferPay(c: CandidateRow, pay: { annualCtc: number; salaryLines: SalaryLineInput[]; stagePays: StagePayInput[] }) {
  await checkSalaryLines(pay.salaryLines, pay.annualCtc)
  await checkStages({ employmentType: c.employmentType, trainingMonths: c.trainingMonths, annualCtc: pay.annualCtc, stagePays: pay.stagePays, requireConfirmed: true })
}
// The pay the offer finally reaches - the confirmed pay, else the last stage given, else the offer's own (2026-12-12): the
// approved vacancy's CTC range and a replacement's salary comparison are about it
export function finalPayOf<L>(c: { annualCtc: number; performancePayAnnual: number | null; salaryLines: L[]; stagePays: { stage: string; annualCtc: number; performancePayAnnual: number | null; lines: L[] }[] }) {
  const last = c.stagePays.find((s) => s.stage === 'CONFIRMED') ?? c.stagePays.find((s) => s.stage === 'PROBATION')
  return last ? { annualCtc: last.annualCtc, performancePayAnnual: last.performancePayAnnual, lines: last.lines } : { annualCtc: c.annualCtc, performancePayAnnual: c.performancePayAnnual, lines: c.salaryLines }
}
const finalAnnualOf = (annualCtc: number, stagePays: StagePayInput[]) =>
  (stagePays.find((s) => s.stage === 'CONFIRMED') ?? stagePays.find((s) => s.stage === 'PROBATION'))?.annualCtc ?? annualCtc
// The stage pay as the offer has it now, as input
const stagePaysAsInput = (rows: { stage: 'TRAINEE' | 'PROBATION' | 'CONFIRMED'; annualCtc: number; performancePayAnnual: number | null; lines: { monthlyAmount: number; salaryComponent: { id: number } }[] }[]): StagePayInput[] =>
  rows.flatMap((s) => (s.stage === 'TRAINEE' ? [] : [{ stage: s.stage, annualCtc: s.annualCtc, performancePayAnnual: s.performancePayAnnual, salaryLines: s.lines.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount })) }]))
const stagesKey = (stages: StagePayInput[]) =>
  JSON.stringify(
    [...stages]
      .sort((a, b) => a.stage.localeCompare(b.stage))
      .map((s) => [s.stage, s.annualCtc, s.performancePayAnnual ?? null, (s.salaryLines ?? []).map((l) => `${l.salaryComponentId}:${toPaise(l.monthlyAmount)}`).sort()]),
  )

// Same lines (in any order) as the offer has now
function sameLines(current: { monthlyAmount: number; salaryComponent: { id: number } }[], next: SalaryLineInput[]) {
  const key = (lines: SalaryLineInput[]) => lines.map((l) => `${l.salaryComponentId}:${toPaise(l.monthlyAmount)}`).sort().join(',')
  return key(current.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount }))) === key(next)
}

// Changes the candidate only while they are still `from` (the status read before) and returns them; CONFLICT when the
// status changed a moment before - e.g. HR withdrew the offer while the candidate was accepting it (2026-11-23, the
// review: the last write won)
async function changeIfStatus(
  id: number,
  from: CandidateStatus | readonly CandidateStatus[],
  data: Parameters<typeof candidatesRepository.updateIfStatus>[2],
  actorId: ActorId,
  db?: DbClient,
) {
  if (!(await candidatesRepository.updateIfStatus(id, from, data, actorId, db))) {
    conflict('This offer was changed a moment ago. Please reload the page and try again.')
  }
  return getCandidate(id, db)
}

// --- Data access (2026-11-18): Onboarding covering where the candidate is placed (company / plant / department) ---

const placementOf = (c: { company: { id: number }; plant: { id: number }; department: { id: number } | null }): Placement => ({
  companyId: c.company.id,
  plantId: c.plant.id,
  departmentId: c.department?.id ?? null,
})

// The candidate, if the viewer's Onboarding access at this level covers where they are placed - outside the View range
// "not found" (A3), View only for a change "no access"
export async function getCandidateFor(viewer: CurrentUser, id: number, level: AccessLevel = 'READ', db?: DbClient) {
  const candidate = await getCandidate(id, db)
  const at = placementOf(candidate)
  if (!hasLevelAt(viewer, 'ONBOARDING', at, 'READ')) throw new ORPCError('NOT_FOUND', { message: `No candidate found with id ${id}` })
  if (level === 'WRITE' && !hasLevelAt(viewer, 'ONBOARDING', at, 'WRITE')) throw new ORPCError('FORBIDDEN', { message: 'You do not have access to change this candidate' })
  return candidate
}

// A new or moved offer must be placed inside the viewer's Onboarding Edit data access
function assertCanPlace(viewer: CurrentUser, placement: Placement) {
  if (!hasLevelAt(viewer, 'ONBOARDING', placement, 'WRITE')) {
    throw new ORPCError('FORBIDDEN', { message: 'You can only place offers in a company / plant / department inside your data access' })
  }
}

// Whether the viewer's access in an area covers the candidate (e.g. the medical part of the joining form)
export function viewerHasAt(viewer: CurrentUser, candidate: Parameters<typeof placementOf>[0], area: 'MEDICAL' | 'EMPLOYEE_IDS_BANK' | 'SALARY', level: AccessLevel) {
  return hasLevelAt(viewer, area, placementOf(candidate), level)
}

// --- The candidate's photo (the user, 2026-12-19): seen only by the approvers of the candidate's hiring review and by
// Master Control; HR with Onboarding Edit may add or change it without seeing it ("Photo added") ---
type ReviewPeople = { managerId: number; hodId: number; hrHeadId: number | null; ceoId: number | null; request: { steps: { approverId: number | null; decidedById: number | null }[] } }
// the reporting manager, HOD, HR Head and CEO the latest review names, and whoever is to decide or decided one of its steps
function isReviewApprover(viewer: CurrentUser, review: ReviewPeople | null | undefined) {
  if (!review) return false
  const id = viewer.employeeId
  return [review.managerId, review.hodId, review.hrHeadId, review.ceoId].includes(id) || review.request.steps.some((s) => s.approverId === id || s.decidedById === id)
}
const isMasterControl = async (viewer: CurrentUser) => !viewer.mustChangePassword && (await accountsService.canUseMasterControl(viewer))
export async function seesPhoto(viewer: CurrentUser, candidateId: number, db?: DbClient) {
  return (await isMasterControl(viewer)) || isReviewApprover(viewer, await recruitmentRepository.findCurrent(candidateId, db))
}
// Adding or changing it: also HR with Onboarding Edit covering the candidate
export async function mayChangePhoto(viewer: CurrentUser, candidateId: number) {
  const candidate = await getCandidate(candidateId)
  return { candidate, allowed: hasLevelAt(viewer, 'ONBOARDING', placementOf(candidate), 'WRITE') || (await seesPhoto(viewer, candidateId)) }
}

// Only the candidates inside the viewer's Onboarding View data access
function namedVacancy<T extends { createdById: number }>(
  position: T | null,
  person: (id: number | null | undefined) => { employeeCode: string | null; name: string } | null,
) {
  if (!position) return null
  const { createdById, ...row } = position
  return { ...row, createdBy: person(createdById) }
}

export async function listCandidates(input: z.infer<typeof listCandidatesInput>, viewer: CurrentUser) {
  const rows = await candidatesRepository.list({ scope: scopeOf(viewer, 'ONBOARDING', 'READ'), status: input?.status, companyId: input?.companyId })
  const person = await employeesService.lookupPeople(rows.flatMap((r) => [r.createdById, r.approvedPosition?.createdById]))
  const master = await isMasterControl(viewer)
  return rows.map(({ recruitmentApprovals, documents, createdById, approvedPosition, ...candidate }) => {
    const review = recruitmentApprovals[0]
    const request = review && { ...review.request, steps: review.request.steps.filter((s) => s.roundNo === review.request.currentRound) }
    const step = request?.steps.find(s => s.status === 'OPEN' || s.status === 'WAITING')
    const seesPhoto = master || isReviewApprover(viewer, review && { ...review, request: request! })
    return {
      ...candidate,
      approvedPosition: namedVacancy(approvedPosition, person),
      createdBy: person(createdById),
      photo: documents[0] ?? null,
      seesPhoto,
      hiringApproval: request ? {
        status: request.status, heldReason: request.heldReason, stage: step ? step.stepNo - 1 : null,
      } : null,
    }
  })
}

const STATUS_NAME: Record<CandidateStatus, string> = {
  DRAFT: 'Draft',
  OFFERED: 'Offer sent',
  LOI_ACCEPTED: 'LOI accepted - offer to send',
  ACCEPTED: 'Accepted - pre-joining',
  JOINED: 'Joined',
  DECLINED: 'Declined',
  EXPIRED: 'Expired',
  WITHDRAWN: 'Withdrawn',
  BACKED_OUT: 'Backed out',
  NO_SHOW: 'No-show',
}
// Where the Letter of Intent stands (old HRMS report R21: accepted / rejected / yet to accept)
function loiStatus(c: { loiNumber: string | null; loiAcceptedAt: Date | null; offerNumber: string | null; status: CandidateStatus }) {
  if (!c.loiNumber) return ''
  if (c.loiAcceptedAt) return 'Accepted'
  if (c.status === 'OFFERED' && !c.offerNumber) return 'Yet to accept'
  if (c.status === 'DECLINED' || c.status === 'EXPIRED' || c.status === 'WITHDRAWN') return 'Not accepted'
  return 'Replaced by the offer'
}

// The "Offers & candidates" report (2026-11-16, inspired by the old HRMS's R21): every candidate matching the filters,
// with the Letter of Intent and offer steps, as an Excel file
export async function exportCandidates(input: z.infer<typeof exportCandidatesInput>, viewer: CurrentUser) {
  const authorized = await listCandidates(input, viewer)
  const selected = input?.ids ? new Set(input.ids) : null
  const rows = authorized.filter(r => (!input?.statuses || input.statuses.includes(r.status)) && (!selected || selected.has(r.id)))
  const name = (c: { firstName: string; middleName: string | null; lastName: string | null }) => [c.firstName, c.middleName, c.lastName].filter(Boolean).join(' ')
  const bytes = await writeReport([
    {
      name: 'Offers & candidates',
      columns: [
        { header: 'Candidate #', key: 'id', width: 12 },
        { header: 'Name', key: 'name', width: 26 },
        { header: 'Candidate details by', key: 'createdBy', width: 24 },
        { header: 'Vacancy recorded by', key: 'vacancyBy', width: 24 },
        { header: 'Mobile', key: 'mobile', width: 14 },
        { header: 'Company', key: 'company', width: 12 },
        { header: 'Designation', key: 'designation', width: 22 },
        { header: 'Department', key: 'department', width: 20 },
        { header: 'Joining type', key: 'joiningType', width: 18 },
        { header: 'Status', key: 'status', width: 24 },
        { header: 'Internal approval', key: 'hiringApproval', width: 24 },
        { header: 'Approval step', key: 'hiringStep', width: 24 },
        { header: 'Letter of Intent', key: 'loiNumber', width: 20 },
        { header: 'LOI status', key: 'loiStatus', width: 18 },
        { header: 'Offer number', key: 'offerNumber', width: 22 },
        { header: 'Sent', key: 'sentAt', width: 18, dateTime: true },
        { header: 'Accepted', key: 'acceptedAt', width: 18, dateTime: true },
        { header: 'Valid until', key: 'validUntil', width: 13, date: true },
        { header: 'Joining date', key: 'joiningDate', width: 13, date: true },
        { header: 'Fixed CTC / year', key: 'ctc', width: 16 },
        { header: 'Currency', key: 'currency', width: 9 },
        { header: 'Joined as', key: 'employeeCode', width: 14 },
        { header: 'Closed - reason', key: 'closeReason', width: 30 },
      ],
      rows: rows.map((c) => ({
        id: c.id,
        name: name(c),
        createdBy: c.createdBy?.name ?? '',
        vacancyBy: c.approvedPosition?.createdBy?.name ?? '',
        mobile: c.mobile,
        company: c.company.code,
        designation: c.designation.name,
        department: c.department?.name,
        joiningType: JOINING_TYPE_NAME[c.joiningType],
        status: STATUS_NAME[c.status],
        hiringApproval: c.hiringApproval?.heldReason ? 'Paused - route needs attention' : c.hiringApproval ? ({PENDING:'In review',APPROVED:'Approved',SENT_BACK:'Returned for changes',REJECTED:'Rejected',CANCELLED:'New review needed',EXPIRED:'Expired'}[c.hiringApproval.status]) : 'Not submitted',
        hiringStep: c.hiringApproval?.stage != null ? ['Reporting Manager','HOD','HR Head','CEO'][c.hiringApproval.stage] : null,
        loiNumber: c.loiNumber,
        loiStatus: loiStatus(c),
        offerNumber: c.offerNumber,
        sentAt: c.offerSentAt,
        acceptedAt: c.acceptedAt,
        validUntil: c.offerValidUntil,
        joiningDate: c.proposedJoiningDate,
        ctc: c.annualCtc,
        currency: c.ctcCurrency,
        employeeCode: c.employee?.employeeCode,
        closeReason: c.closeReason,
      })),
    },
  ], { filters: [{ label: 'Company', value: input?.companyId ? rows[0]?.company.code ?? 'Selected company — no matching candidates' : 'All within Onboarding scope' }, { label: 'Status', value: input?.statuses ? input.statuses.map(k => STATUS_NAME[k]).join(', ') || 'No statuses selected' : input?.status ? STATUS_NAME[input.status] : 'All' }, { label: 'Candidate selection', value: input?.ids ? `${input.ids.length} displayed candidates, intersected with Onboarding scope` : 'All matching candidates' }], title: 'Offers and candidates', preparedBy: `${viewer.name} (${viewer.employeeCode})`, coverage: 'Candidates matching the supplied report filters, within the active role data scope.' })
  return new File([new Uint8Array(bytes)], `offers-and-candidates-${today().toISOString().slice(0, 10)}.xlsx`, {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
}

// The candidate with this id; throws NOT_FOUND if there is none. (For other services - the API returns
// getCandidateDetails, which also names the people.)
export async function getCandidate(id: number, db?: DbClient) {
  const candidate = await candidatesRepository.findById(id, db)
  if (!candidate) throw new ORPCError('NOT_FOUND', { message: `No candidate found with id ${id}` })
  return candidate
}

type CandidateRow = Awaited<ReturnType<typeof getCandidate>>

// The candidate answering on their offer page (no login, so the step is recorded by SYSTEM_ACTOR)
const CANDIDATE_ONLINE = { employeeCode: null, name: 'Candidate (online)' }

// For the API: who created / last changed the candidate and who did each step, as { employeeCode, name }.
// Accepting with no employee behind it, or declining online, was the candidate on the offer page - shown as such,
// not as "System".
async function withPeople(candidate: CandidateRow) {
  const {
    createdById,
    updatedById,
    offerSentById,
    acceptedById,
    loiAcceptedById,
    closedById,
    joiningConfirmedById,
    joiningFormSubmittedById,
    joiningFormReturnedById,
    joiningFormOpenedById,
    medicalDeclaredById,
    documents,
    approvedPosition,
    ...rest
  } = candidate
  const person = await employeesService.lookupPeople([
    createdById,
    updatedById,
    offerSentById,
    acceptedById,
    loiAcceptedById,
    closedById,
    joiningConfirmedById,
    joiningFormReturnedById,
    joiningFormOpenedById,
    medicalDeclaredById,
    approvedPosition?.createdById,
  ])
  return {
    ...rest,
    approvedPosition: namedVacancy(approvedPosition, person),
    photo: documents[0] ?? null,
    createdBy: person(createdById),
    updatedBy: person(updatedById),
    offerSentBy: person(offerSentById),
    acceptedBy: acceptedById === SYSTEM_ACTOR ? CANDIDATE_ONLINE : person(acceptedById),
    loiAcceptedBy: loiAcceptedById === SYSTEM_ACTOR ? CANDIDATE_ONLINE : person(loiAcceptedById),
    closedBy: closedById === SYSTEM_ACTOR && rest.status === 'DECLINED' ? CANDIDATE_ONLINE : person(closedById),
    joiningConfirmedBy: person(joiningConfirmedById),
    joiningFormSubmittedBy: joiningFormSubmittedById === SYSTEM_ACTOR ? CANDIDATE_ONLINE : person(joiningFormSubmittedById),
    joiningFormReturnedBy: person(joiningFormReturnedById),
    // opened by the online acceptance itself (System) = "Candidate (online)"
    joiningFormOpenedBy: joiningFormOpenedById === SYSTEM_ACTOR ? CANDIDATE_ONLINE : person(joiningFormOpenedById),
    medicalDeclaredBy: person(medicalDeclaredById),
  }
}

// employees with the same mobile or e-mail (a rehire, or an offer made twice) - shown to HR, never blocking. One outside
// the viewer's data access shows as code + name only (A5, 2026-11-18)
export async function findPossibleDuplicates(contact: { mobile?: string | null; personalEmail?: string | null }, viewer: CurrentUser) {
  const found = await employeesService.findPossibleDuplicates({ mobile: contact.mobile ?? null, email: contact.personalEmail ?? null })
  const visible = scopeOf(viewer, 'EMPLOYEES', 'READ')
  return found.map(({ placement, ...match }) => (scopeAllows(visible, placement) ? match : { ...match, status: null }))
}

export async function getCandidateDetails(id: number, viewer: CurrentUser) {
  const candidate = await getCandidateFor(viewer, id)
  // not after joining: the employee is then the candidate's own
  const possibleDuplicates = candidate.status === 'JOINED' ? [] : await findPossibleDuplicates(candidate, viewer)
  return { ...(await withPeople(candidate)), seesPhoto: await seesPhoto(viewer, id), possibleDuplicates }
}

type AtsIntake = { selectionId: string; hash: string; approvalReference: string }
type DraftTerms = z.infer<typeof createCandidateInput>

function atsIntakeHash(approvalReference: string, terms: Record<string, unknown>) {
  const normalized = Object.fromEntries(Object.entries(terms).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([key, value]) => [key, value instanceof Date ? value.toISOString().slice(0, 10) : value]))
  return createHash('sha256').update(JSON.stringify([approvalReference, normalized])).digest('hex')
}

async function replayAtsDraft(receipt: AtsIntake, viewer: CurrentUser, db?: DbClient) {
  const found = await candidatesRepository.findAtsReceipt(receipt.selectionId, scopeOf(viewer, 'ONBOARDING', 'WRITE'), db)
  if (!found) return null
  if (found.atsIntakeHash !== receipt.hash) conflict('This ATS selection was already received with different candidate terms')
  return getCandidateFor(viewer, found.id, 'WRITE', db)
}

// A new offer, as a DRAFT.
async function createDraft({ draftRevision, salaryLines = [], stagePays = [], replacementEmployeeCode, salaryStructureId: structureAsked, ...input }: DraftTerms, viewer: CurrentUser, ats?: AtsIntake) {
  const actorId = viewer.employeeId
  const existing = ats ? await replayAtsDraft(ats, viewer) : null
  if (existing) return existing
  assertCanPlace(viewer, { companyId: input.companyId, plantId: input.plantId, departmentId: input.departmentId ?? null })
  await checkTerms(input, { checkLocation: true, accepted: false })
  await positionsService.assertActivePosition(input.positionId)
  await plantsService.assertPlacement(input, { plant: true, department: true })
  await checkSalaryLines(salaryLines, input.annualCtc)
  // a record only (2026-12-19): the structure the form used, when the lines are exactly what it gives
  const salaryStructureId = await salaryStructuresService.structureUsed(structureAsked, input.annualCtc, salaryLines)
  if (input.employmentType !== 'TRAINEE' && input.noticeMonthsTraining != null) badRequest('Only a trainee offer has a notice period during training')
  // ATS intake may create a draft without stage pay; HR fills the confirmed pay on the next HRMS save (2026-12-27)
  await checkStages({ employmentType: input.employmentType, trainingMonths: input.trainingMonths, annualCtc: input.annualCtc, stagePays, requireConfirmed: !ats })
  if (input.extraRequiredDocuments) input.extraRequiredDocuments = [...new Set(input.extraRequiredDocuments)]
  return prisma.$transaction(async (tx) => {
    await serializeAuditedDecision(tx)
    const replay = ats ? await replayAtsDraft(ats, viewer, tx) : null
    if (replay) return replay
    // the vacancy's CTC range is about the pay the offer finally reaches (2026-12-12)
    const approved = await approvedPositionsService.validateCandidate(viewer, { ...input, annualCtc: finalAnnualOf(input.annualCtc, stagePays), replacementEmployeeCode }, tx)
    if (ats && approved.position.approvalReference !== ats.approvalReference) {
      conflict('The ATS vacancy reference does not match the approved HRMS vacancy')
    }
    if (draftRevision) await intakeDrafts.consume(viewer, { kind: 'CANDIDATE' }, draftRevision, tx)
    const candidate = await candidatesRepository.create({ ...input, ...ats && { atsSelectionId: ats.selectionId, atsIntakeHash: ats.hash }, salaryStructureId, replacementEmployeeId: approved.replacementEmployeeId }, actorId, tx)
    if (salaryLines.length === 0 && stagePays.length === 0) return candidate
    if (salaryLines.length) await candidatesRepository.replaceSalaryLines(candidate.id, salaryLines, actorId, tx)
    if (stagePays.length) await candidatesRepository.replaceStagePays(candidate.id, stagePays, actorId, tx)
    return getCandidate(candidate.id, tx)
  })
}


export async function createCandidate(input: z.infer<typeof createCandidateInput>, viewer: CurrentUser) {
  return withPeople(await createDraft(input, viewer))
}

export async function acceptAtsDraft(input: z.infer<typeof atsDraftInput>) {
  const viewer = await accountsService.resolveAtsBridgeUser()
  assertAccess(viewer.access, 'ONBOARDING', 'WRITE')
  setAuditActor(viewer.employeeId)
  const hash = atsIntakeHash(input.approvalReference, input.terms)
  const candidate = await createDraft(input.terms, viewer, { selectionId: input.selectionId, approvalReference: input.approvalReference, hash })
  if (!candidate.approvedPositionId) conflict('The ATS draft was saved without its approved vacancy')
  return { selectionId: input.selectionId, candidateId: candidate.id, approvedPositionId: candidate.approvedPositionId }
}

type AtsProgressRow = NonNullable<Awaited<ReturnType<typeof candidatesRepository.findAtsReceipt>>>
function atsProgressStatus(row: AtsProgressRow) {
  if (row.status === 'OFFERED') return row.offerLetters[0]?.kind === 'OFFER_LETTER' ? 'FORMAL_OFFER_SENT' : 'LOI_SENT'
  if (row.status === 'LOI_ACCEPTED') return row.joiningFormOpenedAt ? 'JOINING' : 'LOI_ACCEPTED'
  if (row.status === 'ACCEPTED') return row.joiningFormOpenedAt ? 'JOINING' : 'ACCEPTED'
  if (row.status !== 'DRAFT') return row.status
  const status = row.recruitmentApprovals[0]?.request.status
  if (status === 'SENT_BACK') return 'RETURNED'
  if (status === 'REJECTED') return 'HIRING_REJECTED'
  if (status === 'APPROVED') return 'HIRING_APPROVED'
  if (status === 'PENDING') return 'HIRING_REVIEW'
  return 'DRAFT'
}

export async function getAtsVacancyProgress(approvedPositionId: number, approvalReference: string) {
  const viewer = await accountsService.resolveAtsBridgeUser()
  assertAccess(viewer.access, 'ONBOARDING', 'READ')
  return prisma.$transaction(async (tx) => {
    const observedAt = new Date().toISOString()
    const position = await approvedPositionsService.getPositionFor(viewer, approvedPositionId, 'READ', tx)
    if (position.approvalReference !== approvalReference) throw new ORPCError('NOT_FOUND', { message: 'ATS vacancy not found' })
    return { approvedPositionId, approvalReference, observedAt, capacity: await approvedPositionsService.getAtsCapacity(viewer, approvedPositionId, tx) }
  }, { isolationLevel: 'RepeatableRead' })
}

export async function getAtsProgress(selectionId: string) {
  const viewer = await accountsService.resolveAtsBridgeUser()
  assertAccess(viewer.access, 'ONBOARDING', 'READ')
  return prisma.$transaction(async (tx) => {
    const observedAt = new Date().toISOString()
    const row = await candidatesRepository.findAtsReceipt(selectionId, scopeOf(viewer, 'ONBOARDING', 'READ'), tx)
    if (!row?.approvedPositionId) throw new ORPCError('NOT_FOUND', { message: 'ATS selection not found in the integration placement scope' })
    const capacity = await approvedPositionsService.getAtsCapacity(viewer, row.approvedPositionId, tx)
    return {
      selectionId, candidateId: row.id, approvedPositionId: row.approvedPositionId, status: atsProgressStatus(row),
      employeeId: row.status === 'JOINED' ? row.employeeId : null, observedAt, capacity,
    }
  }, { isolationLevel: 'RepeatableRead' })
}

// DRAFT: anything can change. OFFERED: changing any offer term moves it back to DRAFT (it must be sent again).
// ACCEPTED: only the joining date and the person's details can change. Closed: nothing.
export async function updateCandidate({ id, expectedUpdatedAt, salaryLines, stagePays, replacementEmployeeCode, salaryStructureId: structureAsked, ...changes }: z.infer<typeof updateCandidateInput>, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  const current = await getCandidateFor(viewer, id, 'WRITE')
  const previousFields: Record<string, unknown> = {
    ...current,
    companyId: current.company.id,
    plantId: current.plant.id,
    departmentId: current.department?.id,
    designationId: current.designation.id,
    gradeId: current.grade?.id,
    workLocationId: current.workLocation?.id,
    positionId: current.position?.id,
  }
  for (const field of Object.keys(changes) as (keyof typeof changes)[]) {
    if (JSON.stringify(changes[field] ?? null) === JSON.stringify(previousFields[field] ?? null)) delete changes[field]
  }
  if ((replacementEmployeeCode ?? null) === (current.replacementEmployee?.employeeCode ?? null)) replacementEmployeeCode = undefined
  // a move (company / plant / department) needs Edit where the offer goes as well
  if (changes.companyId !== undefined || changes.plantId !== undefined || changes.departmentId !== undefined) {
    assertCanPlace(viewer, {
      companyId: changes.companyId ?? current.company.id,
      plantId: changes.plantId ?? current.plant.id,
      departmentId: changes.departmentId === undefined ? (current.department?.id ?? null) : changes.departmentId,
    })
  }
  if (changes.extraRequiredDocuments) changes.extraRequiredDocuments = [...new Set(changes.extraRequiredDocuments)]
  const linesChanged = salaryLines !== undefined && !sameLines(current.salaryLines, salaryLines)
  // An offer that is no longer a trainee's has no training months, training notice or probation pay of its own: left
  // from before, they are dropped when it is saved (2026-12-12)
  const traineeAfter = (changes.employmentType ?? current.employmentType) === 'TRAINEE'
  const currentStages = stagePaysAsInput(current.stagePays)
  const stagesAfter = (stagePays ?? currentStages).filter((s) => traineeAfter || s.stage !== 'PROBATION')
  const stagesChanged = stagesKey(stagesAfter) !== stagesKey(currentStages)
  const staleTraining = !traineeAfter && (current.trainingMonths !== null || current.noticeMonthsTraining !== null)
  if (staleTraining) {
    if (changes.trainingMonths === undefined) changes.trainingMonths = null
    if (changes.noticeMonthsTraining === undefined) changes.noticeMonthsTraining = null
  }
  if (!traineeAfter && changes.noticeMonthsTraining != null) badRequest('Only a trainee offer has a notice period during training')
  const changed = [
    ...Object.entries(changes)
      .filter(([, value]) => value !== undefined)
      .map(([field]) => field),
    ...(linesChanged ? ['salaryLines'] : []),
    ...(stagesChanged ? ['stagePays'] : []),
    ...(replacementEmployeeCode !== undefined ? ['replacementEmployeeId'] : []),
  ]
  const changedTerms = changed.filter((field) => !PERSON_FIELDS.has(field))

  if (FINAL.includes(current.status)) conflict(`This candidate is ${current.status} - nothing can be changed`)
  const master = await accountsService.canUseMasterControl(viewer)
  const accepted = current.status === 'ACCEPTED'
  if (accepted && !master) {
    // a missing department can still be filled in: joining needs one (every employee has a department, 2026-11-19)
    const fillsDepartment = (field: string) => field === 'departmentId' && !current.department && changes.departmentId != null
    // the documents asked for can still change until joining (2026-11-20)
    const locked = changedTerms.filter((field) => field !== 'proposedJoiningDate' && field !== 'extraRequiredDocuments' && !fillsDepartment(field))
    if (locked.length) {
      conflict(
        `The offer is accepted, so ${locked.join(', ')} cannot change - only the joining date and the person's ` +
          'details can. To change the terms, withdraw this offer and make a new one.',
      )
    }
    if (changes.proposedJoiningDate && changes.proposedJoiningDate < today()) {
      badRequest('proposedJoiningDate cannot be in the past')
    }
  }

  // A permanent offer has no contract end date: one left on it from before that rule (2026-11-14) is dropped when the
  // offer is saved, so it neither blocks the save nor stays on the record
  const employmentTypeAfter = changes.employmentType ?? current.employmentType
  const staleContractEnd = NO_CONTRACT_END.includes(employmentTypeAfter) && changes.contractEndDate === undefined && current.contractEndDate !== null

  await checkTerms(
    {
      workLocationId: changes.workLocationId === undefined ? current.workLocation?.id : changes.workLocationId,
      proposedJoiningDate: changes.proposedJoiningDate ?? current.proposedJoiningDate,
      contractEndDate: changes.contractEndDate === undefined ? (staleContractEnd ? null : current.contractEndDate) : changes.contractEndDate,
      offerValidUntil: changes.offerValidUntil === undefined ? current.offerValidUntil : changes.offerValidUntil,
      joiningType: changes.joiningType ?? current.joiningType,
      employmentType: changes.employmentType ?? current.employmentType,
    },
    { checkLocation: changes.workLocationId !== undefined, accepted },
  )
  if (changes.positionId !== undefined && changes.positionId !== current.position?.id) await positionsService.assertActivePosition(changes.positionId)
  // Company, plant and department as they will be - a new company needs a plant of its own, a new plant keeps the
  // department only if it runs there
  await plantsService.assertPlacement(
    {
      companyId: changes.companyId ?? current.company.id,
      plantId: changes.plantId ?? current.plant.id,
      departmentId: changes.departmentId === undefined ? current.department?.id : changes.departmentId,
    },
    {
      plant: changes.plantId !== undefined && changes.plantId !== current.plant.id,
      department: changes.departmentId != null && changes.departmentId !== current.department?.id,
    },
  )

  await checkSalaryLines(
    linesChanged ? salaryLines : current.salaryLines.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount })),
    changes.annualCtc ?? current.annualCtc,
  )
  // The structure the breakup was worked out by - a record only (2026-12-19), never an offer term: it neither changes the
  // letter nor the hiring review. Worked out again whenever the lines, the CTC or the form's structure change; a form
  // that does not send one (older clients) keeps the recorded structure only while the lines still match it.
  const linesAfter = linesChanged ? salaryLines : current.salaryLines.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount }))
  const structureAfter =
    linesChanged || changes.annualCtc !== undefined || structureAsked !== undefined
      ? await salaryStructuresService.structureUsed(structureAsked === undefined ? current.salaryStructureId : structureAsked, changes.annualCtc ?? current.annualCtc, linesAfter)
      : current.salaryStructureId
  await checkStages({
    employmentType: employmentTypeAfter,
    trainingMonths: changes.trainingMonths === undefined ? current.trainingMonths : changes.trainingMonths,
    annualCtc: changes.annualCtc ?? current.annualCtc,
    stagePays: stagesAfter,
    // an accepted offer's stage pay is locked; otherwise a save of the stage pay, or of an offer that already has
    // confirmed pay, cannot leave it out (the user, 2026-12-27)
    requireConfirmed: !accepted && (stagesChanged || hasConfirmedPay(currentStages)),
  })

  // A sent letter no longer matches - the offer must be sent again (as a new revision of the letter). The joining-form
  // choice is not on the letter, so it alone never does.
  const recipientChanged = (['salutation','firstName','middleName','lastName','personalEmail','mobile','address'] as const)
    .some(field => changes[field] !== undefined && changes[field] !== current[field])
  const changesLetter = recipientChanged || changedTerms.some(field => !OFF_LETTER_FIELDS.has(field) && field !== 'proposedJoiningDate')
  const backToDraft = (current.status === 'OFFERED' && (changesLetter || changedTerms.includes('proposedJoiningDate'))) ||
    (accepted && master && !!current.offerNumber && changesLetter)
  // A new joining date has not been confirmed by the candidate yet
  const dateMoved =
    changes.proposedJoiningDate !== undefined &&
    changes.proposedJoiningDate.getTime() !== current.proposedJoiningDate.getTime()
  let reviewChange: ReviewChange | null = null
  const updated = await prisma.$transaction(async (tx) => {
    await serializeAuditedDecision(tx)
    const fresh = await getCandidateFor(viewer, id, 'WRITE', tx)
    if (fresh.updatedAt.getTime() !== (expectedUpdatedAt ?? current.updatedAt).getTime() || fresh.updatedAt.getTime() !== current.updatedAt.getTime()) {
      conflict('This candidate changed. Refresh to compare your edits with the latest details.')
    }
    const ceoApproved = await assertMayChange(fresh, changed, master, tx)
    await salaryRevisionsService.assertNotWaiting(id, changed, tx)
    // an issued letter reserves a seat: only Master Control moves it, to a vacancy with one free (the user, 2026-12-29);
    // the hiring review is then sent again for the new vacancy (keepReviewInPlace)
    if (changes.approvedPositionId && changes.approvedPositionId !== fresh.approvedPositionId && fresh.loiNumber) {
      if (!master) conflict('An issued letter reserves its approved vacancy - only Master Control can move this candidate to a different vacancy.')
      await approvedPositionsService.assertCapacity(changes.approvedPositionId, id, tx)
    }
    const vacancyTermsChanged = ['approvedPositionId', 'companyId', 'plantId', 'departmentId', 'designationId', 'gradeId', 'workLocationId', 'positionId', 'annualCtc', 'ctcCurrency', 'hiringReason'].some(k => k in changes) || replacementEmployeeCode !== undefined || stagesChanged
    const sameVacancy = (changes.approvedPositionId ?? fresh.approvedPositionId) === fresh.approvedPositionId
    const approved = vacancyTermsChanged && (changes.approvedPositionId || fresh.approvedPositionId) ? await approvedPositionsService.validateCandidate(viewer, {
      approvedPositionId: changes.approvedPositionId ?? fresh.approvedPositionId,
      companyId: changes.companyId ?? fresh.company.id, plantId: changes.plantId ?? fresh.plant.id,
      departmentId: changes.departmentId === undefined ? fresh.department?.id : changes.departmentId,
      designationId: changes.designationId ?? fresh.designation.id, gradeId: changes.gradeId === undefined ? fresh.grade?.id : changes.gradeId,
      workLocationId: changes.workLocationId === undefined ? fresh.workLocation?.id : changes.workLocationId,
      positionId: changes.positionId === undefined ? fresh.position?.id : changes.positionId,
      // approved by the CEO and still on the same vacancy: its position may be corrected (the user, 2027-01-02)
      positionMayDiffer: ceoApproved && sameVacancy,
      // pay the CEO approved stays allowed while it does not change - a revision may be outside the range (2027-01-02)
      payMayDiffer: ceoApproved && sameVacancy && changes.annualCtc === undefined && changes.ctcCurrency === undefined && !stagesChanged,
      annualCtc: finalAnnualOf(changes.annualCtc ?? fresh.annualCtc, stagesAfter), ctcCurrency: changes.ctcCurrency ?? fresh.ctcCurrency,
      hiringReason: changes.hiringReason ?? fresh.hiringReason,
      replacementEmployeeCode: changes.hiringReason === 'NEW_POSITION' ? null : replacementEmployeeCode === undefined ? fresh.replacementEmployee?.employeeCode : replacementEmployeeCode,
    }, tx) : null
    if (linesChanged) await candidatesRepository.replaceSalaryLines(id, salaryLines, actorId, tx)
    if (stagesChanged) await candidatesRepository.replaceStagePays(id, stagesAfter, actorId, tx)
    // only while the status is the one checked above (a withdrawal at the same moment wins - nothing is changed)
    const next = await changeIfStatus(
      id,
      current.status,
      {
        ...changes,
        ...(approved && { replacementEmployeeId: approved.replacementEmployeeId }),
        ...(staleContractEnd && { contractEndDate: null }),
        ...(structureAfter !== current.salaryStructureId && { salaryStructureId: structureAfter }),
        // after an accepted Letter of Intent, back to LOI_ACCEPTED (the full offer is sent again)
        ...(backToDraft && { status: current.loiAcceptedAt ? 'LOI_ACCEPTED' : 'DRAFT', offerSentAt: null, offerSentById: null }),
        ...(backToDraft && accepted && { acceptedAt: null, acceptedById: null, joiningFormOpenedAt: null, joiningFormOpenedById: null }),
        ...(dateMoved && { joiningConfirmedAt: null, joiningConfirmedById: null }),
      },
      actorId,
      tx,
    )
    // If reviewed terms change before the first full offer, get a fresh online acceptance of the revised LOI.
    const resetLoi = !!fresh.loiAcceptedAt && !fresh.offerNumber && (!accepted || (master && changesLetter)) && approvalTermsHash(fresh) !== approvalTermsHash(next)
    const final = resetLoi ? await changeIfStatus(id, next.status, {
      status:'DRAFT', loiAcceptedAt:null, loiAcceptedById:null, offerSentAt:null, offerSentById:null,
      ...(accepted && { acceptedAt:null, acceptedById:null, joiningFormOpenedAt:null, joiningFormOpenedById:null }),
    }, actorId, tx) : next
    // the hiring review keeps its place (2026-12-18)
    reviewChange = await keepReviewInPlace(fresh, final, viewer, tx)
    // ...and its LOI can still be made (2026-12-22)
    await assertReviewLoiStillWritable(fresh, final, tx)
    return final
  })
  await afterReviewChange(reviewChange).catch(error => console.error('[hiring] candidate edit saved, notification failed:', id, error))
  return withPeople(updated)
}

// The rules for sending (the offer letters service writes and sends the letter): a DRAFT, valid until a date that
// has not passed, and a joining date that has not passed.
// The Letter of Intent (2026-11-16) goes first, from a draft that has not had an LOI accepted; the full offer from a draft
// or once the LOI is accepted.
export function assertCanSend(candidate: CandidateRow, kind: 'OFFER_LETTER' | 'LETTER_OF_INTENT' = 'OFFER_LETTER') {
  if (kind === 'LETTER_OF_INTENT') {
    if (candidate.status !== 'DRAFT') conflict(`A Letter of Intent can only be sent from a draft; this candidate is ${candidate.status}`)
    if (candidate.loiAcceptedAt) conflict('The Letter of Intent was already accepted - send the full offer')
    if (candidate.offerNumber) conflict('The full offer was already sent - a Letter of Intent comes before it')
  } else if (candidate.status !== 'DRAFT' && candidate.status !== 'LOI_ACCEPTED') {
    conflict(`Only a draft offer (or one whose Letter of Intent was accepted) can be sent; this candidate is ${candidate.status}`)
  }
  if (!candidate.offerValidUntil) badRequest('Set "Offer valid until" before sending the offer')
  if (candidate.offerValidUntil < today()) {
    badRequest(`"Offer valid until" (${formatDate(candidate.offerValidUntil)}) is in the past - set a later date`)
  }
  if (candidate.proposedJoiningDate < today()) {
    badRequest(`proposedJoiningDate (${formatDate(candidate.proposedJoiningDate)}) is in the past`)
  }
}

// The offer can still be answered: OFFERED and not past its valid-until date
export function assertCanAnswer(candidate: CandidateRow) {
  if (candidate.status !== 'OFFERED') {
    conflict(`Only a sent offer can be answered; this candidate is ${candidate.status}`)
  }
  if (candidate.offerValidUntil && candidate.offerValidUntil < today()) {
    conflict(
      `The offer expired on ${formatDate(candidate.offerValidUntil)}. ` +
        'Extend "Offer valid until" and send it again, or close it as EXPIRED.',
    )
  }
}

// DRAFT -> OFFERED, once the letter is written (assertCanSend was checked). Keeps the offer number.
export async function recordOfferSent(id: number, offerNumber: string, actorId: ActorId, db?: DbClient) {
  return changeIfStatus(id, ['DRAFT', 'LOI_ACCEPTED'], { status: 'OFFERED', offerNumber, offerSentAt: new Date(), offerSentById: actorId }, actorId, db)
}

// DRAFT -> OFFERED with the Letter of Intent (2026-11-16); its number is given the first time
export async function recordLoiSent(id: number, loiNumber: string, actorId: ActorId, db?: DbClient) {
  return changeIfStatus(id, 'DRAFT', { status: 'OFFERED', loiNumber, offerSentAt: new Date(), offerSentById: actorId }, actorId, db)
}

// OFFERED (Letter of Intent) -> LOI_ACCEPTED (online by the candidate = System, or by HR with the signed copy); the
// full offer is sent next
export async function recordLoiAccepted(id: number, actorId: ActorId, db?: DbClient) {
  assertCanAnswer(await getCandidate(id, db))
  return changeIfStatus(id, 'OFFERED', { status: 'LOI_ACCEPTED', loiAcceptedAt: new Date(), loiAcceptedById: actorId }, actorId, db)
}

// OFFERED -> ACCEPTED (by HR with the signed copy, or online by the candidate = System). The joining form opens with it
// when the offer says so (joiningFormOnAcceptance); otherwise HR opens it later by sending its link.
export async function recordOfferAccepted(id: number, actorId: ActorId, db?: DbClient) {
  const candidate = await getCandidate(id, db)
  assertCanAnswer(candidate)
  const now = new Date()
  return changeIfStatus(
    id,
    'OFFERED',
    {
      status: 'ACCEPTED',
      acceptedAt: now,
      acceptedById: actorId,
      ...(candidate.joiningFormOnAcceptance && { joiningFormOpenedAt: now, joiningFormOpenedById: actorId }),
    },
    actorId,
    db,
  )
}

// LOI_ACCEPTED -> ACCEPTED without a formal offer (the user, 2026-12-13: the offer letter is optional - HR may go straight
// to the joining form): the Letter of Intent the candidate accepted is what they agreed to; acceptedAt / By record HR's step,
// and the terms lock as for an accepted offer. Only before any offer was sent (no offer number) - so "skipped" is read from
// the record: accepted with a Letter of Intent number and no offer number
export async function recordOfferSkipped(id: number, actorId: ActorId, db?: DbClient) {
  const candidate = await getCandidate(id, db)
  if (candidate.status !== 'LOI_ACCEPTED') conflict(`The formal offer can be skipped only once the Letter of Intent is accepted; this candidate is ${candidate.status}`)
  if (candidate.offerNumber) conflict('A formal offer was already sent - continue with the offer')
  return changeIfStatus(id, 'LOI_ACCEPTED', { status: 'ACCEPTED', acceptedAt: new Date(), acceptedById: actorId }, actorId, db)
}

// HR sent the joining-form link (offer-letters.sendPortalLink): the joining form is open from now on - the first time
// only, so the record keeps when it was first opened
export async function recordJoiningFormOpened(id: number, actorId: ActorId, db?: DbClient) {
  const candidate = await getCandidate(id, db)
  if (candidate.joiningFormOpenedAt) return candidate
  return candidatesRepository.update(id, { joiningFormOpenedAt: new Date(), joiningFormOpenedById: actorId }, actorId, db)
}

// Signs the candidate out of their joining-form page everywhere (a new link was sent: the old one's sessions end)
export async function endPortalSessions(candidateId: number, db?: DbClient) {
  await candidatesRepository.deletePortalSessions(candidateId, db)
}

// OFFERED -> DECLINED, answered online by the candidate (System)
export async function recordOfferDeclined(id: number, reason: string | null, actorId: ActorId, db?: DbClient) {
  assertCanAnswer(await getCandidate(id, db))
  return changeIfStatus(id, 'OFFERED', { status: 'DECLINED', closedAt: new Date(), closedById: actorId, closeReason: reason }, actorId, db)
}

// For the API after an offer letter step: the candidate with the people named
export async function toCandidateDetails(candidate: CandidateRow) {
  return withPeople(candidate)
}

// Ends the process without joining. Each outcome has its own allowed starting status (CAN_CLOSE_FROM).
// HR closes the offer (data access: Onboarding Edit covering the candidate)
export async function closeCandidateFor(input: z.infer<typeof closeCandidateInput>, viewer: CurrentUser) {
  await getCandidateFor(viewer, input.id, 'WRITE')
  return closeCandidate(input, viewer.employeeId)
}

// (also the job that expires unanswered offers, by System)
export async function closeCandidate({ id, outcome, reason }: z.infer<typeof closeCandidateInput>, actorId: ActorId) {
  const candidate = await getCandidate(id)
  const allowed = CAN_CLOSE_FROM[outcome]
  if (!allowed.includes(candidate.status)) {
    conflict(`A candidate can be closed as ${outcome} only when ${allowed.join(' or ')}; this one is ${candidate.status}`)
  }
  if (outcome === 'EXPIRED' && !(candidate.offerValidUntil && candidate.offerValidUntil < today())) {
    conflict('The offer has not expired yet')
  }
  if (outcome === 'NO_SHOW' && candidate.proposedJoiningDate > today()) {
    conflict(`The joining date (${formatDate(candidate.proposedJoiningDate)}) has not come yet`)
  }
  if (outcome === 'WITHDRAWN' && !reason) badRequest('Give the reason for withdrawing the offer')
  const updated = await prisma.$transaction(async tx => {
    await serializeAuditedDecision(tx)
    const changed = await changeIfStatus(id, candidate.status, { status: outcome, closedAt: new Date(), closedById: actorId, closeReason: reason ?? null }, actorId, tx)
    await cancelOpenRecruitment(id, actorId, tx)
    return changed
  })
  return withPeople(updated)
}

// HR's fitness declaration (the user, 2026-12-14): from the joining form's medical answers, HR declares the candidate
// fit, fit with restrictions or unfit - joining needs fit or fit with restrictions; the doctor's report may come later.
// Declaring again replaces it. Only while ACCEPTED, not for the Overseas pack (no medical pages). Onboarding Edit (the
// procedure) covering the candidate, and Medical View covering them too - the answers it is made from are health data.
// UNFIT does not withdraw the offer by itself - HR decides (close as WITHDRAWN).
export async function declareMedical({ id, declaration, note }: z.infer<typeof declareMedicalInput>, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  const candidate = await getCandidateFor(viewer, id, 'WRITE')
  if (!viewerHasAt(viewer, candidate, 'MEDICAL', 'READ')) {
    throw new ORPCError('FORBIDDEN', { message: 'Declaring fitness needs the "Employee · Medical" access - it is made from the medical answers' })
  }
  if (candidate.status !== 'ACCEPTED') {
    conflict(`Fitness can be declared only after the offer is accepted; this candidate is ${candidate.status}`)
  }
  if (candidate.joiningType === 'OVERSEAS') badRequest('The Overseas joining pack has no medical')
  if (declaration === 'FIT_WITH_RESTRICTIONS' && !note) badRequest('Describe the restrictions')
  if (declaration === 'UNFIT' && !note) badRequest('Say why the candidate is unfit')
  const updated = await changeIfStatus(
    id,
    'ACCEPTED',
    { medicalDeclaration: declaration, medicalDeclarationNote: note ?? null, medicalDeclaredAt: new Date(), medicalDeclaredById: actorId },
    actorId,
  )
  return withPeople(updated)
}

// The pre-employment medical result - the doctor's report (a re-examination replaces it). Only while ACCEPTED; after
// joining it is recorded on the employee (employees.recordMedicalReport, 2026-12-14). An Unfit report blocks joining.
// UNFIT does not withdraw the offer by itself - HR decides (close as WITHDRAWN).
export async function recordMedical(
  { id, result, examDate, examiner, restrictions }: z.infer<typeof recordMedicalInput>,
  viewer: CurrentUser,
) {
  const actorId = viewer.employeeId
  const candidate = await getCandidateFor(viewer, id, 'WRITE')
  if (candidate.status !== 'ACCEPTED') {
    conflict(`The medical can be recorded only after the offer is accepted; this candidate is ${candidate.status}`)
  }
  if (examDate > today()) badRequest('examDate cannot be in the future')
  if (result === 'FIT_WITH_RESTRICTIONS' && !restrictions) badRequest('Describe the restrictions')
  const updated = await changeIfStatus(
    id,
    'ACCEPTED',
    {
      medicalResult: result,
      medicalExamDate: examDate,
      medicalExaminer: examiner,
      medicalRestrictions: result === 'FIT_WITH_RESTRICTIONS' ? restrictions : null,
    },
    actorId,
  )
  return withPeople(updated)
}

// HR called the candidate before the joining date and they confirmed they are joining.
export async function confirmJoining(id: number, viewer: CurrentUser) {
  const actorId = viewer.employeeId
  const candidate = await getCandidateFor(viewer, id, 'WRITE')
  if (candidate.status !== 'ACCEPTED') {
    conflict(`Only an accepted candidate can confirm joining; this one is ${candidate.status}`)
  }
  if (candidate.proposedJoiningDate <= today()) {
    conflict(`The joining date (${formatDate(candidate.proposedJoiningDate)}) has already come`)
  }
  const updated = await changeIfStatus(id, 'ACCEPTED', { joiningConfirmedAt: new Date(), joiningConfirmedById: actorId }, actorId)
  return withPeople(updated)
}

// --- for the background worker (candidates.jobs.ts) ---

// Offers whose "valid until" date has passed without an answer become EXPIRED (as "close as expired" would). Each offer
// on its own: one that fails (e.g. answered a moment before) is logged and counted, and the others still expire
// (2026-11-23, the review: one error stopped the rest)
export async function expireUnansweredOffers() {
  const offers = await candidatesRepository.listUnansweredExpired(today())
  let expired = 0
  let failed = 0
  for (const { id } of offers) {
    try {
      await closeCandidate({ id, outcome: 'EXPIRED' }, SYSTEM_ACTOR)
      expired++
    } catch (error) {
      failed++
      console.error(`[candidates] the offer of candidate ${id} could not be expired:`, error)
    }
  }
  return { expired, failed }
}

// E-mails HR (Onboarding: Edit) the candidates joining in the next DAYS days whose joining is not confirmed yet - from
// tomorrow: a joining today can no longer be confirmed (confirmJoining; 2026-11-23, the review: today's were listed too)
export async function remindUnconfirmedJoining(days: number) {
  const from = today()
  const candidates = await candidatesRepository.listUnconfirmedJoining(new Date(from.getTime() + 86_400_000), new Date(from.getTime() + days * 86_400_000))
  if (!candidates.length) return 'nothing to remind'
  // each person only about the candidates inside their data access
  const recipients = await accountsService.mailRecipientsFor('ONBOARDING', 'WRITE', candidates.map((c) => ({ ...c, placement: placementOf(c) })))
  for (const { person, items } of recipients) {
    const lines = items.map(
      (c) => `- ${[c.firstName, c.middleName, c.lastName].filter(Boolean).join(' ')} (${c.company.code}) - joining ${formatDate(c.proposedJoiningDate)}: ${env.APP_URL}/manage/onboarding/${c.id}`,
    )
    await sendMail({
      kind: 'JOINING_NOT_CONFIRMED',
      to: person.email,
      subject: `Joining not confirmed yet: ${items.length} candidate(s) joining soon`,
      text: [
        `Dear ${person.name},`,
        '',
        `These candidates join in the next ${days} days and their joining is not confirmed yet - please call them:`,
        '',
        ...lines,
        '',
        'This reminder is sent every morning while a joining is unconfirmed.',
      ].join('\n'),
    }).catch((error: unknown) => console.error(`[mail] joining reminder to ${person.employeeCode} failed:`, error))
  }
  return `${candidates.length} candidate(s), reminded ${recipients.length} person(s)`
}
