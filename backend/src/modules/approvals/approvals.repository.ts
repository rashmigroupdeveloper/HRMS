import {
  createdBy,
  prisma,
  updatedBy,
  type ActorId,
  type ApprovalBreachAction,
  type ApprovalFeature,
  type ApprovalKind,
  type ApprovalOverrideScope,
  type ApprovalStepStatus,
  type ApproverType,
  type AccessArea,
  type DbClient,
  type Prisma,
} from '#core/db/prisma'

// Database access for approval_requests and approval_request_steps (the chains are in chains/).

const stepSelect = {
  id: true,
  stepNo: true,
  roundNo: true,
  approverType: true,
  roleId: true,
  roleName: true,
  accessArea: true,
  allowDelegation: true,
  delegationId: true,
  delegatedFromId: true,
  seesConfidential: true,
  approverId: true,
  byFallback: true,
  status: true,
  note: true,
  openedAt: true,
  openedById: true,
  decidedAt: true,
  decidedById: true,
  comment: true,
  remindedAt: true,
  slaHours: true,
  onBreach: true,
  escalateRoleId: true,
  escalateRoleName: true,
  dueAt: true,
  breachedAt: true,
  autoDecided: true,
  isOverride: true,
  overrideScope: true,
  overriddenForId: true,
} satisfies Prisma.ApprovalRequestStepSelect

const requestSelect = {
  id: true,
  feature: true,
  kinds: true,
  employeeId: true,
  candidateId: true,
  candidate: { select: { id: true, firstName: true, middleName: true, lastName: true, companyId: true, plantId: true, departmentId: true } },
  companyId: true,
  requestedById: true,
  status: true,
  currentRound: true,
  submissions: { orderBy: {roundNo: 'asc'}, select: {roundNo:true,summary:true,createdAt:true} },
  summary: true,
  targetCompanyId: true,
  targetPlantId: true,
  targetDepartmentId: true,
  heldAt: true,
  heldReason: true,
  closedAt: true,
  closedById: true,
  cancelReason: true,
  createdAt: true,
  employee: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true, status: true, companyId: true, plantId: true, departmentId: true } },
  // a request about a whole company (a pay run - payroll stage 5)
  company: { select: { code: true, name: true } },
  steps: { orderBy: [{ roundNo: 'asc' }, { stepNo: 'asc' }], select: stepSelect },
} satisfies Prisma.ApprovalRequestSelect

type RawRequest = Prisma.ApprovalRequestGetPayload<{ select: typeof requestSelect }>
function current(row: RawRequest) { return { ...row, steps: row.steps.filter(s => s.roundNo === row.currentRound), historySteps: row.steps.filter(s => s.roundNo !== row.currentRound) } }
export type RequestRow = ReturnType<typeof current>
export type StepRow = RequestRow['steps'][number]

export type NewStep = {
  stepNo: number
  approverType: ApproverType
  roleId: number | null
  roleName: string | null
  accessArea: AccessArea | null
  allowDelegation?: boolean
  seesConfidential: boolean
  slaHours: number | null
  onBreach: ApprovalBreachAction
  escalateRoleId: number | null
  escalateRoleName: string | null
  approverId?: number | null
  // a step created already decided: skipped when raised (hiring - one approval a person, 2026-12-18), or an approval carried
  // into a new round when a hiring review changes and keeps its place (2026-12-18)
  status?: 'WAITING' | 'SKIPPED' | 'APPROVED'
  note?: string | null
  openedAt?: Date | null
  openedById?: number | null
  decidedAt?: Date | null
  decidedById?: number | null
  comment?: string | null
  isOverride?: boolean
  overrideScope?: 'STEP' | 'FULL_REQUEST' | null
  overriddenForId?: number | null
  delegatedFromId?: number | null
  delegationId?: number | null
}

