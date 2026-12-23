import { budgetApprovalWorkbook, type ApprovalExportRow } from './exports/exports.service.js'
import { ORPCError } from '@orpc/server'
import { z } from 'zod'
import { SYSTEM_SCOPE, hasLevelAt, scopeOf, sliceCovers } from '#core/auth/scope'
import { getRate, isCurrency } from '#core/currency/rates'
import { prisma, Prisma, type ApprovalStatus, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { deleteFile, readStoredFile, saveFile } from '#core/storage/file-storage'
import { approvalsService } from '#modules/approvals'
import { today } from '#shared/utils/dates'
import { cleanFileName, detectFileType } from '#shared/utils/file-type'
import { budgetExpired, domesticCities, monthsOf, totalsOf, validateBudget, type PolicySnapshot } from './policy/policy.service.js'
import * as repository from './travel-budgets.repository.js'
import { attachmentSchema, budgetSchema, domesticLevels, internationalLevels, regions, storedReviewDraftSchema, type BudgetInput } from './travel-budgets.schema.js'
import type { approvalQueueInput, levelsInput, listInput, recordInput, reviewCostsInput, reviseApprovedInput, saveBatchInput, saveInput } from './travel-budgets.schema.js'

type SaveResult = {
  row: repository.BudgetRow
  request?: Awaited<ReturnType<typeof approvalsService.raiseRequest>>
  resubmitted?: boolean
}

function notFound(): never {
  throw new ORPCError('NOT_FOUND', { message: 'Travel budget not found.' })
}

function inputOf(row: repository.BudgetRow) {
  return budgetSchema.parse({
    travelType: row.travelType, travelMonth: row.travelMonth, region: row.region, regionOther: row.regionOther,
    city: row.city, fromLocation: row.fromLocation, toLocation: row.toLocation, purposeOfTravel: row.purposeOfTravel,
    travelStart: row.travelStart?.toISOString().slice(0, 10) ?? '', travelEnd: row.travelEnd?.toISOString().slice(0, 10) ?? '',
    currency: row.currency, costs: row.costs,
  })
}

const statusOf = (row: repository.BudgetRow): ApprovalStatus | 'DRAFT' | 'WITHDRAWN' => row.withdrawnAt ? 'WITHDRAWN' : budgetExpired(row.travelMonth, row.approvalRequest?.status) ? 'EXPIRED' : row.approvalRequest?.status ?? 'DRAFT'

function present(row: repository.BudgetRow) {
  const budget = inputOf(row)
  const snapshot = row.policySnapshot as PolicySnapshot | null
  const file = row.attachment ? attachmentSchema.parse(row.attachment) : null
  return {
    id: row.id, approvalRequestId: row.approvalRequestId, reference: row.reference,
    revision: row.updatedAt.toISOString(), status: statusOf(row), budget,
    requester: { employeeCode: row.employee.employeeCode, name: [row.employee.firstName, row.employee.middleName, row.employee.lastName].filter(Boolean).join(' ') },
    totals: totalsOf(budget, snapshot?.level, snapshot?.seaReviewer), snapshot, attachment: file ? { name: file.name } : null,
  }
}

export async function options(viewer: CurrentUser) {
  const employee = await repository.findEmployee({ id: viewer.employeeId })
  return { months: monthsOf(today()), regions, domesticCities, domesticLevel: employee?.domesticTravelLevel ?? null, internationalLevel: employee?.internationalTravelLevel ?? null,
    seaReviewer: employee ? await approvalsService.isSeaTravelReviewer(employee.id, employee.companyId) : false }
}

export async function estimate(viewer: CurrentUser, budget: BudgetInput) {
  const employee = await repository.findEmployee({ id: viewer.employeeId })
  if (!employee) return notFound()
  const level = budget.travelType === 'Domestic' ? employee.domesticTravelLevel : employee.internationalTravelLevel
  return totalsOf(budget, level, budget.region === 'South East Asia' && await approvalsService.isSeaTravelReviewer(employee.id, employee.companyId))
}

export async function getLevels(viewer: CurrentUser, employeeCode: string) {
  const employee = await repository.findEmployee({ employeeCode })
  if (!employee || !hasLevelAt(viewer, 'TRAVEL_BUDGETS', employee, 'READ')) return notFound()
  return { employeeCode: employee.employeeCode, domesticLevel: employee.domesticTravelLevel, internationalLevel: employee.internationalTravelLevel }
}

export async function listMine(viewer: CurrentUser, { beforeId }: z.infer<typeof listInput>) {
  const rows = await repository.list(SYSTEM_SCOPE, { employeeId: viewer.employeeId, beforeId })
  return { rows: rows.slice(0, 50).map(present), next: rows.length > 50 ? rows[49]!.id : null }
}

export async function list(viewer: CurrentUser, { beforeId }: z.infer<typeof listInput>) {
  const rows = await repository.list(scopeOf(viewer, 'TRAVEL_BUDGETS'), { beforeId })
  return { rows: rows.slice(0, 50).map(present), next: rows.length > 50 ? rows[49]!.id : null }
}

type QueueInput = z.infer<typeof approvalQueueInput>
type ReviewRow = Awaited<ReturnType<typeof repository.reviewRegister>>[number]
type ReviewStep = NonNullable<ReviewRow['approvalRequest']>['steps'][number]

function reviewRole(row: ReviewRow, step: ReviewStep) {
  if (step.approverType === 'REPORTING_MANAGER') return 'RM'
  if (step.approverType === 'HOD') return 'HOD'
  const steps = row.approvalRequest!.steps.filter(value => value.roundNo === step.roundNo)
  const manager = steps.find(value => value.approverType === 'REPORTING_MANAGER')
  const first = steps[0]
  if (first?.id === step.id && row.employee.company.name.trim().toLowerCase() === 'reach dredging limited') return 'Audit'
  if (manager && step.stepNo < manager.stepNo) return 'SEA'
  return steps.at(-1)?.id === step.id ? 'Admin' : 'Africa Approver'
}

function workflowLabel(row: ReviewRow, expired: boolean) {
  const request = row.approvalRequest!
  const current = request.steps.filter(step => step.roundNo === request.currentRound)
  const open = current.find(step => step.status === 'OPEN') ?? current.find(step => step.status === 'WAITING')
  const returned = current.find(step => step.status === 'SENT_BACK')
  const pending = open ? `Pending ${reviewRole(row, open).replace(' Approver', '')}` : 'Pending'
  if (expired) return `Expired (${request.status === 'PENDING' ? pending : 'Approved'})`
  if (row.withdrawnAt || request.status === 'CANCELLED') return 'Withdrawn'
  if (request.status === 'PENDING') return pending
  if (request.status === 'SENT_BACK') return returned ? `Sent Back by ${reviewRole(row, returned).replace(' Approver', '')}` : 'Sent Back'
  return request.status === 'APPROVED' ? 'Approved' : request.status === 'REJECTED' ? 'Rejected' : 'Expired'
}

async function approvalRegister(viewer: CurrentUser, { tab, from, through, order }: QueueInput) {
  const waiting = tab === 'Pending Action' ? await approvalsService.listToDecide(viewer) : []
  const current = new Set(waiting.filter(row => row.feature === 'TRAVEL_BUDGET' && !row.switchToSelfService && row.switchTo.length === 0).map(row => row.id))
  const start = from ? new Date(`${from}T00:00:00+05:30`) : undefined
  const until = through ? new Date(new Date(`${through}T00:00:00+05:30`).getTime() + 86_400_000) : undefined
  const rows = await repository.reviewRegister(viewer.employeeId, [...current], { from: start, until })
  if (rows.length > 20_000) throw new ORPCError('BAD_REQUEST', { message: 'Choose a narrower submission date range.' })
  const action = { Approved: 'APPROVED', 'Sent Back': 'SENT_BACK', Rejected: 'REJECTED' }[tab as 'Approved' | 'Sent Back' | 'Rejected']
  const matches: { id: number; approvalRequestId: number; workbook: ApprovalExportRow }[] = []
  for (const row of rows) {
    const request = row.approvalRequest
    if (!request || !row.approvalRequestId) continue
    const expired = statusOf(row) === 'EXPIRED'
    const open = request.steps.find(step => step.roundNo === request.currentRound && step.status === 'OPEN')
    const ownAction = [...request.steps].reverse().find(step => step.decidedById === viewer.employeeId && ['APPROVED', 'SENT_BACK', 'REJECTED'].includes(step.status))
    const expiredOpen = expired && open?.approverId === viewer.employeeId && (open.approverType === 'ROLE'
      ? open.roleId === viewer.activeRoleId && (viewer.isSuperAdmin || viewer.grants.some(grant => grant.rows.some(scope => sliceCovers(scope, row.employee))))
      : viewer.activeRoleId === null)
    const step = tab === 'Pending Action' ? (!expired && current.has(row.approvalRequestId) ? open : undefined)
      : tab === 'Expired' ? (expired ? (expiredOpen ? open : ownAction) : undefined)
      : !expired && ownAction?.status === action ? ownAction : undefined
    if (!step) continue
    const details = present(row)
    matches.push({ id: row.id, approvalRequestId: row.approvalRequestId, workbook: {
      reference: details.reference, employeeCode: details.requester.employeeCode, requester: details.requester.name,
      company: row.employee.company.name, designation: row.employee.designation?.name, department: row.employee.department?.name,
      workflowStatus: workflowLabel(row, expired), decision: tab === 'Pending Action' ? 'Pending' : tab,
      comments: step.comment, approverRole: reviewRole(row, step), submittedAt: row.createdAt,
      budget: details.budget, snapshot: details.snapshot, attachment: details.attachment?.name,
    } })
  }
  return order === 'Oldest' ? matches.reverse() : matches
}

export async function seaRollup(viewer: CurrentUser) {
  const companies = await approvalsService.seaTravelCompanyIds(viewer)
  if (!companies.length) throw new ORPCError('FORBIDDEN', { message: 'The configured Southeast Asia reviewer can open these totals.' })
  const rows = await repository.seaSources(viewer.employeeId, companies)
  if (rows.length > 20_000) throw new ORPCError('BAD_REQUEST', { message: 'The Southeast Asia budget list is too large to export in one request.' })
  const totalsByMonth = new Map<string, { month: string; currency: 'INR'; count: number; air: number; hotel: number; visa: number; total: number; adminApproved: number }>()
  for (const row of rows) {
    const request = row.approvalRequest!
    if (statusOf(row) === 'EXPIRED') continue
    const steps = request.steps.filter(step => step.roundNo === request.currentRound)
    const seaApproved = steps.some(step => reviewRole(row, step) === 'SEA' && step.status === 'APPROVED')
    if (request.status !== 'APPROVED' && !seaApproved) continue
    const b = inputOf(row)
    const c = b.costs
    if (![c.airBooking, c.hotelBooking, c.visaBooking].includes('SEATD')) continue
    const snapshot = row.policySnapshot as PolicySnapshot | null
    const toInr = b.currency === 'INR' ? 1 : snapshot?.toInr
    if (!toInr || toInr <= 0) throw new ORPCError('CONFLICT', { message: `Budget ${row.reference} has no approved exchange-rate evidence.` })
    const paise = (amount: number) => Math.round(amount * toInr * 100)
    const air = c.airBooking === 'SEATD' ? paise(c.lowestLogicalAirfare) : 0
    const hotel = c.hotelBooking === 'SEATD' ? paise(c.hotelBudgetPerNight * c.noOfNights) : 0
    const visa = c.visaBooking === 'SEATD' ? paise(c.visaCost) : 0
    const total = air + hotel + visa
    if (!total) continue
    const entry = totalsByMonth.get(row.travelMonth) ?? { month: row.travelMonth, currency: 'INR' as const, count: 0, air: 0, hotel: 0, visa: 0, total: 0, adminApproved: 0 }
    entry.count++
    entry.air += air
    entry.hotel += hotel
    entry.visa += visa
    entry.total += total
    if (request.status === 'APPROVED' && steps.some(step => reviewRole(row, step) === 'Admin' && step.status === 'APPROVED')) entry.adminApproved += total
    totalsByMonth.set(row.travelMonth, entry)
  }
  return [...totalsByMonth.values()].map(row => ({ ...row, air: row.air / 100, hotel: row.hotel / 100, visa: row.visa / 100, total: row.total / 100, adminApproved: row.adminApproved / 100 }))
}

export async function approvalQueue(viewer: CurrentUser, input: QueueInput) {
  const rows = await approvalRegister(viewer, input)
  return { total: rows.length, rows: rows.slice((input.page - 1) * 50, input.page * 50).map(({ id, approvalRequestId, workbook }) => ({
    id, approvalRequestId, reference: workbook.reference, requester: workbook.requester, employeeCode: workbook.employeeCode,
    company: workbook.company, workflowStatus: workbook.workflowStatus, submittedAt: workbook.submittedAt,
    route: `${workbook.budget.fromLocation} → ${workbook.budget.toLocation}`, currency: workbook.budget.currency,
    total: totalsOf(workbook.budget, workbook.snapshot?.level, workbook.snapshot?.seaReviewer).total,
  })) }
}

export async function exportApprovalQueue(viewer: CurrentUser, input: QueueInput) {
  const rows = await approvalRegister(viewer, input)
  if (!rows.length) throw new ORPCError('BAD_REQUEST', { message: 'No budgets match this approval tab and date range.' })
  return budgetApprovalWorkbook(rows.map(row => row.workbook), input.tab, input.from, input.through)
}

async function visible(viewer: CurrentUser, row: repository.BudgetRow | null) {
  if (row && (row.employeeId === viewer.employeeId || hasLevelAt(viewer, 'TRAVEL_BUDGETS', row.employee, 'READ')
    || (row.approvalRequestId && await approvalsService.canSeeRequest(viewer, row.approvalRequestId)))) return row
  return notFound()
}

async function mayAmendApproved(viewer: CurrentUser, row: repository.BudgetRow, db?: DbClient) {
  if (statusOf(row) !== 'APPROVED' || !row.approvalRequestId || row.employeeId === viewer.employeeId
    || !hasLevelAt(viewer, 'TRAVEL_BUDGETS', row.employee, 'WRITE')) return false
  const request = await approvalsService.requestForFeature(row.approvalRequestId, db)
  const adminStep = request?.steps.at(-1)
  return !!adminStep && adminStep.roleId !== null && adminStep.roleId === viewer.activeRoleId && adminStep.approverId === viewer.employeeId
}

export async function get(viewer: CurrentUser, id: number) {
  const row = await visible(viewer, await repository.find(id))
  return { ...present(row), canAmendApproved: await mayAmendApproved(viewer, row) }
}

export async function forApproval(viewer: CurrentUser, approvalRequestId: number) {
  const row = await visible(viewer, await repository.findForApproval(approvalRequestId))
  const draft = storedReviewDraftSchema.safeParse(row.reviewDraft)
  const reviewDraft = draft.success && draft.data.actorId === viewer.employeeId
    && await approvalsService.mayReviewFeatureStep(viewer, approvalRequestId, draft.data.stepId) ? draft.data : undefined
  const budget = present(row)
  return {
    ...budget,
    reviewDraft: reviewDraft && { ...reviewDraft, totals: totalsOf(reviewDraft.revised, budget.snapshot?.level, budget.snapshot?.seaReviewer) },
    reviewOptions: { regions, domesticCities },
  }
}

export async function download(viewer: CurrentUser, id: number) {
  const row = await visible(viewer, await repository.find(id))
  if (!row.attachment) return notFound()
  const file = attachmentSchema.parse(row.attachment)
  return new File([new Uint8Array(await readStoredFile(file.key))], file.name, { type: file.mime })
}

async function owned(viewer: CurrentUser, record: z.infer<typeof recordInput>, db: DbClient) {
  const row = await repository.find(record.id, db)
  if (!row || row.employeeId !== viewer.employeeId) return notFound()
  if (row.updatedAt.toISOString() !== record.revision) throw new ORPCError('CONFLICT', { message: 'The budget changed. Reload it first.' })
  return row
}

function normalizedBudget(budget: BudgetInput): BudgetInput {
  if (budget.travelType === 'Domestic') return { ...budget, currency: 'INR', region: '', regionOther: '' }
  return budget
}

async function storeAttachment(employeeCode: string, file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const mime = detectFileType(bytes)
  if (!mime) throw new ORPCError('BAD_REQUEST', { message: 'Attach a PDF, JPG or PNG.' })
  const key = await saveFile({ area: 'travel-budgets', owner: [employeeCode], what: 'supporting-document' }, mime, bytes)
  return { key, mime, name: cleanFileName(file.name) }
}

function kindOf(budget: BudgetInput) {
  if (budget.travelType === 'International' && budget.region === 'South East Asia') return 'TRAVEL_BUDGET_SEA' as const
  if (budget.travelType === 'International' && budget.region === 'Africa') return 'TRAVEL_BUDGET_AFRICA' as const
  return 'TRAVEL_BUDGET' as const
}

function dataOf(budget: BudgetInput) {
  const { travelStart, travelEnd, ...fields } = budget
  return { ...fields, travelStart: travelStart ? new Date(travelStart) : null, travelEnd: travelEnd ? new Date(travelEnd) : null }
}

function summaryOf(budget: BudgetInput) {
  return `${budget.travelType} travel · ${budget.fromLocation} to ${budget.toLocation} · ${budget.travelStart}`
}

async function policyFor(employee: NonNullable<Awaited<ReturnType<typeof repository.findEmployee>>>, budget: BudgetInput): Promise<PolicySnapshot> {
  const domestic = budget.travelType === 'Domestic'
  const level = domestic
    ? z.enum(domesticLevels).safeParse(employee.domesticTravelLevel)
    : z.enum(internationalLevels).safeParse(employee.internationalTravelLevel)
  if (!level.success) throw new ORPCError('CONFLICT', { message: `Ask Travel Admin to assign your ${budget.travelType.toLowerCase()} travel policy level before submitting.` })
  if (domestic) return { level: level.data, toInr: 1, toUsd: 0, rateDate: null }
  if (!isCurrency(budget.currency) && budget.currency !== 'USD') throw new ORPCError('BAD_REQUEST', { message: 'Choose a valid currency.' })
  try {
    const [inr, usd, seaReviewer] = await Promise.all([
      getRate(budget.currency, 'INR'), getRate(budget.currency, 'USD'),
      approvalsService.isSeaTravelReviewer(employee.id, employee.companyId),
    ])
    return { level: level.data, toInr: inr.rate, toUsd: usd.rate, seaReviewer, rateDate: inr.asOf.toISOString() }
  } catch {
    throw new ORPCError('SERVICE_UNAVAILABLE', { message: 'Exchange rates are unavailable. Try again shortly.' })
  }
}

async function validateSubmission(employeeId: number, budget: BudgetInput, policy: PolicySnapshot, row: repository.BudgetRow | null, db: DbClient) {
  validateBudget(budget, policy, today(), row?.travelMonth)
  const overlap = await repository.findOverlap(employeeId, new Date(budget.travelStart), new Date(budget.travelEnd), row?.id, db)
  if (overlap) throw new ORPCError('CONFLICT', { message: `Travel dates overlap budget ${overlap.reference}.` })
}

export function save(viewer: CurrentUser, input: z.infer<typeof saveInput>) {
  return persist(viewer, input)
}

export function amendApproved(viewer: CurrentUser, input: z.infer<typeof saveInput>) {
  return persist(viewer, input, true)
}

async function persist(viewer: CurrentUser, { record, budget: original, intent, file, removeAttachment }: z.infer<typeof saveInput>, admin = false) {
  const approved = admin && record ? await visible(viewer, await repository.find(record.id)) : null
  if (admin && (!approved || intent !== 'submit' || !await mayAmendApproved(viewer, approved))) throw new ORPCError('FORBIDDEN', { message: 'Only the named Travel Admin can amend another employee’s approved budget.' })
  const employee = await repository.findEmployee({ id: approved?.employeeId ?? viewer.employeeId })
  if (!employee) return notFound()
  const budget = normalizedBudget(original)
  const policy = intent === 'submit' ? await policyFor(employee, budget) : null
  const attachment = file ? await storeAttachment(employee.employeeCode, file) : undefined

  let saved: SaveResult
  try {
    saved = await prisma.$transaction(async tx => {
      await repository.lock(employee.id, tx)
      const prior = approved ? await repository.find(approved.id, tx) : record ? await owned(viewer, record, tx) : null
      if (approved && (!prior || prior.updatedAt.toISOString() !== record?.revision || !await mayAmendApproved(viewer, prior, tx))) {
        throw new ORPCError('CONFLICT', { message: 'The approved budget or your authority changed. Reload before editing.' })
      }
      if (!admin && prior && !['DRAFT', 'SENT_BACK', 'PENDING'].includes(statusOf(prior))) throw new ORPCError('CONFLICT', { message: 'This budget can no longer be edited by the requester.' })
      if (prior && statusOf(prior) === 'PENDING' && intent !== 'submit') throw new ORPCError('CONFLICT', { message: 'Resubmit your changes to update a budget in approval.' })
      const levels = await repository.findEmployee({ id: employee.id }, tx)
      if (policy && policy.level !== (budget.travelType === 'Domestic' ? levels?.domesticTravelLevel : levels?.internationalTravelLevel)) throw new ORPCError('CONFLICT', { message: 'Your travel entitlement changed. Reload before submitting.' })
      if (policy) await validateSubmission(employee.id, budget, policy, prior, tx)
      const data = {
        ...dataOf(budget),
        policySnapshot: policy ?? Prisma.DbNull,
        reviewDraft: Prisma.DbNull,
        ...(attachment ? { attachment } : removeAttachment ? { attachment: Prisma.DbNull } : {}),
      }
      if (!prior) return createBudget(employee.id, budget, policy, attachment, tx)
      const row = await repository.update(prior.id, data, viewer.employeeId, tx)
      if (!policy || admin) return { row }
      if (row.approvalRequestId) {
        const id = row.approvalRequestId
        const outcome = await approvalsService.resubmit(viewer, { id, correction: { revision: row.updatedAt.toISOString() } }, tx)
        return { row: (await repository.find(row.id, tx))!, request: { id, outcome }, resubmitted: true }
      }
      return submitBudget(row, budget, policy, employee.id, tx)
    })
  } catch (error) {
    if (attachment) await deleteFile(attachment.key).catch(() => undefined)
    throw error
  }
  if (saved.request) await approvalsService.finishAndNotify(saved.request.id, saved.request.outcome, { raised: !saved.resubmitted })
  return present(saved.row)
}

const indiaTimestamp = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function referenceBase(at: Date) {
  const parts = new Map(indiaTimestamp.formatToParts(at).map(part => [part.type, part.value]))
  return `BUD-${(['day', 'month', 'year', 'hour', 'minute', 'second'] as const).map(part => parts.get(part)).join('')}`
}

async function createBudget(employeeId: number, budget: BudgetInput, policy: PolicySnapshot | null, attachment: Awaited<ReturnType<typeof storeAttachment>> | undefined, tx: DbClient): Promise<SaveResult> {
  const createdAt = new Date()
  const reference = await repository.nextReference(referenceBase(createdAt), tx)
  const row = await repository.create({ ...dataOf(budget), employeeId, reference, createdAt, ...(attachment && { attachment }) }, employeeId, tx)
  return policy ? submitBudget(row, budget, policy, employeeId, tx) : { row }
}

async function submitBudget(row: repository.BudgetRow, budget: BudgetInput, policy: PolicySnapshot, employeeId: number, tx: DbClient) {
  const request = await approvalsService.raiseRequest({
    feature: 'TRAVEL_BUDGET', kinds: [kindOf(budget)], employeeId, requestedById: employeeId,
    summary: summaryOf(budget), submissionSnapshot: { budget, policy, attachment: present(row).attachment },
  }, tx)
  const updated = await repository.update(row.id, { approvalRequestId: request.id, policySnapshot: policy }, employeeId, tx)
  return { row: updated, request, resubmitted: false }
}

export async function saveBatch(viewer: CurrentUser, { items, intent }: z.infer<typeof saveBatchInput>) {
  const employee = await repository.findEmployee({ id: viewer.employeeId })
  if (!employee) return notFound()
  const first = items[0]!.budget
  if (items.some(item => item.budget.travelMonth !== first.travelMonth || item.budget.travelType !== first.travelType)) {
    throw new ORPCError('BAD_REQUEST', { message: 'Budgets in one batch must share their travel month and type.' })
  }
  const budgets = items.map(item => normalizedBudget(item.budget))
  const policies = new Map<string, PolicySnapshot>()
  if (intent === 'submit') for (const budget of budgets) {
    if (!policies.has(budget.currency)) policies.set(budget.currency, await policyFor(employee, budget))
  }
  const attachments: (Awaited<ReturnType<typeof storeAttachment>> | undefined)[] = []
  let saved: SaveResult[]
  try {
    for (const { file } of items) attachments.push(file ? await storeAttachment(employee.employeeCode, file) : undefined)
    saved = await prisma.$transaction(async tx => {
      await repository.lock(employee.id, tx)
      const levels = await repository.findEmployee({ id: employee.id }, tx)
      const rows: SaveResult[] = []
      for (const [index, budget] of budgets.entries()) {
        const policy = policies.get(budget.currency) ?? null
        if (policy && policy.level !== (budget.travelType === 'Domestic' ? levels?.domesticTravelLevel : levels?.internationalTravelLevel)) {
          throw new ORPCError('CONFLICT', { message: 'Your travel entitlement changed. Reload before submitting.' })
        }
        if (policy) {
          try { await validateSubmission(employee.id, budget, policy, null, tx) } catch (error) {
            if (error instanceof ORPCError) throw new ORPCError(error.code, { message: `Trip ${index + 1}: ${error.message}` })
            throw error
          }
        }
        rows.push(await createBudget(employee.id, budget, policy, attachments[index], tx))
      }
      return rows
    }, { timeout: 30_000 })
  } catch (error) {
    await Promise.all(attachments.map(file => file ? deleteFile(file.key).catch(() => undefined) : undefined))
    throw error
  }
  for (const result of saved) if (result.request) {
    await approvalsService.finishAndNotify(result.request.id, result.request.outcome, { raised: true })
  }
  return saved.map(result => present(result.row))
}

export async function discard(viewer: CurrentUser, record: z.infer<typeof recordInput>) {
  return prisma.$transaction(async tx => {
    await repository.lock(viewer.employeeId, tx)
    const row = await owned(viewer, record, tx)
    if (statusOf(row) !== 'DRAFT') throw new ORPCError('CONFLICT', { message: 'Only a draft can be deleted.' })
    return repository.deleteDraft(row.id, tx)
  })
}

export async function withdraw(viewer: CurrentUser, record: z.infer<typeof recordInput>) {
  return prisma.$transaction(async tx => {
    await repository.lock(viewer.employeeId, tx)
    const row = await owned(viewer, record, tx)
    if (!row.approvalRequestId || !['PENDING', 'SENT_BACK', 'APPROVED'].includes(statusOf(row))) throw new ORPCError('CONFLICT', { message: 'This budget cannot be withdrawn.' })
    if (row.approvalRequest?.status !== 'APPROVED') {
      const cancelled = await approvalsService.cancelRequest(row.approvalRequestId, 'Withdrawn by employee', viewer.employeeId, tx)
      if (!cancelled) throw new ORPCError('CONFLICT', { message: 'The approval changed. Reload it first.' })
    }
    return present(await repository.update(row.id, { withdrawnAt: new Date(), withdrawnById: viewer.employeeId }, viewer.employeeId, tx))
  })
}

export async function reviseApproved(viewer: CurrentUser, input: z.infer<typeof reviseApprovedInput>) {
  const before = await visible(viewer, await repository.find(input.id))
  const requestId = await prisma.$transaction(async tx => {
    await repository.lock(before.employeeId, tx)
    const row = await repository.find(input.id, tx)
    if (!row || !row.approvalRequestId || row.updatedAt.toISOString() !== input.revision) {
      throw new ORPCError('CONFLICT', { message: 'The budget changed. Reload before continuing.' })
    }
    if (!await mayAmendApproved(viewer, row, tx)) throw new ORPCError('FORBIDDEN', { message: 'Only the named Travel Admin can return or reject this approved budget.' })
    await approvalsService.reviseApprovedTravel(row.approvalRequestId, viewer, input.action === 'reject' ? 'REJECTED' : 'SENT_BACK', input.reason, tx)
    await repository.update(row.id, { reviewDraft: Prisma.DbNull }, viewer.employeeId, tx)
    return row.approvalRequestId
  })
  if (input.action === 'reject') await approvalsService.finishAndNotify(requestId, { closed: 'REJECTED' })
  else await approvalsService.notifyReturned(requestId, input.reason)
  return get(viewer, input.id)
}

const cappedReviewFields = {
  lowestLogicalAirfare: 'Airfare', flyingHour: 'Flying hours', hotelBudgetPerNight: 'Hotel per night',
  noOfNights: 'Hotel nights', ownArrangementBudgetPerNight: 'Own arrangement per night',
  ownArrangementNoOfNights: 'Own arrangement nights', localTransport: 'Local transport',
  dailyAllowance: 'Meal allowance', visaCost: 'Visa cost', miscellaneousExpense: 'Miscellaneous expense',
  advanceRequired: 'Advance', adminExpense: 'Admin expense', bdExpense: 'BD expense',
} as const

function validateReviewChanges(original: BudgetInput, revised: BudgetInput, policy: PolicySnapshot) {
  if (revised.travelType !== original.travelType || revised.travelMonth !== original.travelMonth
    || revised.currency !== original.currency || kindOf(revised) !== kindOf(original)) {
    throw new ORPCError('BAD_REQUEST', { message: 'Ask the employee to resubmit changes to the travel type, month, currency or regional approval route.' })
  }
  const check = (label: string, value: number, submitted: number) => {
    if (Math.round(value * 100) > Math.round(submitted * 100)) {
      throw new ORPCError('BAD_REQUEST', { message: `${label} cannot exceed the employee amount (${submitted}).` })
    }
  }
  const before = original.costs
  const after = revised.costs
  for (const key of Object.keys(cappedReviewFields) as (keyof typeof cappedReviewFields)[]) {
    check(cappedReviewFields[key], after[key], before[key])
  }
  for (const [index, leg] of after.travelModes.entries()) {
    const submitted = before.travelModes[index]?.mode === leg.mode ? before.travelModes[index] : undefined
    check(`${leg.mode} fare`, leg.amount, submitted?.amount ?? 0)
    check(`${leg.mode} flying hours`, leg.flyingHour, submitted?.flyingHour ?? 0)
  }
  for (const [index, leg] of after.localConveyanceDetails.entries()) {
    check('Local conveyance', leg.amount, before.localConveyanceDetails[index]?.amount ?? 0)
  }
  const beforeTotals = totalsOf(original, policy.level, policy.seaReviewer)
  const afterTotals = totalsOf(revised, policy.level, policy.seaReviewer)
  check('Local transport', afterTotals.transport, beforeTotals.transport)
  check('Meal allowance', afterTotals.meals, beforeTotals.meals)
  check('Total estimated cost', afterTotals.total, beforeTotals.total)
}

export async function reviewCosts(viewer: CurrentUser, input: z.infer<typeof reviewCostsInput>) {
  const before = await visible(viewer, await repository.find(input.id))
  if (!before.approvalRequestId) return notFound()
  const requestId = before.approvalRequestId
  const reason = input.reason ?? ''
  if (input.action === 'sendBack' && reason.length < 3) throw new ORPCError('BAD_REQUEST', { message: 'Give the reason for returning the budget.' })
  const outcome = await prisma.$transaction(async tx => {
    await repository.lock(before.employeeId, tx)
    const fresh = await repository.find(before.id, tx)
    const request = await approvalsService.requestForFeature(requestId, tx)
    if (!fresh || !request || fresh.approvalRequestId !== requestId || statusOf(fresh) !== 'PENDING' || fresh.updatedAt.toISOString() !== input.revision
      || !request.steps.some(step => step.id === input.expectedStepId && step.status === 'OPEN')) throw new ORPCError('CONFLICT', { message: 'The budget or approval step changed. Reload it first.' })
    if (!await approvalsService.mayReviewFeatureStep(viewer, requestId, input.expectedStepId, tx)) {
      throw new ORPCError('FORBIDDEN', { message: 'Only the current reviewer can save or revert these costs.' })
    }
    if (input.action === 'revert') {
      if (fresh.reviewDraft) await repository.update(fresh.id, { reviewDraft: Prisma.DbNull }, viewer.employeeId, tx)
      return { type: 'draft' as const }
    }
    const budget = inputOf(fresh)
    const snapshot = fresh.policySnapshot as PolicySnapshot
    const revised = input.budget
    validateReviewChanges(budget, revised, snapshot)
    await validateSubmission(fresh.employeeId, revised, snapshot, fresh, tx)
    if (input.action === 'save') {
      await repository.update(fresh.id, {
        reviewDraft: { actorId: viewer.employeeId, stepId: input.expectedStepId, revised, reason },
      }, viewer.employeeId, tx)
      return { type: 'draft' as const }
    }
    await repository.update(fresh.id, { ...dataOf(revised), reviewDraft: Prisma.DbNull }, viewer.employeeId, tx)
    // The shared decision checks current authority inside this transaction. A refused or stale decision rolls back the edit.
    await approvalsService.finalizeFeatureSnapshot(requestId, request.currentRound, { before: budget, after: revised, policy: snapshot }, viewer.employeeId, tx)
    if (input.action === 'sendBack') {
      await approvalsService.sendBack(viewer, { id: requestId, expectedStepId: input.expectedStepId, reason }, tx)
      return { type: 'returned' as const }
    }
    const result = await approvalsService.decide(viewer, { id: requestId, expectedStepId: input.expectedStepId, approve: true, comment: reason || 'Approved with budget adjustments' }, tx)
    return { type: 'approved' as const, outcome: result.outcome }
  })
  if (outcome.type === 'approved') await approvalsService.finishAndNotify(requestId, outcome.outcome)
  if (outcome.type === 'returned') await approvalsService.notifyReturned(requestId, reason)
  return get(viewer, input.id)
}

export async function setLevels(viewer: CurrentUser, input: z.infer<typeof levelsInput>) {
  return prisma.$transaction(async tx => {
    const employee = await repository.findEmployee({ employeeCode: input.employeeCode }, tx)
    if (!employee || !hasLevelAt(viewer, 'TRAVEL_BUDGETS', employee, 'READ')) return notFound()
    if (employee.id === viewer.employeeId || !hasLevelAt(viewer, 'TRAVEL_BUDGETS', employee, 'WRITE')) throw new ORPCError('FORBIDDEN', { message: 'Travel Budget Edit is required for another employee.' })
    await repository.lock(employee.id, tx)
    return repository.setLevels(employee.id, input.domesticLevel, input.internationalLevel, viewer.employeeId, tx)
  })
}

async function clearReviewDraft(requestId: number, actorId: number, tx: DbClient) {
  const budget = await repository.findForApproval(requestId, tx)
  if (budget?.reviewDraft) await repository.update(budget.id, { reviewDraft: Prisma.DbNull }, actorId, tx)
}

async function commitReviewDraft(requestId: number, stepNo: number, tx: DbClient) {
  const budget = await repository.findForApproval(requestId, tx)
  if (!budget?.reviewDraft) return
  const request = await approvalsService.requestForFeature(requestId, tx)
  const step = request?.steps.find(step => step.stepNo === stepNo)
  const draft = storedReviewDraftSchema.parse(budget.reviewDraft)
  if (step?.id !== draft.stepId) return
  const original = inputOf(budget)
  const revised = draft.revised
  const policy = budget.policySnapshot as PolicySnapshot
  validateReviewChanges(original, revised, policy)
  await validateSubmission(budget.employeeId, revised, policy, budget, tx)
  await repository.update(budget.id, { ...dataOf(revised), reviewDraft: Prisma.DbNull }, draft.actorId, tx)
  if (request) await approvalsService.finalizeFeatureSnapshot(requestId, request.currentRound, { before: original, after: revised, policy }, draft.actorId, tx)
}

approvalsService.registerFeature('TRAVEL_BUDGET', {
  label: 'Travel budget',
  lockSubject: repository.lock,
  canDecide: async (_viewer, requestId, tx) => {
    const budget = await repository.findForApproval(requestId, tx)
    return !!budget && statusOf(budget) === 'PENDING'
  },
  beforeApprove: commitReviewDraft,
  beforeSendBack: commitReviewDraft,
  onApproved: async (requestId, actorId, tx) => {
    const budget = await repository.findForApproval(requestId, tx)
    if (budget && budgetExpired(budget.travelMonth, 'PENDING')) throw new ORPCError('CONFLICT', { message: 'This travel budget has expired.' })
    await clearReviewDraft(requestId, actorId, tx)
  },
  onRejected: clearReviewDraft,
  onCancelled: clearReviewDraft,
  canView: (viewer, placement) => hasLevelAt(viewer, 'TRAVEL_BUDGETS', placement, 'READ'),
  canCancel: () => false,
  link: () => '/ess/travel-budgets',
  revision: {
    snapshot: async (requestId, tx) => {
      const row = await repository.findForApproval(requestId, tx)
      return row ? present(row) : notFound()
    },
    correct: async (requestId, viewer, input, tx) => {
      const row = await repository.findForApproval(requestId, tx)
      if (!row || row.employeeId !== viewer.employeeId) return notFound()
      if (input.revision !== row.updatedAt.toISOString()) throw new ORPCError('CONFLICT', { message: 'Open the returned budget in Travel Budgets and review the latest revision.' })
      const budget = inputOf(row)
      const policy = row.policySnapshot as PolicySnapshot | null
      if (!policy) throw new ORPCError('CONFLICT', { message: 'Submit the corrected budget from Travel Budgets.' })
      await validateSubmission(viewer.employeeId, budget, policy, row, tx)
      return { summary: summaryOf(budget), kinds: [kindOf(budget)] }
    },
  },
})
