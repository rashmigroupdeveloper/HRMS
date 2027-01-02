import ExcelJS from 'exceljs'
import { PDFDocument } from 'pdf-lib'
import { signaturePng } from './helpers/signature.js'
import { once } from 'node:events'
import { createApp } from '../src/app.js'
import { testCandidateMasters, approveReviewDocuments, attachReviewPayslip, createApprovedCandidate, prepareAcceptedOverseasCandidate, testLoiTemplateId } from './helpers/candidates.js'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { env } from '#core/config/env'
import * as mailer from '#core/mail/mailer'
import { runAfterSent } from '#core/mail/after-sent'
import { retryDueMails } from '#core/mail/retry'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ORPCError } from '@orpc/server'
import { createdBy, prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { candidateDocumentsService, candidatePortalService, candidatesService, offerLettersService } from '#modules/candidates'
import { designationsService, plantsService } from '#modules/organization'
import { hodsService } from '#modules/employees'
import { approvalsService } from '#modules/approvals'
import { saveChain } from '../src/modules/approvals/chains/chains.service.js'
import { completeJoining, getChecklist } from '../src/modules/candidates/joining/joining.service.js'
import { getJoiningForm, saveJoiningFormFor } from '../src/modules/candidates/joining-form/joining-form.service.js'
import { approveHiringBatch, approvalView, approverOptions, countPendingLois, decideApproval, decideReviewDocument, exportPendingLois, recruitmentInbox, reviewDocuments, submitApproval } from '../src/modules/candidates/recruitment-approvals/recruitment-approvals.service.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { createCompany, createDepartment, createEmployee, createPlant } from './helpers/organization.js'
import { row as scopeRow, userWith } from './helpers/users.js'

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
    // a real (blank) PDF: accepting online puts the signature on a copy of it
    const letterFile = await PDFDocument.create()
    letterFile.addPage()
    vi.spyOn(writer, 'writeLetter').mockResolvedValue(Buffer.from(await letterFile.save()))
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
    const c = await createApprovedCandidate({
      firstName:'QA candidate',lastName:company.code,mobile:'9000000500',personalEmail:'candidate-loi@demo.example',companyId:company.id,plantId:plant.id,departmentId:department.id,designationId:designation.id,
      joiningType:'OVERSEAS',employmentType:'PERMANENT',workforceCategory:'WHITE_COLLAR',annualCtc:2_400_000,
      proposedJoiningDate:new Date('2099-01-15'),offerValidUntil:new Date('2099-01-10'),
      // above every probation pay these tests change to
      stagePays:[{stage:'CONFIRMED',annualCtc:2_600_000,salaryLines:[]}],
    },hr,{managerId:same?hod.id:manager.id,hodId:hod.id})
    // the review's documents (2026-12-18): payslips
    await attachReviewPayslip(c.id)
    return c
  }
  // the HR Head and the CEO are named when the review is sent (2026-12-18)
  async function submit(id: number, same: boolean, expected: number | null = null) {
    const view = await approvalView(id,hr)
    return submitApproval(id,same ? hod.id : manager.id,hod.id,loi,hr,expected,view.candidateUpdatedAt,{hrHeadId:hrHead.employeeId,ceoId:ceo.employeeId})
  }
  // the HR Head approves the review's documents, then their step
  async function hrHeadApproves(reviewId: number, candidateId: number, who = hrHead) {
    await approveReviewDocuments(candidateId, who.employeeId)
    await decideApproval(reviewId,2,'APPROVE',undefined,who)
  }
  const pdf = () => new File([Buffer.from('%PDF-1.4\n%%EOF')], 'synthetic.pdf', { type:'application/pdf' })
  async function storeReviewFile(candidateId: number) {
    await prisma.candidateDocument.deleteMany({ where:{candidateId} })
    await candidateDocumentsService.uploadDocument({candidateId,type:'PREVIOUS_PAYSLIP',file:pdf()},hr.employeeId)
  }
  async function signOverseasForm(candidateId: number, letterId: number, code: string) {
    await prepareAcceptedOverseasCandidate(candidateId, company.code + candidateId)
    await candidateDocumentsService.uploadDocument({candidateId,type:'PASSPORT_COPY',file:pdf()},SYSTEM_ACTOR)
    const photo = new File([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aR9sAAAAASUVORK5CYII=', 'base64')], 'photo.png', {type:'image/png'})
    await candidateDocumentsService.uploadDocument({candidateId,type:'PHOTO',file:photo},SYSTEM_ACTOR)
    await prisma.offerLetter.update({where:{id:letterId},data:{otpHash:createHash('sha256').update(`${letterId}:${code}`).digest('hex'),otpValidUntil:new Date(Date.now()+60000)}})
    const name = `QA candidate ${company.code}`
    await candidatePortalService.submit(candidateId,{code,name,agreed:true},{ip:null,userAgent:null})
    return name
  }
  async function joiningInput(candidateId: number) {
    const checklist = await getChecklist(candidateId)
    const tasks = await prisma.joiningTaskType.findMany({
      where:{isActive:true,OR:[{joiningTypes:{isEmpty:true}},{joiningTypes:{has:'OVERSEAS'}}]},
      select:{id:true},
    })
    return {
      candidateId, dateOfJoining:new Date(checklist.localToday), salesClassification:'NON_SALES' as const,
      appointmentTemplateId:null, noJoiningTasks:tasks.length===0, skipTaskTypeIds:tasks.map(task=>task.id),
    }
  }
  it('requires all four configured human checks and refuses an automatic or shortened chain', async () => {
    await expect(saveChain(hr,{kind:'HIRING',companyId:company.id,steps:[{approverType:'HOD'}]})).rejects.toThrow('It has 1 step. Hiring / LOI needs exactly 4 steps')
    const steps=(overrides:Record<number,object>)=>[{approverType:'REPORTING_MANAGER'},{approverType:'HOD'},{approverType:'ROLE',roleId:hrHead.activeRoleId},{approverType:'ROLE',roleId:ceo.activeRoleId}].map((s,n)=>({...s,...overrides[n]})) as Parameters<typeof saveChain>[1]['steps']
    await expect(saveChain(hr,{kind:'HIRING',companyId:company.id,steps:steps({3:{roleId:hrHead.activeRoleId}})})).rejects.toThrow('Steps 3 and 4 use the same role')
    await expect(saveChain(hr,{kind:'HIRING',companyId:company.id,steps:steps({0:{allowDelegation:true}})})).rejects.toThrow('Step 1: untick "Allow dated delegation"')
  })
  it('takes an authenticated ATS draft through CEO approval, both letters and joining', async ({ onTestFinished }) => {
    const bridge = await createEmployee(place)
    const role = await createRole({ ONBOARDING: 'WRITE' })
    const account = await giveLogin(bridge.id, [{ roleId: role.id, companyId: company.id }])
    const previous = {
      ATS_DRAFT_BRIDGE_SECRET: env.ATS_DRAFT_BRIDGE_SECRET,
      ATS_DRAFT_BRIDGE_ACCOUNT_ID: env.ATS_DRAFT_BRIDGE_ACCOUNT_ID,
      ATS_DRAFT_BRIDGE_ROLE_ID: env.ATS_DRAFT_BRIDGE_ROLE_ID,
    }
    const secret = randomBytes(32).toString('base64url')
    const server = createApp().listen(0, '127.0.0.1')
    onTestFinished(() => {
      Object.assign(env, previous)
      server.close()
    })
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('No test HTTP address')
    env.ATS_DRAFT_BRIDGE_SECRET = secret
    env.ATS_DRAFT_BRIDGE_ROLE_ID = role.id
    env.ATS_DRAFT_BRIDGE_ACCOUNT_ID = account.id
    const base = `http://127.0.0.1:${address.port}/api/rpc/candidates/ats`
    const rpc = (method: string, json: unknown, token = secret) => fetch(base + '/' + method, {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ json }),
    })
    const selectionId = randomUUID()
    const approvalReference = 'ATS-' + randomUUID()
    const registration = await rpc('vacancy', {
      ...place, title: 'Test intake', approvalReference, approvedOn: '2026-01-01',
      managerId: hod.id, hodId: hod.id, annualCtcMin: 1, annualCtcMax: 2400000, currency: 'INR', openings: 1,
    })
    expect(registration.status).toBe(200)
    const vacancy = { id: (await registration.json()).json.approvedPositionId as number }
    const terms = {
      ...place, ...await testCandidateMasters(), designationId: designation.id, approvedPositionId: vacancy.id,
      firstName: 'QA candidate', lastName: company.code, mobile: '9000000500', personalEmail: 'candidate-loi@demo.example',
      hiringReason: 'NEW_POSITION', joiningType: 'OVERSEAS', employmentType: 'PERMANENT', workforceCategory: 'WHITE_COLLAR',
      annualCtc: 2400000, ctcCurrency: 'INR', proposedJoiningDate: '2099-01-15',
    }
    const packet = { selectionId, approvalReference, terms }
    expect((await rpc('draft', packet, 'B'.repeat(43))).status).toBe(401)
    const responses = await Promise.all([rpc('draft', packet), rpc('draft', packet)])
    const receipts = await Promise.all(responses.map(async response => {
      expect(response.status).toBe(200)
      return (await response.json()).json
    }))
    expect(receipts[1]).toEqual(receipts[0])
    const c = { id: receipts[0].candidateId as number, personalEmail: terms.personalEmail }
    const progress = async (status: string, reserved = 0, employeeId: number | null = null) => {
      const response = await rpc('progress', { selectionId })
      expect(response.status).toBe(200)
      expect((await response.json()).json).toMatchObject({
        selectionId, candidateId: c.id, approvedPositionId: vacancy.id, status, employeeId,
        capacity: { openings: 1, reserved, joined: employeeId ? 1 : 0, closed: false },
      })
    }
    await progress('DRAFT')
    // HR Operations owns validity, review evidence and all subsequent decisions.
    await candidatesService.updateCandidate({ id: c.id, offerValidUntil: new Date('2099-01-10') }, hr)
    await attachReviewPayslip(c.id)
    await storeReviewFile(c.id)
    expect((await approverOptions(c.id,'hod','',hr)).suggested?.id).toBe(hod.id)
    await expect(offerLettersService.sendOffer(c.id,loi,hr)).rejects.toThrow('CEO approval')
    await expect(offerLettersService.sendOffer(c.id,offer,hr)).rejects.toThrow('CEO approval')
    // the ATS packet has no confirmed pay: HR enters it before the review (the user, 2026-12-27)
    await expect(submit(c.id,true)).rejects.toThrow('pay after confirmation')
    await candidatesService.updateCandidate({ id: c.id, stagePays: [{ stage: 'CONFIRMED', annualCtc: 2_400_000, salaryLines: [] }] }, hr)
    const r = await submit(c.id,true)
    await progress('HIRING_REVIEW')
    // the manager is the HOD: one approval, at the HOD step - the manager step is skipped with why (2026-12-18)
    expect((await candidatesService.listCandidates({companyId:company.id},hr)).find(x=>x.id===c.id)?.hiringApproval)
      .toEqual({status:'PENDING',stage:1,heldReason:null})
    expect((await approvalView(c.id,hr)).row?.skips[0]).toMatch(/is also the HOD/)
    const holder = userWith(hod,[])
    expect((await recruitmentInbox(holder)).find(x=>x.id===r.id)?.stageLabel).toBe('HOD (also Reporting Manager)')
    // the LOI the review was sent with (the user, 2026-12-13): every reviewer may open it, nobody outside the review
    const requestId = (await approvalView(c.id,hr)).row!.requestId
    expect((await recruitmentInbox(holder)).find(x=>x.id===r.id)?.loi).toMatchObject({ templateId: loi })
    await expect(offerLettersService.previewReviewLoi(requestId,holder)).resolves.toBeDefined()
    await expect(offerLettersService.previewReviewLoi(requestId,outside)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    // every reviewer sees the proposed pay of the review in front of them, Salary access or not (2026-12-13)
    expect((await recruitmentInbox(holder)).find(x=>x.id===r.id)?.pay).toMatchObject({annual:2_400_000})
    await expect(decideApproval(r.id,1,'APPROVE',undefined,hr)).rejects.toThrow('not assigned')
    // the HR Head and CEO are named already, but see the review only once it reaches them (the user, 2026-12-18)
    await expect(reviewDocuments(hrHead,requestId)).rejects.toMatchObject({code:'NOT_FOUND'})
    await expect(reviewDocuments(ceo,requestId)).rejects.toMatchObject({code:'NOT_FOUND'})
    await decideApproval(r.id,1,'APPROVE',undefined,holder)
    await expect(decideApproval(r.id,1,'APPROVE',undefined,holder)).rejects.toThrow('changed')
    // the review's documents (2026-12-18): every reviewer sees them, only the HR Head approves them, before their step
    const docs = await reviewDocuments(holder,requestId)
    expect(docs).toMatchObject({canDecide:false,documents:[{type:'PREVIOUS_PAYSLIP',verificationStatus:'PENDING'}]})
    await expect(reviewDocuments(outside,requestId)).rejects.toMatchObject({code:'NOT_FOUND'})
    await expect(decideReviewDocument(holder,{requestId,documentId:docs.documents[0]!.id,approve:true})).rejects.toMatchObject({code:'FORBIDDEN'})
    await expect(decideApproval(r.id,2,'APPROVE',undefined,hrHead)).rejects.toThrow('approves every document')
    expect((await reviewDocuments(hrHead,requestId)).canDecide).toBe(true)
    await decideReviewDocument(hrHead,{requestId,documentId:docs.documents[0]!.id,approve:true})
    await decideApproval(r.id,2,'APPROVE',undefined,hrHead)
    await expect(offerLettersService.sendOffer(c.id,loi,hr)).rejects.toThrow('CEO approval')
    await expect(decideApproval(r.id,3,'APPROVE',undefined,outside)).rejects.toThrow('not assigned')
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    await progress('HIRING_APPROVED')
    expect((await candidatesService.listCandidates({companyId:company.id},hr)).find(x=>x.id===c.id)?.hiringApproval)
      .toEqual({status:'APPROVED',stage:null,heldReason:null})
    expect((await approvalView(c.id,hr)).ready).toBe(true)
    expect((await approvalsService.listDecided(ceo)).some(r=>r.feature==='HIRING'&&r.candidate?.id===c.id)).toBe(true)
    await expect(offerLettersService.sendOffer(c.id,offer,hr)).rejects.toThrow('accept the Letter of Intent online')
    // the approved LOI only: another template needs a new review (2026-12-13)
    expect((await offerLettersService.listTemplatesForOffer(c.id,'LETTER_OF_INTENT',hr)).approvedTemplateId).toBe(loi)
    await expect(offerLettersService.sendOffer(c.id,await testLoiTemplateId(),hr)).rejects.toThrow('approved with another template')
    // CC (the user, 2026-12-22): an unknown code or someone without an e-mail address is refused before anything is written
    await expect(offerLettersService.sendOffer(c.id,loi,hr,['NOSUCH999'])).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(offerLettersService.sendOffer(c.id,loi,hr,[hod.employeeCode])).rejects.toThrow('cannot be copied')
    expect(await prisma.offerLetter.count({where:{candidateId:c.id}})).toBe(0)
    const colleague = await createEmployee(place)
    const colleagueMail = `cc-${randomUUID()}@example.test`
    await prisma.employee.update({where:{id:colleague.id},data:{workEmail:colleagueMail}})
    const mails = vi.spyOn(mailer,'sendMail')
    let sent: Awaited<ReturnType<typeof offerLettersService.sendOffer>>
    try {
      sent = await offerLettersService.sendOffer(c.id,loi,hr,[colleague.employeeCode])
      const letterMail = mails.mock.calls.map(([m])=>m).find(m=>m.to===c.personalEmail)!
      expect(letterMail.cc).toEqual([colleagueMail])
      expect(letterMail.attachments).toHaveLength(1)
      // named back only when the e-mail went out (the test server may only save it to the outbox)
      expect(sent.cc).toEqual(sent.emailedTo ? [{employeeCode:colleague.employeeCode,name:expect.any(String)}] : [])
    } finally {
      mails.mockRestore()
    }
    await progress('LOI_SENT', 1)
    expect(sent.candidate.loiNumber).toBeTruthy()
    // a new link copies colleagues too, as the first send (2026-12-22) - the same letter, no new revision
    const resent = vi.spyOn(mailer,'sendMail')
    let again: Awaited<ReturnType<typeof offerLettersService.newLink>>
    try {
      again = await offerLettersService.newLink(c.id,hr,[colleague.employeeCode])
      expect(resent.mock.calls.map(([m])=>m).find(m=>m.to===c.personalEmail)!.cc).toEqual([colleagueMail])
      expect('cc' in again && again.cc).toEqual(again.emailedTo ? [{employeeCode:colleague.employeeCode,name:expect.any(String)}] : [])
    } finally {
      resent.mockRestore()
    }
    expect(await prisma.offerLetter.count({where:{candidateId:c.id}})).toBe(1)
    await expect(offerLettersService.newLink(c.id,hr,['NOSUCH999'])).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(offerLettersService.acceptOnPaper(c.id,hr)).rejects.toThrow('must accept this letter online')
    const letter = await prisma.offerLetter.findFirstOrThrow({where:{candidateId:c.id,kind:'LETTER_OF_INTENT'}})
    const code = '429618'
    await prisma.offerLetter.update({where:{id:letter.id},data:{otpHash:createHash('sha256').update(`${letter.id}:${code}`).digest('hex'),otpValidUntil:new Date(Date.now()+60000)}})
    // the first link stopped working with the new one
    const token = new URL(again.link).pathname.split('/').at(-1)!
    await offerLettersService.acceptOnline({token,code,name:`QA candidate ${company.code}`,signature:signaturePng()},{ip:null,userAgent:null})
    await progress('LOI_ACCEPTED', 1)
    expect((await approvalView(c.id,hr)).ready).toBe(true)
    const formal = await offerLettersService.sendOffer(c.id,offer,hr)
    await progress('FORMAL_OFFER_SENT', 1)
    expect(formal.candidate.offerNumber).toBeTruthy()
    // the offer is out: it can no longer be skipped (2026-12-13)
    await expect(offerLettersService.skipOffer(c.id,hr)).rejects.toThrow('only once the Letter of Intent is accepted')
    await expect(offerLettersService.acceptOnPaper(c.id,hr)).rejects.toThrow('must accept this letter online')
    const second = await prisma.offerLetter.findFirstOrThrow({where:{candidateId:c.id,kind:'OFFER_LETTER'}})
    await prisma.offerLetter.update({where:{id:second.id},data:{otpHash:createHash('sha256').update(`${second.id}:${code}`).digest('hex'),otpValidUntil:new Date(Date.now()+60000)}})
    await offerLettersService.acceptOnline({token:new URL(formal.link).pathname.split('/').at(-1)!,code,name:`QA candidate ${company.code}`,signature:signaturePng()},{ip:null,userAgent:null})
    // after the CEO's approval only Master Control changes the offer - the e-mail too (the user, 2026-12-18)
    await expect(candidatesService.updateCandidate({id:c.id,personalEmail:null},hr)).rejects.toMatchObject({code:'FORBIDDEN'})
    await prisma.candidate.update({where:{id:c.id},data:{personalEmail:null},select:{id:true}})
    const checklist = await getChecklist(c.id)
    expect(checklist.items.find(x=>x.key==='online-loi')?.ok).toBe(true)
    expect(checklist.items.find(x=>x.key==='online-offer')?.ok).toBe(true)
    expect(checklist.items.find(x=>x.key==='signed')).toMatchObject({ok:false,required:true})
    expect(checklist.ready).toBe(false)
    await prisma.candidate.update({where:{id:c.id},data:{personalEmail:c.personalEmail}})
    // the joining-form link copies nobody
    await expect(offerLettersService.newLink(c.id,hr,[colleague.employeeCode])).rejects.toThrow('not on the joining-form link')
    await offerLettersService.newLink(c.id,hr)
    await signOverseasForm(c.id,second.id,code)
    await progress('JOINING', 1)
    // the HOD named in hiring is the new employee's HOD (the user, 2026-12-23) - here also the head of their own
    // department, so the post is followed and no chosen HOD is stored
    expect((await getChecklist(c.id)).hod).toMatchObject({employeeCode:hod.employeeCode,fromHiring:false})
    const joined = await completeJoining(await joiningInput(c.id),hr)
    expect(joined.candidate).toMatchObject({status:'JOINED',offerNumber:formal.candidate.offerNumber})
    const row = await prisma.candidate.findUniqueOrThrow({where:{id:c.id},select:{employeeId:true}})
    const joiner = await prisma.employee.findUniqueOrThrow({where:{id:row.employeeId!},select:{hodPostId:true,chosenHodId:true}})
    expect(joiner.chosenHodId).toBeNull()
    expect(await hodsService.hodOf(joiner)).toBe(hod.id)
    expect(await prisma.employeeSalary.count({where:{employeeId:row.employeeId!}})).toBe(1)
    await progress('JOINED', 0, row.employeeId)
  })
  // the user, 2026-12-23: HR hears of the candidate's answer - who added the candidate, who sent the letter, the HR Head -
  // in ONE e-mail, with the colleagues copied on the letter in Cc; someone who is HR and copied too is only in the Cc
  it('e-mails HR and the copied colleagues once each when the candidate accepts or declines, never the pay', async () => {
    const c = await candidate(true)
    await storeReviewFile(c.id)
    const r = await submit(c.id,true)
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await hrHeadApproves(r.id,c.id)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    const creator = await createEmployee(place), sender = await createEmployee(place), colleague = await createEmployee(place)
    const address = (who: string) => `${who}-${randomUUID()}@example.test`
    const emails = { creator: address('creator'), sender: address('sender'), hrHead: address('hrhead'), colleague: address('colleague') }
    await prisma.employee.update({where:{id:creator.id},data:{workEmail:emails.creator}})
    await prisma.employee.update({where:{id:sender.id},data:{workEmail:emails.sender}})
    await prisma.employee.update({where:{id:colleague.id},data:{workEmail:emails.colleague}})
    await prisma.employee.update({where:{id:hrHead.employeeId},data:{workEmail:emails.hrHead}})
    await prisma.candidate.update({where:{id:c.id},data:{createdById:creator.id}})
    const code = '731905', name = `QA candidate ${company.code}`, proof = {ip:null,userAgent:null}
    // the sent letter's token, with a known code and sent by `sentById`
    const ready = async (link: string, kind: 'LETTER_OF_INTENT' | 'OFFER_LETTER', sentById: number) => {
      const letter = await prisma.offerLetter.findFirstOrThrow({where:{candidateId:c.id,kind}})
      await prisma.offerLetter.update({where:{id:letter.id},data:{sentById,otpHash:createHash('sha256').update(`${letter.id}:${code}`).digest('hex'),otpValidUntil:new Date(Date.now()+60000)}})
      return new URL(link).pathname.split('/').at(-1)!
    }
    const copiedOn = async (kind: 'LETTER_OF_INTENT' | 'OFFER_LETTER') =>
      (await prisma.offerLetterCc.findMany({where:{offerLetter:{candidateId:c.id,kind}},select:{employeeId:true}})).map(x=>x.employeeId).sort()
    // the mail server accepts every e-mail (the mailer then records the delivery - after-sent.ts), except the letters
    // while `away`: they fail, as the real mailer keeps them for the worker
    let away = false
    const kept: mailer.Mail[] = []
    const mails = vi.spyOn(mailer,'sendMail').mockImplementation(async (m) => {
      if (away && m.kind === 'CANDIDATE_LETTER') { kept.push(m); throw new Error('Synthetic mail server away') }
      await runAfterSent(m.afterSent)
      return 'SENT'
    })
    // the worker delivers a kept letter on a later try
    const deliverLater = async (m: mailer.Mail) => {
      const { id } = (await mailer.enqueueMail(m, SYSTEM_ACTOR, prisma))!
      const row = await prisma.mailRetry.findUniqueOrThrow({where:{id}})
      const due = vi.spyOn(prisma.mailRetry,'findMany').mockResolvedValueOnce([row])
      try { expect(await retryDueMails(async () => 'SENT')).toContain('1 tried: 1 sent') } finally { due.mockRestore() }
      expect(await prisma.mailRetry.findUnique({where:{id}})).toBeNull()
    }
    const emailedAt = async () => (await prisma.offerLetter.findFirstOrThrow({where:{candidateId:c.id,kind:'LETTER_OF_INTENT'}})).emailedAt
    const toHr = () => mails.mock.calls.map(([m])=>m).filter(m=>m.kind==='CANDIDATE_ANSWERED')
    const list = (to: string) => to.split(',').map(e=>e.trim()).sort()
    try {
      // the first try fails: nothing is recorded yet; the worker's later try records it (the user, 2026-12-23)
      away = true
      const first = await offerLettersService.sendOffer(c.id,loi,hr,[colleague.employeeCode])
      expect(first.emailError).toContain('Synthetic mail server away')
      expect(await copiedOn('LETTER_OF_INTENT')).toEqual([])
      expect(await emailedAt()).toBeNull()
      await deliverLater(kept[0]!)
      expect(await copiedOn('LETTER_OF_INTENT')).toEqual([colleague.id])
      expect(await emailedAt()).not.toBeNull()
      // a new link fails too and waits; a newer one goes out - copying colleagues, it replaces the kept list (the
      // creator is HR and copied); the waiting one delivered late changes nothing
      await offerLettersService.newLink(c.id,hr,[sender.employeeCode])
      away = false
      const again = await offerLettersService.newLink(c.id,hr,[colleague.employeeCode,creator.employeeCode])
      expect(await copiedOn('LETTER_OF_INTENT')).toEqual([colleague.id,creator.id].sort())
      await deliverLater(kept[1]!)
      expect(await copiedOn('LETTER_OF_INTENT')).toEqual([colleague.id,creator.id].sort())
      const loiToken = await ready(again.link,'LETTER_OF_INTENT',sender.id)
      await expect(offerLettersService.acceptOnline({token:loiToken,code:'000000',name,signature:signaturePng()},proof)).rejects.toThrow('Wrong code')
      await offerLettersService.acceptOnline({token:loiToken,code,name,signature:signaturePng()},proof)
      await vi.waitFor(()=>expect(toHr()).toHaveLength(1))
      const accepted = toHr()[0]!
      expect(list(accepted.to)).toEqual([emails.sender,emails.hrHead].sort())
      expect([...accepted.cc!].sort()).toEqual([emails.colleague,emails.creator].sort())
      expect(accepted.subject).toContain('accepted the Letter of Intent')
      expect(accepted.text).toContain(`/manage/onboarding/${c.id}`)
      expect(accepted.text).not.toMatch(/2,?400,?000|24,00,000|CTC|salary/i)
      expect(accepted.attachments).toBeUndefined()
      mails.mockClear()
      // the creator sends the formal offer, nobody copied: one e-mail, the creator once, no Cc
      const formal = await offerLettersService.sendOffer(c.id,offer,hr)
      expect(await copiedOn('OFFER_LETTER')).toEqual([])
      const offerToken = await ready(formal.link,'OFFER_LETTER',creator.id)
      await offerLettersService.declineOnline({token:offerToken,code,reason:'Took another role'},proof)
      await vi.waitFor(()=>expect(toHr()).toHaveLength(1))
      const declined = toHr()[0]!
      expect(list(declined.to)).toEqual([emails.creator,emails.hrHead].sort())
      expect(declined.cc).toBeUndefined()
      expect(declined.subject).toContain('declined the offer letter')
      expect(declined.text).toContain('Took another role')
    } finally {
      mails.mockRestore()
      await prisma.employee.update({where:{id:hrHead.employeeId},data:{workEmail:null}})
    }
  })
  it('requires the correct sequential approver, records return/reject, and locks the approved offer to Master Control', async () => {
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
    await hrHeadApproves(r.id,c.id)
    await decideApproval(r.id,3,'REJECT','Role level is not approved.',ceo)
    expect((await approvalView(c.id,hr)).row?.status).toBe('REJECTED')
    r = await submit(c.id,false,r.id)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await hrHeadApproves(r.id,c.id)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    // approved: the pay is Master Control's to change now; the joining date stays HR's, the approval standing
    await expect(candidatesService.updateCandidate({id:c.id,annualCtc:2_500_000},hr)).rejects.toThrow('only Master Control')
    await candidatesService.updateCandidate({id:c.id,proposedJoiningDate:new Date('2099-01-20')},hr)
    // the whole "Dates, probation and notice" section stays HR's too (the user, 2026-12-22)
    await candidatesService.updateCandidate({id:c.id,offerValidUntil:new Date('2099-01-12'),probationMonths:3,noticeMonthsProbation:'1M',noticeMonthsConfirmed:'2M'},hr)
    const saved = await candidatesService.getCandidate(c.id)
    expect([saved.probationMonths,saved.noticeMonthsProbation,saved.noticeMonthsConfirmed]).toEqual([3,'1M','2M'])
    expect((await approvalView(c.id,hr)).row?.status).toBe('APPROVED')
    expect((await approvalView(c.id,hr)).ready).toBe(true)
  })
  // the user, 2027-01-02: HR corrects the designation and position after the CEO's approval, until the offer is accepted
  it('lets HR change the designation and position after the CEO approved, and sends the LOI again', async () => {
    const c = await candidate(true)
    await storeReviewFile(c.id)
    // the vacancy names the position: before the approval the candidate's must be that one
    await prisma.approvedPosition.update({where:{id:c.approvedPositionId!},data:{positionId:c.position!.id}})
    const tag = randomUUID().slice(0,8)
    const other = await designationsService.createDesignation({name:`Corrected role ${tag}`},SYSTEM_ACTOR)
    const post = await prisma.position.create({data:{name:`Corrected post ${tag}`,...createdBy(0)},select:{id:true}})
    const editor = userWith(await createEmployee(place),[{access:{ONBOARDING:'WRITE'},rows:[scopeRow(company.id,null,null)]}])
    await expect(candidatesService.updateCandidate({id:c.id,positionId:post.id},editor)).rejects.toThrow('must match the approved vacancy')
    const r = await submit(c.id,true)
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await hrHeadApproves(r.id,c.id)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    const first = await offerLettersService.sendOffer(c.id,loi,hr)
    await candidatesService.updateCandidate({id:c.id,designationId:other.id,positionId:post.id},editor)
    const view = await approvalView(c.id,hr)
    expect(view).toMatchObject({candidateStatus:'DRAFT',ready:true,vacancyMismatch:['position'],row:{status:'APPROVED'}})
    expect(view.row?.changes.at(-1)?.summary).toContain(`Designation: ${designation.name} → Corrected role ${tag}`)
    expect(view.row?.changes.at(-1)?.summary).toContain(`Corrected post ${tag}`)
    // everything else stays Master Control's, and another company's HR cannot reach the candidate
    await expect(candidatesService.updateCandidate({id:c.id,designationId:designation.id,annualCtc:2_450_000},editor)).rejects.toThrow('only Master Control')
    const stranger = userWith(await createEmployee(place),[{access:{ONBOARDING:'WRITE'},rows:[scopeRow((await createCompany()).id,null,null)]}])
    await expect(candidatesService.updateCandidate({id:c.id,designationId:designation.id},stranger)).rejects.toMatchObject({code:'NOT_FOUND'})
    // the revised LOI needs no new approval; once accepted, a correction asks for the candidate's acceptance again
    const again = await offerLettersService.sendOffer(c.id,loi,hr)
    expect(again.candidate.loiNumber).toBe(first.candidate.loiNumber)
    const letter = await prisma.offerLetter.findFirstOrThrow({where:{candidateId:c.id},orderBy:{revision:'desc'}})
    const code = '518204'
    await prisma.offerLetter.update({where:{id:letter.id},data:{otpHash:createHash('sha256').update(`${letter.id}:${code}`).digest('hex'),otpValidUntil:new Date(Date.now()+60000)}})
    await offerLettersService.acceptOnline({token:new URL(again.link).pathname.split('/').at(-1)!,code,name:`QA candidate ${company.code}`,signature:signaturePng()},{ip:null,userAgent:null})
    await candidatesService.updateCandidate({id:c.id,designationId:designation.id},editor)
    expect(await prisma.candidate.findUniqueOrThrow({where:{id:c.id},select:{status:true,loiAcceptedAt:true}})).toEqual({status:'DRAFT',loiAcceptedAt:null})
    // an accepted offer stays locked for HR
    await prisma.candidate.update({where:{id:c.id},data:{status:'ACCEPTED'},select:{id:true}})
    await expect(candidatesService.updateCandidate({id:c.id,designationId:other.id},editor)).rejects.toMatchObject({code:'CONFLICT'})
  })
  // the user, 2026-12-18: a change keeps the review in its place; a change by someone in the chain after the steps above
  // them approved opens those steps again, from the one above them
  it('keeps the review in place when the offer changes, reopening only the steps above an approver who changed it', async () => {
    const c = await candidate()
    const r = await submit(c.id,false)
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    // HR, outside the chain, raises the pay: the review stays at the HR Head
    await candidatesService.updateCandidate({id:c.id,annualCtc:2_500_000},hr)
    let view = await approvalView(c.id,hr)
    expect(view.row).toMatchObject({status:'PENDING',stage:2,signed:[true,true,false,false]})
    expect(view.row?.changes.at(-1)?.summary).toContain('Salary (annual fixed CTC): higher than before')
    expect(view.row?.changes.at(-1)?.summary).not.toContain('2500000')
    expect((await recruitmentInbox(hrHead)).some(x=>x.id===r.id)).toBe(true)
    // the Reporting Manager (with Onboarding Edit) lowers it: the HOD's step opens again, theirs stays
    const editor = userWith(manager,[{access:{ONBOARDING:'WRITE'},rows:[scopeRow(company.id,null,null)]}])
    await candidatesService.updateCandidate({id:c.id,annualCtc:2_450_000},editor)
    view = await approvalView(c.id,hr)
    expect(view.row).toMatchObject({status:'PENDING',stage:1,signed:[true,false,false,false]})
    expect(view.row?.changes.at(-1)).toMatchObject({atStepNo:3,reopenedFromStepNo:2})
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await hrHeadApproves(r.id,c.id)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    expect((await approvalView(c.id,hr)).ready).toBe(true)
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
  it('refuses a review whose LOI cannot be written, saving nothing (2026-12-22)', async () => {
    const c = await candidate()
    const writer = await vi.importActual<typeof import('../src/modules/letter-templates/letter-templates.service.js')>('../src/modules/letter-templates/letter-templates.service.js')
    vi.mocked(writer.writeLetter).mockRejectedValueOnce(new ORPCError('BAD_REQUEST', { message: 'The letter needs: Salutation' }))
    await expect(submit(c.id, false)).rejects.toThrow('The Letter of Intent cannot be made - The letter needs: Salutation')
    expect(await prisma.recruitmentApproval.count({ where: { candidateId: c.id } })).toBe(0)
    // the same review goes once the letter can be written
    expect((await submit(c.id, false)).revision).toBe(1)
  })
  it('refuses an edit during the review that leaves its LOI unable to be made, but not one an LOI already failed before (2026-12-22)', async () => {
    const c = await candidate()
    await submit(c.id, false)
    const writer = await vi.importActual<typeof import('../src/modules/letter-templates/letter-templates.service.js')>('../src/modules/letter-templates/letter-templates.service.js')
    const needs = () => new ORPCError('BAD_REQUEST', { message: 'The letter needs: Address' })
    // the edit breaks it: the LOI after the edit fails, before it did not
    vi.mocked(writer.writeLetter).mockRejectedValueOnce(needs())
    await expect(candidatesService.updateCandidate({ id: c.id, mobile: '9000000598' }, hr)).rejects.toThrow("hiring review's Letter of Intent could not be made with it. The letter needs: Address")
    expect((await candidatesService.getCandidate(c.id)).mobile).toBe(c.mobile)
    expect((await approvalView(c.id, hr)).row?.status).toBe('PENDING')
    // it failed already before the edit: the edit is not what broke it
    vi.mocked(writer.writeLetter).mockRejectedValueOnce(needs()).mockRejectedValueOnce(needs())
    await candidatesService.updateCandidate({ id: c.id, mobile: '9000000599' }, hr)
    expect((await candidatesService.getCandidate(c.id)).mobile).toBe('9000000599')
  })
  it('bulk approves only selected stages and rolls back all decisions when one item is stale', async () => {
    const a = await candidate(true), b = await candidate(true)
    const one = await submit(a.id,true), two = await submit(b.id,true)
    const holder = userWith(hod,[])
    await expect(approveHiringBatch([{id:one.id,stage:1},{id:two.id,stage:3}],holder)).rejects.toThrow('step changed')
    expect((await approvalView(a.id,hr)).row?.stage).toBe(1)
    await expect(approveHiringBatch([{id:one.id,stage:1},{id:one.id,stage:1}],holder)).rejects.toThrow('distinct')
    await expect(approveHiringBatch([{id:one.id,stage:1},{id:two.id,stage:1}],hr)).rejects.toThrow('not assigned')
    expect((await approvalView(b.id,hr)).row?.stage).toBe(1)
    expect(await approveHiringBatch([{id:one.id,stage:1},{id:two.id,stage:1}],holder)).toEqual({count:2})
    expect((await approvalView(a.id,hr)).row?.stage).toBe(2)
    expect((await approvalView(b.id,hr)).ready).toBe(false)
    // the HR Head's batch approval waits for the documents too
    await expect(approveHiringBatch([{id:one.id,stage:2}],hrHead)).rejects.toThrow('approves every document')
  })

  it('keeps named decisions in ESS even through generic shared approval APIs', async () => {
    const c=await candidate(), r=await submit(c.id,false)
    const roleViewer={...userWith(manager,[]),activeRoleId:managerRoleId}
    const view=await approvalView(c.id,hr)
    expect((await recruitmentInbox(roleViewer)).some(x=>x.id===r.id)).toBe(false)
    const currentStep = (await recruitmentInbox(userWith(manager,[]))).find(item=>item.id===r.id)!.expectedStepId
    await expect(approvalsService.decide(roleViewer,{id:view.row!.requestId,approve:true,expectedStepId:currentStep})).rejects.toMatchObject({code:'FORBIDDEN',data:{selfServiceOnly:true}})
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
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await expect(approvalsService.decide(hrHead,{id:before.id,approve:true,expectedStepId:sharedStep})).rejects.toThrow('step changed')
    // a change keeps the review with the HR Head (2026-12-18) - in a new round, so a step read before is stale
    const hrStep=(await prisma.approvalRequestStep.findFirstOrThrow({where:{requestId:view.row!.requestId,status:'OPEN'}})).id
    await candidatesService.updateCandidate({id:c.id,annualCtc:2_600_000},hr)
    expect((await recruitmentInbox(hrHead)).some(x=>x.id===r.id)).toBe(true)
    await expect(approvalsService.decide(hrHead,{id:before.id,approve:true,expectedStepId:hrStep})).rejects.toThrow('step changed')
  })

  it('closes an unfinished shared review when HR withdraws the candidate', async () => {
    const c = await candidate()
    const review = await submit(c.id, false)
    await candidatesService.closeCandidateFor({id:c.id,outcome:'WITHDRAWN',reason:'Hiring position closed.'},hr)
    expect((await approvalView(c.id,hr)).row?.status).toBe('CANCELLED')
    expect((await recruitmentInbox(userWith(manager,[]))).some(r=>r.id===review.id)).toBe(false)
  })
  it('refuses a review without payslips or a labelled qualification', async () => {
    const c = await createApprovedCandidate({
      firstName:'QA candidate',lastName:company.code,mobile:'9000000500',personalEmail:'candidate-loi@demo.example',companyId:company.id,plantId:plant.id,departmentId:department.id,designationId:designation.id,
      joiningType:'OVERSEAS',employmentType:'PERMANENT',workforceCategory:'WHITE_COLLAR',annualCtc:2_400_000,
      proposedJoiningDate:new Date('2099-01-15'),offerValidUntil:new Date('2099-01-10'),
    },hr,{managerId:manager.id,hodId:hod.id})
    await expect(submit(c.id,false)).rejects.toThrow('payslips')
    expect((await approvalView(c.id,hr)).documentsMissing).toMatch(/payslips/)
    await prisma.candidateDocument.create({data:{candidateId:c.id,type:'GRADUATION_CERTIFICATE',storageKey:`test/${c.id}/${Date.now()}`,fileName:'degree.pdf',mimeType:'application/pdf',sizeBytes:1,...createdBy(0)},select:{id:true}})
    await expect(submit(c.id,false)).rejects.toThrow('payslips')
    await prisma.candidateDocument.updateMany({where:{candidateId:c.id},data:{label:'B.Tech Mechanical'}})
    await expect(submit(c.id,false)).resolves.toBeDefined()
  })
  // the user, 2026-12-19: an "other document" saying what it is is enough on its own
  it('accepts a review with only an other document', async () => {
    const c = await createApprovedCandidate({
      firstName:'QA candidate',lastName:company.code,mobile:'9000000501',personalEmail:'candidate-loi@demo.example',companyId:company.id,plantId:plant.id,departmentId:department.id,designationId:designation.id,
      joiningType:'OVERSEAS',employmentType:'PERMANENT',workforceCategory:'WHITE_COLLAR',annualCtc:2_400_000,
      proposedJoiningDate:new Date('2099-01-15'),offerValidUntil:new Date('2099-01-10'),
    },hr,{managerId:manager.id,hodId:hod.id})
    await prisma.candidateDocument.create({data:{candidateId:c.id,type:'OTHER_DOCUMENT',label:'Experience certificate',storageKey:`test/${c.id}/${Date.now()}`,fileName:'experience.pdf',mimeType:'application/pdf',sizeBytes:1,...createdBy(0)},select:{id:true}})
    expect((await approvalView(c.id,hr)).documentsMissing).toBeNull()
    await expect(submit(c.id,false)).resolves.toBeDefined()
  })
  // the user, 2026-12-11: a hiring manager may hire under themselves - the sender may be the named manager / HOD and signs
  // that step in self-service; one approval a person, at the HOD step (2026-12-18)
  it('lets the sender be the reporting manager and HOD, approving once at the HOD step in self-service', async () => {
    const c = await candidate(true)
    const sender = userWith(hod,[],{isSuperAdmin:true})
    expect((await approverOptions(c.id,'manager','',sender)).people.map(p=>p.id)).toContain(hod.id)
    expect((await approverOptions(c.id,'hod','',sender)).suggested?.id).toBe(hod.id)
    // the timeline's chain (2026-12-12): the company's own Hiring / LOI chain with its real role names, and the vacancy's
    // manager and the post's HOD before anything is sent
    expect((await approvalView(c.id,sender)).proposed).toMatchObject({manager:{id:hod.id},hod:{id:hod.id}})
    expect((await approvalView(c.id,sender)).route).toMatchObject({source:'COMPANY',isActive:true,usable:true,roles:['HR Head','CEO'],approvers:[null,null],companyName:company.name})
    const r = await submitApproval(c.id,hod.id,hod.id,await testLoiTemplateId(),sender,null,(await approvalView(c.id,sender)).candidateUpdatedAt,{hrHeadId:hrHead.employeeId,ceoId:ceo.employeeId})
    expect((await approvalView(c.id,sender)).row).toMatchObject({roles:['HR Head','CEO'],approvers:[{employeeCode:hrHead.employeeCode},{employeeCode:ceo.employeeCode}]})
    const self = userWith(hod,[])
    expect((await recruitmentInbox(self)).find(x=>x.id===r.id)?.stageLabel).toBe('HOD (also Reporting Manager)')
    await expect(decideApproval(r.id,1,'APPROVE',undefined,{...self,activeRoleId:managerRoleId})).rejects.toThrow('not assigned')
    await decideApproval(r.id,1,'APPROVE',undefined,self)
    await expect(decideApproval(r.id,2,'APPROVE',undefined,{...self,activeRoleId:hrHead.activeRoleId})).rejects.toThrow('not assigned')
    await hrHeadApproves(r.id,c.id)
  })
  // the user, 2026-12-13: the formal offer is optional - HR may go straight to the joining form after the accepted LOI
  it('skips the formal offer: the joining form opens from the accepted LOI and joining needs no offer', async () => {
    const c = await candidate(true)
    await storeReviewFile(c.id)
    const r = await submit(c.id,true)
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await hrHeadApproves(r.id,c.id)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    await expect(offerLettersService.skipOffer(c.id,hr)).rejects.toThrow('only once the Letter of Intent is accepted')
    const sent = await offerLettersService.sendOffer(c.id,loi,hr)
    await expect(offerLettersService.skipOffer(c.id,hr)).rejects.toThrow('only once the Letter of Intent is accepted')
    const letter = await prisma.offerLetter.findFirstOrThrow({where:{candidateId:c.id,kind:'LETTER_OF_INTENT'}})
    const code = '518204'
    const withCode = () => prisma.offerLetter.update({where:{id:letter.id},data:{otpHash:createHash('sha256').update(`${letter.id}:${code}`).digest('hex'),otpValidUntil:new Date(Date.now()+60000)}})
    await withCode()
    await offerLettersService.acceptOnline({token:new URL(sent.link).pathname.split('/').at(-1)!,code,name:`QA candidate ${company.code}`,signature:signaturePng()},{ip:null,userAgent:null})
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
    const name = await signOverseasForm(c.id,letter.id,code)
    const form = await getJoiningForm(c.id)
    await saveJoiningFormFor(hr,{candidateId:c.id,personal:{...form.personal!,firstName:'HR corrected name'}})
    expect((await getChecklist(c.id)).items.find(item => item.key === 'signed')?.ok).toBe(true)
    const attendance = await vi.importActual<typeof import('../src/modules/attendance/attendance.service.js')>('../src/modules/attendance/attendance.service.js')
    const delayed = vi.spyOn(attendance,'syncOpenCycleForEmployees').mockRejectedValueOnce(Error('Synthetic attendance delay'))
    try {
      const joined = await completeJoining(await joiningInput(c.id),hr)
      expect(joined).toMatchObject({attendancePending:true,candidate:{status:'JOINED'}})
      expect(joined.login.temporaryPassword).toBeTruthy()
      const row = await prisma.candidate.findUniqueOrThrow({where:{id:c.id},select:{employeeId:true,joiningFormSignedName:true,joiningFormEncrypted:true}})
      expect(row).toMatchObject({joiningFormSignedName:name,joiningFormEncrypted:null})
      const employee = await prisma.employee.findUniqueOrThrow({where:{id:row.employeeId!},select:{firstName:true,account:{select:{id:true}}}})
      expect(employee).toMatchObject({firstName:'HR corrected name'})
      expect(employee.account?.id).toBeTruthy()
      expect(await prisma.employeeSalary.count({where:{employeeId:row.employeeId!}})).toBe(1)
    } finally { delayed.mockRestore() }
  })
  // the user, 2026-12-18 (replaces 2026-12-13's "one approval signs both steps"): a CEO / HR Head who is also the
  // Reporting Manager approves once, at their own (highest) step - the manager step is skipped with why
  async function managedBy(roleId: number) {
    const boss = await createEmployee(place)
    await giveLogin(boss.id,[{roleId,companyId:company.id}])
    const c = await createApprovedCandidate({
      firstName:'QA candidate',lastName:company.code,mobile:'9000000500',personalEmail:'candidate-loi@demo.example',companyId:company.id,plantId:plant.id,departmentId:department.id,designationId:designation.id,
      joiningType:'OVERSEAS',employmentType:'PERMANENT',workforceCategory:'WHITE_COLLAR',annualCtc:2_400_000,
      proposedJoiningDate:new Date('2099-01-15'),offerValidUntil:new Date('2099-01-10'),
    },hr,{managerId:boss.id,hodId:hod.id})
    await attachReviewPayslip(c.id)
    return { c, boss: { ...userWith(boss,[]), activeRoleId: roleId } }
  }
  it('asks which CEO when the role has several, and skips the manager step of a CEO who is the Reporting Manager', async () => {
    const { c, boss } = await managedBy(ceo.activeRoleId!)
    const updatedAt = (await approvalView(c.id,hr)).candidateUpdatedAt
    // two people hold the CEO role now: HR chooses
    await expect(submitApproval(c.id,boss.employeeId,hod.id,loi,hr,null,updatedAt,{hrHeadId:hrHead.employeeId})).rejects.toThrow('Choose the CEO')
    expect((await approverOptions(c.id,'ceo','',hr)).people.map(p=>p.id).sort()).toEqual([boss.employeeId,ceo.employeeId].sort())
    const r = await submitApproval(c.id,boss.employeeId,hod.id,loi,hr,null,updatedAt,{hrHeadId:hrHead.employeeId,ceoId:boss.employeeId})
    let view = await approvalView(c.id,hr)
    expect(view.row?.stage).toBe(1)
    expect(view.row?.skips[0]).toMatch(/is also the CEO/)
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await hrHeadApproves(r.id,c.id)
    expect((await recruitmentInbox(boss)).find(x=>x.id===r.id)?.stageLabel).toBe('CEO (also Reporting Manager)')
    // the step is named: the other CEO does not get it
    expect((await recruitmentInbox(ceo)).some(x=>x.id===r.id)).toBe(false)
    await expect(decideApproval(r.id,3,'APPROVE',undefined,ceo)).rejects.toThrow('not assigned')
    await decideApproval(r.id,3,'APPROVE',undefined,boss)
    view = await approvalView(c.id,hr)
    expect(view.ready).toBe(true)
  })
  it('skips the manager step of an HR Head who is the Reporting Manager, who then approves the documents and their step', async () => {
    const { c, boss } = await managedBy(hrHead.activeRoleId!)
    const r = await submitApproval(c.id,boss.employeeId,hod.id,loi,hr,null,(await approvalView(c.id,hr)).candidateUpdatedAt,{hrHeadId:boss.employeeId,ceoId:ceo.employeeId})
    expect((await approvalView(c.id,hr)).row?.skips).toEqual([expect.stringMatching(/is also the HR Head/),null,null,null])
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    expect((await recruitmentInbox(hrHead)).some(x=>x.id===r.id)).toBe(false)
    await hrHeadApproves(r.id,c.id,boss)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    expect((await approvalView(c.id,hr)).ready).toBe(true)
  })
  // the user, 2026-12-13: "allow the person to send the review even though they are in approval chain"
  it('lets the HR Head send the review and decide the HR Head step', async () => {
    const c = await candidate()
    const sender = { ...hrHead, isSuperAdmin: true }
    const r = await submitApproval(c.id,manager.id,hod.id,loi,sender,null,(await approvalView(c.id,hr)).candidateUpdatedAt,{hrHeadId:hrHead.employeeId,ceoId:ceo.employeeId})
    await decideApproval(r.id,0,'APPROVE',undefined,userWith(manager,[]))
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    expect((await recruitmentInbox(hrHead)).find(x=>x.id===r.id)?.stageLabel).toBe('HR Head')
    const requestId = (await approvalView(c.id,hr)).row!.requestId
    expect((await approvalsService.listToDecide(hrHead)).some(x=>x.id===requestId)).toBe(true)
    await hrHeadApproves(r.id,c.id)
    await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    expect((await approvalView(c.id,hr)).ready).toBe(true)
  })


  it('persists scoped HR Head edits, invalidates old decisions and prevents stale candidate saves', async () => {
    const c = await candidate(true)
    const r = await submit(c.id,true)
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    const initial = (await recruitmentInbox(hrHead)).find(item=>item.id===r.id)!
    const loaded = await candidatesService.getCandidate(c.id)
    const editor = {...userWith({ id:hrHead.employeeId,employeeCode:hrHead.employeeCode },[{access:{ONBOARDING:'WRITE'},rows:[scopeRow(company.id,null,null)]}]),activeRoleId:hrHead.activeRoleId}
    await candidatesService.updateCandidate({id:c.id,expectedUpdatedAt:loaded.updatedAt,firstName:'Corrected candidate',annualCtc:2_475_000},editor)
    const saved = await prisma.candidate.findUniqueOrThrow({where:{id:c.id},select:{firstName:true,annualCtc:true,updatedById:true}})
    expect(saved).toMatchObject({firstName:'Corrected candidate',annualCtc:2_475_000,updatedById:hrHead.employeeId})
    expect(await approvalsService.featureSnapshot(initial.requestId,prisma)).toMatchObject({firstName:'Corrected candidate',annualCtc:2_475_000})
    await expect(candidatesService.updateCandidate({id:c.id,expectedUpdatedAt:loaded.updatedAt,firstName:'Stale save'},editor)).rejects.toMatchObject({code:'CONFLICT'})
    await expect(decideApproval(r.id,initial.stage,'APPROVE',undefined,hrHead,initial.expectedStepId)).rejects.toMatchObject({code:'CONFLICT'})
    await expect(approveHiringBatch([{id:r.id,stage:initial.stage,expectedStepId:initial.expectedStepId}],hrHead)).rejects.toMatchObject({code:'CONFLICT'})
    expect((await recruitmentInbox(hrHead)).find(item=>item.id===r.id)?.pay.annual).toBe(2_475_000)
  })

  it('requires a fresh approval route for a different vacancy and allows a template-only resubmission', async () => {
    const c = await candidate(false)
    const other = await candidate(true)
    const r = await submit(c.id,false)
    await candidatesService.updateCandidate({id:c.id,approvedPositionId:other.approvedPositionId!},hr)
    let view = await approvalView(c.id,hr)
    expect(view.row?.status).toBe('CANCELLED')
    expect(view.proposed.manager?.id).toBe(hod.id)
    const second = await submit(c.id,true,r.id)
    const alternate = await prisma.letterTemplate.create({data:{kind:'LETTER_OF_INTENT',name:`Revised LOI ${company.code}`,body:'{}',...createdBy(0)}})
    view = await approvalView(c.id,hr)
    const third = await submitApproval(c.id,hod.id,hod.id,alternate.id,hr,second.id,view.candidateUpdatedAt,{hrHeadId:hrHead.employeeId,ceoId:ceo.employeeId})
    expect(third.id).not.toBe(second.id)
    expect((await approvalView(c.id,hr)).row?.loi?.templateId).toBe(alternate.id)
  })

  it('rechecks the CEO lock at commit and preserves the approved evidence', async () => {
    const c = await candidate(true)
    const r = await submit(c.id,true)
    await decideApproval(r.id,1,'APPROVE',undefined,userWith(hod,[]))
    await hrHeadApproves(r.id,c.id)
    const plants = await vi.importActual<typeof import('../src/modules/organization/plants/plants.service.js')>('../src/modules/organization/plants/plants.service.js')
    const real = plants.assertPlacement
    let reached!: () => void
    let release!: () => void
    const entered = new Promise<void>(resolve => { reached = resolve })
    const resume = new Promise<void>(resolve => { release = resolve })
    const hold = vi.spyOn(plants,'assertPlacement').mockImplementationOnce(async (...args) => {
      reached()
      await resume
      return real(...args)
    })
    const save = candidatesService.updateCandidate({id:c.id,annualCtc:2_475_000},hr)
    try {
      await entered
      await decideApproval(r.id,3,'APPROVE',undefined,ceo)
    } finally { release(); hold.mockRestore() }
    await expect(save).rejects.toMatchObject({code:'FORBIDDEN'})
    expect((await candidatesService.getCandidate(c.id)).annualCtc).toBe(c.annualCtc)
    const requestId = (await approvalView(c.id,hr)).row!.requestId
    const frozen = (await reviewDocuments(hr,requestId)).documents
    expect(frozen).toHaveLength(1)
    const supplemental = await attachReviewPayslip(c.id)
    expect((await reviewDocuments(hr,requestId)).documents.map(document => document.id)).not.toContain(supplemental.id)
    await expect(candidateDocumentsService.reviewDocument({id:frozen[0]!.id,status:'REJECTED',rejectionReason:'Later correction'},hr)).rejects.toMatchObject({code:'CONFLICT'})
    const masterEmployee = await createEmployee(place)
    const account = await prisma.userAccount.create({data:{employeeId:masterEmployee.id,passwordHash:'test-only',...createdBy(0)}})
    const identity = await vi.importActual<typeof import('../src/modules/accounts/accounts.repository.js')>('../src/modules/accounts/accounts.repository.js')
    const stub = vi.spyOn(identity,'findMasterIdentity').mockResolvedValue({
      employeeId:masterEmployee.id,
      disabledAt:null,
      employee:{workEmail:'anoop.singh@rashmigroup.com',status:'ACTIVE',dateOfLeaving:null},
    })
    const master = {...userWith(masterEmployee,[],{isSuperAdmin:true}),accountId:account.id}
    const prior = env.MASTER_CONTROL_ACCOUNT_ID
    env.MASTER_CONTROL_ACCOUNT_ID = account.id
    try {
      await candidatesService.updateCandidate({id:c.id,annualCtc:2_475_000},master)
      expect((await candidatesService.getCandidate(c.id)).annualCtc).toBe(2_475_000)
      expect((await approvalView(c.id,hr)).row?.status).toBe('APPROVED')
    } finally { env.MASTER_CONTROL_ACCOUNT_ID = prior; stub.mockRestore() }
  })
  it('gives the HR Head and CEO the sheet of the LOIs past the HOD, and nobody else', async () => {
    const c = await candidate(), tag = `Last company ${c.id}`
    await prisma.employee.update({where:{id:hod.id},data:{salutation:'MR'}})
    await candidatesService.updateCandidate({id:c.id,dateOfBirth:new Date('1990-01-01'),totalExperienceYears:5.5,lastCompany:tag,existingAnnualCtc:2_000_000,finalInterviewer:'Mr. S. K. Patra',recruiterName:'HR Ops Team'},hr)
    const review = await submit(c.id,false)
    const sheet = async (who: ReturnType<typeof userWith>) => {
      const file = await exportPendingLois(who), book = new ExcelJS.Workbook()
      await book.xlsx.load(await file.arrayBuffer())
      expect(book.worksheets).toHaveLength(1)
      const ws = book.worksheets[0]!, rows = (ws.getRows(2,Math.max(1,ws.rowCount-1)) ?? [])
      return { name: file.name, header: (ws.getRow(1).values as unknown[]).slice(1), row: rows.find(r => r.getCell(10).value === tag) }
    }
    // not yet past the HOD
    expect((await sheet(ceo)).row).toBeUndefined()
    const before = (await countPendingLois(hrHead)).count
    const user = (e: { id: number; employeeCode: string }) => userWith(e,[])
    await decideApproval(review.id,0,'APPROVE',undefined,user(manager))
    await decideApproval(review.id,1,'APPROVE',undefined,user(hod))
    expect((await countPendingLois(hrHead)).count).toBe(before+1)
    const checkRow = async (who: ReturnType<typeof userWith>) => {
      const { name, header, row } = await sheet(who)
      expect(name).toMatch(/^LOI Pending for approval dated \d{2} [A-Z][a-z]{2} \d{4}\.xlsx$/)
      expect(header).toEqual(['SL No.','Category','Hiring Division','Location','Name of Candidate','Age (Yrs)','Department','Designation','Total Exp.','Last Company','Existing CTC','Agreed CTC','% Hike','CTC Currency','Final Interviewer','DOJ','Recruiter Name','Remarks'])
      const n = row!.number, hodName = (await prisma.employee.findUniqueOrThrow({where:{id:hod.id},select:{firstName:true,middleName:true,lastName:true}}))
      expect(row!.getCell(9).value).toBe('5.5 Yrs')
      expect(row!.getCell(11).value).toBe(2_000_000)
      // the confirmed pay, not the probation pay
      expect(row!.getCell(12).value).toBe(2_600_000)
      expect(row!.getCell(13).value).toMatchObject({formula:`(L${n}-K${n})/K${n}`,result:0.3})
      expect(row!.getCell(14).value).toBe('INR (Annual)')
      expect(row!.getCell(18).value).toBe(`Approved by Mr. ${[hodName.firstName,hodName.middleName,hodName.lastName].filter(Boolean).join(' ')}`)
    }
    await checkRow(hrHead)
    // the reviewer's screen compares the same two figures as the sheet (2026-12-29)
    const reviewed = async () => (await recruitmentInbox(hrHead)).find(x=>x.id===review.id)!.background
    expect(await reviewed()).toMatchObject({existingAnnual:2_000_000,agreedAnnual:2_600_000,experienceYears:5.5,lastCompany:tag,finalInterviewer:'Mr. S. K. Patra',recruiter:'HR Ops Team'})
    // with the HR Head: not the CEO's yet; a CEO of another company, the HOD and HR are not the review's HR Head / CEO
    for (const who of [ceo,outside,user(hod),hr]) expect((await sheet(who)).row).toBeUndefined()
    // a record only: neither the running review nor an approved one is touched, and blanks read NA
    await candidatesService.updateCandidate({id:c.id,existingAnnualCtc:null,dateOfBirth:null},hr)
    const blank = (await sheet(hrHead)).row!
    expect(await reviewed()).toMatchObject({existingAnnual:null,age:null})
    expect(blank.getCell(17).value).toBe('HR Ops Team')
    // no recruiter named: the person who entered the candidate
    const maker = await prisma.employee.findUniqueOrThrow({where:{id:manager.id},select:{firstName:true,middleName:true,lastName:true}})
    await prisma.candidate.update({where:{id:c.id},data:{createdById:manager.id}})
    await candidatesService.updateCandidate({id:c.id,recruiterName:null},hr)
    expect((await sheet(hrHead)).row!.getCell(17).value).toBe([maker.firstName,maker.middleName,maker.lastName].filter(Boolean).join(' '))
    expect([6,11,13].map(i => blank.getCell(i).value)).toEqual(['NA','NA','NA'])
    expect((await approvalView(c.id,hr)).row).toMatchObject({status:'PENDING',stage:2})
    await candidatesService.updateCandidate({id:c.id,existingAnnualCtc:2_000_000},hr)
    await hrHeadApproves(review.id,c.id)
    // past the HR Head: the CEO's now, off the HR Head's
    expect((await sheet(hrHead)).row).toBeUndefined()
    await checkRow(ceo)
    await decideApproval(review.id,3,'APPROVE',undefined,ceo)
    expect((await sheet(ceo)).row).toBeUndefined()
    await candidatesService.updateCandidate({id:c.id,recruiterName:'Navneet Singh'},hr)
    expect(await approvalView(c.id,hr)).toMatchObject({changed:false,row:{status:'APPROVED'}})
  })
  it('says in the sheet that an HOD who is also the HR Head or CEO is still to approve', async () => {
    const remark = async (who: ReturnType<typeof userWith>, tag: string) => {
      const book = new ExcelJS.Workbook()
      await book.xlsx.load(await (await exportPendingLois(who)).arrayBuffer())
      const ws = book.worksheets[0]!
      return (ws.getRows(2,Math.max(1,ws.rowCount-1)) ?? []).find(r => r.getCell(10).value === tag)?.getCell(18).value
    }
    for (const [who,title] of [[hrHead,'HR Head'],[ceo,'CEO']] as const) {
      const c = await candidate(), tag = `Same person ${c.id}`
      await candidatesService.updateCandidate({id:c.id,lastCompany:tag},hr)
      const review = await submit(c.id,false)
      const row = await prisma.recruitmentApproval.update({where:{id:review.id},data:{hodId:who.employeeId},select:{requestId:true}})
      const stepNo = title === 'HR Head' ? 3 : 4
      await prisma.approvalRequestStep.updateMany({where:{requestId:row.requestId,stepNo:{lt:3}},data:{status:'SKIPPED'}})
      await prisma.approvalRequestStep.updateMany({where:{requestId:row.requestId,stepNo:3},data:{status:'OPEN'}})
      await prisma.approvalRequestStep.updateMany({where:{requestId:row.requestId,stepNo},data:{approverId:who.employeeId}})
      expect(await remark(hrHead,tag)).toMatch(new RegExp(`\\(HOD & ${title}\\) - approval pending$`))
    }
  })
})