// A new request with its steps (all waiting)
export function createRequest(
  data: {
    feature: ApprovalFeature
    kinds: ApprovalKind[]
    candidateId?: number | null
    employeeId: number | null
    companyId: number | null
    requestedById: number
    summary: string
    targetCompanyId: number | null
    targetPlantId: number | null
    targetDepartmentId: number | null
    steps: NewStep[]
  },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  const { steps, ...request } = data
  return db.approvalRequest.create({
    data: { ...request, ...createdBy(actorId), steps: { create: steps.map((step) => ({ ...step, ...createdBy(actorId) })) } },
    select: { id: true },
  })
}

export async function findRequest(id: number, db: DbClient = prisma) {
  const row = await db.approvalRequest.findUnique({ where: { id }, select: requestSelect })
  return row ? current(row) : null
}

// Several requests by id, with their steps (a feature shows where each of its records stands)
// data access: the requests of records the feature already chose (and checked)
export async function findRequests(ids: number[], db: DbClient = prisma) {
  if (!ids.length) return Promise.resolve([])
  return (await db.approvalRequest.findMany({ where: { id: { in: ids } }, select: requestSelect })).map(current)
}

export function updateRequest(id: number, data: Prisma.ApprovalRequestUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.approvalRequest.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

// Closes a request only if it is still waiting - false when it was decided or cancelled a moment before (2026-11-23: a
// cancel read the request as waiting, then wrote CANCELLED over an approval that had just closed it)
export async function closeRequestIfPending(id: number, data: Prisma.ApprovalRequestUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  const result = await db.approvalRequest.updateMany({ where: { id, status: { in: ['PENDING', 'SENT_BACK'] } }, data: { ...data, ...updatedBy(actorId) } })
  return result.count === 1
}

export function updateStep(id: number, data: Prisma.ApprovalRequestStepUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.approvalRequestStep.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

// Changes a step only if it is still as the caller read it (its status, and its approver / fallback mark / reminder when
// given) - false when it was decided, cancelled or moved on a moment before (2026-11-23, the review: the daily job wrote
// from what it had read earlier - e.g. gave a step decided a moment ago to a new manager)
export async function updateStepIfAsRead(
  id: number,
  read: { status: ApprovalStepStatus; approverId?: number | null; byFallback?: boolean; remindedAt?: Date | null },
  data: Prisma.ApprovalRequestStepUncheckedUpdateInput,
  actorId: ActorId,
  db: DbClient = prisma,
) {
  const result = await db.approvalRequestStep.updateMany({ where: { id, ...read }, data: { ...data, ...updatedBy(actorId) } })
  return result.count === 1
}

// Takes a request off hold only if it is still waiting and held - false when it was decided, cancelled or sent on a
// moment before (2026-11-23, the review)
export async function releaseHoldIfHeld(id: number, actorId: ActorId, db: DbClient = prisma) {
  const result = await db.approvalRequest.updateMany({ where: { id, status: 'PENDING', heldAt: { not: null } }, data: { heldAt: null, heldById: null, heldReason: null, ...updatedBy(actorId) } })
  return result.count === 1
}

// Decides a step only if it is still open - false when someone else decided it a moment before
export async function decideStepIfOpen(id: number, data: Prisma.ApprovalRequestStepUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  const result = await db.approvalRequestStep.updateMany({ where: { id, status: 'OPEN' }, data: { ...data, ...updatedBy(actorId) } })
  return result.count === 1
}

// Ends the steps not decided yet (the request was rejected or cancelled)
export function cancelOpenSteps(requestId: number, actorId: ActorId, db: DbClient = prisma) {
  return db.approvalRequestStep.updateMany({ where: { requestId, status: { in: ['WAITING', 'OPEN'] } }, data: { status: 'CANCELLED', ...updatedBy(actorId) } })
}

// Makes room for a step after `stepNo` (an escalation): the later steps move one place down - in two moves, as each step
// number is unique within its request
export async function shiftStepsAfter(requestId: number, stepNo: number, actorId: ActorId, db: DbClient = prisma) {
  const request = await db.approvalRequest.findUniqueOrThrow({ where: { id: requestId }, select: { currentRound: true } })
  await db.approvalRequestStep.updateMany({ where: { requestId, roundNo: request.currentRound, stepNo: { gt: stepNo } }, data: { stepNo: { increment: 1000 }, ...updatedBy(actorId) } })
  await db.approvalRequestStep.updateMany({ where: { requestId, roundNo: request.currentRound, stepNo: { gt: stepNo + 1000 } }, data: { stepNo: { decrement: 999 }, ...updatedBy(actorId) } })
}

export async function addStep(requestId: number, step: NewStep, actorId: ActorId, db: DbClient = prisma) {
  const request = await db.approvalRequest.findUniqueOrThrow({ where: { id: requestId }, select: { currentRound: true } })
  return db.approvalRequestStep.create({ data: { ...step, roundNo: request.currentRound, requestId, ...createdBy(actorId) }, select: { id: true } })
}

export async function addOverrideStep(
  requestId: number,
  data: {
    stepNo: number
    roleId: number | null
    roleName: string
    status: 'APPROVED' | 'REJECTED'
    overrideScope: ApprovalOverrideScope
    decidedAt: Date
    decidedById: ActorId
    comment: string
    note: string
  },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  const request = await db.approvalRequest.findUniqueOrThrow({ where: { id: requestId }, select: { currentRound: true } })
  return db.approvalRequestStep.create({
    data: {
      requestId,
      roundNo: request.currentRound,
      stepNo: data.stepNo,
      approverType: 'ROLE',
      roleId: data.roleId,
      roleName: data.roleName,
      seesConfidential: false,
      slaHours: null,
      onBreach: 'WAIT',
      status: data.status,
      isOverride: true,
      overrideScope: data.overrideScope,
      openedAt: data.decidedAt,
      openedById: actorId,
      decidedAt: data.decidedAt,
      decidedById: data.decidedById,
      comment: data.comment,
      note: data.note,
      ...createdBy(actorId),
    },
    select: { id: true },
  })
}

export type PendingFilter = {
  feature?: ApprovalFeature
  filter?: 'ALL' | 'LATE' | 'HELD'
  search?: string
}

function pendingWhere(input: PendingFilter, now: Date, includeFilter = true, includeFeature = true): Prisma.ApprovalRequestWhereInput {
  const raw = input.search?.trim() ?? ''
  const idMatch = /^#?(\d+)$/.exec(raw)
  const searchId = idMatch ? Number(idMatch[1]) : null
  const candidateId = Number(/^candidate\s+(?:id\s+)?#?(\d+)$/i.exec(raw)?.[1])
  const search = raw ? { contains: raw, mode: 'insensitive' as const } : undefined
  const words = raw ? raw.split(/\s+/).filter(Boolean) : []
  const filterWhere: Prisma.ApprovalRequestWhereInput = !includeFilter
    ? {}
    : input.filter === 'HELD'
      ? { heldAt: { not: null } }
      : input.filter === 'LATE'
        ? { heldAt: null, steps: { some: { status: 'OPEN', dueAt: { lte: now } } } }
        : {}
  return {
    AND: [
      { status: 'PENDING' },
      ...(includeFeature && input.feature ? [{ feature: input.feature }] : []),
      filterWhere,
      ...(search
        ? [{
            OR: [
              ...(searchId && Number.isSafeInteger(searchId) && searchId > 0 && searchId <= 2_147_483_647 ? [{ id: searchId }] : []),
              ...(Number.isInteger(candidateId) && candidateId > 0 && candidateId <= 2_147_483_647 ? [{ candidateId }] : []),
              { summary: search },
              { company: { OR: [{ code: search }, { name: search }] } },
              ...(words.length
                ? [
                    { AND: words.map((w) => ({ employee: { OR: [{ employeeCode: { contains: w, mode: 'insensitive' as const } }, { firstName: { contains: w, mode: 'insensitive' as const } }, { middleName: { contains: w, mode: 'insensitive' as const } }, { lastName: { contains: w, mode: 'insensitive' as const } }] } })) },
                    { AND: words.map((w) => ({ candidate: { OR: [{ firstName: { contains: w, mode: 'insensitive' as const } }, { middleName: { contains: w, mode: 'insensitive' as const } }, { lastName: { contains: w, mode: 'insensitive' as const } }] } })) },
                  ]
                : []),
            ],
          }]
        : []),
    ],
  }
}

// data access: group-wide pending approval queue; service verifies active Super Admin or verified Master Control first.
export async function listAllPending(input: PendingFilter, paging: { skip: number; take: number }, now: Date, db: DbClient = prisma) {
  const where = pendingWhere(input, now, true, true)
  const [items, total, all, late, held, byFeature] = await Promise.all([
    db.approvalRequest.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: paging.skip, take: paging.take, select: requestSelect }),
    db.approvalRequest.count({ where }),
    db.approvalRequest.count({ where: pendingWhere(input, now, false, true) }),
    db.approvalRequest.count({ where: pendingWhere({ ...input, filter: 'LATE' }, now, true, true) }),
    db.approvalRequest.count({ where: pendingWhere({ ...input, filter: 'HELD' }, now, true, true) }),
    db.approvalRequest.groupBy({ by: ['feature'], where: pendingWhere(input, now, true, false), _count: { _all: true } }),
  ])
  return {
    items: items.map(current),
    total,
    counts: {
      all,
      late,
      held,
      byFeature: Object.fromEntries(byFeature.map((row) => [row.feature, row._count._all])) as Partial<Record<ApprovalFeature, number>>,
    },
  }
}

// Every request still waiting, with its steps - the service keeps what the viewer may decide (or what the daily job
// looks at)
// data access: the service filters each request by whether the viewer may decide its open step (a named manager / HOD,
// or a role / access covering the employee) - or it is the daily job. `ids`: only these (the tests)
export async function listPending(ids?: number[], db: DbClient = prisma) {
  return (await db.approvalRequest.findMany({ where: { AND: [{ status: 'PENDING' }, ids ? { id: { in: ids } } : {}] }, orderBy: { createdAt: 'asc' }, select: requestSelect })).map(current)
}

// The requests whose open step passed its SLA: not acted on yet, or a "wait" one (reminded again every SLA hours) - the
// hourly job. `ids`: only these (the tests)
// data access: the hourly job - no logged-in person
export async function listLate(now: Date, ids?: number[], db: DbClient = prisma) {
  return (await db.approvalRequest.findMany({
    where: {
      ...(ids ? { id: { in: ids } } : {}),
      status: 'PENDING',
      heldAt: null,
      steps: { some: { status: 'OPEN', dueAt: { lte: now }, OR: [{ breachedAt: null }, { onBreach: 'WAIT' }] } },
    },
    orderBy: { createdAt: 'asc' },
    select: requestSelect,
  })).map(current)
}

// A late step's time-limit action - made only while it is still open, late and not acted on (a decision, or a new
// approver given by the daily job, a moment before wins)
export async function breachStepIfDue(id: number, now: Date, data: Prisma.ApprovalRequestStepUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  const result = await db.approvalRequestStep.updateMany({
    where: { id, status: 'OPEN', breachedAt: null, dueAt: { lte: now } },
    data: { ...data, ...updatedBy(actorId) },
  })
  return result.count === 1
}

// The requests in which the employee decided a step (approved or rejected), the latest raised first - the Approvals
// page's "Decided by me" (the user, 2026-11-22)
// data access: the viewer's own decisions (they decided a step of each, so they could see it then)
// Every step they decided - named to them or for a role - in both portals (the user, 2026-12-09: the Approvals page is
// the same in Employee self-service and the role portal)
export async function listDecidedBy(decidedById: number, take: number, db: DbClient = prisma) {
  return (await db.approvalRequest.findMany({ where: { steps: { some: { decidedById } } }, orderBy: { createdAt: 'desc' }, take, select: requestSelect })).map(current)
}

// The requests the viewer raised, the latest first - about themselves and about others (another employee, a candidate,
// a whole company), in both portals (the user, 2026-12-09)
// data access: the viewer's own requests (they raised them)
export async function listRaisedBy(requestedById: number, take: number, db: DbClient = prisma) {
  return (await db.approvalRequest.findMany({ where: { requestedById }, orderBy: { createdAt: 'desc' }, take, select: requestSelect })).map(current)
}

// Serializes return/resubmit with other state transitions. No data write bypasses Prisma audit.
export function lockRequest(id: number, db: DbClient = prisma) {
  return db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('approval-request'), ${id})::text`
}
export function saveSubmission(requestId: number, roundNo: number, summary: string, snapshotEncrypted: string, actorId: ActorId, db: DbClient = prisma) {
  return db.approvalSubmission.upsert({ where: { requestId_roundNo: { requestId, roundNo } },
    create: { requestId, roundNo, summary, snapshotEncrypted, ...createdBy(actorId) }, update: {}, select: { id: true } })
}
export function updateSubmissionSnapshot(requestId: number, roundNo: number, snapshotEncrypted: string, actorId: ActorId, db: DbClient) {
  return db.approvalSubmission.updateMany({
    where: { requestId, roundNo },
    data: { snapshotEncrypted, ...updatedBy(actorId) },
  })
}
export async function reopenReturned(
  id: number,
  roundNo: number,
  summary: string,
  steps: NewStep[],
  actorId: ActorId,
  db: DbClient = prisma,
  update?: { kinds?: ApprovalKind[]; target?: { companyId: number | null; plantId: number | null; departmentId: number | null }; travelPending?: boolean },
) {
  const claimed = await db.approvalRequest.updateMany({ where: { id, status: update?.travelPending ? 'PENDING' : 'SENT_BACK', currentRound: roundNo - 1 },
    data: {
      status: 'PENDING',
      currentRound: roundNo,
      summary,
      ...(update?.kinds ? { kinds: update.kinds } : {}),
      ...(update?.target
        ? { targetCompanyId: update.target.companyId, targetPlantId: update.target.plantId, targetDepartmentId: update.target.departmentId }
        : {}),
      heldAt: null,
      heldById: null,
      heldReason: null,
      ...updatedBy(actorId),
    } })
  if (claimed.count !== 1) return false
  await db.approvalRequestStep.createMany({ data: steps.map(s => ({ ...s, requestId: id, roundNo, ...createdBy(actorId) })) })
  return true
}

// Domain-triggered reinspection retains all previous rounds and signatures, rather than editing a past decision.
export async function restartReview(id: number, roundNo: number, summary: string, steps: NewStep[], actorId: ActorId, db: DbClient = prisma) {
  await db.approvalRequest.update({ where: { id }, data: { currentRound: roundNo, status: 'PENDING', summary, closedAt: null, closedById: null, cancelReason: null, heldAt: null, heldById: null, heldReason: null, ...updatedBy(actorId) }, select: { id: true } })
  await db.approvalRequestStep.createMany({ data: steps.map(step => ({ ...step, requestId: id, roundNo, ...createdBy(actorId) })) })
}
// data access: role definition metadata, not holders. Explicit clearance routing is controlled by the owning service.
export function roleDefinition(id: number, db: DbClient = prisma) { return db.role.findUnique({ where: { id }, select: { id: true, name: true, isSuperAdmin: true, permissions: { select: { area: true, level: true } } } }) }
export function submission(requestId: number, db: DbClient = prisma) { return db.approvalSubmission.findFirst({ where: { requestId }, orderBy: { roundNo: 'desc' }, select: { snapshotEncrypted: true } }) }

export function findCandidateSubject(id: number, db: DbClient = prisma) {
  return db.candidate.findUnique({where:{id},select:{companyId:true}})
}

// --- The colleagues a request's raiser asked to be copied on its first e-mail (the user, 2026-12-17) ---

export function addCcs(requestId: number, employeeIds: number[], actorId: ActorId, db: DbClient = prisma) {
  return db.approvalRequestCc.createMany({ data: employeeIds.map((employeeId) => ({ approvalRequestId: requestId, employeeId, ...createdBy(actorId) })) })
}

// data access: who is copied on requests the caller already chose (and checked) - shown by name only, to those who see
// the request
export function listCcs(requestIds: number[], db: DbClient = prisma) {
  return db.approvalRequestCc.findMany({ where: { approvalRequestId: { in: requestIds } }, orderBy: { id: 'asc' }, select: { approvalRequestId: true, employeeId: true } })
}
