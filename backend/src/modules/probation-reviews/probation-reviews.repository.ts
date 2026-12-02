import { scopeWhere, type DataScope } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'
const personSelect = { id:true, employeeCode:true, firstName:true, middleName:true, lastName:true, companyId:true, plantId:true, departmentId:true, status:true, dateOfJoining:true, dateOfLeaving:true, probationEndDate:true, confirmationDate:true, reportingManagerId:true, joiningType:true, company:{select:{name:true}}, department:{select:{name:true}} } satisfies Prisma.EmployeeSelect
const reviewSelect = {
  id:true, employeeId:true, dueDate:true, managerId:true, recommendation:true, evaluationNotes:true, evaluatedAt:true, evaluatedById:true,
  proposalCompanyId:true, proposalPlantId:true, proposalDepartmentId:true, proposedOutcome:true, decisionNotes:true, effectiveFrom:true, extendedUntil:true, annualCtc:true, performancePayAnnual:true, currency:true, letterTemplateId:true,
  approvalRequestId:true, appliedAt:true, appliedById:true, applyError:true, reminder30QueuedAt:true, reminder14QueuedAt:true, reminder7QueuedAt:true,
  salaryLines:{ select:{salaryComponentId:true, monthlyAmount:true}}, employee:{select:personSelect}, approvalRequest:{select:{status:true,closedAt:true,closedById:true}}, confirmationLetter:{select:{id:true, letterNumber:true}},
} satisfies Prisma.ProbationReviewSelect
export function find(id:number, db:DbClient=prisma) { return db.probationReview.findUnique({where:{id},select:reviewSelect}) }
export function findByApproval(approvalRequestId:number, db:DbClient=prisma) { return db.probationReview.findUnique({where:{approvalRequestId},select:reviewSelect}) }
export function findPerson(employeeCode:string, db:DbClient=prisma) { return db.employee.findUnique({where:{employeeCode},select:personSelect}) }
export function ensure(employeeId:number,dueDate:Date,managerId:number|null,actorId:ActorId,db:DbClient=prisma) {
  return db.probationReview.upsert({where:{employeeId_dueDate:{employeeId,dueDate}},create:{employeeId,dueDate,managerId,...createdBy(actorId)},update:{},select:reviewSelect})
}
export function listPeople(scope:DataScope, filter:{from:Date;to:Date;companyId?:number|undefined;search?:string|undefined}, managerId:number|undefined,db:DbClient=prisma) {
 return db.employee.findMany({where:{AND:[scopeWhere(scope),{OR:[{status:{in:['ACTIVE','ON_NOTICE']},confirmationDate:null,probationEndDate:{gte:filter.from,lte:filter.to}},{probationReviews:{some:{dueDate:{gte:filter.from,lte:filter.to}}}}]},...(managerId!==undefined?[{reportingManagerId:managerId}]:[]),...(filter.companyId?[{companyId:filter.companyId}]:[]),...(filter.search?[{OR:[{employeeCode:{contains:filter.search,mode:'insensitive' as const}},{firstName:{contains:filter.search,mode:'insensitive' as const}},{lastName:{contains:filter.search,mode:'insensitive' as const}}]}]:[])]},select:{...personSelect,probationReviews:{where:{dueDate:{gte:filter.from,lte:filter.to}},select:reviewSelect,orderBy:{dueDate:'desc'},take:100}},orderBy:[{probationEndDate:'asc'},{employeeCode:'asc'}],take:2001})
}
export function update(id:number,data:Prisma.ProbationReviewUncheckedUpdateInput,actorId:ActorId,db:DbClient=prisma) {return db.probationReview.update({where:{id},data:{...data,...updatedBy(actorId)},select:{id:true}})}
export async function replaceSalary(id:number,lines:{salaryComponentId:number;monthlyAmount:number}[],actorId:ActorId,db:DbClient=prisma) {
 await db.probationReviewSalaryLine.deleteMany({where:{probationReviewId:id}})
 if(lines.length) await db.probationReviewSalaryLine.createMany({data:lines.map(l=>({...l,probationReviewId:id,...createdBy(actorId)}))})
}
export function lock(employeeId:number,db:DbClient=prisma) {return db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('probation-employee'), ${employeeId})::text`}
// data access: scheduled application job; only approved decisions due today, plus applied confirmations missing their unique letter.
export function listDue(until:Date,db:DbClient=prisma) { return db.probationReview.findMany({where:{approvalRequest:{status:'APPROVED'},effectiveFrom:{lte:until},OR:[{appliedAt:null},{proposedOutcome:'CONFIRM',confirmationLetter:null}]},select:{id:true},orderBy:{effectiveFrom:'asc'},take:500}) }
// data access: reminder job discovers current unconfirmed working employees; recipients are checked per placement in the service.
export function listReminderPeople(from:Date,to:Date,onlyEmployeeIds?:number[],db:DbClient=prisma) {return db.employee.findMany({where:{status:{in:['ACTIVE','ON_NOTICE']},confirmationDate:null,probationEndDate:{gte:from,lte:to},...(onlyEmployeeIds&&{id:{in:onlyEmployeeIds}})},select:personSelect,orderBy:{id:'asc'}})}
