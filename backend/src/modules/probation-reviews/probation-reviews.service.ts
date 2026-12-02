import { assertSelfService, inSelfService } from '#core/auth/access'
import { hasLevelAt, scopeOf, SYSTEM_SCOPE } from '#core/auth/scope'
import { prisma, SYSTEM_ACTOR, type ActorId, type DbClient } from '#core/db/prisma'
import { enqueueMail } from '#core/mail/mailer'
import { env } from '#core/config/env'
import { reportFile, reportSheet } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import { accountsService } from '#modules/accounts'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { employeeLettersService } from '#modules/employee-letters'
import { letterTemplatesService } from '#modules/letter-templates'
import { salaryComponentsService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { addDays, DAY_MS } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as repository from './probation-reviews.repository.js'
import { proposalInput, type listInput, type evaluationInput, type getInput } from './probation-reviews.schema.js'
type Review = NonNullable<Awaited<ReturnType<typeof repository.find>>>
function mayManage(viewer:CurrentUser, employee:Review['employee'], write=false) {return hasLevelAt(viewer,'PROBATION_REVIEWS',employee,write?'WRITE':'READ')}
function manager(viewer:CurrentUser, r:Review) {return inSelfService(viewer) && r.managerId===viewer.employeeId && r.employee.reportingManagerId===viewer.employeeId && r.employeeId!==viewer.employeeId}
async function visible(viewer:CurrentUser,id:number,db?:DbClient) {
 const r=await repository.find(id,db)
 if(!r || !(mayManage(viewer,r.employee)||(inSelfService(viewer)&&r.employee.reportingManagerId===viewer.employeeId)||r.employeeId===viewer.employeeId|| (r.approvalRequestId && await approvalsService.canSeeRequest(viewer,r.approvalRequestId)))) throw new ORPCError('NOT_FOUND',{message:'No probation review found'})
 return r
}
function writable(viewer:CurrentUser,r:Review) {
 if(!mayManage(viewer,r.employee,true)) throw new ORPCError('FORBIDDEN',{message:'Probation reviews Edit is required for this employee'})
 if(r.employeeId===viewer.employeeId) throw new ORPCError('FORBIDDEN',{message:'Someone else must propose your probation decision'})
 if(r.appliedAt || r.approvalRequestId) throw new ORPCError('CONFLICT',{message:'This decision has already been submitted. Use the approval correction or withdraw it first.'})
}
async function view(viewer:CurrentUser,r:Review) {
 const salaryVisible=hasLevelAt(viewer,'SALARY',r.employee,'READ') || !!(r.approvalRequestId && await approvalsService.seesConfidential(viewer,r.approvalRequestId))
 const people=await employeesService.lookupPeople([r.managerId,r.evaluatedById,r.appliedById])
 const {salaryLines,annualCtc,performancePayAnnual,currency,employee,managerId,evaluatedById,appliedById,...record}=r
 return {...record, employee:{employeeCode:employee.employeeCode,name:employeesService.fullName(employee),company:employee.company.name,department:employee.department?.name??null},manager:people(managerId),evaluatedBy:people(evaluatedById),appliedBy:people(appliedById),salary:salaryVisible && annualCtc!==null?{annualCtc,performancePayAnnual,currency,lines:salaryLines.map(l=>({...l,monthlyAmount:l.monthlyAmount.toNumber()}))}:null,hasSalaryProposal:annualCtc!==null,refreshManager:!r.evaluatedAt&&!r.approvalRequestId&&r.managerId!==employee.reportingManagerId&&(mayManage(viewer,employee,true)||(inSelfService(viewer)&&employee.reportingManagerId===viewer.employeeId)),canEvaluate:manager(viewer,r)&&!r.approvalRequestId&&!r.appliedAt,canProposeSalary:hasLevelAt(viewer,'SALARY',employee,'WRITE'),canPropose:mayManage(viewer,employee,true)&&employee.id!==viewer.employeeId&&!r.approvalRequestId&&!r.appliedAt,canRetry:mayManage(viewer,employee,true)&&r.approvalRequest?.status==='APPROVED'&&!!r.applyError}
}
export async function list(viewer:CurrentUser,input:z.infer<typeof listInput>) {
 const ownManager=inSelfService(viewer)
 const people=await repository.listPeople(ownManager?SYSTEM_SCOPE:scopeOf(viewer,'PROBATION_REVIEWS','READ'),input,ownManager?viewer.employeeId:undefined)
 if(people.length>2000) throw new ORPCError('BAD_REQUEST',{message:'Narrow the dates or search to fewer than 2,000 employees'})
 const rows=[]
 for(const e of people.filter(e=>e.id!==viewer.employeeId)) {
  const reviews=[...e.probationReviews]
  const base={employeeCode:e.employeeCode,name:employeesService.fullName(e),company:e.company.name,department:e.department?.name??null}
  for(const r of reviews) rows.push({...base,dueDate:r.dueDate,review:await view(viewer,r)})
  if(!e.confirmationDate&&e.probationEndDate&&e.probationEndDate>=input.from&&e.probationEndDate<=input.to&&!reviews.some(r=>r.dueDate.getTime()===e.probationEndDate!.getTime())) rows.push({...base,dueDate:e.probationEndDate,review:null})
 }
 if(rows.length>2000) throw new ORPCError('BAD_REQUEST',{message:'Narrow the dates to fewer than 2,000 review cycles'})
 return rows.sort((a,b)=>a.dueDate.getTime()-b.dueDate.getTime())
}
export async function start(viewer:CurrentUser,employeeCode:string) {
 const e=await repository.findPerson(employeeCode)
 if(!e || !(mayManage(viewer,e)|| (inSelfService(viewer)&&e.reportingManagerId===viewer.employeeId))) throw new ORPCError('NOT_FOUND',{message:'No employee found'})
 if(e.id===viewer.employeeId || !e.probationEndDate || e.confirmationDate || !['ACTIVE','ON_NOTICE'].includes(e.status)) throw new ORPCError('CONFLICT',{message:'This employee has no open probation cycle'})
 if(!mayManage(viewer,e,true) && !(inSelfService(viewer)&&e.reportingManagerId===viewer.employeeId)) throw new ORPCError('FORBIDDEN',{message:'Probation reviews Edit is required'})
 const record=await prisma.$transaction(async tx=>{
  await repository.lock(e.id,tx)
  const r=await repository.ensure(e.id,e.probationEndDate!,e.reportingManagerId,viewer.employeeId,tx)
  if(!r.evaluatedAt&&!r.approvalRequestId&&r.managerId!==e.reportingManagerId) await repository.update(r.id,{managerId:e.reportingManagerId},viewer.employeeId,tx)
  return (await repository.find(r.id,tx))!
 })
 return view(viewer,record)
}
export async function get(viewer:CurrentUser,input:z.infer<typeof getInput>) {
 const r='id' in input?await visible(viewer,input.id):await repository.findByApproval(input.approvalRequestId)
 if(!r) throw new ORPCError('NOT_FOUND',{message:'No probation review found'})
 await visible(viewer,r.id)
 const templates=mayManage(viewer,r.employee,true)?await letterTemplatesService.listTemplatesToSend('CONFIRMATION_LETTER',r.employee.joiningType,r.employee.companyId):null
 return {...await view(viewer,r),templates}
}
export async function evaluate(viewer:CurrentUser,input:z.infer<typeof evaluationInput>) {
 assertSelfService(viewer)
 await prisma.$transaction(async tx=>{
  const r=await visible(viewer,input.id,tx);await repository.lock(r.employeeId,tx)
  const fresh=await visible(viewer,input.id,tx)
  if(!manager(viewer,fresh)) throw new ORPCError('FORBIDDEN',{message:'Only the assigned current reporting manager may evaluate'})
  if(fresh.approvalRequestId||fresh.appliedAt) throw new ORPCError('CONFLICT',{message:'The decision has already been submitted'})
  await repository.update(r.id,{recommendation:input.recommendation,evaluationNotes:input.notes,evaluatedAt:new Date(),evaluatedById:viewer.employeeId},viewer.employeeId,tx)
 })
 return get(viewer,{id:input.id})
}
async function checkProposal(viewer:CurrentUser,r:Review,input:z.infer<typeof proposalInput>,tx:DbClient) {
 if(!mayManage(viewer,r.employee,true)||r.employeeId===viewer.employeeId) throw new ORPCError('FORBIDDEN',{message:'Another authorized HR employee must propose this decision'})
 if(!r.evaluatedAt||!r.recommendation) throw new ORPCError('CONFLICT',{message:'Ask the reporting manager to complete the evaluation first'})
 if(r.employee.confirmationDate||r.employee.probationEndDate?.getTime()!==r.dueDate.getTime()||r.employee.status==='EXITED') throw new ORPCError('CONFLICT',{message:'The employee probation cycle changed'})
 if(input.effectiveFrom<r.employee.dateOfJoining) throw new ORPCError('BAD_REQUEST',{message:'The effective date cannot precede joining'})
 if(input.outcome==='EXTEND' && input.extendedUntil!<=r.dueDate) throw new ORPCError('BAD_REQUEST',{message:'The extension must end after the current probation end date'})
 if(input.outcome==='CONFIRM') {
  const available=await letterTemplatesService.listTemplatesToSend('CONFIRMATION_LETTER',r.employee.joiningType,r.employee.companyId)
  if(!available.templates.some(t=>t.id===input.templateId&&t.ready)) throw new ORPCError('BAD_REQUEST',{message:'Choose a ready confirmation letter template for this employee'})
 }
 if((input.salary || r.annualCtc!==null) && !hasLevelAt(viewer,'SALARY',r.employee,'WRITE')) throw new ORPCError('FORBIDDEN',{message:'Salary Edit is required to change or remove a salary proposal'})
 if(input.salary) {
  if(!hasLevelAt(viewer,'SALARY',r.employee,'WRITE')) throw new ORPCError('FORBIDDEN',{message:'Salary Edit is required to propose a salary switch'})
  await salaryComponentsService.checkBreakup(input.salary.lines,input.salary.annualCtc)
  const latest=(await employeesService.listSalaries(r.employeeId,tx))[0]
  if(latest&&latest.effectiveFrom>=input.effectiveFrom) throw new ORPCError('CONFLICT',{message:'The confirmation salary must start after the latest recorded salary'})
 }
}
async function saveProposal(r:Review,input:z.infer<typeof proposalInput>,actorId:ActorId,tx:DbClient) {
 await repository.update(r.id,{proposalCompanyId:r.employee.companyId,proposalPlantId:r.employee.plantId,proposalDepartmentId:r.employee.departmentId,proposedOutcome:input.outcome,decisionNotes:input.notes,effectiveFrom:input.effectiveFrom,extendedUntil:input.outcome==='EXTEND'?input.extendedUntil!:null,letterTemplateId:input.outcome==='CONFIRM'?input.templateId!:null,annualCtc:input.salary?.annualCtc??null,performancePayAnnual:input.salary?.performancePayAnnual??null,currency:input.salary?.currency??null,applyError:null},actorId,tx)
 await repository.replaceSalary(r.id,input.salary?.lines??[],actorId,tx)
 return `Probation ${input.outcome.toLowerCase()} · ${r.employee.employeeCode} · from ${input.effectiveFrom.toISOString().slice(0,10)}`
}
export async function propose(viewer:CurrentUser,input:z.infer<typeof proposalInput>) {
 const approval=await prisma.$transaction(async tx=>{
  const r=await visible(viewer,input.id,tx);await repository.lock(r.employeeId,tx)
  const fresh=await visible(viewer,input.id,tx);writable(viewer,fresh)
  await checkProposal(viewer,fresh,input,tx)
  const summary=await saveProposal(fresh,input,viewer.employeeId,tx)
  const raised=await approvalsService.raiseRequest({feature:'PROBATION_REVIEW',kinds:['PROBATION_REVIEW'],employeeId:r.employeeId,requestedById:viewer.employeeId,summary},tx)
  await repository.update(r.id,{approvalRequestId:raised.id},viewer.employeeId,tx)
  return raised
 })
 await approvalsService.finishAndNotify(approval.id,approval.outcome)
 return get(viewer,{id:input.id})
}
async function apply(id:number,actorId:ActorId=SYSTEM_ACTOR) {
 try {
  await prisma.$transaction(async tx=>{
   const first=await repository.find(id,tx);if(!first) return
   await repository.lock(first.employeeId,tx)
   const r=(await repository.find(id,tx))!
   if(r.appliedAt||r.approvalRequest?.status!=='APPROVED'||!r.effectiveFrom||r.effectiveFrom>today()) return
   if(r.employee.companyId!==r.proposalCompanyId||r.employee.plantId!==r.proposalPlantId||r.employee.departmentId!==r.proposalDepartmentId) throw new ORPCError('CONFLICT',{message:'The employee placement changed after this proposal. Review the decision before applying it.'})
   if(r.proposedOutcome==='CONFIRM'||r.proposedOutcome==='EXTEND') await employeesService.applyProbationDates(r.employeeId,r.dueDate,r.proposedOutcome,r.effectiveFrom,r.extendedUntil,actorId,tx)
   if(r.proposedOutcome==='CONFIRM'&&r.annualCtc!==null) {
    const latest=(await employeesService.listSalaries(r.employeeId,tx))[0]
    if(latest&&latest.effectiveFrom>=r.effectiveFrom) throw new ORPCError('CONFLICT',{message:'A salary now overlaps the confirmation date. HR must resolve it before retrying.'})
    const lines=r.salaryLines.map(l=>({salaryComponentId:l.salaryComponentId,monthlyAmount:l.monthlyAmount.toNumber()}))
    await salaryComponentsService.checkBreakup(lines,r.annualCtc)
    await employeesService.saveSalary(r.employeeId,{effectiveFrom:r.effectiveFrom,annualCtc:r.annualCtc,performancePayAnnual:r.performancePayAnnual,currency:r.currency!,reason:'CONFIRMATION',jobChangeRequestId:null,approvedAt:r.approvalRequest.closedAt,approvedById:r.approvalRequest.closedById,lines},false,actorId,tx)
   }
   // SEPARATE records the approved recommendation. Employment and notice changes belong to the exit workflow.
   await repository.update(r.id,{appliedAt:new Date(),appliedById:actorId,applyError:null},actorId,tx)
  })
  const r=(await repository.find(id))!
  if(r.appliedAt&&r.proposedOutcome==='CONFIRM'&&!r.confirmationLetter) {
   await employeeLettersService.issueConfirmationForReview(r.employee.employeeCode,r.letterTemplateId!,r.id,r.effectiveFrom!,actorId)
   await repository.update(r.id,{applyError:null},actorId)
  }
  return true
 } catch(error) {
  console.error('[probation] application failed',id,error)
  await repository.update(id,{applyError:error instanceof ORPCError?error.message:'Application or letter generation failed. Retry after checking the employee and letter template.'},actorId)
  return false
 }
}
export async function retry(viewer:CurrentUser,id:number) { const r=await visible(viewer,id);if(!mayManage(viewer,r.employee,true)) throw new ORPCError('FORBIDDEN');if(r.approvalRequest?.status!=='APPROVED') throw new ORPCError('CONFLICT',{message:'Only an approved decision can be applied'});await apply(id,viewer.employeeId);return get(viewer,{id}) }
export async function applyDue() { const due=await repository.listDue(today());let done=0;for(const r of due) if(await apply(r.id)) done++;return `${done} of ${due.length} due probation decisions processed` }
export async function remind(onlyEmployeeIds?: number[]) {
 let queued=0
 for(const e of await repository.listReminderPeople(today(),addDays(today(),30),onlyEmployeeIds)) {
  const left=Math.round((e.probationEndDate!.getTime()-today().getTime())/DAY_MS)
  const threshold=left<=7?7:left<=14?14:30
  await prisma.$transaction(async tx=>{
   await repository.lock(e.id,tx)
   const r=await repository.ensure(e.id,e.probationEndDate!,e.reportingManagerId,SYSTEM_ACTOR,tx)
   const key=threshold===7?'reminder7QueuedAt':threshold===14?'reminder14QueuedAt':'reminder30QueuedAt'
   if(r[key]||r.appliedAt) return
   const recipients=await accountsService.mailRecipients('PROBATION_REVIEWS','WRITE',e)
   const canSignIn=e.reportingManagerId?(await accountsService.listSignInIds([e.reportingManagerId])).has(e.reportingManagerId):false
   const managerContact=canSignIn&&e.reportingManagerId?await employeesService.findMailContact(e.reportingManagerId):null
   const emails=[...new Set([...recipients.map(r=>r.email),...(managerContact?.email?[managerContact.email]:[])])]
   if(!emails.length) return
   await enqueueMail({to:emails.join(','),subject:`Probation review due · ${e.employeeCode}`,text:`${employeesService.fullName(e)} (${e.employeeCode}) is due for probation review on ${e.probationEndDate!.toISOString().slice(0,10)}. ${left} days remain.\n\nReview: ${env.APP_URL}/manage/probation-reviews\nManagers: ${env.APP_URL}/ess/probation-reviews`},SYSTEM_ACTOR,tx)
   await repository.update(r.id,threshold===7?{reminder7QueuedAt:new Date(),reminder7QueuedById:SYSTEM_ACTOR}:threshold===14?{reminder14QueuedAt:new Date(),reminder14QueuedById:SYSTEM_ACTOR}:{reminder30QueuedAt:new Date(),reminder30QueuedById:SYSTEM_ACTOR},SYSTEM_ACTOR,tx)
   queued++
  })
 }
 return `${queued} probation reminders queued`
}
export async function exportReviews(viewer:CurrentUser,input:z.infer<typeof listInput>) {const rows=await list(viewer,input);return reportFile([reportSheet('Probation reviews',rows,[{header:'Employee code',value:r=>r.employeeCode},{header:'Employee',value:r=>r.name},{header:'Company',value:r=>r.company},{header:'Department',value:r=>r.department},{header:'Due date',date:true,value:r=>r.dueDate},{header:'Manager recommendation',value:r=>r.review?.recommendation},{header:'Proposal',value:r=>r.review?.proposedOutcome},{header:'Approval status',value:r=>r.review?.approvalRequest?.status},{header:'Applied',dateTime:true,value:r=>r.review?.appliedAt},{header:'Confirmation letter',value:r=>r.review?.confirmationLetter?.letterNumber}])],{title:'Probation reviews',preparedBy:viewer.name,coverage:'Review history and current unconfirmed cycles within the same reporting-manager relationship or Probation reviews scope as the page. Salary proposals are excluded.'},'probation-reviews')}
approvalsService.registerFeature('PROBATION_REVIEW',{
 label:'Probation review',
 onApproved:async()=>{},onRejected:async()=>{},onCancelled:async()=>{},
 afterClosed:async(requestId,status)=>{if(status==='APPROVED'){const r=await repository.findByApproval(requestId);if(r) await apply(r.id)}},
 canView:(viewer,placement)=>hasLevelAt(viewer,'PROBATION_REVIEWS',placement,'READ'),canCancel:(viewer,placement)=>hasLevelAt(viewer,'PROBATION_REVIEWS',placement,'WRITE'),link:()=>'/probation-reviews',
 revision:{snapshot:async(requestId,tx)=>{const r=(await repository.findByApproval(requestId,tx))!;return {outcome:r.proposedOutcome,notes:r.decisionNotes,effectiveFrom:r.effectiveFrom,extendedUntil:r.extendedUntil,annualCtc:r.annualCtc,performancePayAnnual:r.performancePayAnnual,currency:r.currency,lines:r.salaryLines.map(l=>({salaryComponentId:l.salaryComponentId,monthlyAmount:l.monthlyAmount.toNumber()}))}},correct:async(requestId,viewer,input,tx)=>{const r=(await repository.findByApproval(requestId,tx))!;await repository.lock(r.employeeId,tx);const parsed=proposalInput.parse({...input,id:r.id});await checkProposal(viewer,r,parsed,tx);return saveProposal(r,parsed,viewer.employeeId,tx)}},
})
