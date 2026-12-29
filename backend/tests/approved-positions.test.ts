import { approveReviewDocuments, attachReviewPayslip, testCandidateMasters, testLoiTemplateId } from './helpers/candidates.js'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createdBy, prisma } from '#core/db/prisma'
import { env } from '#core/config/env'
import { serializeAuditedDecision } from '#core/audit/capture'
import { candidatesService } from '#modules/candidates'
import { costCentersService, designationsService, plantsService, positionsService, workLocationsService } from '#modules/organization'
import { saveChain } from '../src/modules/approvals/chains/chains.service.js'
import * as positions from '../src/modules/candidates/approved-positions/approved-positions.service.js'
import { createPositionInput } from '../src/modules/candidates/approved-positions/approved-positions.schema.js'
import * as drafts from '../src/modules/candidates/intake-drafts/intake-drafts.service.js'
import { approvalView, approverOptions, decideApproval, recruitmentInbox, submitApproval } from '../src/modules/candidates/recruitment-approvals/recruitment-approvals.service.js'
import * as comparison from '../src/modules/candidates/recruitment-approvals/replacement-comparison.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row, userWith } from './helpers/users.js'

describe('approved positions linked to onboarding',()=>{
  let company:Awaited<ReturnType<typeof createCompany>>, plant:Awaited<ReturnType<typeof createPlant>>, department:Awaited<ReturnType<typeof createDepartment>>
  let manager:Awaited<ReturnType<typeof createEmployee>>,hod:Awaited<ReturnType<typeof createEmployee>>, old:Awaited<ReturnType<typeof createEmployee>>
  let hr:ReturnType<typeof userWith>, reader:ReturnType<typeof userWith>, hrHead:ReturnType<typeof userWith>, ceo:ReturnType<typeof userWith>
  let input:Parameters<typeof positions.createPosition>[1], designationId:number, masters:Awaited<ReturnType<typeof testCandidateMasters>>
  beforeAll(async()=>{
    // sending a review writes its LOI as a test (2026-12-22) - the test template has no letterhead
    const writer=await vi.importActual<typeof import('../src/modules/letter-templates/letter-templates.service.js')>('../src/modules/letter-templates/letter-templates.service.js')
    vi.spyOn(writer,'writeLetter').mockResolvedValue(Buffer.from('%PDF-1.4\n%%EOF'))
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
    masters=await testCandidateMasters()
    input={title:'Approved executive vacancy',approvalReference:`AP-${company.code}`,approvedOn:new Date('2026-01-01'),...place,managerId:manager.id,hodId:hod.id,annualCtcMin:600000,annualCtcMax:900000,currency:'INR',openings:1}
    await prisma.employeeSalary.create({data:{employeeId:old.id,effectiveFrom:new Date('2026-01-01'),annualCtc:600000,performancePayAnnual:50000,currency:'INR',reason:'OTHER',...createdBy(0)}})
  })
  const candidateInput=(approvedPositionId:number)=>({...masters,approvedPositionId,hiringReason:'NEW_POSITION' as const,firstName:'Synthetic candidate',mobile:'9000000501',personalEmail:'synthetic@demo.example',companyId:company.id,plantId:plant.id,departmentId:department.id,designationId,joiningType:'OVERSEAS' as const,employmentType:'PERMANENT' as const,workforceCategory:'WHITE_COLLAR' as const,annualCtc:720000,performancePayAnnual:60000,proposedJoiningDate:new Date('2099-01-15'),offerValidUntil:new Date('2099-01-10'),stagePays:[{stage:'CONFIRMED' as const,annualCtc:720000,performancePayAnnual:60000,salaryLines:[]}]})
  it('consumes resumed vacancy and candidate drafts only on successful creation', async () => {
    const viewer = { ...hr, accountId: -200000 - company.id }
    const vacancyKey = { kind: 'VACANCY' } as const
    const vacancyDetails = { section: 'approval', values: { title: 'Draft vacancy' } }
    const vacancy = await drafts.save(viewer, vacancyKey, vacancyDetails, null)
    const positionInput = { ...input, approvalReference: input.approvalReference + '-DRAFT', draftRevision: vacancy.revision }
    await expect(positions.createPosition(viewer, { ...positionInput, approvedOn: new Date('2099-01-01') })).rejects.toThrow('future')
    expect(await drafts.get(viewer, vacancyKey)).toMatchObject({ revision: vacancy.revision, details: vacancyDetails })
    const position = await positions.createPosition(viewer, positionInput)
    expect(await drafts.get(viewer, vacancyKey)).toBeNull()

    const candidateKey = { kind: 'CANDIDATE' } as const
    const candidate = await drafts.save(viewer, candidateKey, { section: 'position', values: { approvedPositionId: String(position.id) } }, null)
    const offer = { ...candidateInput(position.id), draftRevision: candidate.revision }
    await expect(candidatesService.createCandidate({ ...offer, annualCtc: 2, stagePays: [{ stage: 'CONFIRMED', annualCtc: 2, salaryLines: [] }] }, viewer)).rejects.toThrow('approved pay range')
    expect(await drafts.get(viewer, candidateKey)).toMatchObject({ revision: candidate.revision })
    expect(await candidatesService.createCandidate(offer, viewer)).toMatchObject({ status: 'DRAFT' })
    expect(await drafts.get(viewer, candidateKey)).toBeNull()
  })
  it('matches literal manager searches and puts the exact code ahead of 40 alphabetical matches', async () => {
    const place = { companyId: company.id, plantId: plant.id, departmentId: department.id }
    const lookup = (search: string) => positions.peopleOptions(hr, { ...place, search })
    for (const search of ['', 'x', '%%', '__', 'E%', 'TE%', 'TE_']) {
      const result = await lookup(search)
      expect(result.people).toEqual([])
      expect(result.hods).toEqual([])
      expect(result.hod?.id).toBe(hod.id)
    }
    const role = await createRole()
    for (let i = 0; i < 40; i++) {
      const peer = await createEmployee(place)
      await prisma.employee.update({
        where: { id: peer.id }, data: { firstName: 'A ' + manager.employeeCode }, select: { id: true },
      })
      await giveLogin(peer.id, [{ roleId: role.id, companyId: company.id }])
    }
    const { people } = await lookup(manager.employeeCode.toLowerCase())
    expect(people).toHaveLength(40)
    expect(people[0]?.id).toBe(manager.id)
    expect(new Set(people.map(p => p.id)).size).toBe(40)
  })
  it('routes cross-company manager approval through the appointed HOD, HR Head and CEO',async()=>{
    const otherCompany=await createCompany(),otherPlant=await createPlant(otherCompany.id),otherDept=await createDepartment()
    await plantsService.addPlantDepartments(otherPlant.id,[otherDept.id],0)
    const elsewhere=await createEmployee({companyId:otherCompany.id,plantId:otherPlant.id,departmentId:otherDept.id})
    await giveLogin(elsewhere.id,[{roleId:(await createRole()).id,companyId:otherCompany.id}])
    const alternate = await createEmployee({companyId:otherCompany.id,plantId:otherPlant.id,departmentId:otherDept.id})
    await giveLogin(alternate.id,[{roleId:(await createRole()).id,companyId:otherCompany.id}])
    const post = await prisma.plantDepartment.findUniqueOrThrow({
      where: { plantId_departmentId: { plantId: otherPlant.id, departmentId: otherDept.id } }, select: { id: true },
    })
    const appointment = await prisma.hodAppointment.create({
      data: { postId: post.id, employeeId: alternate.id, startsAt: new Date('2026-01-01'), ...createdBy(0) }, select: { id: true },
    })
    const found=await positions.peopleOptions(hr,{companyId:company.id,plantId:plant.id,departmentId:department.id,search:elsewhere.employeeCode})
    expect(found.people.some(p=>p.id===elsewhere.id)).toBe(true)
    const hodLookup=await positions.peopleOptions(hr,{companyId:company.id,plantId:plant.id,departmentId:department.id,search:'',hodSearch:alternate.employeeCode})
    expect(hodLookup.hod?.id).toBe(hod.id)
    expect(hodLookup.hods.map(p=>p.id)).toEqual([alternate.id])
    const saved=await positions.createPosition(hr,{...input,approvalReference:`${input.approvalReference}-HOD`,managerId:elsewhere.id,hodId:alternate.id})
    expect(saved.manager.id).toBe(elsewhere.id)
    expect(saved.hod.id).toBe(alternate.id)
    const p=await positions.createPosition(hr,{...input,managerId:elsewhere.id})
    expect(p.manager.id).toBe(elsewhere.id)
    const c=await candidatesService.createCandidate(candidateInput(p.id),hr)
    await attachReviewPayslip(c.id)
    const v=await approvalView(c.id,hr)
    const template = await testLoiTemplateId()
    await expect(submitApproval(c.id,manager.id,hod.id,template,hr,null,v.candidateUpdatedAt)).rejects.toThrow('must match the approved vacancy')
    expect(v.proposed.hod?.id).toBe(hod.id)
    const choices = await approverOptions(c.id,'hod',alternate.employeeCode,hr)
    expect(choices.suggested?.id).toBe(hod.id)
    expect(choices.people.map(p => p.id)).toEqual([alternate.id])
    expect((await approverOptions(c.id,'hod',elsewhere.employeeCode,hr)).people).toEqual([])
    await expect(approverOptions(c.id,'hod',alternate.employeeCode,reader)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const r=await submitApproval(c.id,elsewhere.id,alternate.id,template,hr,null,v.candidateUpdatedAt)
    expect((await approvalView(c.id,hr)).proposed?.manager?.id).toBe(elsewhere.id)
    expect(r.revision).toBe(1)
    const outsider = userWith(manager, [])
    const reviewers = [userWith(elsewhere, []), userWith(alternate, []), hrHead, ceo]
    const inInbox = async (viewer: typeof hr) => (await recruitmentInbox(viewer)).find(item => item.id === r.id)
    expect(await inInbox(outsider)).toBeUndefined()
    await expect(decideApproval(r.id,0,'APPROVE',undefined,outsider)).rejects.toMatchObject({ code: 'FORBIDDEN' })
    for (const [stage, reviewer] of reviewers.entries()) {
      expect(await inInbox(reviewer)).toMatchObject({ stage, candidateId: c.id, pay: { annual: 720000 } })
      if (stage === 1) {
        expect(await inInbox(userWith(hod, []))).toBeUndefined()
        await expect(decideApproval(r.id,1,'APPROVE',undefined,userWith(hod, []))).rejects.toMatchObject({ code: 'FORBIDDEN' })
      }
      if (stage === 2) await approveReviewDocuments(c.id, reviewer.employeeId)
      const decision = await decideApproval(r.id,stage,'APPROVE',undefined,reviewer)
      expect(decision.status).toBe(stage === 3 ? 'APPROVED' : 'PENDING')
      expect(await inInbox(reviewer)).toBeUndefined()
    }
    const final = await approvalView(c.id,hr)
    expect(final.row?.status).toBe('APPROVED')
    expect(final.row?.hod.id).toBe(alternate.id)
    expect(final.ready).toBe(true)
    expect(final.history[0]?.decisions.map(d => d.actorId)).toEqual(reviewers.map(u => u.employeeId))
    expect(final.history[0]?.decisions.every(d => d.action === 'APPROVE' && !d.isOverride)).toBe(true)
    expect(await prisma.candidate.findUniqueOrThrow({ where: { id: c.id }, select: { loiNumber: true, companyId: true } }))
      .toEqual({ loiNumber: null, companyId: company.id })

    // A second candidate retains the vacancy default. Losing an appointment revokes a pending decision.
    const second = await candidatesService.createCandidate(candidateInput(p.id),hr)
    await attachReviewPayslip(second.id)
    const draft = await approvalView(second.id,hr)
    expect(draft.proposed.hod?.id).toBe(hod.id)
    const next = await submitApproval(second.id,elsewhere.id,alternate.id,template,hr,null,draft.candidateUpdatedAt)
    await decideApproval(next.id,0,'APPROVE',undefined,userWith(elsewhere, []))
    await prisma.hodAppointment.update({ where: { id: appointment.id }, data: { endsAt: new Date() }, select: { id: true } })
    expect((await approverOptions(second.id,'hod',alternate.employeeCode,hr)).people).toEqual([])
    await expect(decideApproval(next.id,1,'APPROVE',undefined,userWith(alternate, []))).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect((await approvalView(c.id,hr)).row?.hod.id).toBe(alternate.id)
  })
  it('checks legal scope, active masters, appointed HOD and immutable used terms',async()=>{
    const p=await positions.createPosition(hr,input)
    expect(p).toMatchObject({available:1,filled:0,reserved:0,editable:true,createdBy:{employeeCode:hr.employeeCode}})
    expect(p).not.toHaveProperty('createdById')
    expect((await positions.listPositions(reader,undefined)).some(x=>x.id===p.id)).toBe(true)
    await expect(positions.updatePosition(reader,{...input,id:p.id,expectedUpdatedAt:p.updatedAt})).rejects.toThrow('Edit is required')
    const outside=userWith(manager,[{access:{ONBOARDING:'WRITE'},rows:[row(-1,null,null)]}])
    await expect(positions.getPosition(outside,p.id)).rejects.toThrow('not found')
    await expect(positions.createPosition(hr,{...input,hodId:manager.id})).rejects.toThrow('appointed HOD')
    expect(createPositionInput.safeParse({...input,annualCtcMax:1}).success).toBe(false)
    const made=await candidatesService.createCandidate(candidateInput(p.id),hr)
    const details=await candidatesService.getCandidateDetails(made.id,hr)
    expect(details.createdBy?.employeeCode).toBe(hr.employeeCode)
    expect(details.approvedPosition?.createdBy?.employeeCode).toBe(hr.employeeCode)
    expect(details.approvedPosition).not.toHaveProperty('createdById')
    const listed=(await candidatesService.listCandidates(undefined,hr)).find(x=>x.id===made.id)
    expect(listed?.createdBy?.employeeCode).toBe(hr.employeeCode)
    expect(listed?.approvedPosition?.createdBy?.employeeCode).toBe(hr.employeeCode)
    expect(listed).not.toHaveProperty('createdById')
    await expect(positions.updatePosition(hr,{...input,id:p.id,expectedUpdatedAt:p.updatedAt})).rejects.toThrow('candidate already uses')
  })
  it('lets only Master Control change the manager and HOD of a used vacancy, leaving a sent review with its own',async()=>{
    const p=await positions.createPosition(hr,input)
    const c=await candidatesService.createCandidate(candidateInput(p.id),hr)
    await attachReviewPayslip(c.id)
    const view=await approvalView(c.id,hr)
    await submitApproval(c.id,manager.id,hod.id,await testLoiTemplateId(),hr,null,view.candidateUpdatedAt)
    const place={companyId:company.id,plantId:plant.id,departmentId:department.id}
    const nextManager=await createEmployee(place),nextHod=await createEmployee(place),owner=await createEmployee(place),role=await createRole()
    for(const person of [nextManager,nextHod])await giveLogin(person.id,[{roleId:role.id,companyId:company.id}])
    const other=await createDepartment()
    await plantsService.addPlantDepartments(plant.id,[other.id],0)
    const post=await prisma.plantDepartment.findUniqueOrThrow({where:{plantId_departmentId:{plantId:plant.id,departmentId:other.id}},select:{id:true}})
    await prisma.hodAppointment.create({data:{postId:post.id,employeeId:nextHod.id,startsAt:new Date('2026-01-01'),...createdBy(0)}})
    const account=await prisma.userAccount.create({data:{employeeId:owner.id,passwordHash:'test-only',...createdBy(0)}})
    const change={...input,id:p.id,expectedUpdatedAt:p.updatedAt,managerId:nextManager.id,hodId:nextHod.id}
    const superAdmin={...userWith(owner,[],{isSuperAdmin:true}),accountId:account.id}
    await expect(positions.updatePosition(superAdmin,change)).rejects.toThrow('Only Master Control')
    const accounts=await vi.importActual<typeof import('../src/modules/accounts/accounts.repository.js')>('../src/modules/accounts/accounts.repository.js')
    const stub=vi.spyOn(accounts,'findMasterIdentity').mockResolvedValue({employeeId:owner.id,disabledAt:null,employee:{workEmail:'anoop.singh@rashmigroup.com',status:'ACTIVE',dateOfLeaving:null}})
    const prior=env.MASTER_CONTROL_ACCOUNT_ID
    env.MASTER_CONTROL_ACCOUNT_ID=account.id
    try {
      expect(await positions.updatePosition(superAdmin,change)).toMatchObject({manager:{id:nextManager.id},hod:{id:nextHod.id},editable:false})
    } finally { env.MASTER_CONTROL_ACCOUNT_ID=prior; stub.mockRestore() }
    const after=await approvalView(c.id,hr)
    expect(after.row).toMatchObject({status:'PENDING',manager:{id:manager.id},hod:{id:hod.id}})
    expect(after.row?.changes[0]?.summary).toContain('reporting manager, HOD')
    expect(after.proposed).toMatchObject({manager:{id:nextManager.id},hod:{id:nextHod.id}})
  })
  it('enforces designation, annual fixed CTC and replacement identity without exposing pay in recruiter lookup',async()=>{
    const p=await positions.createPosition(hr,input),base=candidateInput(p.id)
    await expect(candidatesService.createCandidate({...base,annualCtc:900001,stagePays:[{stage:'CONFIRMED',annualCtc:900001,salaryLines:[]}]},hr)).rejects.toThrow('approved pay range')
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
    await attachReviewPayslip(c.id)
    const v=await approvalView(c.id,hr),r=await submitApproval(c.id,manager.id,hod.id,await testLoiTemplateId(),hr,null,v.candidateUpdatedAt)
    expect((await approvalView(c.id,hr)).row?.replacementComparison).toBeNull()
    const managerView=(await recruitmentInbox(userWith(manager,[]))).find(x=>x.id===r.id)!
    // the old employee's salary needs Salary scope; the candidate's proposed pay every reviewer sees (2026-12-13)
    expect(managerView.replacementComparison).toBeNull();expect(managerView.pay?.annual).toBe(720000)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    const frozen=(await recruitmentInbox(userWith(hod,[]))).find(x=>x.id===r.id)!.replacementComparison!
    expect(frozen).toMatchObject({oldAnnualCtc:600000,newAnnualCtc:720000,differenceAnnual:120000,changePercent:20,oldPerformance:50000,newPerformance:60000})
    await prisma.employeeSalary.create({data:{employeeId:old.id,effectiveFrom:new Date('2026-06-01'),annualCtc:650000,currency:'INR',reason:'OTHER',...createdBy(0)}})
    expect((await recruitmentInbox(userWith(hod,[]))).find(x=>x.id===r.id)!.replacementComparison).toEqual(frozen)
    await decideApproval(r.id,1,'RETURN','Review the proposed pay.',userWith(hod,[]))
    expect(await comparison.read(v.row?.requestId??(await approvalView(c.id,hr)).row!.requestId)).toEqual(frozen)
    const next=await approvalView(c.id,hr),second=await submitApproval(c.id,manager.id,hod.id,await testLoiTemplateId(),hr,r.id,next.candidateUpdatedAt)
    await decideApproval(second.id,0,'APPROVE',undefined,userWith(manager,[]));await decideApproval(second.id,1,'APPROVE',undefined,userWith(hod,[]))
    expect((await recruitmentInbox(hrHead)).find(x=>x.id===second.id)?.replacementComparison?.oldAnnualCtc).toBe(650000)
    await approveReviewDocuments(c.id,hrHead.employeeId)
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
    await expect(candidatesService.updateCandidate({id:c.id,workLocationId:masters.workLocationId},hr)).rejects.toThrow('work location must match')
    expect(c.designation.id).toBe(designationId);expect(c.grade).toBeNull()
  })
  it('requires a work location and a position at onboarding even when the vacancy leaves them open',async()=>{
    const p=await positions.createPosition(hr,input)
    const {workLocationId:_l,...noLocation}=candidateInput(p.id),{positionId:_p,...noPosition}=candidateInput(p.id)
    await expect(candidatesService.createCandidate(noLocation as ReturnType<typeof candidateInput>,hr)).rejects.toThrow('work location')
    await expect(candidatesService.createCandidate(noPosition as ReturnType<typeof candidateInput>,hr)).rejects.toThrow('position')
    const retired=await positionsService.createPosition({name:`Retired post ${company.code}`},0)
    await positionsService.updatePosition({id:retired.id,isActive:false},0)
    await expect(candidatesService.createCandidate({...candidateInput(p.id),positionId:retired.id},hr)).rejects.toThrow('active position')
    const c=await candidatesService.createCandidate(candidateInput(p.id),hr)
    expect(c.position?.id).toBe(masters.positionId);expect(c.workLocation?.id).toBe(masters.workLocationId)
    // a vacancy that names a position holds the candidate to it
    const named=await positionsService.createPosition({name:`Named post ${company.code}`},0)
    const q=await positions.createPosition(hr,{...input,positionId:named.id})
    await expect(candidatesService.createCandidate(candidateInput(q.id),hr)).rejects.toThrow('position must match')
    const d=await candidatesService.createCandidate({...candidateInput(q.id),positionId:named.id},hr)
    await expect(candidatesService.updateCandidate({id:d.id,positionId:masters.positionId},hr)).rejects.toThrow('position must match')
  })
  it('lets Onboarding Edit add a position and refuses one differing only in case or spaces',async()=>{
    const made=await positionsService.createPositionFor(hr,{name:`Shift  Chemist ${company.code}`})
    await expect(positionsService.createPositionFor(hr,{name:`shift chemist ${company.code}`})).rejects.toThrow('already exists')
    await expect(positionsService.createPositionFor(reader,{name:`Other post ${company.code}`})).rejects.toMatchObject({code:'FORBIDDEN'})
    await expect(positionsService.updatePositionFor(hr,{id:made.id,name:'Renamed'})).rejects.toMatchObject({code:'FORBIDDEN'})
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
    // Master Control moves it - only to a vacancy with a free opening - and the seat moves with it (2026-12-29)
    const owner=await createEmployee({companyId:company.id,plantId:plant.id,departmentId:department.id})
    const account=await prisma.userAccount.create({data:{employeeId:owner.id,passwordHash:'test-only',...createdBy(0)}})
    const accounts=await vi.importActual<typeof import('../src/modules/accounts/accounts.repository.js')>('../src/modules/accounts/accounts.repository.js')
    const stub=vi.spyOn(accounts,'findMasterIdentity').mockResolvedValue({employeeId:owner.id,disabledAt:null,employee:{workEmail:'anoop.singh@rashmigroup.com',status:'ACTIVE',dateOfLeaving:null}})
    const master={...userWith(owner,[],{isSuperAdmin:true}),accountId:account.id},prior=env.MASTER_CONTROL_ACCOUNT_ID
    env.MASTER_CONTROL_ACCOUNT_ID=account.id
    try {
      await candidatesService.updateCandidate({id:reserved.id,approvedPositionId:other.id},master)
      expect(await positions.getPosition(hr,p.id)).toMatchObject({reserved:0,available:1})
      expect(await positions.getPosition(hr,other.id)).toMatchObject({reserved:1,available:0})
      const waiting=reserved.id===c.id?b:c
      await prisma.candidate.update({where:{id:waiting.id},data:{loiNumber:`TEST-${waiting.id}`},select:{id:true}})
      await expect(candidatesService.updateCandidate({id:waiting.id,approvedPositionId:other.id},master)).rejects.toThrow('All approved openings')
    } finally { env.MASTER_CONTROL_ACCOUNT_ID=prior; stub.mockRestore() }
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
