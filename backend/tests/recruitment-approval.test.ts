import { createHash } from 'node:crypto'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { createdBy, prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { candidatesService, offerLettersService } from '#modules/candidates'
import { designationsService, plantsService } from '#modules/organization'
import { getChecklist } from '../src/modules/candidates/joining/joining.service.js'
import { advanceRecruitment, approveHiringBatch, approvalView, approverOptions, decideApproval, recruitmentInbox, submitApproval } from '../src/modules/candidates/recruitment-approvals/recruitment-approvals.service.js'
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
    hrHead = { ...userWith(hrEmployee, []), activeRoleId: roles[0]!.id }
    ceo = { ...userWith(ceoEmployee, []), activeRoleId: roles[1]!.id }
    outside = { ...userWith(other, []), activeRoleId: roles[1]!.id }
    loi = (await prisma.letterTemplate.create({ data: { kind:'LETTER_OF_INTENT',name:`LOI ${company.code}`,body:'{}',...createdBy(0) } })).id
    offer = (await prisma.letterTemplate.create({ data: { kind:'OFFER_LETTER',name:`Offer ${company.code}`,body:'{}',...createdBy(0) } })).id
  })
  async function candidate() {
    return candidatesService.createCandidate({
      firstName:'QA candidate',lastName:company.code,mobile:'9000000500',personalEmail:'candidate-loi@demo.example',companyId:company.id,plantId:plant.id,departmentId:department.id,designationId:designation.id,
      joiningType:'OVERSEAS',employmentType:'PERMANENT',workforceCategory:'WHITE_COLLAR',annualCtc:2_400_000,
      proposedJoiningDate:new Date('2099-01-15'),offerValidUntil:new Date('2099-01-10'),
    },hr)
  }
  async function submit(id: number, same: boolean, expected: number | null = null) {
    const view = await approvalView(id,hr)
    return submitApproval(id,same ? hod.id : manager.id,hod.id,hr,expected,view.candidateUpdatedAt)
  }
  it('combines only manager and HOD; never skips HR Head or CEO', () => {
    expect(advanceRecruitment(0,3,3,'APPROVE')).toEqual({stages:['Reporting Manager','HOD'],next:2,status:'PENDING'})
    expect(advanceRecruitment(0,2,3,'APPROVE')).toEqual({stages:['Reporting Manager'],next:1,status:'PENDING'})
    expect(advanceRecruitment(2,3,3,'APPROVE')).toMatchObject({next:3,status:'PENDING'})
    expect(advanceRecruitment(3,3,3,'APPROVE')).toMatchObject({next:4,status:'APPROVED'})
  })
  it('blocks both letter types, then requires CEO before LOI and reuses approval for unchanged full offer', async () => {
    const c = await candidate()
    expect((await approverOptions(c.id,'hod','',hr)).suggested?.id).toBe(hod.id)
    await expect(offerLettersService.sendOffer(c.id,loi,hr)).rejects.toThrow('CEO approval')
    await expect(offerLettersService.sendOffer(c.id,offer,hr)).rejects.toThrow('CEO approval')
    const r = await submit(c.id,true)
    const holder = userWith(hod,[])
    expect((await recruitmentInbox(holder)).find(x=>x.id===r.id)?.stageLabel).toBe('Reporting Manager + HOD')
    expect((await recruitmentInbox(holder)).find(x=>x.id===r.id)?.pay).toBeNull()
    await expect(decideApproval(r.id,0,'APPROVE',undefined,hr)).rejects.toThrow('not assigned')
    await decideApproval(r.id,0,'APPROVE',undefined,holder)
    await expect(decideApproval(r.id,0,'APPROVE',undefined,holder)).rejects.toThrow('changed')
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    await expect(offerLettersService.sendOffer(c.id,loi,hr)).rejects.toThrow('CEO approval')
    await expect(decideApproval(r.id,3,'APPROVE',undefined,outside)).rejects.toThrow('not assigned')
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    expect((await approvalView(c.id,hr)).ready).toBe(true)
    await expect(offerLettersService.sendOffer(c.id,offer,hr)).rejects.toThrow('accept the Letter of Intent online')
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
    expect((await approvalView(c.id,hr)).row).toMatchObject({status:'RETURNED'})
    r = await submit(c.id,true,r.id)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(hod,[]))
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    await decideApproval(r.id,3,'REJECT','Role level is not approved.',ceo)
    expect((await approvalView(c.id,hr)).row?.status).toBe('REJECTED')
    r = await submit(c.id,true,r.id)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(hod,[]))
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    await candidatesService.updateCandidate({id:c.id,annualCtc:2_500_000},hr)
    expect((await approvalView(c.id,hr)).row?.status).toBe('SUPERSEDED')
    await expect(offerLettersService.sendOffer(c.id,offer,hr)).rejects.toThrow('CEO approval')
  })
  it('keeps named approvals in self-service and never bypasses the appointed HOD', async () => {
    const c = await candidate()
    // Another HOD-named role holder with access to this site must not replace the appointed HOD.
    const hodRole = await prisma.role.upsert({ where: { name: 'HOD' }, create: { name: 'HOD', ...createdBy(0) }, update: {}, select: { id: true } })
    const impostor = await createEmployee(place)
    await giveLogin(impostor.id, [{ roleId: hodRole.id, companyId: company.id }])
    const view = await approvalView(c.id, hr)
    await expect(submitApproval(c.id, manager.id, impostor.id, hr, null, view.candidateUpdatedAt)).rejects.toThrow('eligible HOD')
    expect((await approverOptions(c.id, 'hod', '', hr)).people.map(p => p.id)).toEqual([hod.id])
    const r = await submit(c.id, false)
    // The named manager acting with a role active is refused: named steps are decided in self-service only.
    await expect(decideApproval(r.id, 0, 'APPROVE', undefined, { ...userWith(manager, []), activeRoleId: managerRoleId })).rejects.toThrow('not assigned')
    expect((await recruitmentInbox({ ...userWith(manager, []), activeRoleId: managerRoleId })).find(x => x.id === r.id)).toBeUndefined()
    await decideApproval(r.id, 0, 'APPROVE', undefined, userWith(manager, []))
  })
  it('bulk approves only selected stages and rolls back all decisions when one item is stale', async () => {
    const a = await candidate(), b = await candidate()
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

})
