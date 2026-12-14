import { createApprovedCandidate, testLoiTemplateId } from './helpers/candidates.js'
import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createdBy, prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { candidatesService, offerLettersService } from '#modules/candidates'
import { designationsService, plantsService } from '#modules/organization'
import { approvalsService } from '#modules/approvals'
import { saveChain } from '../src/modules/approvals/chains/chains.service.js'
import { getChecklist } from '../src/modules/candidates/joining/joining.service.js'
import { approveHiringBatch, approvalView, approverOptions, decideApproval, recruitmentInbox, submitApproval } from '../src/modules/candidates/recruitment-approvals/recruitment-approvals.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { userWith } from './helpers/users.js'

describe('hiring approval: draft to CEO sign-off', () => {
  let company: Awaited<ReturnType<typeof createCompany>>
  let plant: Awaited<ReturnType<typeof createPlant>>
  let department: Awaited<ReturnType<typeof createDepartment>>
  let designation: Awaited<ReturnType<typeof designationsService.createDesignation>>
  let manager: Awaited<ReturnType<typeof createEmployee>>
  let hod: Awaited<ReturnType<typeof createEmployee>>
  let ceo: ReturnType<typeof userWith>
  let hrHead: ReturnType<typeof userWith>
  let outside: ReturnType<typeof userWith>
  let managerRoleId: number
  let place: { companyId: number; plantId: number; departmentId: number }
  let loi: number
  let offer: number
  const hr = userWith({ id: 0, employeeCode: 'SYSTEM' }, [], { isSuperAdmin: true })
  beforeAll(async () => {
    const writer = await vi.importActual<typeof import('../src/modules/letter-templates/letter-templates.service.js')>('../src/modules/letter-templates/letter-templates.service.js')
    vi.spyOn(writer, 'writeLetter').mockResolvedValue(Buffer.from('%PDF-1.4\n%%EOF'))
    company = await createCompany()
    plant = await createPlant(company.id)
    department = await createDepartment()
    designation = await designationsService.createDesignation({ name: `Hiring approval ${company.code}` }, SYSTEM_ACTOR)
    await plantsService.addPlantDepartments(plant.id, [department.id], SYSTEM_ACTOR)
    place = { companyId: company.id, plantId: plant.id, departmentId: department.id }
    manager = await createEmployee(place)
    hod = await createEmployee(place)
    const hrEmployee = await createEmployee(place), ceoEmployee = await createEmployee(place), other = await createEmployee(place)
    const roles = await Promise.all(['HR Head','CEO'].map(name => prisma.role.upsert({
      where: { name }, create: { name, ...createdBy(0) }, update: {}, select: { id: true },
    })))
    const managerRole = await createRole()
    managerRoleId = managerRole.id
    await giveLogin(manager.id,[{roleId:managerRole.id,companyId:company.id}])
    await giveLogin(hod.id,[{roleId:managerRole.id,companyId:company.id}])
    await giveLogin(hrEmployee.id,[{roleId:roles[0]!.id,companyId:company.id}])
    await giveLogin(ceoEmployee.id,[{roleId:roles[1]!.id,companyId:company.id}])
    const outsideCompany = await createCompany()
    await giveLogin(other.id,[{roleId:roles[1]!.id,companyId:outsideCompany.id}])
    await prisma.hodAppointment.create({ data: {
      postId: (await prisma.plantDepartment.findUniqueOrThrow({ where: { plantId_departmentId: { plantId:plant.id,departmentId:department.id } } })).id,
      employeeId:hod.id, startsAt:new Date('2026-01-01'), ...createdBy(0),
    } })
    await saveChain(hr,{kind:'HIRING',companyId:company.id,steps:[{approverType:'REPORTING_MANAGER'},{approverType:'HOD'},{approverType:'ROLE',roleId:roles[0]!.id},{approverType:'ROLE',roleId:roles[1]!.id}]})
    hrHead = { ...userWith(hrEmployee, []), activeRoleId: roles[0]!.id }
    ceo = { ...userWith(ceoEmployee, []), activeRoleId: roles[1]!.id }
    outside = { ...userWith(other, []), activeRoleId: roles[1]!.id }
    loi = (await prisma.letterTemplate.create({ data: { kind:'LETTER_OF_INTENT',name:`LOI ${company.code}`,body:'{}',...createdBy(0) } })).id
    offer = (await prisma.letterTemplate.create({ data: { kind:'OFFER_LETTER',name:`Offer ${company.code}`,body:'{}',...createdBy(0) } })).id
  })
  async function candidate(same = false) {
    return createApprovedCandidate({
      firstName:'QA candidate',lastName:company.code,mobile:'9000000500',personalEmail:'candidate-loi@demo.example',companyId:company.id,plantId:plant.id,departmentId:department.id,designationId:designation.id,
      joiningType:'OVERSEAS',employmentType:'PERMANENT',workforceCategory:'WHITE_COLLAR',annualCtc:2_400_000,
      proposedJoiningDate:new Date('2099-01-15'),offerValidUntil:new Date('2099-01-10'),
    },hr,{managerId:same?hod.id:manager.id,hodId:hod.id})
  }
  async function submit(id: number, same: boolean, expected: number | null = null) {
    const view = await approvalView(id,hr)
    return submitApproval(id,same ? hod.id : manager.id,hod.id,loi,hr,expected,view.candidateUpdatedAt)
  }
  it('requires all four configured human checks and refuses an automatic or shortened chain', async () => {
    await expect(saveChain(hr,{kind:'HIRING',companyId:company.id,steps:[{approverType:'HOD'}]})).rejects.toThrow('It has 1 step. Hiring / LOI needs exactly 4 steps')
    const steps=(overrides:Record<number,object>)=>[{approverType:'REPORTING_MANAGER'},{approverType:'HOD'},{approverType:'ROLE',roleId:hrHead.activeRoleId},{approverType:'ROLE',roleId:ceo.activeRoleId}].map((s,n)=>({...s,...overrides[n]})) as Parameters<typeof saveChain>[1]['steps']
    await expect(saveChain(hr,{kind:'HIRING',companyId:company.id,steps:steps({3:{roleId:hrHead.activeRoleId}})})).rejects.toThrow('Steps 3 and 4 use the same role')
    await expect(saveChain(hr,{kind:'HIRING',companyId:company.id,steps:steps({0:{allowDelegation:true}})})).rejects.toThrow('Step 1: untick "Allow dated delegation"')
  })
  it('blocks both letter types, then requires CEO before LOI and reuses approval for unchanged full offer', async () => {
    const c = await candidate(true)
    expect((await approverOptions(c.id,'hod','',hr)).suggested?.id).toBe(hod.id)
    await expect(offerLettersService.sendOffer(c.id,loi,hr)).rejects.toThrow('CEO approval')
    await expect(offerLettersService.sendOffer(c.id,offer,hr)).rejects.toThrow('CEO approval')
    const r = await submit(c.id,true)
    expect((await candidatesService.listCandidates({companyId:company.id},hr)).find(x=>x.id===c.id)?.hiringApproval)
      .toEqual({status:'PENDING',stage:0,heldReason:null})
    const holder = userWith(hod,[])
    expect((await recruitmentInbox(holder)).find(x=>x.id===r.id)?.stageLabel).toBe('Reporting Manager + HOD')
    // the LOI the review was sent with (the user, 2026-12-13): every reviewer may open it, nobody outside the review
    const requestId = (await approvalView(c.id,hr)).row!.requestId
    expect((await recruitmentInbox(holder)).find(x=>x.id===r.id)?.loi).toMatchObject({ templateId: loi })
    await expect(offerLettersService.previewReviewLoi(requestId,holder)).resolves.toBeDefined()
    await expect(offerLettersService.previewReviewLoi(requestId,outside)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    // every reviewer sees the proposed pay of the review in front of them, Salary access or not (2026-12-13)
    expect((await recruitmentInbox(holder)).find(x=>x.id===r.id)?.pay).toMatchObject({annual:2_400_000})
    await expect(decideApproval(r.id,0,'APPROVE',undefined,hr)).rejects.toThrow('not assigned')
    await decideApproval(r.id,0,'APPROVE',undefined,holder)
    await expect(decideApproval(r.id,0,'APPROVE',undefined,holder)).rejects.toThrow('changed')
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    await expect(offerLettersService.sendOffer(c.id,loi,hr)).rejects.toThrow('CEO approval')
    await expect(decideApproval(r.id,3,'APPROVE',undefined,outside)).rejects.toThrow('not assigned')
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    expect((await candidatesService.listCandidates({companyId:company.id},hr)).find(x=>x.id===c.id)?.hiringApproval)
      .toEqual({status:'APPROVED',stage:null,heldReason:null})
    expect((await approvalView(c.id,hr)).ready).toBe(true)
    expect((await approvalsService.listDecided(ceo)).some(r=>r.feature==='HIRING'&&r.candidate?.id===c.id)).toBe(true)
    await expect(offerLettersService.sendOffer(c.id,offer,hr)).rejects.toThrow('accept the Letter of Intent online')
    // the approved LOI only: another template needs a new review (2026-12-13)
    expect((await offerLettersService.listTemplatesForOffer(c.id,'LETTER_OF_INTENT',hr)).approvedTemplateId).toBe(loi)
    await expect(offerLettersService.sendOffer(c.id,await testLoiTemplateId(),hr)).rejects.toThrow('approved with another template')
    const sent = await offerLettersService.sendOffer(c.id,loi,hr)
    expect(sent.candidate.loiNumber).toBeTruthy()
    await expect(offerLettersService.acceptOnPaper(c.id,hr)).rejects.toThrow('must accept this letter online')
    const letter = await prisma.offerLetter.findFirstOrThrow({where:{candidateId:c.id,kind:'LETTER_OF_INTENT'}})
    const code = '429618'
    await prisma.offerLetter.update({where:{id:letter.id},data:{otpHash:createHash('sha256').update(`${letter.id}:${code}`).digest('hex'),otpValidUntil:new Date(Date.now()+60000)}})
    const token = new URL(sent.link).pathname.split('/').at(-1)!
    await offerLettersService.acceptOnline({token,code,name:`QA candidate ${company.code}`},{ip:null,userAgent:null})
    expect((await approvalView(c.id,hr)).ready).toBe(true)
    const formal = await offerLettersService.sendOffer(c.id,offer,hr)
    expect(formal.candidate.offerNumber).toBeTruthy()
    // the offer is out: it can no longer be skipped (2026-12-13)
    await expect(offerLettersService.skipOffer(c.id,hr)).rejects.toThrow('only once the Letter of Intent is accepted')
    await expect(offerLettersService.acceptOnPaper(c.id,hr)).rejects.toThrow('must accept this letter online')
    const second = await prisma.offerLetter.findFirstOrThrow({where:{candidateId:c.id,kind:'OFFER_LETTER'}})
    await prisma.offerLetter.update({where:{id:second.id},data:{otpHash:createHash('sha256').update(`${second.id}:${code}`).digest('hex'),otpValidUntil:new Date(Date.now()+60000)}})
    await offerLettersService.acceptOnline({token:new URL(formal.link).pathname.split('/').at(-1)!,code,name:`QA candidate ${company.code}`},{ip:null,userAgent:null})
    await candidatesService.updateCandidate({id:c.id,personalEmail:null},hr)
    const checklist = await getChecklist(c.id)
    expect(checklist.items.find(x=>x.key==='online-loi')?.ok).toBe(true)
    expect(checklist.items.find(x=>x.key==='online-offer')?.ok).toBe(true)
    expect(checklist.items.find(x=>x.key==='signed')).toMatchObject({ok:false,required:true})
    expect(checklist.ready).toBe(false)
  })
  it('requires the correct sequential approver, records return/reject, and invalidates on material edits', async () => {
    const c = await candidate()
    let r = await submit(c.id,false)
    await expect(decideApproval(r.id,0,'APPROVE',undefined,userWith(hod,[]))).rejects.toThrow('not assigned')
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    await expect(decideApproval(r.id,1,'RETURN',' ',userWith(hod,[]))).rejects.toThrow('Add a reason')
    await decideApproval(r.id,1,'RETURN','Confirm the hiring budget.',userWith(hod,[]))
    expect((await approvalView(c.id,hr)).row).toMatchObject({status:'SENT_BACK'})
    r = await submit(c.id,false,r.id)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    await decideApproval(r.id,3,'REJECT','Role level is not approved.',ceo)
    expect((await approvalView(c.id,hr)).row?.status).toBe('REJECTED')
    r = await submit(c.id,false,r.id)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    await candidatesService.updateCandidate({id:c.id,annualCtc:2_500_000},hr)
    expect((await approvalView(c.id,hr)).row?.status).toBe('CANCELLED')
    await expect(offerLettersService.sendOffer(c.id,offer,hr)).rejects.toThrow('CEO approval')
  })
  it('keeps named approvals in self-service and never bypasses the appointed HOD', async () => {
    const c = await candidate()
    // Another HOD-named role holder with access to this site must not replace the appointed HOD.
    const hodRole = await prisma.role.upsert({ where: { name: 'HOD' }, create: { name: 'HOD', ...createdBy(0) }, update: {}, select: { id: true } })
    const impostor = await createEmployee(place)
    await giveLogin(impostor.id, [{ roleId: hodRole.id, companyId: company.id }])
    const view = await approvalView(c.id, hr)
    await expect(submitApproval(c.id, manager.id, impostor.id, await testLoiTemplateId(), hr, null, view.candidateUpdatedAt)).rejects.toThrow('current appointed HOD')
    expect((await approverOptions(c.id, 'hod', '', hr)).people.map(p => p.id)).toEqual([hod.id])
    const r = await submit(c.id, false)
    // The named manager acting with a role active is refused: named steps are decided in self-service only.
    await expect(decideApproval(r.id, 0, 'APPROVE', undefined, { ...userWith(manager, []), activeRoleId: managerRoleId })).rejects.toThrow('not assigned')
    expect((await recruitmentInbox({ ...userWith(manager, []), activeRoleId: managerRoleId })).find(x => x.id === r.id)).toBeUndefined()
    await decideApproval(r.id, 0, 'APPROVE', undefined, userWith(manager, []))
  })
  it('bulk approves only selected stages and rolls back all decisions when one item is stale', async () => {
    const a = await candidate(true), b = await candidate(true)
    const one = await submit(a.id,true), two = await submit(b.id,true)
    const holder = userWith(hod,[])
    await expect(approveHiringBatch([{id:one.id,stage:0},{id:two.id,stage:3}],holder)).rejects.toThrow('step changed')
    expect((await approvalView(a.id,hr)).row?.stage).toBe(0)
    await expect(approveHiringBatch([{id:one.id,stage:0},{id:one.id,stage:0}],holder)).rejects.toThrow('distinct')
    await expect(approveHiringBatch([{id:one.id,stage:0},{id:two.id,stage:0}],hr)).rejects.toThrow('not assigned')
    expect((await approvalView(b.id,hr)).row?.stage).toBe(0)
    expect(await approveHiringBatch([{id:one.id,stage:0},{id:two.id,stage:0}],holder)).toEqual({count:2})
    expect((await approvalView(a.id,hr)).row?.stage).toBe(2)
    expect((await approvalView(b.id,hr)).ready).toBe(false)
  })

  it('keeps named decisions in ESS even through generic shared approval APIs', async () => {
    const c=await candidate(), r=await submit(c.id,false)
    const roleViewer={...userWith(manager,[]),activeRoleId:managerRoleId}
    const view=await approvalView(c.id,hr)
    expect((await recruitmentInbox(roleViewer)).some(x=>x.id===r.id)).toBe(false)
    await expect(approvalsService.decide(roleViewer,{id:view.row!.requestId,approve:true})).rejects.toMatchObject({code:'FORBIDDEN',data:{selfServiceOnly:true}})
    // listed with the role active too, with the switch to self-service (the user, 2026-12-09)
    expect((await approvalsService.listToDecide(roleViewer)).find(x=>x.id===view.row!.requestId)?.switchToSelfService).toBe(true)
    expect((await approvalsService.listToDecide(userWith(manager,[]))).some(x=>x.id===view.row!.requestId)).toBe(true)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    expect((await approvalsService.listDecided(userWith(manager,[]))).some(x=>x.id===view.row!.requestId)).toBe(true)
  })
  it('requires the appointed HOD, shows the proposed pay and rejects stale decisions on either API', async () => {
    const c=await candidate(true), r=await submit(c.id,true)
    expect((await approverOptions(c.id,'hod','',hr)).people.map(p=>p.id)).toEqual([hod.id])
    const view=await approvalView(c.id,hr)
    const row=(await recruitmentInbox(userWith(hod,[]))).find(x=>x.id===r.id)!
    expect(row.pay).toMatchObject({annual:2_400_000,currency:'INR'})
    expect(row.site).toBe(plant.name)
    expect(row.terms).toHaveProperty('noticeConfirmed')
    const before=await approvalsService.getRequest(userWith(hod,[]),view.row!.requestId)
    expect(before.candidate).toMatchObject({id:c.id,canView:false})
    expect((await approvalsService.getRequest(hr,view.row!.requestId)).candidate).toMatchObject({id:c.id,canView:true})
    const sharedStep=(await prisma.approvalRequestStep.findFirstOrThrow({where:{requestId:view.row!.requestId,status:'OPEN'}})).id
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(hod,[]))
    await expect(approvalsService.decide(hrHead,{id:before.id,approve:true,expectedStepId:sharedStep})).rejects.toThrow('step changed')
    await candidatesService.updateCandidate({id:c.id,annualCtc:2_600_000},hr)
    expect((await recruitmentInbox(hrHead)).some(x=>x.id===r.id)).toBe(false)
    await expect(approvalsService.decide(hrHead,{id:before.id,approve:true})).rejects.toThrow()
  })

  it('closes an unfinished shared review when HR withdraws the candidate', async () => {
    const c = await candidate()
    const review = await submit(c.id, false)
    await candidatesService.closeCandidateFor({id:c.id,outcome:'WITHDRAWN',reason:'Hiring position closed.'},hr)
    expect((await approvalView(c.id,hr)).row?.status).toBe('CANCELLED')
    expect((await recruitmentInbox(userWith(manager,[]))).some(r=>r.id===review.id)).toBe(false)
  })
  // the user, 2026-12-11: a hiring manager may hire under themselves - the sender may be the named manager / HOD and signs
  // that step in self-service (a role step with that role active only - 2026-12-13, below)
  it('lets the sender be the reporting manager and HOD, signing those steps in self-service only', async () => {
    const c = await candidate(true)
    const sender = userWith(hod,[],{isSuperAdmin:true})
    expect((await approverOptions(c.id,'manager','',sender)).people.map(p=>p.id)).toContain(hod.id)
    expect((await approverOptions(c.id,'hod','',sender)).suggested?.id).toBe(hod.id)
    // the timeline's chain (2026-12-12): the company's own Hiring / LOI chain with its real role names, and the vacancy's
    // manager and the post's HOD before anything is sent
    expect((await approvalView(c.id,sender)).proposed).toMatchObject({manager:{id:hod.id},hod:{id:hod.id}})
    expect((await approvalView(c.id,sender)).route).toMatchObject({source:'COMPANY',isActive:true,usable:true,roles:['HR Head','CEO'],approvers:[null,null],companyName:company.name})
    const r = await submitApproval(c.id,hod.id,hod.id,await testLoiTemplateId(),sender,null,(await approvalView(c.id,sender)).candidateUpdatedAt)
    expect((await approvalView(c.id,sender)).row).toMatchObject({roles:['HR Head','CEO'],approvers:[null,null]})
    const self = userWith(hod,[])
    expect((await recruitmentInbox(self)).find(x=>x.id===r.id)?.stageLabel).toBe('Reporting Manager + HOD')
    await expect(decideApproval(r.id,0,'APPROVE',undefined,{...self,activeRoleId:managerRoleId})).rejects.toThrow('not assigned')
    await decideApproval(r.id,0,'APPROVE',undefined,self)
    await expect(decideApproval(r.id,2,'APPROVE',undefined,{...self,activeRoleId:hrHead.activeRoleId})).rejects.toThrow('not assigned')
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
  })
  // the user, 2026-12-13: the formal offer is optional - HR may go straight to the joining form after the accepted LOI
  it('skips the formal offer: the joining form opens from the accepted LOI and joining needs no offer', async () => {
    const c = await candidate(true)
    const r = await submit(c.id,true)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(hod,[]))
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    await expect(offerLettersService.skipOffer(c.id,hr)).rejects.toThrow('only once the Letter of Intent is accepted')
    const sent = await offerLettersService.sendOffer(c.id,loi,hr)
    await expect(offerLettersService.skipOffer(c.id,hr)).rejects.toThrow('only once the Letter of Intent is accepted')
    const letter = await prisma.offerLetter.findFirstOrThrow({where:{candidateId:c.id,kind:'LETTER_OF_INTENT'}})
    const code = '518204'
    const withCode = () => prisma.offerLetter.update({where:{id:letter.id},data:{otpHash:createHash('sha256').update(`${letter.id}:${code}`).digest('hex'),otpValidUntil:new Date(Date.now()+60000)}})
    await withCode()
    await offerLettersService.acceptOnline({token:new URL(sent.link).pathname.split('/').at(-1)!,code,name:`QA candidate ${company.code}`},{ip:null,userAgent:null})
    // outside the Onboarding Edit range: as if it did not exist
    await expect(offerLettersService.skipOffer(c.id,outside)).rejects.toMatchObject({code:'NOT_FOUND'})
    const skipped = await offerLettersService.skipOffer(c.id,hr)
    const after = await candidatesService.getCandidate(c.id)
    expect(after).toMatchObject({status:'ACCEPTED',offerNumber:null})
    expect(after.joiningFormOpenedAt).toBeTruthy()
    await expect(offerLettersService.skipOffer(c.id,hr)).rejects.toThrow('only once the Letter of Intent is accepted')
    await expect(offerLettersService.sendOffer(c.id,offer,hr)).rejects.toThrow()
    // the joining form link (from the LOI, the newest letter) signs the candidate in
    await withCode()
    expect(await offerLettersService.checkJoiningFormCode(new URL(skipped.link).pathname.split('/').at(-1)!,code)).toBe(c.id)
    const items = (await getChecklist(c.id)).items
    expect(items.find(x=>x.key==='online-loi')?.ok).toBe(true)
    expect(items.some(x=>x.key==='online-offer')).toBe(false)
  })
  // the user, 2026-12-13: a CEO / HR Head may be the Reporting Manager or HOD - one approval signs both steps
  async function managedBy(roleId: number, bossSends = false) {
    const boss = await createEmployee(place)
    await giveLogin(boss.id,[{roleId,companyId:company.id}])
    const c = await createApprovedCandidate({
      firstName:'QA candidate',lastName:company.code,mobile:'9000000500',personalEmail:'candidate-loi@demo.example',companyId:company.id,plantId:plant.id,departmentId:department.id,designationId:designation.id,
      joiningType:'OVERSEAS',employmentType:'PERMANENT',workforceCategory:'WHITE_COLLAR',annualCtc:2_400_000,
      proposedJoiningDate:new Date('2099-01-15'),offerValidUntil:new Date('2099-01-10'),
    },hr,{managerId:boss.id,hodId:hod.id})
    const sender = bossSends ? userWith(boss,[],{isSuperAdmin:true}) : hr
    const r = await submitApproval(c.id,boss.id,hod.id,loi,sender,null,(await approvalView(c.id,hr)).candidateUpdatedAt)
    return { c, r, boss: userWith(boss,[]) }
  }
  it('lets a CEO who is the Reporting Manager sign both steps with one approval', async () => {
    const { c, r, boss } = await managedBy(ceo.activeRoleId!)
    expect((await recruitmentInbox(boss)).find(x=>x.id===r.id)?.stageLabel).toBe('Reporting Manager + CEO')
    expect((await approvalView(c.id,hr)).row?.signedWith).toEqual([null,'Reporting Manager'])
    // still decided in self-service, never with the role active
    await expect(decideApproval(r.id,0,'APPROVE',undefined,{...boss,activeRoleId:ceo.activeRoleId})).rejects.toThrow('not assigned')
    await decideApproval(r.id,0,'APPROVE',undefined,boss)
    expect((await approvalView(c.id,hr)).row).toMatchObject({stage:1,signed:[true,false,false,true]})
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    // the step is signed: no other CEO gets it
    expect((await recruitmentInbox(ceo)).some(x=>x.id===r.id)).toBe(false)
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    const view = await approvalView(c.id,hr)
    expect(view.ready).toBe(true)
    expect(view.row?.decisions.map(d=>d.stages)).toEqual([['Reporting Manager','CEO'],['HOD'],['HR Head']])
    const steps = await prisma.approvalRequestStep.findMany({where:{requestId:view.row!.requestId},orderBy:{stepNo:'asc'},select:{decidedById:true,note:true}})
    expect(steps[3]).toMatchObject({decidedById:boss.employeeId,note:'One decision covers Reporting manager and CEO.'})
  })
  it('lets an HR Head who is the Reporting Manager sign the HR Head step, the CEO still deciding', async () => {
    const { c, r, boss } = await managedBy(hrHead.activeRoleId!)
    expect((await recruitmentInbox(boss)).find(x=>x.id===r.id)?.stageLabel).toBe('Reporting Manager + HR Head')
    await decideApproval(r.id,0,'APPROVE',undefined,boss)
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    expect((await approvalView(c.id,hr)).row).toMatchObject({stage:3,signed:[true,true,true,false]})
    expect((await recruitmentInbox(hrHead)).some(x=>x.id===r.id)).toBe(false)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    expect((await approvalView(c.id,hr)).ready).toBe(true)
  })
  // the user, 2026-12-13: "allow the person to send the review even though they are in approval chain"
  it('lets a CEO send the review naming themselves as the Reporting Manager, one approval signing both steps', async () => {
    const { c, r, boss } = await managedBy(ceo.activeRoleId!,true)
    expect((await recruitmentInbox(boss)).find(x=>x.id===r.id)?.stageLabel).toBe('Reporting Manager + CEO')
    await decideApproval(r.id,0,'APPROVE',undefined,boss)
    expect((await approvalView(c.id,hr)).row?.signed).toEqual([true,false,false,true])
  })
  it('lets the HR Head send the review and decide the HR Head step', async () => {
    const c = await candidate()
    const sender = { ...hrHead, isSuperAdmin: true }
    const r = await submitApproval(c.id,manager.id,hod.id,loi,sender,null,(await approvalView(c.id,hr)).candidateUpdatedAt)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    expect((await recruitmentInbox(hrHead)).find(x=>x.id===r.id)?.stageLabel).toBe('HR Head')
    const requestId = (await approvalView(c.id,hr)).row!.requestId
    expect((await approvalsService.listToDecide(hrHead)).some(x=>x.id===requestId)).toBe(true)
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    expect((await approvalView(c.id,hr)).ready).toBe(true)
  })

})
