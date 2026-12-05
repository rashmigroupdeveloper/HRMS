import {
  createdBy,
  prisma,
  updatedBy,
  type ActorId,
  type ApprovalBreachAction,
  type ApprovalFeature,
  type ApprovalKind,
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
// `namedTypes` + `named`: only the steps of those approver types (true) or of the others (false) - each portal its own
export async function listDecidedBy(decidedById: number, namedTypes: ApproverType[], named: boolean, take: number, db: DbClient = prisma) {
  const approverType = named ? { in: namedTypes } : { notIn: namedTypes }
  return (await db.approvalRequest.findMany({ where: { steps: { some: { decidedById, approverType } } }, orderBy: { createdAt: 'desc' }, take, select: requestSelect })).map(current)
}

// The requests the viewer raised, the latest first - about themselves (SELF) or about others (OTHERS)
// data access: the viewer's own requests (they raised them)
export async function listRaisedBy(requestedById: number, about: 'SELF' | 'OTHERS', take: number, db: DbClient = prisma) {
  // (OTHERS: about another employee, or about a whole company - a pay run - whose employee is empty)
  const about_ = about === 'SELF' ? { employeeId: requestedById } : { OR: [{ employeeId: { not: requestedById } }, { employeeId: null }] }
  return (await db.approvalRequest.findMany({ where: { AND: [{ requestedById }, about_] }, orderBy: { createdAt: 'desc' }, take, select: requestSelect })).map(current)
}

// Serializes return/resubmit with other state transitions. No data write bypasses Prisma audit.
export function lockRequest(id: number, db: DbClient = prisma) {
  return db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('approval-request'), ${id})::text`
}
export function saveSubmission(requestId: number, roundNo: number, summary: string, snapshotEncrypted: string, actorId: ActorId, db: DbClient = prisma) {
  return db.approvalSubmission.upsert({ where: { requestId_roundNo: { requestId, roundNo } },
    create: { requestId, roundNo, summary, snapshotEncrypted, ...createdBy(actorId) }, update: {}, select: { id: true } })
}
export async function reopenReturned(
  id: number,
  roundNo: number,
  summary: string,
  steps: NewStep[],
  actorId: ActorId,
  db: DbClient = prisma,
  update?: { kinds?: ApprovalKind[]; target?: { companyId: number | null; plantId: number | null; departmentId: number | null } },
) {
  const claimed = await db.approvalRequest.updateMany({ where: { id, status: 'SENT_BACK', currentRound: roundNo - 1 },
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
