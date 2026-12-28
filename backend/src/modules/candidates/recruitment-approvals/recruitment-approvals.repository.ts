import { createdBy, updatedBy, prisma, type ActorId, type DbClient, type NewRow, type Prisma } from '#core/db/prisma'

const reviewSelect = {
  id: true, candidateId: true, revision: true, termsHash: true, managerId: true, hodId: true, hrHeadId: true, ceoId: true, requestId: true,
  createdAt: true, createdById: true, updatedAt: true, updatedById: true,
  request: { select: { status: true, heldReason: true, cancelReason: true, summary: true, currentRound: true, steps: { orderBy: [{roundNo:'asc'},{stepNo:'asc'}], select: {
    id: true, roundNo: true, stepNo: true, approverType: true, roleId: true, roleName: true, approverId: true, note: true,
    status: true, decidedAt: true, decidedById: true, comment: true, isOverride: true, overrideScope: true,
  } } } },
} satisfies Prisma.RecruitmentApprovalSelect
// A review's request has a round per change made while it ran (2026-12-18): its steps are the current round's
function current<T extends { request: { currentRound: number; steps: { roundNo: number }[] } }>(row: T): T {
  return { ...row, request: { ...row.request, steps: row.request.steps.filter(s => s.roundNo === row.request.currentRound) } }
}
const currentOrNull = <T extends { request: { currentRound: number; steps: { roundNo: number }[] } }>(row: T | null) => row && current(row)
const personSelect = { id: true, salutation: true, firstName: true, middleName: true, lastName: true, employeeCode: true } as const
export function findCurrent(candidateId: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findFirst({ where: { candidateId }, orderBy: { revision: 'desc' }, select: reviewSelect }).then(currentOrNull)
}
export function findById(id: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findUnique({ where: { id }, select: reviewSelect }).then(currentOrNull)
}
export function findByRequest(requestId: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findUnique({ where: { requestId }, select: reviewSelect }).then(currentOrNull)
}
// Who approved the HR Head step (step 3) of a candidate's reviews by an override, in any round of any review (one sent again
// keeps its documents) - their approval of the documents counts as the HR Head's (2026-12-19)
export async function listHrHeadOverriders(candidateId: number, db: DbClient = prisma) {
  const rows = await db.recruitmentApproval.findMany({ where: { candidateId }, select: { request: { select: { steps: {
    where: { stepNo: 3, status: 'APPROVED', isOverride: true }, select: { decidedById: true },
  } } } } })
  return rows.flatMap((r) => r.request.steps.flatMap((s) => (s.decidedById === null ? [] : [s.decidedById])))
}
// data access: service checks Onboarding View over this candidate's placement before reading review history.
export function listHistory(candidateId: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findMany({ where: { candidateId }, orderBy: { revision: 'desc' }, select: reviewSelect })
}
// data access: only request IDs authorized by the shared approval engine for this viewer are passed here.
export function listForRequests(requestIds: number[], db: DbClient = prisma) {
  return db.recruitmentApproval.findMany({where:{requestId:{in:requestIds}},orderBy:{createdAt:'asc'},select:reviewSelect}).then(rows => rows.map(current))
}
// data access: the pending reviews that name this person as their HR Head or CEO - a relationship, not data access rows
// (2026-12-28, the "LOI pending for approval" sheet).
export function listPendingNamed(employeeId: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findMany({where:{request:{status:'PENDING'},OR:[{hrHeadId:employeeId},{ceoId:employeeId}]},orderBy:{createdAt:'asc'},select:reviewSelect}).then(rows => rows.map(current))
}
// data access: names/codes for recorded reviewers and decision actors, after candidate/request visibility is checked.
export function listPeople(ids: number[], db: DbClient = prisma) {
  return db.employee.findMany({ where: { id: { in: ids } }, select: personSelect })
}
// data access: picker predicate is restricted by service to the vacancy manager or a named current HOD.
export function listEligiblePeople(where: Prisma.EmployeeWhereInput, db: DbClient = prisma) {
  return db.employee.findMany({ where, select: personSelect, orderBy: [{firstName:'asc'},{lastName:'asc'},{id:'asc'}], take:35 })
}
// data access: internal single-reviewer eligibility check, constrained by candidate placement or recorded identity.
export function findEligiblePerson(where: Prisma.EmployeeWhereInput, db: DbClient = prisma) {
  return db.employee.findFirst({ where, select:{id:true} })
}
// data access: internal authority resolution; predicate includes live login, configured role and candidate placement scope.
export function listRolePeople(where:Prisma.EmployeeWhereInput, db:DbClient=prisma) {
  return db.employee.findMany({where,select:{id:true}})
}
export function create(data:NewRow<Prisma.RecruitmentApprovalUncheckedCreateInput>, actorId:ActorId, db:DbClient=prisma) {
  return db.recruitmentApproval.create({data:{...data,...createdBy(actorId)},select:{id:true,revision:true}})
}
export function findLatestResponse(candidateId:number,kind:'LETTER_OF_INTENT'|'OFFER_LETTER',db:DbClient=prisma) {
  return db.offerLetter.findFirst({where:{candidateId,kind},orderBy:{revision:'desc'},select:{response:true,respondedById:true,responseName:true}})
}

// --- Changes while a review runs (2026-12-18) ---
export function updateTermsHash(id:number, termsHash:string, actorId:ActorId, db:DbClient=prisma) {
  return db.recruitmentApproval.update({where:{id},data:{termsHash,...updatedBy(actorId)},select:{id:true}})
}
export function createChange(data:NewRow<Prisma.RecruitmentChangeUncheckedCreateInput>, actorId:ActorId, db:DbClient=prisma) {
  return db.recruitmentChange.create({data:{...data,...createdBy(actorId)},select:{id:true}})
}
// data access: the reviews' own change log, read after the service checked the candidate / request may be seen.
export function listChanges(recruitmentApprovalIds:number[], db:DbClient=prisma) {
  return db.recruitmentChange.findMany({where:{recruitmentApprovalId:{in:recruitmentApprovalIds}},orderBy:{createdAt:'asc'},select:{id:true,recruitmentApprovalId:true,roundNo:true,atStepNo:true,reopenedFromStepNo:true,summary:true,createdAt:true,createdById:true}})
}
// data access: the reviews of one approved vacancy's candidates (a vacancy edit tells their reviewers), after the vacancy
// service checked the editor's authority.
export function listForVacancy(approvedPositionId:number, db:DbClient=prisma) {
  return db.recruitmentApproval.findMany({where:{candidate:{approvedPositionId},request:{status:{in:['PENDING','APPROVED']}}},select:reviewSelect}).then(rows => rows.map(current))
}
