import { beforeAll, describe, expect, it } from 'vitest'
import { createdBy, prisma } from '#core/db/prisma'
import { serializeAuditedDecision } from '#core/audit/capture'
import { candidatesService } from '#modules/candidates'
import { costCentersService, designationsService, plantsService, workLocationsService } from '#modules/organization'
import { saveChain } from '../src/modules/approvals/chains/chains.service.js'
import * as positions from '../src/modules/candidates/approved-positions/approved-positions.service.js'
import { createPositionInput } from '../src/modules/candidates/approved-positions/approved-positions.schema.js'
import { approvalView, decideApproval, recruitmentInbox, submitApproval } from '../src/modules/candidates/recruitment-approvals/recruitment-approvals.service.js'
import * as comparison from '../src/modules/candidates/recruitment-approvals/replacement-comparison.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

describe('approved positions linked to onboarding',()=>{
  let company:Awaited<ReturnType<typeof createCompany>>, plant:Awaited<ReturnType<typeof createPlant>>, department:Awaited<ReturnType<typeof createDepartment>>
  let manager:Awaited<ReturnType<typeof createEmployee>>,hod:Awaited<ReturnType<typeof createEmployee>>, old:Awaited<ReturnType<typeof createEmployee>>
  let hr:ReturnType<typeof userWith>, reader:ReturnType<typeof userWith>, hrHead:ReturnType<typeof userWith>, ceo:ReturnType<typeof userWith>
  let input:Parameters<typeof positions.createPosition>[1], designationId:number
  beforeAll(async()=>{
    company=await createCompany();plant=await createPlant(company.id);department=await createDepartment()
    await plantsService.addPlantDepartments(plant.id,[department.id],0)
    const place={companyId:company.id,plantId:plant.id,departmentId:department.id}
    manager=await createEmployee(place);hod=await createEmployee(place);old=await createEmployee(place)
    const recruiter=await createEmployee(place)
    hr=userWith(recruiter,[{access:{ONBOARDING:'WRITE'},rows:[row(company.id,null,null)]}])
    reader=userWith(recruiter,[{access:{ONBOARDING:'READ'},rows:[row(company.id,null,null,'READ')]}])
    const role=await createRole();await giveLogin(manager.id,[{roleId:role.id,companyId:company.id}]);await giveLogin(hod.id,[{roleId:role.id,companyId:company.id}])
    const post=await prisma.plantDepartment.findUniqueOrThrow({where:{plantId_departmentId:{plantId:plant.id,departmentId:department.id}},select:{id:true}})
    await prisma.hodAppointment.create({data:{postId:post.id,employeeId:hod.id,startsAt:new Date('2026-01-01'),...createdBy(0)}})
    const hRole=await createRole(),cRole=await createRole(),h=await createEmployee(place),c=await createEmployee(place)
    await giveLogin(h.id,[{roleId:hRole.id,companyId:company.id}]);await giveLogin(c.id,[{roleId:cRole.id,companyId:company.id}])
    hrHead={...userWith(h,[]),activeRoleId:hRole.id};ceo={...userWith(c,[]),activeRoleId:cRole.id}
    await saveChain(userWith(recruiter,[],{isSuperAdmin:true}),{kind:'HIRING',companyId:company.id,steps:[{approverType:'REPORTING_MANAGER'},{approverType:'HOD'},{approverType:'ROLE',roleId:hRole.id},{approverType:'ROLE',roleId:cRole.id}]})
    designationId=(await designationsService.createDesignation({name:`Executive ${company.code}`},0)).id
    input={title:'Approved executive vacancy',approvalReference:`AP-${company.code}`,approvedOn:new Date('2026-01-01'),...place,managerId:manager.id,hodId:hod.id,designationIds:[designationId],annualCtcMin:600000,annualCtcMax:900000,currency:'INR',openings:1}
    await prisma.employeeSalary.create({data:{employeeId:old.id,effectiveFrom:new Date('2026-01-01'),annualCtc:600000,performancePayAnnual:50000,currency:'INR',reason:'OTHER',...createdBy(0)}})
  })
  const candidateInput=(approvedPositionId:number)=>({approvedPositionId,hiringReason:'NEW_POSITION' as const,firstName:'Synthetic candidate',mobile:'9000000501',personalEmail:'synthetic@demo.example',companyId:company.id,plantId:plant.id,departmentId:department.id,designationId,joiningType:'OVERSEAS' as const,employmentType:'PERMANENT' as const,workforceCategory:'WHITE_COLLAR' as const,annualCtc:720000,performancePayAnnual:60000,proposedJoiningDate:new Date('2099-01-15'),offerValidUntil:new Date('2099-01-10')})
  it('checks legal scope, active masters, appointed HOD and immutable used terms',async()=>{
    const p=await positions.createPosition(hr,input)
    expect(p).toMatchObject({available:1,filled:0,reserved:0,editable:true})
    expect((await positions.listPositions(reader,undefined)).some(x=>x.id===p.id)).toBe(true)
    await expect(positions.updatePosition(reader,{...input,id:p.id,expectedUpdatedAt:p.updatedAt})).rejects.toThrow('Edit is required')
    const outside=userWith(manager,[{access:{ONBOARDING:'WRITE'},rows:[row(-1,null,null)]}])
    await expect(positions.getPosition(outside,p.id)).rejects.toThrow('not found')
    await expect(positions.createPosition(hr,{...input,hodId:manager.id})).rejects.toThrow('currently appointed HOD')
    expect(createPositionInput.safeParse({...input,annualCtcMax:1}).success).toBe(false)
    await candidatesService.createCandidate(candidateInput(p.id),hr)
    await expect(positions.updatePosition(hr,{...input,id:p.id,expectedUpdatedAt:p.updatedAt})).rejects.toThrow('candidate already uses')
  })
  it('enforces designation, annual fixed CTC and replacement identity without exposing pay in recruiter lookup',async()=>{
    const p=await positions.createPosition(hr,input),base=candidateInput(p.id)
    await expect(candidatesService.createCandidate({...base,annualCtc:900001},hr)).rejects.toThrow('approved pay range')
    await expect(candidatesService.createCandidate({...base,designationId:999999999},hr)).rejects.toThrow('designation')
    await expect(candidatesService.createCandidate({...base,hiringReason:'REPLACEMENT'},hr)).rejects.toThrow('replaced employee ID')
    await expect(candidatesService.createCandidate({...base,hiringReason:'REPLACEMENT',replacementEmployeeCode:'MISSING'},hr)).rejects.toThrow('Replacement employee not found')
    const preview=await positions.replacementPreview(hr,{positionId:p.id,employeeCode:old.employeeCode})
    expect(preview.salary).toBeNull();expect(preview.name).toBeTruthy()
    const c=await candidatesService.createCandidate({...base,hiringReason:'REPLACEMENT',replacementEmployeeCode:old.employeeCode},hr)
    expect(c).toMatchObject({replacementEmployeeId:old.id,approvedPositionId:p.id,hiringReason:'REPLACEMENT'})
  })
  it('freezes old/new annual fixed CTC for assigned HOD, HR Head and CEO and retains it on return',async()=>{
    const p=await positions.createPosition(hr,input)
    const c=await candidatesService.createCandidate({...candidateInput(p.id),hiringReason:'REPLACEMENT',replacementEmployeeCode:old.employeeCode},hr)
    const v=await approvalView(c.id,hr),r=await submitApproval(c.id,manager.id,hod.id,hr,null,v.candidateUpdatedAt)
    expect((await approvalView(c.id,hr)).row?.replacementComparison).toBeNull()
    const managerView=(await recruitmentInbox(userWith(manager,[]))).find(x=>x.id===r.id)!
    expect(managerView.replacementComparison).toBeNull();expect(managerView.pay).toBeNull()
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    const frozen=(await recruitmentInbox(userWith(hod,[]))).find(x=>x.id===r.id)!.replacementComparison!
    expect(frozen).toMatchObject({oldAnnualCtc:600000,newAnnualCtc:720000,differenceAnnual:120000,changePercent:20,oldPerformance:50000,newPerformance:60000})
    await prisma.employeeSalary.create({data:{employeeId:old.id,effectiveFrom:new Date('2026-06-01'),annualCtc:650000,currency:'INR',reason:'OTHER',...createdBy(0)}})
    expect((await recruitmentInbox(userWith(hod,[]))).find(x=>x.id===r.id)!.replacementComparison).toEqual(frozen)
    await decideApproval(r.id,1,'RETURN','Review the proposed pay.',userWith(hod,[]))
    expect(await comparison.read(v.row?.requestId??(await approvalView(c.id,hr)).row!.requestId)).toEqual(frozen)
    const next=await approvalView(c.id,hr),second=await submitApproval(c.id,manager.id,hod.id,hr,r.id,next.candidateUpdatedAt)
    await decideApproval(second.id,0,'APPROVE',undefined,userWith(manager,[]));await decideApproval(second.id,1,'APPROVE',undefined,userWith(hod,[]))
    expect((await recruitmentInbox(hrHead)).find(x=>x.id===second.id)?.replacementComparison?.oldAnnualCtc).toBe(650000)
    await decideApproval(second.id,2,'APPROVE',undefined,hrHead)
    expect((await recruitmentInbox(ceo)).find(x=>x.id===second.id)?.replacementComparison?.newAnnualCtc).toBe(720000)
    expect((await recruitmentInbox(userWith(old,[]))).some(x=>x.id===second.id)).toBe(false)
  })
  it('uses compatible working cost centre/OUMIS without changing legal company',async()=>{
    const workingCompany=await createCompany(),workingPlant=await createPlant(workingCompany.id),workingDept=await createDepartment()
    await plantsService.addPlantDepartments(workingPlant.id,[workingDept.id],0)
    const workingPost=await prisma.plantDepartment.findUniqueOrThrow({where:{plantId_departmentId:{plantId:workingPlant.id,departmentId:workingDept.id}},select:{id:true}})
    await prisma.hodAppointment.create({data:{postId:workingPost.id,employeeId:hod.id,startsAt:new Date('2026-01-01'),...createdBy(0)}})
    const cc=await costCentersService.createCostCenter({companyId:workingCompany.id,plantId:workingPlant.id,code:`AP${workingCompany.id}`,name:'Synthetic working cost centre'},0)
    const p=await positions.createPosition(hr,{...input,costCenterId:cc.id,oumisPostId:workingPost.id})
    const options=await positions.peopleOptions(hr,{companyId:company.id,plantId:plant.id,departmentId:department.id,costCenterId:cc.id,oumisPostId:workingPost.id,search:''})
    expect(options.hod?.id).toBe(hod.id);expect(options.workingPosts.map(p=>p.id)).toContain(workingPost.id)
    const c=await candidatesService.createCandidate(candidateInput(p.id),hr)
    expect(c.company.id).toBe(company.id);expect(c.approvedPosition).toMatchObject({costCenterId:cc.id,oumisPostId:workingPost.id})
    await expect(positions.createPosition(hr,{...input,oumisPostId:workingPost.id})).rejects.toThrow()
  })
  it('enforces an approved work location and keeps designation independent of grade',async()=>{
    const location=await workLocationsService.createWorkLocation({name:`Approved posting ${company.code}`,countryCode:'AE',timezone:'Asia/Dubai'},0)
    const p=await positions.createPosition(hr,{...input,workLocationId:location.id})
    await expect(candidatesService.createCandidate(candidateInput(p.id),hr)).rejects.toThrow('work location must match')
    const c=await candidatesService.createCandidate({...candidateInput(p.id),workLocationId:location.id},hr)
    await expect(candidatesService.updateCandidate({id:c.id,workLocationId:null},hr)).rejects.toThrow('work location must match')
    expect(c.designation.id).toBe(designationId);expect(c.grade).toBeNull()
  })
  it('keeps missing old salary unknown and serializes the last opening reservation',async()=>{
    const p=await positions.createPosition(hr,input)
    const c=await candidatesService.createCandidate({...candidateInput(p.id),hiringReason:'REPLACEMENT',replacementEmployeeCode:manager.employeeCode},hr)
    const unknown=await prisma.$transaction(async tx=>comparison.capture(await candidatesService.getCandidate(c.id,tx),hr,tx))
    expect(unknown).toMatchObject({oldAnnualCtc:null,differenceAnnual:null,changePercent:null})
    const b=await candidatesService.createCandidate(candidateInput(p.id),hr)
    const reserve=(id:number)=>prisma.$transaction(async tx=>{await serializeAuditedDecision(tx);await positions.assertCapacity(p.id,id,tx);await tx.candidate.update({where:{id},data:{loiNumber:`TEST-${id}`},select:{id:true}})})
    const results=await Promise.allSettled([reserve(c.id),reserve(b.id)])
    expect(results.filter(x=>x.status==='fulfilled')).toHaveLength(1)
    const latest=await positions.getPosition(hr,p.id);expect(latest).toMatchObject({reserved:1,available:0})
    await expect(positions.closePosition(hr,{id:p.id,closed:true,expectedUpdatedAt:latest.updatedAt})).rejects.toThrow('Complete or withdraw')
    const reserved=results[0]!.status==='fulfilled'?c:b
    const other=await positions.createPosition(hr,input)
    await expect(candidatesService.updateCandidate({id:reserved.id,approvedPositionId:other.id},hr)).rejects.toThrow('issued letter reserves')
  })
  it('keeps saved approved designation names readable after retirement',async()=>{
    const title=await designationsService.createDesignation({name:`Retired approved title ${company.code}`},0)
    const p=await positions.createPosition(hr,{...input,designationIds:[title.id]})
    await designationsService.updateDesignation({id:title.id,isActive:false},0)
    expect((await positions.getPosition(reader,p.id)).designations).toEqual([{id:title.id,name:title.name}])
  })
  it('allows ordinary edits after closing an unused draft and requires re-opening for new candidates',async()=>{
    const p=await positions.createPosition(hr,input),c=await candidatesService.createCandidate(candidateInput(p.id),hr)
    const closed=await positions.closePosition(hr,{id:p.id,closed:true,expectedUpdatedAt:p.updatedAt})
    await expect(candidatesService.updateCandidate({id:c.id,firstName:'Corrected'},hr)).resolves.toMatchObject({firstName:'Corrected'})
    await expect(candidatesService.createCandidate(candidateInput(p.id),hr)).rejects.toThrow('closed')
    await expect(positions.closePosition(hr,{id:p.id,closed:false,expectedUpdatedAt:p.updatedAt})).rejects.toThrow('changed')
    expect((await positions.closePosition(hr,{id:p.id,closed:false,expectedUpdatedAt:closed.updatedAt})).closedAt).toBeNull()
  })
})
