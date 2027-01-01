import { assertSelfService,inSelfService } from '#core/auth/access'
import { assertWholeSlice,hasLevelAt,levelOver,scopeOf,SYSTEM_SCOPE } from '#core/auth/scope'
import { prisma,type DbClient,type ActorId } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { reportFile,reportSheet } from '#core/excel/report'
import { approvalsService } from '#modules/approvals'
import { attendanceService } from '#modules/attendance'
import { employeesService, jobHistoryService } from '#modules/employees'
import { leaveBenefitsService } from '#modules/leave'
import { companiesService,salaryComponentsService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as repository from './overtime.repository.js'
import {claimInput,type policyInput,type listInput} from './overtime.schema.js'
const slice=(companyId:number)=>({companyId,plantId:null,departmentId:null})
const policyView=(p:NonNullable<Awaited<ReturnType<typeof repository.latestPolicy>>>)=>({...p,monthlyHours:p.monthlyHours?.toNumber()??null,multiplier:p.multiplier?.toNumber()??null})
export async function setup(viewer:CurrentUser) {
 const scope=scopeOf(viewer,'OVERTIME','READ')
 const companies=(await companiesService.listCompanies()).filter(c=>scope.slices==='ALL'||scope.slices.some(s=>s.companyId===null||s.companyId===c.id)).map(c=>({id:c.id,name:c.name,canViewPolicy:!!levelOver(viewer,'OVERTIME',slice(c.id)),canEdit:levelOver(viewer,'OVERTIME',slice(c.id))==='WRITE'}))
 const components=companies.some(c=>c.canViewPolicy)?await salaryComponentsService.listSalaryComponents():[]
 return {companies,components:components.map(c=>({id:c.id,name:c.name,kind:c.kind,enteredMonthly:c.enteredMonthly,statutoryRole:c.statutoryRole}))}
}
export async function policy(viewer:CurrentUser,companyId:number) {
 if(!levelOver(viewer,'OVERTIME',slice(companyId))) throw new ORPCError('NOT_FOUND',{message:'No company policy within your whole-company access'})
 const p=await repository.latestPolicy(companyId)
 return {policy:p?policyView(p):null,version:(await repository.latestVersion(companyId))?.version??0,canEdit:levelOver(viewer,'OVERTIME',slice(companyId))==='WRITE'}
}
export async function savePolicy(viewer:CurrentUser,input:z.infer<typeof policyInput>) {
 assertWholeSlice(viewer,'OVERTIME',slice(input.companyId),'Overtime policy')
 if(input.effectiveFrom>today()) throw new ORPCError('BAD_REQUEST',{message:'Choose today or an earlier policy start date; scheduled policy changes are not enabled'})
 const components=await salaryComponentsService.listSalaryComponents()
 if(input.allowPay){
  const basis=components.find(c=>c.id===input.basisComponentId),earning=components.find(c=>c.id===input.earningComponentId)
  if(!basis||basis.kind!=='EARNING'||basis.enteredMonthly) throw new ORPCError('BAD_REQUEST',{message:'Choose an active monthly earning as the salary basis'})
  if(!earning||earning.kind!=='EARNING'||!earning.enteredMonthly||earning.statutoryRole) throw new ORPCError('BAD_REQUEST',{message:'Choose an active variable earning without a statutory role for overtime pay'})
 }
 if(input.allowCompOff) await leaveBenefitsService.assertCompOffReady()
 await prisma.$transaction(async tx=>{
  await repository.lock(input.companyId,tx)
  const latest=await repository.latestVersion(input.companyId,tx)
  const previous=await repository.latestPolicy(input.companyId,undefined,tx)
  if(previous&&input.effectiveFrom<previous.effectiveFrom) throw new ORPCError('BAD_REQUEST',{message:'A policy version cannot start before the previous version'})
  if((latest?.version??0)!==input.expectedVersion) throw new ORPCError('CONFLICT',{message:'The policy changed. Reload before saving.'})
  const {expectedVersion,...data}=input
  await repository.createPolicy({...data,version:expectedVersion+1},viewer.employeeId,tx)
 })
 return policy(viewer,input.companyId)
}
async function calculated(employeeId:number,workDate:Date,policyId?:number,db?:DbClient) {
 const e=await repository.subject(employeeId,db)
 if(!e||!['ACTIVE','ON_NOTICE'].includes(e.status)||workDate<e.dateOfJoining||(e.dateOfLeaving&&workDate>e.dateOfLeaving)) throw new ORPCError('CONFLICT',{message:'The employee is not employed on that date'})
 if(workDate>=today()) throw new ORPCError('BAD_REQUEST',{message:'Choose a completed working day before today'})
 if(policyId===undefined && !(await repository.latestPolicy(e.companyId,today(),db))?.isEnabled) throw new ORPCError('CONFLICT',{message:'Overtime is off for this company'})
 const dated=await jobHistoryService.benefitPlacementOn(e.id,workDate,db)
 if(!dated||dated.companyId!==e.companyId) throw new ORPCError('CONFLICT',{message:'The recorded job on this work date is missing or belongs to another company. HR must review it.'})
 const p=policyId!==undefined?await repository.policyById(policyId,db):await repository.latestPolicy(e.companyId,workDate,db)
 if(!p||p.companyId!==e.companyId||(policyId===undefined&&!p.isEnabled)) throw new ORPCError('CONFLICT',{message:'Overtime is off or the policy changed. HR must review this request.'})
 if(!p.employmentTypes.includes(dated.employmentType)||!p.workforceCategories.includes(dated.workforceCategory)) throw new ORPCError('FORBIDDEN',{message:'The company policy does not cover this employment category'})
 const facts=await attendanceService.overtimeFacts(e.id,workDate)
 if(!facts||facts.kind!=='WORK') throw new ORPCError('CONFLICT',{message:'A completed working day with recorded in and out punches is required. Weekly-off and holiday work uses Comp-off.'})
 const excess=Math.max(0,facts.workedMinutes-facts.plannedMinutes)
 const maximum=excess<p.minimumMinutes?0:Math.floor(Math.min(excess,p.maximumMinutes)/p.roundingMinutes)*p.roundingMinutes
 return {e,p,facts,maximum}
}
export async function preview(viewer:CurrentUser,workDate:Date) {assertSelfService(viewer);const {p,facts,maximum}=await calculated(viewer.employeeId,workDate);return {...facts,maximum,minimum:p.minimumMinutes,rounding:p.roundingMinutes,allowPay:p.allowPay,allowCompOff:p.allowCompOff,decisionHours:p.decisionHours}}
function assertClaim(input:z.infer<typeof claimInput>,p:NonNullable<Awaited<ReturnType<typeof repository.latestPolicy>>>,maximum:number) {
 if(!maximum||input.minutes>maximum||input.minutes<p.minimumMinutes||input.minutes%p.roundingMinutes) throw new ORPCError('BAD_REQUEST',{message:`Request ${p.minimumMinutes}–${maximum} minutes in units of ${p.roundingMinutes}, within recorded excess time`})
 if(input.outcome==='PAY'&&!p.allowPay||input.outcome==='COMP_OFF'&&!p.allowCompOff) throw new ORPCError('BAD_REQUEST',{message:'This outcome is not allowed by the company policy'})
}
const summary=(v:z.infer<typeof claimInput>)=>`Working-day overtime · ${v.workDate.toISOString().slice(0,10)} · ${v.minutes} minutes · ${v.outcome==='PAY'?'Pay':'Comp-off'}`
const timeLimit=(p:{decisionHours:number;onBreach:string})=>({hours:p.decisionHours,onBreach:p.onBreach as 'WAIT'|'EXPIRE'|'AUTO_REJECT'})
export async function submit(viewer:CurrentUser,input:z.infer<typeof claimInput>) {
 assertSelfService(viewer)
 const approval=await prisma.$transaction(async tx=>{
  const {e,p,maximum}=await calculated(viewer.employeeId,input.workDate,undefined,tx)
  assertClaim(input,p,maximum)
  if(await repository.findDay(e.id,input.workDate,tx)) throw new ORPCError('CONFLICT',{message:'An overtime request already exists for this day. Correct the returned request or contact HR.'})
  const a=await approvalsService.raiseRequest({feature:'OVERTIME',kinds:['OVERTIME'],employeeId:e.id,requestedById:viewer.employeeId,summary:summary(input),timeLimit:timeLimit(p)},tx)
  await repository.create({employeeId:e.id,companyId:e.companyId,workDate:input.workDate,policyId:p.id,minutes:input.minutes,outcome:input.outcome,reason:input.reason,approvalRequestId:a.id},viewer.employeeId,tx)
  return a
 })
 await approvalsService.finishAndNotify(approval.id,approval.outcome)
 return get(viewer,approval.id)
}
async function view(viewer:CurrentUser,r:NonNullable<Awaited<ReturnType<typeof repository.findByApproval>>>) {
 const money=r.employeeId===viewer.employeeId||hasLevelAt(viewer,'SALARY',r.employee,'READ')||await approvalsService.seesConfidential(viewer,r.approvalRequestId)
 const {employee,policy,amount,leaveCredit,...data}=r
 return {...data,amount:money?amount?.toNumber()??null:null,employee:{employeeCode:employee.employeeCode,name:employeesService.fullName(employee)},policyVersion:policy.version,leaveCredit:leaveCredit?{days:leaveCredit.days.toNumber(),expiresOn:leaveCredit.expiresOn}:null}
}
export async function get(viewer:CurrentUser,approvalRequestId:number) {const r=await repository.findByApproval(approvalRequestId);if(!r||!(r.employeeId===viewer.employeeId||hasLevelAt(viewer,'OVERTIME',r.employee,'READ')||await approvalsService.canSeeRequest(viewer,approvalRequestId))) throw new ORPCError('NOT_FOUND',{message:'No overtime request found'});return view(viewer,r)}
export async function list(viewer:CurrentUser,input:z.infer<typeof listInput>) {const own=inSelfService(viewer);const rows=await repository.list(own?SYSTEM_SCOPE:scopeOf(viewer,'OVERTIME','READ'),input,own?viewer.employeeId:undefined);if(rows.length>2000) throw new ORPCError('BAD_REQUEST',{message:'Narrow the date range'});return Promise.all(rows.map(r=>view(viewer,r)))}
export async function exportEntries(viewer:CurrentUser,input:z.infer<typeof listInput>) {return reportFile([reportSheet('Overtime',await list(viewer,input),[{header:'Employee code',value:r=>r.employee.employeeCode},{header:'Employee',value:r=>r.employee.name},{header:'Work date',date:true,value:r=>r.workDate},{header:'Minutes',value:r=>r.minutes},{header:'Outcome',value:r=>r.outcome},{header:'Status',value:r=>r.approvalRequest.status},{header:'Amount',value:r=>r.amount},{header:'Currency',value:r=>r.amount!==null?r.currency:null},{header:'Comp-off days',value:r=>r.leaveCredit?.days},{header:'Comp-off expiry',date:true,value:r=>r.leaveCredit?.expiresOn},{header:'Policy version',value:r=>r.policyVersion},{header:'Reason',value:r=>r.reason}])],{title:'Working-day overtime',preparedBy:viewer.name,coverage:'The same own-record or scoped overtime register as the page. Amounts require own-record or Salary access.'},'overtime')}
// Internal payroll source reservation; no current-policy gate: approved pay remains owed when overtime is switched off.
export async function takePayables(companyId:number,members:{id:number;employeeId:number}[],until:Date,actorId:ActorId,tx:DbClient) {
 const rows=await repository.payables(companyId,members.map(p=>p.employeeId),until,members.map(p=>p.id),tx)
 const result=[]
 for(const r of rows){const member=members.find(m=>m.employeeId===r.employeeId)!;if(!await repository.reserve(r.id,member.id,actorId,tx)) throw new ORPCError('CONFLICT',{message:'Another payroll reserved this overtime. Reload.'});result.push({personId:member.id,salaryComponentId:r.policy.earningComponentId!,amount:r.amount!.toNumber(),currency:r.currency!})}
 return result
}
// A person whose whole salary is held back leaves the draft run (the user, 2026-12-31): what the run had taken for them is free
// again, for the run that pays them later.
export const releaseFor=repository.release
approvalsService.registerFeature('OVERTIME',{
 label:'Working-day overtime',canView:(v,p)=>hasLevelAt(v,'OVERTIME',p,'READ'),canCancel:(v,p)=>hasLevelAt(v,'OVERTIME',p,'WRITE'),link:()=>'/overtime',
 onApproved:async(id,actorId,tx)=>{
  const r=(await repository.findByApproval(id,tx))!
  const {p,maximum}=await calculated(r.employeeId,r.workDate,r.policy.id,tx)
  assertClaim({workDate:r.workDate,minutes:r.minutes,outcome:r.outcome,reason:r.reason},p,maximum)
  if(r.outcome==='COMP_OFF') await leaveBenefitsService.creditOvertime(r.employeeId,r.id,r.minutes,p.minutesPerDay!,p.expiryDays!,actorId,tx)
  else {
   const salary=(await employeesService.listSalaries(r.employeeId,tx)).find(s=>s.effectiveFrom<=r.workDate)
   const basis=salary?.lines.find(l=>l.salaryComponent.id===p.basisComponentId)
   if(!salary||!basis) throw new ORPCError('CONFLICT',{message:'The overtime salary basis is missing on the work date'})
   const amount=Math.round(basis.monthlyAmount/p.monthlyHours!.toNumber()*p.multiplier!.toNumber()*r.minutes/60*100)/100
   if(!Number.isFinite(amount)||amount<=0||amount>=10_000_000_000) throw new ORPCError('CONFLICT',{message:'The policy produces an invalid overtime amount. Review the salary basis, divisor and multiplier.'})
   await repository.update(r.id,{amount,currency:salary.currency},actorId,tx)
  }
  await repository.update(r.id,{approvedAt:new Date(),approvedById:actorId},actorId,tx)
 },onRejected:async()=>{},onCancelled:async()=>{},
 timeLimit:async(id,tx)=>timeLimit((await repository.findByApproval(id,tx))!.policy),
 revision:{snapshot:async(id,tx)=>{const r=(await repository.findByApproval(id,tx))!;return{workDate:r.workDate,minutes:r.minutes,outcome:r.outcome,reason:r.reason,policyVersion:r.policy.version}},correct:async(id,viewer,input,tx)=>{
  const r=(await repository.findByApproval(id,tx))!;if(r.employeeId!==viewer.employeeId) throw new ORPCError('FORBIDDEN')
  const v=claimInput.parse(input);if(v.workDate.getTime()!==r.workDate.getTime()) throw new ORPCError('BAD_REQUEST',{message:'The work date cannot change; withdraw this request for a different day'})
  const {p,maximum}=await calculated(r.employeeId,v.workDate,undefined,tx);assertClaim(v,p,maximum)
  await repository.update(r.id,{minutes:v.minutes,outcome:v.outcome,reason:v.reason,policyId:p.id},viewer.employeeId,tx)
  return summary(v)
 }},
})

export async function assertTransferReady(employeeId:number,companyId:number,db:DbClient) {
 if(await repository.countUnresolvedForTransfer(employeeId,companyId,db)) throw new ORPCError('CONFLICT',{message:'Resolve outstanding overtime and include approved overtime pay in a finalised source-company payroll before this company transfer.'})
}

// Of these people, who has approved pay a pay run has not paid (paid outside HRMS, 2026-12-31) - the payroll service chose them
export async function notPaidFor(employeeIds:number[]) {return new Set((await repository.notPaid(employeeIds)).map(r=>r.employeeId))}
