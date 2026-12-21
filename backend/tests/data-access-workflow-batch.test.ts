import * as calculationRepository from '../src/modules/payroll/calculation/calculation.repository.js'
import {compOffToExpire} from '../src/modules/leave/balances/balances.service.js'
import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest'
import {EvaluationCriterion,prisma,SYSTEM_ACTOR} from '#core/db/prisma'
import {decrypt} from '#core/crypto/encryption'
import {today} from '#shared/utils/dates'
import {addDays} from '#shared/utils/time'
import {approvalsService} from '#modules/approvals'
import {attendanceService} from '#modules/attendance'
import {employeesService} from '#modules/employees'
import {overtimeService} from '#modules/overtime'
import {leaveBenefitsService} from '#modules/leave'
import {probationReviewsService} from '#modules/probation-reviews'
import {letterTemplatesService} from '#modules/letter-templates'
import {salaryComponentsService} from '#modules/organization'
import * as chainsService from '../src/modules/approvals/chains/chains.service.js'
import * as typesService from '../src/modules/leave/types/types.service.js'
import * as balancesRepository from '../src/modules/leave/balances/balances.repository.js'
import * as overtimeSchema from '../src/modules/overtime/overtime.schema.js'
import * as benefitsSchema from '../src/modules/leave/benefits/benefits.schema.js'
import {createCompany,createEmployee,createPlant} from './helpers/organization.js'
import {createRole,giveLogin} from './helpers/approvals.js'
import {row,userWith} from './helpers/users.js'
const by={createdById:0,updatedById:0},tag=Math.random().toString(36).slice(2,7)
type Viewer=ReturnType<typeof userWith>
describe('approved workflow batch: scope, revisions and single money/leave outcomes',()=>{
 let companyId:number,plantId:number,basisId:number,earningId:number,typeId:number,hr:Viewer,reviewer:Viewer,manager:Viewer,outside:Viewer,templateId:number
 async function employee(){const e=await createEmployee({companyId,plantId});await prisma.employee.update({where:{id:e.id},data:{reportingManagerId:manager.employeeId,...by}});await prisma.$transaction(tx=>employeesService.saveSalary(e.id,{salaryStructureId:null,effectiveFrom:new Date('2026-01-01'),annualCtc:120000,performancePayAnnual:null,currency:'INR',reason:'JOINING',jobChangeRequestId:null,approvedAt:null,approvedById:null,lines:[{salaryComponentId:basisId,monthlyAmount:10000}]},false,0,tx));return e}
 const otPolicy=()=>({companyId,expectedVersion:0,effectiveFrom:new Date('2026-01-01'),isEnabled:true,employmentTypes:['PERMANENT' as const],workforceCategories:['WHITE_COLLAR' as const],minimumMinutes:30,roundingMinutes:15,maximumMinutes:180,decisionHours:24,onBreach:'WAIT' as const,allowPay:true,allowCompOff:false,basisComponentId:basisId,monthlyHours:200,multiplier:2,earningComponentId:earningId,minutesPerDay:null,expiryDays:null})
 beforeAll(async()=>{
  companyId=(await createCompany()).id;plantId=(await createPlant(companyId)).id
  const m=await createEmployee({companyId,plantId});await giveLogin(m.id,[]);manager=userWith(m,[])
  const h=await createEmployee({companyId,plantId});hr=userWith(h,[{access:{PROBATION_REVIEWS:'WRITE',OVERTIME:'WRITE',LEAVE_ENCASHMENT:'WRITE',LEAVE:'WRITE',SALARY:'WRITE',EMPLOYEES:'WRITE',APPROVAL_CHAINS:'WRITE'},rows:[row(companyId,null,null)]}])
  const otherCompany=(await createCompany()).id;outside=userWith(h,[{access:{PROBATION_REVIEWS:'WRITE',OVERTIME:'WRITE',LEAVE_ENCASHMENT:'WRITE'},rows:[row(otherCompany,null,null)]}]);outside.activeRoleId=1
  const r=await createEmployee({companyId,plantId}),role=await createRole();await giveLogin(r.id,[{roleId:role.id,companyId}]);reviewer={...userWith(r,[]),activeRoleId:role.id}
  for(const kind of ['OVERTIME','LEAVE_ENCASHMENT','PROBATION_REVIEW'] as const) await chainsService.saveChain(hr,{kind,companyId,steps:[{approverType:'ROLE',roleId:role.id,seesConfidential:true}]})
  basisId=(await salaryComponentsService.createSalaryComponent({name:`Workflow basis ${tag}`,kind:'EARNING',displayOrder:1,enteredMonthly:false},SYSTEM_ACTOR)).id
  earningId=(await salaryComponentsService.createSalaryComponent({name:`Workflow variable ${tag}`,kind:'EARNING',displayOrder:2,enteredMonthly:true},SYSTEM_ACTOR)).id
  typeId=(await typesService.createType(userWith(h,[],{isSuperAdmin:true}),{code:`W${tag}`.toUpperCase(),name:`Workflow leave ${tag}`,isPaid:true,creditPerMonth:0,creditAfterMonths:0,maxCarryForward:null,maxPerRequest:null,allowHalfDay:true,countsOffDays:false,genders:[],employmentTypes:[]})).id
  const template=await letterTemplatesService.createTemplate({name:`Workflow confirmation ${tag}`,kind:'CONFIRMATION_LETTER',body:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Confirmation of employment.'}]}]}},0);templateId=template.id
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/a9sAAAAASUVORK5CYII=','base64')
  for(const part of ['HEADER','FOOTER','SIGNATURE'] as const) await letterTemplatesService.uploadImage({id:templateId,part,file:new File([png],`${part}.png`,{type:'image/png'})},0)
 })
 afterAll(()=>prisma.$disconnect())
 it('requires explicit policies; outside-company and partial-company controls cannot configure them',async()=>{
  expect(overtimeSchema.policyInput.safeParse({companyId,isEnabled:true}).success).toBe(false)
  expect(benefitsSchema.policyInput.safeParse({companyId,isEnabled:true}).success).toBe(false)
  await expect(overtimeService.policy(outside,companyId)).rejects.toMatchObject({code:'NOT_FOUND'})
  await expect(overtimeService.savePolicy(outside,otPolicy())).rejects.toMatchObject({code:'FORBIDDEN'})
  const partial=userWith({id:hr.employeeId,employeeCode:hr.employeeCode},[{access:{OVERTIME:'WRITE'},rows:[row(companyId,plantId,null)]}])
  await expect(overtimeService.savePolicy(partial,otPolicy())).rejects.toMatchObject({code:'FORBIDDEN'})
 })
 it('preserves returned rounds, restarts every step, and values overtime only once',async()=>{
  await overtimeService.savePolicy(hr,otPolicy())
  const facts=vi.spyOn(attendanceService,'overtimeFacts').mockResolvedValue({kind:'WORK',workedMinutes:600,plannedMinutes:480,status:'PRESENT'})
  try {
   const e=await employee(),self=userWith(e,[]),workDate=addDays(today(),-2)
   const r=await overtimeService.submit(self,{workDate,minutes:120,outcome:'PAY',reason:'Completed the approved stock count'})
   await expect(approvalsService.sendBack(self,{id:r.approvalRequestId,reason:'Need more detail'})).rejects.toMatchObject({code:'FORBIDDEN'})
   await approvalsService.sendBack(reviewer,{id:r.approvalRequestId,reason:'Explain the stock count task'})
   expect((await approvalsService.getRequest(self,r.approvalRequestId)).status).toBe('SENT_BACK')
   await expect(approvalsService.resubmit(outside,{id:r.approvalRequestId,correction:{}})).rejects.toThrow()
   await approvalsService.resubmit(self,{id:r.approvalRequestId,correction:{workDate,minutes:90,outcome:'PAY',reason:'Counted and reconciled inventory with operations'}})
   const resumed=await approvalsService.getRequest(self,r.approvalRequestId)
   expect(resumed.currentRound).toBe(2);expect(resumed.steps.map(s=>s.status)).toEqual(['SENT_BACK','OPEN'])
   await approvalsService.decide(reviewer,{id:r.approvalRequestId,approve:true})
   expect((await overtimeService.get(self,r.approvalRequestId)).amount).toBe(150)
   await expect(approvalsService.decide(reviewer,{id:r.approvalRequestId,approve:true})).rejects.toMatchObject({code:'CONFLICT'})
   const snapshots=await prisma.approvalSubmission.findMany({where:{requestId:r.approvalRequestId},orderBy:{roundNo:'asc'}})
   expect(snapshots).toHaveLength(2);expect(JSON.parse(decrypt(snapshots[0]!.snapshotEncrypted)).minutes).toBe(120);expect(JSON.parse(decrypt(snapshots[1]!.snapshotEncrypted)).minutes).toBe(90)
   const hidden=await overtimeService.get({...hr,grants:[{access:{OVERTIME:'READ'},rows:[row(companyId,null,null)]}]},r.approvalRequestId)
   expect(hidden.amount).toBeNull()
   expect(await overtimeService.list(outside,{from:workDate,to:today()})).toEqual([])
   await overtimeService.savePolicy(hr,{...otPolicy(),expectedVersion:1,effectiveFrom:today(),isEnabled:false})
   expect((await overtimeService.get(self,r.approvalRequestId)).amount).toBe(150)
   await expect(overtimeService.submit(self,{workDate:addDays(workDate,-1),minutes:60,outcome:'PAY',reason:'Another completed working day'})).rejects.toThrow('off')
  }finally{facts.mockRestore()}
 })
 it('reserves encashment days, debits once on approval, and retains approved pay with policy off',async()=>{
  await leaveBenefitsService.savePolicy(hr,{companyId,leaveTypeId:typeId,expectedVersion:0,effectiveFrom:today(),isEnabled:true,maximumDays:4,retainedDays:2,yearlyDays:6,basisComponentId:basisId,monthlyDays:20,earningComponentId:earningId})
  const e=await employee(),self=userWith(e,[])
  await balancesRepository.addEntries([{employeeId:e.id,leaveTypeId:typeId,kind:'ADJUSTMENT',days:6,effectiveDate:today(),note:'Synthetic opening'}],0)
  const r=await leaveBenefitsService.submit(self,{leaveTypeId:typeId,days:4,effectiveDate:today(),reason:'Annual encashment request for review'})
  await expect(leaveBenefitsService.submit(self,{leaveTypeId:typeId,days:1,effectiveDate:today(),reason:'Another encashment before approval'})).rejects.toThrow('Available')
  await approvalsService.decide(reviewer,{id:r.approvalRequestId,approve:true})
  expect((await leaveBenefitsService.get(self,r.approvalRequestId)).amount).toBe(2000)
  expect((await balancesRepository.sumBalances([e.id])).find(s=>s.leaveTypeId===typeId)?.days).toBe(2)
  expect(await prisma.leaveLedgerEntry.count({where:{encashmentId:r.id}})).toBe(1)
  await expect(approvalsService.decide(reviewer,{id:r.approvalRequestId,approve:true})).rejects.toThrow()
  await leaveBenefitsService.savePolicy(hr,{companyId,leaveTypeId:typeId,expectedVersion:1,effectiveFrom:today(),isEnabled:false,maximumDays:4,retainedDays:2,yearlyDays:6,basisComponentId:basisId,monthlyDays:20,earningComponentId:earningId})
  expect((await leaveBenefitsService.get(self,r.approvalRequestId)).amount).toBe(2000)
 })
 it('requires the manager evaluation and applies confirmation salary and one real letter',async()=>{
  const e=await employee();await prisma.employee.update({where:{id:e.id},data:{probationEndDate:addDays(today(),-1),...by}})
  const r=await probationReviewsService.start(hr,e.employeeCode)
  expect(await probationReviewsService.list(outside,{from:addDays(today(),-5),to:today()})).toEqual([])
  await expect(probationReviewsService.get(outside,{id:r.id})).rejects.toMatchObject({code:'NOT_FOUND'})
  const proposal={id:r.id,outcome:'CONFIRM' as const,notes:'Confirmed after the documented manager evaluation',effectiveFrom:today(),templateId,salary:{annualCtc:132000,performancePayAnnual:null,currency:'INR',lines:[{salaryComponentId:basisId,monthlyAmount:11000}]}}
  await expect(probationReviewsService.propose(hr,proposal)).rejects.toThrow('manager')
  await probationReviewsService.evaluate(manager,{id:r.id,recommendation:'CONFIRM',notes:'Consistent work and successful completion of training',ratings:(Object.keys(EvaluationCriterion) as (keyof typeof EvaluationCriterion)[]).map(criterion=>({criterion,score:8}))})
  const submitted=await probationReviewsService.propose(hr,proposal)
  await approvalsService.decide(reviewer,{id:submitted.approvalRequestId!,approve:true})
  const applied=await probationReviewsService.get(hr,{id:r.id})
  expect(applied.applyError).toBeNull();expect(applied.appliedAt).not.toBeNull();expect(applied.confirmationLetter).not.toBeNull()
  await probationReviewsService.retry(hr,r.id)
  expect(await prisma.employeeLetter.count({where:{probationReviewId:r.id}})).toBe(1)
  expect((await employeesService.listSalaries(e.id))[0]).toMatchObject({annualCtc:132000,reason:'CONFIRMATION'})
  expect((await employeesService.getByCode(e.employeeCode)).confirmationDate).toEqual(today())
 })
 it('reserves each approved benefit for one payroll and reuses that reservation on recalculation',async()=>{
  const ot=await prisma.overtimeEntry.findFirstOrThrow({where:{companyId,approvedAt:{not:null}},select:{id:true,employeeId:true}})
  const run=await prisma.payrollRun.create({data:{companyId,payMonth:new Date('2026-12-01'),attendanceFrom:new Date('2026-11-26'),attendanceTo:new Date('2026-12-25'),...by},select:{id:true}})
  const later=await prisma.payrollRun.create({data:{companyId,payMonth:new Date('2027-01-01'),attendanceFrom:new Date('2026-12-26'),attendanceTo:new Date('2027-01-25'),...by},select:{id:true}})
  const member=await prisma.payrollRunEmployee.create({data:{payrollRunId:run.id,employeeId:ot.employeeId,employeeCode:'SYNTHETIC',...by},select:{id:true,employeeId:true}})
  const second=await prisma.payrollRunEmployee.create({data:{payrollRunId:later.id,employeeId:ot.employeeId,employeeCode:'SYNTHETIC',...by},select:{id:true,employeeId:true}})
  const take=(members:typeof member[])=>prisma.$transaction(tx=>overtimeService.takePayables(companyId,members,today(),hr.employeeId,tx))
  expect((await take([member])).map(r=>r.amount)).toEqual([150])
  expect((await take([member])).map(r=>r.amount)).toEqual([150])
  expect(await take([second])).toEqual([])
  await expect(prisma.$transaction(tx=>overtimeService.assertTransferReady(ot.employeeId,companyId,tx))).rejects.toThrow('finalised')
  await prisma.payrollRunEmployee.delete({where:{id:member.id}})
  expect((await take([second])).map(r=>r.amount)).toEqual([150])
  expect((await calculationRepository.listPaySources(later.id))[0]!.inputs).toEqual([])
  expect((await calculationRepository.listHistoricalPaySources(later.id))[0]!.inputs).toEqual([{salaryComponentId:earningId,amount:150,kind:'EARNING'}])
 })
 it('queues each 30/14/7-day reminder and checkpoint in the same transaction, once',async()=>{
  await prisma.employee.update({where:{id:manager.employeeId},data:{workEmail:`reminder-${tag}@example.invalid`,...by}})
  const ids:number[]=[]
  for(const days of [30,14,7]) {const e=await employee();ids.push(e.id);await prisma.employee.update({where:{id:e.id},data:{probationEndDate:addDays(today(),days),...by}})}
  await probationReviewsService.remind(ids)
  const rows=await prisma.probationReview.findMany({where:{employeeId:{in:ids}},select:{employeeId:true,reminder30QueuedAt:true,reminder14QueuedAt:true,reminder7QueuedAt:true}})
  expect(rows.find(r=>r.employeeId===ids[0])?.reminder30QueuedAt).not.toBeNull()
  expect(rows.find(r=>r.employeeId===ids[1])?.reminder14QueuedAt).not.toBeNull()
  expect(rows.find(r=>r.employeeId===ids[2])?.reminder7QueuedAt).not.toBeNull()
  const count=await prisma.mailRetry.count({where:{recipient:{contains:`reminder-${tag}@example.invalid`}}})
  expect(count).toBe(3)
  await probationReviewsService.remind(ids)
  expect(await prisma.mailRetry.count({where:{recipient:{contains:`reminder-${tag}@example.invalid`}}})).toBe(count)
 })

 it('preserves a comp-off credit expiry across paired company-transfer provenance rows',()=>{
  const earned=addDays(today(),-20),expiry=addDays(today(),-1)
  const rows=[{kind:'COMP_OFF',days:1,effectiveDate:earned,expiresOn:expiry,applicationId:null},{kind:'TRANSFER_OUT',days:-1,effectiveDate:addDays(today(),-5),expiresOn:null,applicationId:null},{kind:'TRANSFER_IN',days:1,effectiveDate:addDays(today(),-5),expiresOn:null,applicationId:null}]
  expect(compOffToExpire(rows,today())).toBe(1)
 })

})
