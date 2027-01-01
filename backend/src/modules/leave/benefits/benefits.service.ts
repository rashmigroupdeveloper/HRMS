import { assertSelfService,inSelfService } from '#core/auth/access'
import {assertWholeSlice,hasLevelAt,levelOver,scopeOf,SYSTEM_SCOPE,type Placement} from '#core/auth/scope'
import {prisma,type ActorId,type DbClient} from '#core/db/prisma'
import type {CurrentUser} from '#core/rpc/procedures'
import {reportFile,reportSheet} from '#core/excel/report'
import {approvalsService} from '#modules/approvals'
import {employeesService} from '#modules/employees'
import {companiesService,salaryComponentsService} from '#modules/organization'
import {today} from '#shared/utils/dates'
import {addDays} from '#shared/utils/time'
import {ORPCError} from '@orpc/server'
import type {z} from 'zod'
import * as repository from './benefits.repository.js'
import * as balancesRepository from '../balances/balances.repository.js'
import * as balancesService from '../balances/balances.service.js'
import * as applicationsRepository from '../applications/applications.repository.js'
import * as leaveService from '../leave.service.js'
import * as typesService from '../types/types.service.js'
import {requestInput,type policyInput,type listInput,type transferAllocation} from './benefits.schema.js'
const slice=(companyId:number)=>({companyId,plantId:null,departmentId:null})
function policyView(p:Awaited<ReturnType<typeof repository.policies>>[number]) {return {...p,maximumDays:p.maximumDays.toNumber(),retainedDays:p.retainedDays.toNumber(),yearlyDays:p.yearlyDays.toNumber(),monthlyDays:p.monthlyDays.toNumber()}}
export async function setup(viewer:CurrentUser) {
 const scope=scopeOf(viewer,'LEAVE_ENCASHMENT','READ')
 const companies=(await companiesService.listCompanies()).filter(c=>scope.slices==='ALL'||scope.slices.some(s=>s.companyId===null||s.companyId===c.id)).map(c=>({id:c.id,name:c.name,canViewPolicy:!!levelOver(viewer,'LEAVE_ENCASHMENT',slice(c.id)),canEdit:levelOver(viewer,'LEAVE_ENCASHMENT',slice(c.id))==='WRITE'}))
 const components=companies.some(c=>c.canViewPolicy)?await salaryComponentsService.listSalaryComponents():[]
 const types=await typesService.allTypes()
 return {companies,components:components.map(c=>({id:c.id,name:c.name,kind:c.kind,enteredMonthly:c.enteredMonthly,statutoryRole:c.statutoryRole})),types:types.filter(t=>t.isActive&&t.isPaid).map(t=>({id:t.id,name:t.name,code:t.code}))}
}
export async function policies(viewer:CurrentUser,companyId:number) {
 if(!levelOver(viewer,'LEAVE_ENCASHMENT',slice(companyId))) throw new ORPCError('NOT_FOUND',{message:'No encashment policy within your whole-company access'})
 const all=await repository.policies(companyId)
 const latest=all.filter((p,i)=>all.findIndex(x=>x.leaveTypeId===p.leaveTypeId)===i)
 return {policies:latest.map(policyView),canEdit:levelOver(viewer,'LEAVE_ENCASHMENT',slice(companyId))==='WRITE'}
}
export async function savePolicy(viewer:CurrentUser,input:z.infer<typeof policyInput>) {
 assertWholeSlice(viewer,'LEAVE_ENCASHMENT',slice(input.companyId),'Leave encashment policy')
 if(input.effectiveFrom>today()) throw new ORPCError('BAD_REQUEST',{message:'Choose today or an earlier policy start date; scheduled policy changes are not enabled'})
 const type=await typesService.getType(input.leaveTypeId)
 if(!type.isActive||!type.isPaid) throw new ORPCError('BAD_REQUEST',{message:'Choose an active paid leave type'})
 const components=await salaryComponentsService.listSalaryComponents()
 const basis=components.find(c=>c.id===input.basisComponentId),earning=components.find(c=>c.id===input.earningComponentId)
 if(!basis||basis.kind!=='EARNING'||basis.enteredMonthly) throw new ORPCError('BAD_REQUEST',{message:'Choose an active monthly earning as the salary basis'})
 if(!earning||earning.kind!=='EARNING'||!earning.enteredMonthly||earning.statutoryRole) throw new ORPCError('BAD_REQUEST',{message:'Choose an active variable earning without a statutory role for encashment pay'})
 await prisma.$transaction(async tx=>{
  await repository.lockPolicy(input.companyId,tx)
  const latest=await repository.latestVersion(input.companyId,input.leaveTypeId,tx)
  const previous=await repository.latestPolicy(input.companyId,input.leaveTypeId,today(),tx)
  if(previous&&input.effectiveFrom<previous.effectiveFrom) throw new ORPCError('BAD_REQUEST',{message:'A policy version cannot start before the previous version'})
  if((latest?.version??0)!==input.expectedVersion) throw new ORPCError('CONFLICT',{message:'The policy changed. Reload before saving.'})
  const {expectedVersion,...data}=input
  await repository.createPolicy({...data,version:expectedVersion+1},viewer.employeeId,tx)
 })
 return policies(viewer,input.companyId)
}
export async function ownOptions(viewer:CurrentUser) {
 const person=await leaveService.findPerson(viewer.employeeId)
 if(!person) throw new ORPCError('NOT_FOUND')
 const types=await typesService.allTypes()
 const rows=[]
 for(const t of types.filter(t=>t.isActive&&t.isPaid&&leaveService.typeAppliesTo(t,person))) {
  const p=await repository.latestPolicy(person.companyId,t.id,today())
  if(!p?.isEnabled) continue
  const b=await balancesService.availableOf(person.id,t)
  rows.push({leaveTypeId:t.id,name:t.name,available:b?.available??0,maximumDays:p.maximumDays.toNumber(),retainedDays:p.retainedDays.toNumber(),yearlyDays:p.yearlyDays.toNumber(),usedThisYear:await repository.yearlyDays(person.id,person.companyId,t.id,today().getUTCFullYear(),undefined)})
 }
 return rows
}
async function check(employeeId:number,v:z.infer<typeof requestInput>,excludeId:number|undefined,tx:DbClient) {
 const person=await leaveService.findPerson(employeeId)
 if(!person||!['ACTIVE','ON_NOTICE'].includes(person.status)) throw new ORPCError('CONFLICT',{message:'An active employee is required'})
 // A current request debits current available leave. Future dated reservations need a separate payroll/leave policy.
 if(v.effectiveDate.getTime()!==today().getTime()) throw new ORPCError('BAD_REQUEST',{message:'Encashment takes leave on the submission date. Use today.'})
 const type=await typesService.getType(v.leaveTypeId)
 if(!type.isActive||!type.isPaid||!leaveService.typeAppliesTo(type,person)) throw new ORPCError('BAD_REQUEST',{message:'This paid leave type does not apply to the employee'})
 const p=await repository.latestPolicy(person.companyId,type.id,v.effectiveDate,tx)
 if(!p?.isEnabled) throw new ORPCError('CONFLICT',{message:'Leave encashment is off for this company and leave type'})
 const sums=await balancesRepository.sumBalances([employeeId],undefined,tx),pending=await balancesRepository.sumPending([employeeId],tx)
 const balance=sums.find(s=>s.leaveTypeId===type.id)?.days??0
 const waiting=pending.find(s=>s.leaveTypeId===type.id)?.days??0
 const own=excludeId?await repository.find(excludeId,tx):null
 const available=balance-waiting+(own?.approvalRequest.status==='SENT_BACK'||own?.approvalRequest.status==='PENDING'?own.days.toNumber():0)
 if(v.days>p.maximumDays.toNumber()||available-v.days<p.retainedDays.toNumber()) throw new ORPCError('CONFLICT',{message:`Available ${available} days; retain ${p.retainedDays.toNumber()}. Maximum per request ${p.maximumDays.toNumber()}.`})
 const used=await repository.yearlyDays(employeeId,person.companyId,type.id,v.effectiveDate.getUTCFullYear(),excludeId,tx)
 if(used+v.days>p.yearlyDays.toNumber()) throw new ORPCError('CONFLICT',{message:`The yearly limit is ${p.yearlyDays.toNumber()} days; ${used} already requested or approved`})
 return {person,type,p}
}
function summary(v:{days:number;effectiveDate:Date},code:string) {return `Encash ${v.days} days ${code} · ${v.effectiveDate.toISOString().slice(0,10)}`}
export async function submit(viewer:CurrentUser,input:z.infer<typeof requestInput>) {
 assertSelfService(viewer)
 const a=await prisma.$transaction(async tx=>{
  await applicationsRepository.lockEmployee(viewer.employeeId,tx)
  const {person,type,p}=await check(viewer.employeeId,input,undefined,tx)
  const raised=await approvalsService.raiseRequest({feature:'LEAVE_ENCASHMENT',kinds:['LEAVE_ENCASHMENT'],employeeId:person.id,requestedById:viewer.employeeId,summary:summary(input,type.code)},tx)
  await repository.create({employeeId:person.id,companyId:person.companyId,leaveTypeId:type.id,policyId:p.id,effectiveDate:input.effectiveDate,days:input.days,reason:input.reason,approvalRequestId:raised.id},viewer.employeeId,tx)
  return raised
 })
 await approvalsService.finishAndNotify(a.id,a.outcome)
 return get(viewer,a.id)
}
async function view(viewer:CurrentUser,r:NonNullable<Awaited<ReturnType<typeof repository.findByApproval>>>) {
 const seesMoney=r.employeeId===viewer.employeeId||hasLevelAt(viewer,'SALARY',r.employee,'READ')||await approvalsService.seesConfidential(viewer,r.approvalRequestId)
 const {employee,policy,days,amount,...data}=r
 return {...data,days:days.toNumber(),amount:seesMoney?amount?.toNumber()??null:null,employee:{employeeCode:employee.employeeCode,name:employeesService.fullName(employee)},policyVersion:policy.version}
}
export async function get(viewer:CurrentUser,approvalRequestId:number) {const r=await repository.findByApproval(approvalRequestId);if(!r||!(r.employeeId===viewer.employeeId||hasLevelAt(viewer,'LEAVE_ENCASHMENT',r.employee,'READ')||await approvalsService.canSeeRequest(viewer,approvalRequestId))) throw new ORPCError('NOT_FOUND',{message:'No encashment request found'});return view(viewer,r)}
export async function list(viewer:CurrentUser,input:z.infer<typeof listInput>) {const own=inSelfService(viewer);const rows=await repository.list(own?SYSTEM_SCOPE:scopeOf(viewer,'LEAVE_ENCASHMENT','READ'),input,own?viewer.employeeId:undefined);if(rows.length>2000) throw new ORPCError('BAD_REQUEST',{message:'Narrow the date range'});return Promise.all(rows.map(r=>view(viewer,r)))}
export async function exportRequests(viewer:CurrentUser,input:z.infer<typeof listInput>) {return reportFile([reportSheet('Encashments',await list(viewer,input),[{header:'Employee code',value:r=>r.employee.employeeCode},{header:'Employee',value:r=>r.employee.name},{header:'Date',date:true,value:r=>r.effectiveDate},{header:'Leave type',value:r=>r.leaveType.name},{header:'Days',value:r=>r.days},{header:'Status',value:r=>r.approvalRequest.status},{header:'Amount',value:r=>r.amount},{header:'Currency',value:r=>r.amount!==null?r.currency:null},{header:'Policy version',value:r=>r.policyVersion},{header:'Reason',value:r=>r.reason}])],{title:'Leave encashments',preparedBy:viewer.name,coverage:'Same own-record or scoped encashment register as the page. Amounts require own-record or Salary access.'},'leave-encashments')}
export async function assertCompOffReady() {const type=await typesService.compOffType();if(!type) throw new ORPCError('CONFLICT',{message:'Configure an active comp-off leave type first'});return type}
export async function creditOvertime(employeeId:number,overtimeEntryId:number,minutes:number,minutesPerDay:number,expiryDays:number,actorId:ActorId,tx:DbClient) {
 const type=await assertCompOffReady()
 const person=await leaveService.findPerson(employeeId)
 if(!person||!leaveService.typeAppliesTo(type,person)) throw new ORPCError('CONFLICT',{message:'The configured comp-off leave type does not cover this employee'})
 const days=Math.floor(minutes/minutesPerDay*100)/100
 if(days<=0) throw new ORPCError('CONFLICT',{message:'The approved minutes produce no comp-off under this conversion'})
 await applicationsRepository.lockEmployee(employeeId,tx)
 await balancesRepository.addEntries([{employeeId,leaveTypeId:type.id,kind:'COMP_OFF',days,effectiveDate:today(),expiresOn:addDays(today(),expiryDays),overtimeEntryId,note:'Approved working-day overtime'}],actorId,tx)
}
export async function takePayables(companyId:number,members:{id:number;employeeId:number}[],until:Date,actorId:ActorId,tx:DbClient) {
 const rows=await repository.payables(companyId,members.map(m=>m.employeeId),until,members.map(m=>m.id),tx)
 const result=[]
 for(const r of rows){const member=members.find(m=>m.employeeId===r.employeeId)!;if(!await repository.reserve(r.id,member.id,actorId,tx)) throw new ORPCError('CONFLICT',{message:'Another payroll reserved this encashment. Reload.'});result.push({personId:member.id,salaryComponentId:r.policy.earningComponentId,amount:r.amount!.toNumber(),currency:r.currency!})}
 return result
}
// A person whose whole salary is held back leaves the draft run (the user, 2026-12-31): what the run had taken for them is free
// again, for the run that pays them later.
export const releaseFor=repository.release
export async function clearTransfer(jobChangeRequestId:number,tx:DbClient) {
 const existing=await repository.transfer(jobChangeRequestId,tx)
 if(!existing) return
 if(existing.lines.some(l=>l.ledgerEntries.length)) throw new ORPCError('CONFLICT',{message:'This company transfer already wrote leave ledger entries and cannot be modified'})
 await repository.deleteTransfer(existing.id,tx)
}
// HR explicitly confirms every carried balance. An encashment is handled through its own enabled policy and approval first.
export async function prepareTransfer(viewer:CurrentUser,input:{jobChangeRequestId:number;employeeId:number;from:Placement;to:Placement;effectiveDate:Date;allocations:z.infer<typeof transferAllocation>},tx:DbClient) {
 for(const placement of [input.from,input.to]) if(!hasLevelAt(viewer,'LEAVE',placement,'WRITE')) throw new ORPCError('FORBIDDEN',{message:'Company-transfer leave allocation needs Leave Edit at both placements'})
 await applicationsRepository.lockEmployee(input.employeeId,tx)
 if(await repository.pendingForTransfer(input.employeeId,tx)) throw new ORPCError('CONFLICT',{message:'Resolve pending leave and encashment requests before confirming a company-transfer allocation'})
 if(await repository.countUnpaid(input.employeeId,input.from.companyId,tx)) throw new ORPCError('CONFLICT',{message:'Include approved encashment pay in a finalised source-company payroll before confirming this transfer'})
 const sums=await balancesRepository.sumBalances([input.employeeId],undefined,tx)
 const nonzero=sums.filter(s=>s.days!==0)
 const lines=[]
 for(const sum of nonzero) {
  const line=input.allocations.find(l=>l.leaveTypeId===sum.leaveTypeId)
  if(!line||line.carriedDays!==sum.days) throw new ORPCError('CONFLICT',{message:'Confirm the full current balance for each leave type. Complete any encashment before allocating the remainder.'})
  if(sum.days<0) throw new ORPCError('CONFLICT',{message:'Resolve the negative leave balance before transfer'})
 }
 for(const line of input.allocations) {
  const balance=sums.find(s=>s.leaveTypeId===line.leaveTypeId)?.days??0
  if(line.carriedDays!==balance) throw new ORPCError('CONFLICT',{message:'The leave balance changed. Refresh the transfer allocation.'})
  const encashment=line.encashmentId?await repository.find(line.encashmentId,tx):null
  if(line.encashmentId&&(!encashment||encashment.employeeId!==input.employeeId||encashment.companyId!==input.from.companyId||encashment.leaveTypeId!==line.leaveTypeId||encashment.approvalRequest.status!=='APPROVED')) throw new ORPCError('BAD_REQUEST',{message:'Choose an approved encashment for this employee, source company and leave type'})
  const encashedDays=encashment?.days.toNumber()??0
  lines.push({leaveTypeId:line.leaveTypeId,openingDays:balance+encashedDays,carriedDays:balance,encashedDays,encashmentId:encashment?.id??null})
 }
 await repository.createTransfer({jobChangeRequestId:input.jobChangeRequestId,employeeId:input.employeeId,fromCompanyId:input.from.companyId,toCompanyId:input.to.companyId,effectiveDate:input.effectiveDate},lines,viewer.employeeId,tx)
}
export async function applyTransfer(jobChangeRequestId:number,actorId:ActorId,tx:DbClient) {
 const t=await repository.transfer(jobChangeRequestId,tx)
 if(!t) throw new ORPCError('CONFLICT',{message:'This company transfer needs an explicit leave allocation before it can apply'})
 await applicationsRepository.lockEmployee(t.employeeId,tx)
 if(t.lines.some(l=>l.ledgerEntries.length)) return
 if(await repository.pendingForTransfer(t.employeeId,tx)) throw new ORPCError('CONFLICT',{message:'Resolve pending leave and encashment requests before applying this company transfer'})
 if(await repository.countUnpaid(t.employeeId,t.fromCompanyId,tx)) throw new ORPCError('CONFLICT',{message:'Finalise the source-company encashment pay before applying this transfer'})
 const sums=await balancesRepository.sumBalances([t.employeeId],undefined,tx)
 for(const sum of sums.filter(s=>s.days!==0)) if(!t.lines.some(l=>l.leaveTypeId===sum.leaveTypeId&&l.carriedDays.toNumber()===sum.days)) throw new ORPCError('CONFLICT',{message:'Leave balances changed after the transfer was approved. HR must review the allocation.'})
 for(const l of t.lines) {
  const current=sums.find(s=>s.leaveTypeId===l.leaveTypeId)?.days??0
  if(current!==l.carriedDays.toNumber()) throw new ORPCError('CONFLICT',{message:'The carried leave balance changed. Review the transfer.'})
  if(!current) continue
  await balancesRepository.addEntries([{employeeId:t.employeeId,leaveTypeId:l.leaveTypeId,kind:'TRANSFER_OUT',days:-current,effectiveDate:t.effectiveDate,transferLineId:l.id,note:`Company transfer: from company ${t.fromCompanyId}`},{employeeId:t.employeeId,leaveTypeId:l.leaveTypeId,kind:'TRANSFER_IN',days:current,effectiveDate:t.effectiveDate,transferLineId:l.id,note:`Company transfer: to company ${t.toCompanyId}`}],actorId,tx)
 }
}
export async function transferOptions(viewer:CurrentUser,employeeCode:string) {
 const e=await employeesService.getEmployeeFor(viewer,employeeCode)
 if(!hasLevelAt(viewer,'LEAVE',e,'READ')) throw new ORPCError('FORBIDDEN',{message:'Leave View is required for the transfer balance'})
 const sums=await balancesRepository.sumBalances([e.id])
 const types=await typesService.allTypes()
 return sums.filter(s=>s.days!==0).map(s=>({leaveTypeId:s.leaveTypeId,name:types.find(t=>t.id===s.leaveTypeId)?.name??'Leave',days:s.days}))
}
approvalsService.registerFeature('LEAVE_ENCASHMENT',{
 label:'Leave encashment',canView:(v,p)=>hasLevelAt(v,'LEAVE_ENCASHMENT',p,'READ'),canCancel:(v,p)=>hasLevelAt(v,'LEAVE_ENCASHMENT',p,'WRITE'),link:()=>'/leave-encashments',onRejected:async()=>{},onCancelled:async()=>{},
 onApproved:async(id,actorId,tx)=>{
  const r=(await repository.findByApproval(id,tx))!;await applicationsRepository.lockEmployee(r.employeeId,tx)
  // Approval can occur after submission day. Keep the original policy/value date; recheck current remaining balance.
  const p=r.policy
  const person=await leaveService.findPerson(r.employeeId)
  if(!person||person.companyId!==r.companyId) throw new ORPCError('CONFLICT',{message:'The employee moved company; review this encashment before approval'})
  const balance=(await balancesRepository.sumBalances([r.employeeId],undefined,tx)).find(s=>s.leaveTypeId===r.leaveTypeId)?.days??0
  const pending=(await balancesRepository.sumPending([r.employeeId],tx)).find(s=>s.leaveTypeId===r.leaveTypeId)?.days??0
  if(balance-pending-r.days.toNumber()<p.retainedDays.toNumber()) throw new ORPCError('CONFLICT',{message:'The leave balance no longer covers all reserved days and the policy retained balance'})
  const salary=(await employeesService.listSalaries(r.employeeId,tx)).find(s=>s.effectiveFrom<=r.effectiveDate)
  const basis=salary?.lines.find(l=>l.salaryComponent.id===p.basisComponentId)
  if(!salary||!basis) throw new ORPCError('CONFLICT',{message:'The encashment salary basis is missing on the effective date'})
  const amount=Math.round(basis.monthlyAmount/p.monthlyDays.toNumber()*r.days.toNumber()*100)/100
  if(!Number.isFinite(amount)||amount<=0||amount>=10_000_000_000) throw new ORPCError('CONFLICT',{message:'The policy produces an invalid encashment amount. Review the salary basis and divisor.'})
  await balancesRepository.addEntries([{employeeId:r.employeeId,leaveTypeId:r.leaveTypeId,kind:'ENCASHMENT',days:-r.days.toNumber(),effectiveDate:r.effectiveDate,encashmentId:r.id,note:'Approved leave encashment'}],actorId,tx)
  await repository.update(r.id,{amount,currency:salary.currency,approvedAt:new Date(),approvedById:actorId},actorId,tx)
 },revision:{snapshot:async(id,tx)=>{const r=(await repository.findByApproval(id,tx))!;return{leaveTypeId:r.leaveTypeId,days:r.days.toNumber(),effectiveDate:r.effectiveDate,reason:r.reason,policyVersion:r.policy.version}},correct:async(id,viewer,input,tx)=>{
  const r=(await repository.findByApproval(id,tx))!;if(r.employeeId!==viewer.employeeId) throw new ORPCError('FORBIDDEN');await applicationsRepository.lockEmployee(r.employeeId,tx)
  const v=requestInput.parse(input);const {type,p}=await check(r.employeeId,v,r.id,tx)
  await repository.update(r.id,{days:v.days,leaveTypeId:v.leaveTypeId,effectiveDate:v.effectiveDate,reason:v.reason,policyId:p.id},viewer.employeeId,tx);return summary(v,type.code)
 }},
})

// Of these people, who has approved pay a pay run has not paid (paid outside HRMS, 2026-12-31) - the payroll service chose them
export async function notPaidFor(employeeIds:number[]) {return new Set((await repository.notPaid(employeeIds)).map(r=>r.employeeId))}
