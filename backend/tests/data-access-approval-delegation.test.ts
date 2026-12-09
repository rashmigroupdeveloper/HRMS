import ExcelJS from 'exceljs'
import { beforeAll, afterAll, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import { separationsService } from '#modules/separations'
import * as delegations from '../src/modules/approvals/delegations/delegations.service.js'
import * as chains from '../src/modules/approvals/chains/chains.service.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { row, userWith } from './helpers/users.js'
import { today } from '#shared/utils/dates'
let companyId:number,otherCompany:number,plantId:number
let owner:Awaited<ReturnType<typeof createEmployee>>,target:typeof owner,third:typeof owner
const by={createdById:0,updatedById:0}
const day=(offset:number)=>{const d=today();d.setUTCDate(d.getUTCDate()+offset);return d}
beforeAll(async()=>{
 companyId=(await createCompany()).id;otherCompany=(await createCompany()).id;plantId=(await createPlant(companyId)).id
 owner=await createEmployee({companyId,plantId});target=await createEmployee({companyId,plantId});third=await createEmployee({companyId,plantId})
 for(const e of [owner,target,third])await giveLogin(e.id,[])
 const hrRole=await createRole({EXIT_MANAGEMENT:'WRITE'})
 await prisma.approvalChain.create({data:{kind:'SEPARATION',companyId,...by,steps:{create:[{stepNo:1,approverType:'REPORTING_MANAGER',allowDelegation:true,...by},{stepNo:2,approverType:'HOD',...by},{stepNo:3,approverType:'ROLE',roleId:hrRole.id,...by}]}},select:{id:true}})
})
afterAll(()=>prisma.$disconnect())
const own=()=>userWith(owner,[]),delegate=()=>userWith(target,[])
async function pending(){const e=await createEmployee({companyId,plantId});await prisma.employee.update({where:{id:e.id},data:{reportingManagerId:owner.id,noticeMonthsProbation:0,...by}});const request=await separationsService.submit(userWith(e,[]),{requestedLwd:day(10),reason:'Synthetic delegation approval check'});return request.approvalRequestId!}
async function schedule(){return delegations.save(own(),{companyId,toEmployeeCode:target.employeeCode,fromDate:day(0),toDate:day(2)})}
it('delegates opted-in new and waiting named steps and records actual actor plus original authority',async()=>{
 const before=await pending(),authority=await schedule(),after=await pending()
 const list=await approvalsService.listToDecide(delegate());expect(list.map(r=>r.id)).toEqual(expect.arrayContaining([before,after]))
 expect((await approvalsService.getRequest(own(),before)).canDecide).toBe(false)
 const view=await approvalsService.getRequest(delegate(),before);expect(view.canDecide).toBe(true);expect(view.steps[0]?.delegatedFrom?.employeeCode).toBe(owner.employeeCode)
 await approvalsService.decide(delegate(),{id:before,approve:true})
 const step=await prisma.approvalRequestStep.findFirstOrThrow({where:{requestId:before,stepNo:1},select:{decidedById:true,delegatedFromId:true,delegationId:true}})
 expect(step).toEqual({decidedById:target.id,delegatedFromId:owner.id,delegationId:authority.id})
 await delegations.revoke(own(),authority.id)
 expect((await approvalsService.getRequest(delegate(),before)).canDecide).toBe(false)
 await expect(approvalsService.getRequest(delegate(),after)).rejects.toMatchObject({code:'NOT_FOUND'})
 expect((await approvalsService.getRequest(own(),after)).canDecide).toBe(true)
 await approvalsService.decide(own(),{id:after,approve:false,comment:'Synthetic cleanup rejection'})
})
it('enforces company scope, own ESS actions, colleague eligibility and one live window',async()=>{
 await expect(delegations.save({...own(),activeRoleId:123},{companyId,toEmployeeCode:target.employeeCode,fromDate:day(0),toDate:day(2)})).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(delegations.save(own(),{companyId,toEmployeeCode:owner.employeeCode,fromDate:day(0),toDate:day(2)})).rejects.toMatchObject({code:'BAD_REQUEST'})
 await expect(delegations.save(own(),{companyId:otherCompany,toEmployeeCode:target.employeeCode,fromDate:day(0),toDate:day(2)})).rejects.toMatchObject({code:'BAD_REQUEST'})
 const authority=await schedule()
 await expect(schedule()).rejects.toMatchObject({code:'CONFLICT'})
 await expect(delegations.revoke(delegate(),authority.id)).rejects.toMatchObject({code:'NOT_FOUND'})
 const outsider={...userWith(third,[{access:{APPROVAL_CHAINS:'WRITE'},rows:[row(otherCompany,null,null)]}]),activeRoleId:999}
 expect((await delegations.list(outsider,{page:1})).total).toBe(0)
 const exported=await delegations.exportDelegations(outsider,{page:1}),book=new ExcelJS.Workbook();await book.xlsx.load(await exported.arrayBuffer());expect(book.worksheets[0]!.rowCount).toBe(1)
 await expect(delegations.revoke(outsider,authority.id)).rejects.toMatchObject({code:'NOT_FOUND'})
 const partial={...userWith(third,[{access:{APPROVAL_CHAINS:'WRITE'},rows:[row(companyId,plantId,null)]}]),activeRoleId:998}
 expect((await delegations.list(partial,{page:1})).total).toBe(0)
 await expect(delegations.revoke(partial,authority.id)).rejects.toMatchObject({code:'FORBIDDEN'})
 const reader={...userWith(third,[{access:{APPROVAL_CHAINS:'READ'},rows:[row(companyId,null,null)]}]),activeRoleId:997}
 expect((await delegations.list(reader,{page:1})).items.some(d=>d.id===authority.id)).toBe(true)
 await expect(delegations.revoke(reader,authority.id)).rejects.toMatchObject({code:'FORBIDDEN'})
 await delegations.revoke(own(),authority.id)
})
it('does not forward again, widen confidential steps or allow self-approval; expiry and unavailable login restore owner',async()=>{
 const authority=await schedule(),next=await delegations.save(delegate(),{companyId,toEmployeeCode:third.employeeCode,fromDate:day(0),toDate:day(2)}),request=await pending()
 await expect(approvalsService.getRequest(userWith(third,[]),request)).rejects.toMatchObject({code:'NOT_FOUND'})
 // with a role active the delegated named step shows, but is decided in Employee self-service only (the user, 2026-12-09)
 expect(await approvalsService.getRequest({...delegate(),activeRoleId:123},request)).toMatchObject({canDecide:false,decideInSelfService:true})
 const subject=await approvalsService.getRequest(own(),request)
 await prisma.employee.update({where:{employeeCode:subject.employee!.employeeCode},data:{reportingManagerId:third.id,...by}})
 await expect(approvalsService.getRequest(delegate(),request)).rejects.toMatchObject({code:'NOT_FOUND'})
 expect((await approvalsService.getRequest(own(),request)).canDecide).toBe(false)
 await prisma.employee.update({where:{employeeCode:subject.employee!.employeeCode},data:{reportingManagerId:owner.id,...by}})
 await prisma.employee.update({where:{id:target.id},data:{reportingManagerId:owner.id,noticeMonthsProbation:0,...by}})
 const selfRequest=await separationsService.submit(delegate(),{requestedLwd:day(10),reason:'Synthetic self approval prevention'})
 expect((await approvalsService.getRequest(delegate(),selfRequest.approvalRequestId!)).canDecide).toBe(false)
 expect((await approvalsService.getRequest(own(),selfRequest.approvalRequestId!)).canDecide).toBe(true)
 await approvalsService.decide(own(),{id:selfRequest.approvalRequestId!,approve:false,comment:'Synthetic cleanup rejection'})
 await prisma.userAccount.update({where:{employeeId:target.id},data:{disabledAt:new Date(),disabledById:0,disabledReason:'Synthetic login pause',...by}})
 expect((await approvalsService.getRequest(own(),request)).canDecide).toBe(true)
 await prisma.userAccount.update({where:{employeeId:target.id},data:{disabledAt:null,disabledById:null,disabledReason:null,...by}})
 await prisma.approvalRequestStep.updateMany({where:{requestId:request},data:{seesConfidential:true}})
 await expect(approvalsService.getRequest(delegate(),request)).rejects.toMatchObject({code:'NOT_FOUND'})
 expect((await approvalsService.getRequest(own(),request)).canDecide).toBe(true)
 await prisma.approvalRequestStep.updateMany({where:{requestId:request},data:{seesConfidential:false}})
 await prisma.approvalDelegation.update({where:{id:authority.id},data:{fromDate:day(-2),toDate:day(-1),...by}})
 expect((await approvalsService.getRequest(own(),request)).canDecide).toBe(true)
 const replacement=await schedule();expect(replacement.id).not.toBe(authority.id)
 await delegations.revoke(own(),replacement.id);await delegations.revoke(delegate(),next.id)
 await approvalsService.decide(own(),{id:request,approve:false,comment:'Synthetic cleanup rejection'})
})
it('blocks delegation on role/confidential steps and keeps merged opt-in conservative',async()=>{
 const admin={...userWith(third,[{access:{APPROVAL_CHAINS:'WRITE'},rows:[row(companyId,null,null)]}]),activeRoleId:999}
 await expect(chains.saveChain(admin,{kind:'SEPARATION',companyId,isActive:true,steps:[{approverType:'REPORTING_MANAGER',allowDelegation:true,seesConfidential:true,onBreach:'WAIT'}]})).rejects.toMatchObject({code:'BAD_REQUEST'})
 const common={approverType:'REPORTING_MANAGER' as const,roleId:null,roleName:null,accessArea:null,approverId:null,seesConfidential:false,slaHours:null,onBreach:'WAIT' as const,escalateRoleId:null,escalateRoleName:null}
 expect(chains.mergeChains([[{...common,allowDelegation:true}],[{...common,allowDelegation:false}]])[0]?.allowDelegation).toBe(false)
})
it('serializes revocation and decision without reopening or overwriting the approval',async()=>{
 const authority=await schedule(),request=await pending()
 const [decision]=await Promise.allSettled([approvalsService.decide(delegate(),{id:request,approve:true}),delegations.revoke(own(),authority.id)])
 const state=await approvalsService.getRequest(own(),request)
 if(decision.status==='fulfilled'){expect(state.status).toBe('PENDING');expect(state.steps[0]?.status).toBe('APPROVED');expect(state.steps[0]?.delegatedFrom?.employeeCode).toBe(owner.employeeCode)}
 else{expect(state.status).toBe('PENDING');expect(state.canDecide).toBe(true);await approvalsService.decide(own(),{id:request,approve:false,comment:'Synthetic cleanup rejection'})}
})
