import { createdBy, prisma, type ActorId, type DbClient, type NewRow, type Prisma } from '#core/db/prisma'

const reviewSelect = {
  id: true, candidateId: true, revision: true, termsHash: true, managerId: true, hodId: true, requestId: true,
  createdAt: true, createdById: true, updatedAt: true, updatedById: true,
  request: { select: { status: true, heldReason: true, cancelReason: true, steps: { orderBy: {stepNo:'asc'}, select: {
    id: true, stepNo: true, approverType: true, roleId: true, roleName: true, approverId: true,
    status: true, decidedAt: true, decidedById: true, comment: true, isOverride: true, overrideScope: true,
  } } } },
} satisfies Prisma.RecruitmentApprovalSelect
const personSelect = { id: true, firstName: true, middleName: true, lastName: true, employeeCode: true } as const
export function findCurrent(candidateId: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findFirst({ where: { candidateId }, orderBy: { revision: 'desc' }, select: reviewSelect })
}
export function findById(id: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findUnique({ where: { id }, select: reviewSelect })
}
export function findByRequest(requestId: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findUnique({ where: { requestId }, select: reviewSelect })
}
// data access: service checks Onboarding View over this candidate's placement before reading review history.
export function listHistory(candidateId: number, db: DbClient = prisma) {
  return db.recruitmentApproval.findMany({ where: { candidateId }, orderBy: { revision: 'desc' }, select: reviewSelect })
}
// data access: only request IDs authorized by the shared approval engine for this viewer are passed here.
export function listForRequests(requestIds: number[], db: DbClient = prisma) {
  return db.recruitmentApproval.findMany({where:{requestId:{in:requestIds}},orderBy:{createdAt:'asc'},select:reviewSelect})
}
// data access: names/codes for recorded reviewers and decision actors, after candidate/request visibility is checked.
export function listPeople(ids: number[], db: DbClient = prisma) {
  return db.employee.findMany({ where: { id: { in: ids } }, select: personSelect })
}
// data access: picker predicate is restricted by service to the authorized candidate's site or appointed HOD.
export function listEligiblePeople(where: Prisma.EmployeeWhereInput, db: DbClient = prisma) {
  return db.employee.findMany({ where, select: personSelect, orderBy: [{firstName:'asc'},{lastName:'asc'},{id:'asc'}], take:35 })
}
// data access: internal single-reviewer eligibility check, constrained by candidate placement or recorded identity.
export function findEligiblePerson(where: Prisma.EmployeeWhereInput, db: DbClient = prisma) {
  return db.employee.findFirst({ where, select:{id:true} })
}
// data access: current organizational authority for one authorized candidate post, never a workforce list.
export function findCurrentHod(plantId:number, departmentId:number, active:Prisma.EmployeeWhereInput, at:Date, db:DbClient=prisma) {
  return db.hodAppointment.findFirst({where:{post:{plantId,departmentId,isActive:true},startsAt:{lte:at},OR:[{endsAt:null},{endsAt:{gt:at}}],employee:active},select:{employee:{select:personSelect}}}).then(x=>x?.employee??null)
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
