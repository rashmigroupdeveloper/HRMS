import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '#core/db/prisma'
import { today } from '#shared/utils/dates'
import { addDays } from '#shared/utils/time'
import { assetsService } from '#modules/assets'
import { approvalsService } from '#modules/approvals'
import { employeeLettersService } from '#modules/employee-letters'
import { accountsService } from '#modules/accounts'
import { newSessionToken, hashSessionToken } from '#core/auth/session'
import * as exits from '../src/modules/separations/separations.service.js'
import * as interviews from '../src/modules/separations/interviews/interviews.service.js'
import * as settlements from '../src/modules/payroll/settlements/settlements.service.js'
import * as chains from '../src/modules/approvals/chains/chains.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { row, userWith } from './helpers/users.js'
const by={createdById:0,updatedById:0},tag=Math.random().toString(36).slice(2,8).toUpperCase()
type Viewer=ReturnType<typeof userWith>
describe('exit phases, custody integrity and private feedback',()=>{
 let companyId:number,plantId:number,outsideId:number,categoryId:number,hr:Viewer,itOwner:Viewer,admin:Viewer,finance:Viewer,reviewer:Viewer,manager:Viewer,hod:Viewer
 async function staff(access:NonNullable<Parameters<typeof createRole>[0]>){const p=await createEmployee({companyId,plantId}),role=await createRole(access);const account=await giveLogin(p.id,[{roleId:role.id,companyId}]);return {...userWith(p,[{access,rows:[row(companyId,null,null)]}]),accountId:account.id,activeRoleId:role.id}}
 async function person(){const p=await createEmployee({companyId,plantId});await giveLogin(p.id,[]);await prisma.employee.update({where:{id:p.id},data:{noticeMonthsProbation:'0M',reportingManagerId:manager.employeeId,...by}});const found=await prisma.employee.findUniqueOrThrow({where:{id:p.id},select:{hodPostId:true}});if(!await prisma.hodAppointment.findFirst({where:{postId:found.hodPostId!},select:{id:true}}))await prisma.hodAppointment.create({data:{postId:found.hodPostId!,employeeId:hod.employeeId,startsAt:new Date(Date.now()-86400000),...by}});return p}
 async function asset(){return assetsService.save(itOwner,{companyId,plantId,categoryId,assetTag:`UNIT-${tag}-${Math.random().toString(36).slice(2,8)}`,serialNumber:'SN-'+tag+'-'+Math.random(),brand:'Dell',model:'Latitude test fixture',description:null,purchasedOn:null,warrantyUntil:null,condition:'GOOD'})}
 async function terminate(p:Awaited<ReturnType<typeof person>>){return exits.terminate(hr,{employeeCode:p.employeeCode,requestedLwd:addDays(today(),1),reason:'Documented synthetic HR termination for workflow testing'})}
 async function sign(recordId:number,stage:'IT'|'ADMIN'|'FINANCE',actor:Viewer){const r=await exits.getCase(hr,recordId),c=r.clearances.find(c=>c.stage===stage)!;expect(c.approvalRequestId).toBeTruthy();await approvalsService.decide(actor,{id:c.approvalRequestId!,approve:true})}
 beforeAll(async()=>{
  companyId=(await createCompany()).id;plantId=(await createPlant(companyId)).id;outsideId=(await createCompany()).id
  hr=await staff({EMPLOYEES:'WRITE',EMPLOYEE_DOCUMENTS:'WRITE',EXIT_MANAGEMENT:'WRITE',EXIT_TERMINATIONS:'WRITE',APPROVAL_CHAINS:'WRITE',EXIT_INTERVIEWS:'WRITE'});itOwner=await staff({ASSETS:'WRITE',EXIT_CLEARANCE:'WRITE'});admin=await staff({EXIT_CLEARANCE:'WRITE'});finance=await staff({EXIT_CLEARANCE:'WRITE'});reviewer=await staff({EXIT_INTERVIEWS:'WRITE'})
  const m=await createEmployee({companyId,plantId});await giveLogin(m.id,[]);manager=userWith(m,[]);const h=await createEmployee({companyId,plantId});await giveLogin(h.id,[]);hod=userWith(h,[])
  await exits.savePolicy(hr,{companyId,updatedAt:null,hrFinaliserRoleId:hr.activeRoleId,terminationApprovalRequired:false,interviewEnabled:true,interviewReviewerRoleId:reviewer.activeRoleId,rules:[{label:'Equipment return',stage:'IT',roleId:itOwner.activeRoleId!,isRequired:true,isActive:true},{label:'Facilities and handover',stage:'ADMIN',roleId:admin.activeRoleId!,isRequired:true,isActive:true},{label:'Finance clearance',stage:'FINANCE',roleId:finance.activeRoleId!,isRequired:true,isActive:true}]})
  await interviews.saveQuestion(hr,{companyId,code:'REASON',prompt:'What influenced your decision to leave?',answerKind:'TEXT',options:[],minRating:null,maxRating:null,isRequired:true,displayOrder:0,isActive:true})
  categoryId=(await assetsService.saveCategory(itOwner,{companyId,code:`LAPTOP-${tag}`,name:'Laptops',managingRoleId:itOwner.activeRoleId!,returnRequired:true,clearanceStage:'IT',acknowledgementRequired:true,isActive:true})).id
  for(const kind of ['SEPARATION','NOTICE_WAIVER'] as const)await chains.saveChain(hr,{companyId,kind,steps:kind==='SEPARATION'?[{approverType:'REPORTING_MANAGER',seesConfidential:false},{approverType:'HOD',seesConfidential:false},{approverType:'ROLE',roleId:hr.activeRoleId,seesConfidential:false}]:[{approverType:'ROLE',roleId:hr.activeRoleId,seesConfidential:false}]})
 })
 afterAll(()=>prisma.$disconnect())
 it('enforces stock scope, category authority, one holder and real return conditions',async()=>{
  const a=await asset(),p=await person(),other=userWith(p,[{access:{ASSETS:'WRITE'},rows:[row(outsideId,null,null)]}]);other.activeRoleId=itOwner.activeRoleId
  expect((await assetsService.list(other,{view:'ALL',page:1})).total).toBe(0)
  await expect(assetsService.get(other,a.id)).rejects.toMatchObject({code:'NOT_FOUND'})
  const wrongRole={...itOwner,activeRoleId:hr.activeRoleId};await expect(assetsService.issue(wrongRole,{id:a.id,employeeCode:p.employeeCode})).rejects.toMatchObject({code:'FORBIDDEN'})
  const attempts=await Promise.allSettled([assetsService.issue(itOwner,{id:a.id,employeeCode:p.employeeCode}),assetsService.issue(itOwner,{id:a.id,employeeCode:p.employeeCode})]);expect(attempts.filter(x=>x.status==='fulfilled')).toHaveLength(1)
  const holder=userWith(p,[])
  expect((await assetsService.own(holder)).find(x=>x.asset.id===a.id)?.asset.serialNumber).toMatch(/^SN-/)
  expect((await assetsService.own(userWith(await person(),[]))).some(x=>x.asset.id===a.id)).toBe(false)
  let current=await assetsService.get(itOwner,a.id);const assignment=current.holder!.assignmentId
  await assetsService.recordReturn(itOwner,{id:assignment,condition:'MISSING',note:'The holder did not bring the equipment back'})
  current=await assetsService.get(itOwner,a.id);expect(current.availability).toBe('LOST');expect(current.holder?.assignmentId).toBe(assignment)
  await expect(assetsService.logMaintenance(itOwner,{id:a.id,kind:'INCIDENT',description:'Cannot pretend the missing unit is at the repair desk',scheduledFor:null})).rejects.toMatchObject({code:'CONFLICT'})
  await assetsService.recordReturn(itOwner,{id:assignment,condition:'DAMAGED',note:'Physically received with a broken screen'})
  current=await assetsService.get(itOwner,a.id);expect(current.availability).toBe('REPAIR');expect(current.holder).toBeNull()
  expect((await assetsService.own(holder)).find(x=>x.asset.id===a.id)?.asset).toMatchObject({serialNumber:null,condition:null,warrantyUntil:null})
  const damage=current.maintenance.find(m=>m.kind==='DAMAGE'&&!m.resolvedAt)!
  await assetsService.resolveMaintenance(itOwner,{id:damage.id,resolution:'Screen replaced and tested',cost:150,currency:'AED',outcome:'IN_SERVICE'})
  expect((await assetsService.get(itOwner,a.id)).availability).toBe('STOCK')
  expect((await assetsService.exportRegister(other,{view:'ALL',page:1})).size).toBeGreaterThan(100)
 })
 it('keeps approvals, ordered clearance and payroll handoff distinct; feedback drafts stay private',async()=>{
  const p=await person(),self=userWith(p,[]),a=await asset();await assetsService.issue(itOwner,{id:a.id,employeeCode:p.employeeCode})
  const r=await terminate(p);expect(r.state).toBe('APPROVED');expect(r.phase).toBe('CLEARANCE');expect(r.finalisedAt).toBeNull();expect((await exits.getCase(self,r.id)).clearances.some(c=>c.canOpenReview)).toBe(false);expect((await exits.clearance(finance,r.id)).canResolveFinance).toBe(false)
  expect(await prisma.employee.findUnique({where:{id:p.id},select:{status:true,dateOfLeaving:true}})).toMatchObject({status:'ON_NOTICE',dateOfLeaving:r.approvedLwd})
  expect(r.clearances.find(c=>c.stage==='ADMIN')?.approvalRequestId).toBeNull()
  await expect(sign(r.id,'IT',itOwner)).rejects.toThrow('equipment')
  const own=await interviews.get(self,r.id);expect(own.answers).toEqual({})
  await interviews.saveResponse(self,{id:r.id,answers:{REASON:'PRIVATE draft: changed career direction'},submit:false})
  expect((await interviews.get(reviewer,r.id)).answers).toEqual({})
  await expect(interviews.get(hr,r.id)).rejects.toMatchObject({code:'NOT_FOUND'})
  await expect(interviews.get(itOwner,r.id)).rejects.toMatchObject({code:'NOT_FOUND'})
  await interviews.saveResponse(self,{id:r.id,answers:{REASON:'A new role fits my long term plans'},submit:true})
  expect((await interviews.get(reviewer,r.id)).answers.REASON).toContain('new role')
  await expect(interviews.saveResponse(self,{id:r.id,answers:{REASON:'Changed'},submit:false})).rejects.toMatchObject({code:'CONFLICT'})
  const custody=(await exits.clearance(itOwner,r.id)).items[0]!
  await assetsService.recordReturn(itOwner,{id:custody.assignmentId,condition:'MISSING',note:'Equipment was not received after the documented recovery request'})
  await exits.referAsset(itOwner,{id:r.id,assignmentId:custody.assignmentId,note:'Equipment is missing; referred for a documented recovery decision',proposedAmount:300,currency:'AED'})
  await sign(r.id,'IT',itOwner);await sign(r.id,'ADMIN',admin)
  await expect(sign(r.id,'FINANCE',finance)).rejects.toThrow('Resolve each')
  const recovery=(await exits.clearance(finance,r.id)).resolutions[0]!
  await expect(exits.resolveFinance(itOwner,{id:r.id,resolutionId:recovery.id,outcome:'WAIVED',amount:null,currency:null,note:'Unauthorised financial waiver attempt'})).rejects.toMatchObject({code:'FORBIDDEN'})
  await exits.resolveFinance(finance,{id:r.id,resolutionId:recovery.id,outcome:'RECOVERY_ACCEPTED',amount:250,currency:'AED',note:'Accepted assessed recovery, with collection handled separately'})
  expect((await assetsService.get(itOwner,a.id)).availability).toBe('LOST');expect((await assetsService.get(itOwner,a.id)).holder).toBeNull()
  await sign(r.id,'FINANCE',finance);expect((await exits.getCase(hr,r.id)).phase).toBe('POST_CLEARANCE')
  await expect(employeeLettersService.previewLetter({employeeCode:p.employeeCode,kind:'RELIEVING_LETTER',templateId:999999,lastWorkingDay:r.approvedLwd!},hr)).rejects.toThrow('HR finalisation')
  await expect(exits.finalise(hr,{id:r.id,note:'Attempting administrative closure before LWD'})).rejects.toThrow('last working day')
  await expect(prisma.$transaction(tx=>settlements.enforceExitClearance(p.id,r.approvedLwd!,999999,hr.employeeId,tx))).rejects.toThrow('HR finalisation')
  const clock=addDays(r.approvedLwd!,1);vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date(clock.getTime()+12*3600000))
  try{await exits.closeAccessForCase(r.id);await exits.finalise(hr,{id:r.id,note:'All required responsibilities reviewed; payroll settlement remains separate'});expect((await exits.getCase(hr,r.id))).toMatchObject({phase:'CLOSED',settlement:{status:'NOT_PREPARED'}})
    await expect(employeeLettersService.previewLetter({employeeCode:p.employeeCode,kind:'RELIEVING_LETTER',templateId:999999,lastWorkingDay:addDays(r.approvedLwd!,1)},hr)).rejects.toThrow('approved last working day')
    const run=await prisma.payrollRun.create({data:{companyId,kind:'SETTLEMENT',payMonth:new Date(Date.UTC(clock.getUTCFullYear(),clock.getUTCMonth(),1)),attendanceFrom:addDays(r.approvedLwd!,-20),attendanceTo:r.approvedLwd!,...by},select:{id:true}})
    await prisma.payrollSettlement.create({data:{payrollRunId:run.id,employeeId:p.id,leavingDate:r.approvedLwd!,...by}})
    await prisma.$transaction(tx=>settlements.enforceExitClearance(p.id,r.approvedLwd!,run.id,hr.employeeId,tx))
    expect(await prisma.payrollSettlement.findUnique({where:{payrollRunId:run.id},select:{clearedById:true,noticeDaysShort:true}})).toEqual({clearedById:hr.employeeId,noticeDaysShort:null})
    expect((await exits.getCase(hr,r.id)).settlement.status).toBe('DRAFT')
    await settlements.removeSettlement({...hr,access:{...hr.access,PAYROLL:'WRITE'},grants:[{access:{PAYROLL:'WRITE'},rows:[row(companyId,null,null)]}]},{runId:run.id})
    expect(await prisma.separationCase.findUnique({where:{id:r.id},select:{settlementRunId:true}})).toEqual({settlementRunId:null})}finally{vi.useRealTimers()}
  await assetsService.recover(itOwner,{id:a.id,condition:'GOOD',note:'Unit later found, physically received and inspected'})
  expect((await assetsService.get(itOwner,a.id)).availability).toBe('STOCK')
 })
 it('reopens signed facts when custody changes and prevents out of order signatures',async()=>{
  const p=await person(),r=await terminate(p);await sign(r.id,'IT',itOwner);await sign(r.id,'ADMIN',admin)
  const oldFinance=(await exits.getCase(hr,r.id)).clearances.find(c=>c.stage==='FINANCE')!.approvalRequestId!
  const a=await asset();await assetsService.issue(itOwner,{id:a.id,employeeCode:p.employeeCode})
  expect((await exits.getCase(hr,r.id)).clearances.every(c=>c.state==='PENDING')).toBe(true)
  await expect(approvalsService.decide(finance,{id:oldFinance,approve:true})).rejects.toMatchObject({code:'FORBIDDEN'})
  expect((await approvalsService.getRequest(itOwner,(await exits.getCase(hr,r.id)).clearances.find(c=>c.stage==='IT')!.approvalRequestId!)).currentRound).toBe(2)
 })
 it('uses the full manager → HOD → HR chain and rejects stale or partial-company policy changes atomically',async()=>{
  const p=await person(),self=userWith(p,[]),r=await exits.submit(self,{requestedLwd:addDays(today(),10),reason:'Moving to a role outside the organisation'})
  await expect(approvalsService.decide(hr,{id:r.approvalRequestId!,approve:true})).rejects.toMatchObject({code:'FORBIDDEN'})
  await approvalsService.sendBack(manager,{id:r.approvalRequestId!,reason:'Please confirm the requested working day'})
  await approvalsService.resubmit(self,{id:r.approvalRequestId!,correction:{requestedLwd:addDays(today(),12),reason:'Confirmed the working day and handover plan'}})
  await approvalsService.decide(manager,{id:r.approvalRequestId!,approve:true});await approvalsService.decide(hod,{id:r.approvalRequestId!,approve:true});await approvalsService.decide(hr,{id:r.approvalRequestId!,approve:true})
  expect((await exits.getCase(hr,r.id)).state).toBe('APPROVED')
  const policy=await exits.getPolicy(hr,companyId)
  const limited={...hr,grants:[{access:{EXIT_MANAGEMENT:'WRITE' as const},rows:[row(companyId,plantId,null)]}]}
  await expect(exits.savePolicy(limited,{companyId,updatedAt:policy.updatedAt,rules:[]})).rejects.toMatchObject({code:'FORBIDDEN'})
  await expect(exits.savePolicy(hr,{companyId,updatedAt:new Date(0),rules:[]})).rejects.toMatchObject({code:'CONFLICT'})
  expect((await exits.getPolicy(hr,companyId)).rules).toHaveLength(3)
 })
 it('requires separate waiver authority and binds the approved shortfall to the requested date',async()=>{
  const p=await person();await prisma.employee.update({where:{id:p.id},data:{noticeMonthsProbation:'1M',...by}})
  const r=await exits.submit(userWith(p,[]),{requestedLwd:addDays(today(),1),reason:'Requested early release for a documented personal reason'})
  const days=Math.round((exits.noticeEnd(r.filedOn,1).getTime()-r.requestedLwd.getTime())/86400000)
  const a=await createEmployee({companyId,plantId});await giveLogin(a.id,[{roleId:hr.activeRoleId!,companyId}])
  const w=await exits.requestWaiver(hr,{id:r.id,days,reason:'HR recommends waiving the exact recorded shortfall'})
  await expect(approvalsService.decide(hr,{id:w.waiverApprovalRequestId!,approve:true})).rejects.toMatchObject({code:'FORBIDDEN'})
  const approver={...userWith(a,[{access:{EXIT_MANAGEMENT:'WRITE' as const},rows:[row(companyId,null,null)]}]),activeRoleId:hr.activeRoleId}
  expect((await approvalsService.getRequest(approver,w.waiverApprovalRequestId!)).canSendBack).toBe(false)
  await approvalsService.decide(approver,{id:w.waiverApprovalRequestId!,approve:true})
  await approvalsService.decide(manager,{id:r.approvalRequestId!,approve:true});await approvalsService.decide(hod,{id:r.approvalRequestId!,approve:true});await approvalsService.decide(hr,{id:r.approvalRequestId!,approve:true})
  expect((await exits.getCase(hr,r.id))).toMatchObject({state:'APPROVED',waivedNoticeDays:days,waiverAppliedAt:expect.any(Date)})
 })
 it('forces an elapsed-LWD session into retained own access even before the worker runs',async()=>{
  const p=await person(),role=await createRole({ASSETS:'WRITE'}),account=await prisma.userAccount.findUniqueOrThrow({where:{employeeId:p.id},select:{id:true}})
  await prisma.userAccountRole.create({data:{accountId:account.id,roleId:role.id,...by,scopes:{create:{companyId,level:'WRITE',...by}}}})
  await prisma.employee.update({where:{id:p.id},data:{status:'ON_NOTICE',dateOfLeaving:addDays(today(),-1),...by}})
  const token=newSessionToken();await prisma.session.create({data:{accountId:account.id,tokenHash:hashSessionToken(token),expiresAt:new Date(Date.now()+3600000),...by}})
  const user=await accountsService.resolveUser({cookie:`hrms_session=${token}`,'x-hrms-role':String(role.id)})
  expect(user).toMatchObject({isFormerEmployee:true,activeRoleId:null,isSuperAdmin:false,access:{},availableRoles:[]})
 })
})
