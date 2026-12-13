import { createHash } from 'node:crypto'
import { ORPCError } from '@orpc/server'
import { serializeAuditedDecision } from '#core/audit/capture'
import { hasLevelAt } from '#core/auth/scope'
import { plantsService } from '#modules/organization'
import { validateCandidate } from '../approved-positions/approved-positions.service.js'
import * as replacementComparison from './replacement-comparison.service.js'
import { prisma, type DbClient, type Prisma } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { letterTemplatesService } from '#modules/letter-templates'
import { z } from 'zod'
import { assertCanSend, finalPayOf, getCandidate, getCandidateFor } from '../candidates.service.js'
import * as recruitmentRepository from './recruitment-approvals.repository.js'

type Candidate = Awaited<ReturnType<typeof getCandidate>>
type Review = NonNullable<Awaited<ReturnType<typeof recruitmentRepository.findById>>>
const names = ['Reporting Manager', 'HOD', 'HR Head', 'CEO'] as const
const place = (c: Candidate) => ({ companyId:c.company.id,plantId:c.plant.id,departmentId:c.department?.id??null })
const draft = (c: Candidate) => c.status === 'DRAFT' || c.status === 'LOI_ACCEPTED'
function conflict(message:string):never { throw new ORPCError('CONFLICT',{message}) }
const active = {status:'ACTIVE',dateOfLeaving:null,account:{is:{disabledAt:null}}} satisfies Prisma.EmployeeWhereInput
const fullName = (p:Pick<Candidate,'firstName'|'middleName'|'lastName'>) => [p.firstName,p.middleName,p.lastName].filter(Boolean).join(' ')
type Step = Review['request']['steps'][number]
// a role step signed ahead by the Reporting Manager's / HOD's own approval (the user, 2026-12-13 - alsoSigns below)
const signedAhead = (r:Review,s:Step) => s.stepNo>2&&s.status==='APPROVED'&&!s.isOverride&&s.decidedById!==null&&r.request.steps.some(x=>x.stepNo<=2&&x.decidedById===s.decidedById)
const stageOf = (r:Review) => {
  const next=r.request.steps.find(s=>s.status==='OPEN'||s.status==='WAITING')
  if(next)return next.stepNo-1
  return r.request.status==='APPROVED'?4:Math.max(0,r.request.steps.findLast(s=>s.decidedById!==null&&!signedAhead(r,s))?.stepNo??1)-1
}
const statusOf = (r:Review) => r.request.status
export function approvalTermsHash(c: Candidate) {
  return createHash('sha256').update(JSON.stringify([
    c.salutation, c.firstName, c.middleName, c.lastName, c.personalEmail, c.mobile, c.address,
    c.company.id, c.plant.id, c.department?.id, c.workLocation?.id, c.designation.id, c.grade?.id,
    c.joiningType, c.employmentType, c.workforceCategory, c.proposedJoiningDate, c.offerValidUntil,
    c.contractEndDate, c.probationMonths, c.noticeMonthsProbation, c.noticeMonthsConfirmed,
    c.annualCtc, c.performancePayAnnual, c.ctcCurrency,
    ...(c.approvedPositionId ? [c.approvedPositionId, c.hiringReason, c.replacementEmployeeId] : []),
    c.salaryLines.map(l => [l.salaryComponent.id, l.monthlyAmount]).sort((a, b) => a[0]! - b[0]!),
    // employment stages (2026-12-12) - only when the offer has them, so the terms of offers made before keep their hash
    ...(c.trainingMonths !== null || c.noticeMonthsTraining !== null || c.stagePays.length ? [[
      c.trainingMonths, c.noticeMonthsTraining,
      c.stagePays.map(s => [s.stage, s.annualCtc, s.performancePayAnnual, s.lines.map(l => [l.salaryComponent.id, l.monthlyAmount]).sort((a, b) => a[0]! - b[0]!)]),
    ]] : []),
  ])).digest('hex')
}

async function activeHod(db:DbClient,c:Candidate) {
  if (c.approvedPosition?.oumisPostId) {
    const post = await plantsService.findPlantDepartmentById(c.approvedPosition.oumisPostId, db)
    return post ? recruitmentRepository.findCurrentHod(post.plant.id, post.department.id, active, new Date(), db) : null
  }
  return c.department ? recruitmentRepository.findCurrentHod(c.plant.id,c.department.id,active,new Date(),db) : null
}
const belongs = (c:Candidate) => ({companyId:c.company.id,plantId:c.plant.id})
// The holders of a role who may decide its hiring step: Edit data access covering the candidate's placement - the Super
// Admin role covers every placement by itself, with no rows (2026-12-13: it was never counted)
async function rolePeople(db:DbClient,c:Candidate,roleId:number,excluded:number[]) {
  return recruitmentRepository.listRolePeople({AND:[active,{id:{notIn:excluded},account:{is:{disabledAt:null,roles:{some:{roleId,OR:[{role:{isSuperAdmin:true}},{scopes:{some:{level:'WRITE',AND:[{OR:[{companyId:null},{companyId:c.company.id}]},{OR:[{plantId:null},{plantId:c.plant.id}]},{OR:c.department?[{departmentId:null},{departmentId:c.department.id}]:[{departmentId:null}]}]}}}]}}}}}]},db)
}
type RoleStep = { roleId:number|null; approverId:number|null; roleName:string|null }
// who may decide a role step: rolePeople of its role - only the person it is named to, when the chain names one
async function stepPeople(db:DbClient,c:Candidate,s:RoleStep,excluded:number[]) {
  return s.roleId===null?[]:(await rolePeople(db,c,s.roleId,excluded)).filter(p=>s.approverId===null||p.id===s.approverId)
}
// Why nobody can decide a role step: each holder of the role and what keeps them out (2026-12-13)
async function whyNobody(db:DbClient,s:RoleStep,step:number) {
  const holderIds=s.roleId===null?[]:(await recruitmentRepository.listRolePeople({AND:[active,{account:{is:{disabledAt:null,roles:{some:{roleId:s.roleId}}}}}]},db)).map(p=>p.id)
  const holders=holderIds.length?await recruitmentRepository.listPeople(holderIds,db):[]
  const reasons=holders.map(p=>`${fullName(p)} · ${p.employeeCode} is ${s.approverId!==null&&p.id!==s.approverId?'not the person this step is named to':'without Edit data access covering this candidate\'s company, plant and department'}`)
  return `Nobody can decide step ${step} (${s.roleName??'role'}): ${reasons.length?`${reasons.join('; ')}.`:'nobody active holds the role.'} Give the role, with Edit data access covering the candidate, to someone on Roles & access.`
}
// --- One approval for several steps (the user, 2026-12-13 - replaces "never the Reporting Manager or the HOD") ---
// A Reporting Manager / HOD who may also decide the HR Head or CEO step (stepPeople) approves once: approving their own step
// in self-service signs that role step too (the engine's `alsoSigns`) - the person who sent the review too (2026-12-13). One
// role step a person - the HR Head and the CEO stay two people: the last step first, when the other is still left to someone.
// `signed`: the role steps signed so far and by whom - passed to work a later approval out ahead (the timeline).
const roleSteps = (r:Review) => r.request.steps.filter(s=>s.approverType==='ROLE'&&s.roleId!==null)
const signedOf = (r:Review) => new Map(roleSteps(r).flatMap(s=>s.status==='APPROVED'&&s.decidedById!==null?[[s.stepNo,s.decidedById] as const]:[]))
async function alsoSigns(db:DbClient,c:Candidate,r:Review,deciderId:number,signed:Map<number,number>=signedOf(r)) {
  if([...signed.values()].includes(deciderId))return []
  // deciding as Reporting Manager: the HOD still approves after them and may sign the other role step then
  const hodLater=deciderId===r.managerId&&r.hodId!==r.managerId
  for(const s of roleSteps(r).reverse()) {
    if(signed.has(s.stepNo)||!(await stepPeople(db,c,s,[])).some(p=>p.id===deciderId))continue
    let left=true
    for(const x of roleSteps(r))if(x.stepNo!==s.stepNo&&!signed.has(x.stepNo))
      left&&=(await stepPeople(db,c,x,[deciderId,...signed.values()])).some(p=>p.id!==r.managerId&&p.id!==r.hodId||hodLater&&p.id===r.hodId)
    if(left)return [s.stepNo]
  }
  return []
}
// for the timeline: per role step, the named step whose approval signs it (or will) - 'Reporting Manager' / 'HOD' / null
async function signedWith(c:Candidate,r:Review) {
  const signed=signedOf(r), ahead=new Map(roleSteps(r).flatMap(s=>signedAhead(r,s)?[[s.stepNo,s.decidedById!] as const]:[]))
  if(r.request.status==='PENDING'&&r.termsHash===approvalTermsHash(c))for(const [n,id] of [[1,r.managerId],[2,r.hodId]] as const) {
    const own=r.request.steps[n-1]
    if(!own||!['OPEN','WAITING'].includes(own.status)||n===2&&r.hodId===r.managerId)continue
    for(const k of await alsoSigns(prisma,c,r,id,signed)){signed.set(k,id);ahead.set(k,id)}
  }
  return roleSteps(r).map(s=>{const id=ahead.get(s.stepNo);return id===undefined?null:id===r.managerId?(r.managerId===r.hodId?'Reporting Manager + HOD':'Reporting Manager'):'HOD'})
}
export async function approverOptions(id:number,kind:'manager'|'hod',q:string,viewer:CurrentUser) {
  const c=await getCandidateFor(viewer,id,'WRITE')
  const suggested=kind==='hod'?await activeHod(prisma,c):c.approvedPosition ? (await recruitmentRepository.listEligiblePeople({AND:[active,belongs(c),{id:c.approvedPosition.managerId}]}))[0] ?? null : null
  // the sender may be the manager / HOD (the user, 2026-12-11) - they approve that step in self-service later
  const people=await recruitmentRepository.listEligiblePeople({AND:[active,kind==='manager'?{...belongs(c),...(c.approvedPosition&&{id:c.approvedPosition.managerId})}:{id:suggested?.id??-1},...(q?[{OR:[{firstName:{contains:q,mode:'insensitive' as const}},{lastName:{contains:q,mode:'insensitive' as const}},{employeeCode:{contains:q,mode:'insensitive' as const}}]}]:[])]})
  const view=(p:typeof people[number])=>({id:p.id,name:fullName(p),code:p.employeeCode})
  return {people:people.map(view),suggested:suggested?view(suggested):null}
}
async function allowed(db:DbClient,c:Candidate,r:Review,viewer:CurrentUser) {
  if(r.request.status!=='PENDING'||r.termsHash!==approvalTermsHash(c)||!draft(c))return false
  const stage=stageOf(r)
  // the sender may decide any step that is theirs - a Reporting Manager / HOD step named to them (2026-12-11), the HR Head /
  // CEO step with that role active (the user, 2026-12-13: "allow the person to send the review even though they are in
  // approval chain")
  if(stage<2) {
    if(viewer.activeRoleId!==null||viewer.employeeId!==(stage===0?r.managerId:r.hodId))return false
    if(!await recruitmentRepository.findEligiblePerson({AND:[active,{id:viewer.employeeId},...(stage===0?[belongs(c)]:[])]},db))return false
    if(stage===1||r.managerId===r.hodId)return (await activeHod(db,c))?.id===viewer.employeeId
    return true
  }
  const roleId=r.request.steps[stage]?.roleId
  // the Reporting Manager / HOD sign a role step only with their own approval (alsoSigns), never as a step of its own
  const excluded=[r.managerId,r.hodId,...r.request.steps.filter(s=>s.status==='APPROVED').flatMap(s=>s.decidedById===null?[]:[s.decidedById])]
  if(!roleId||viewer.activeRoleId!==roleId||excluded.includes(viewer.employeeId))return false
  if(!(await rolePeople(db,c,roleId,excluded)).some(p=>p.id===viewer.employeeId))return false
  // the HR Head step leaves the CEO step to someone else - unless the Reporting Manager / HOD signed it already (2026-12-13)
  const ceoStep=r.request.steps[3]
  return stage!==2||ceoStep?.status==='APPROVED'||!!ceoStep&&!!(await stepPeople(db,c,ceoStep,[...excluded,viewer.employeeId])).length
}
async function decisionView(r:Review,db:DbClient=prisma) {
  const people=await recruitmentRepository.listPeople(r.request.steps.flatMap(s=>s.decidedById===null?[]:[s.decidedById]),db)
  const result:{actorId:number;actorName:string;stages:string[];at:string;action:'APPROVE'|'RETURN'|'REJECT';reason:string|null;isOverride:boolean;overrideScope:'STEP'|'FULL_REQUEST'|null}[]=[]
  for(const s of r.request.steps) {
    if(!s.decidedAt||s.decidedById===null||!['APPROVED','SENT_BACK','REJECTED'].includes(s.status))continue
    const actor=people.find(p=>p.id===s.decidedById)
    const label=s.stepNo>2?s.roleName??names[s.stepNo-1]!:names[s.stepNo-1]!
    const prev=result.at(-1)
    // a role step signed with the Reporting Manager's / HOD's approval shows as part of that decision (2026-12-13)
    const signer=signedAhead(r,s)?result.find(x=>x.actorId===s.decidedById&&x.action==='APPROVE'&&!x.isOverride):undefined
    if(signer){signer.stages.push(label);continue}
    if(s.stepNo===2&&r.managerId===r.hodId&&s.status==='APPROVED'&&prev?.actorId===s.decidedById&&prev.isOverride===s.isOverride&&prev.overrideScope===s.overrideScope&&prev.reason===s.comment){prev.stages.push(label);continue}
    result.push({actorId:s.decidedById,actorName:actor?fullName(actor):'Unavailable',stages:[label],at:s.decidedAt.toISOString(),action:s.status==='APPROVED'?'APPROVE':s.status==='SENT_BACK'?'RETURN':'REJECT',reason:s.comment,isOverride:s.isOverride,overrideScope:s.overrideScope})
  }
  return result
}
// the person a sent review's role step is named to (null = anyone holding the role) - names and codes only
async function namedApprovers(ids:(number|null)[]) {const person=await employeesService.lookupPeople(ids);return ids.map(id=>person(id))}
async function proposedApprovers(c:Candidate) {
  const view=(p:{id:number;employeeCode:string}&Parameters<typeof fullName>[0]|null|undefined)=>p?{id:p.id,name:fullName(p),code:p.employeeCode}:null
  const manager=c.approvedPosition?(await recruitmentRepository.listEligiblePeople({AND:[active,belongs(c),{id:c.approvedPosition.managerId}]}))[0]:null
  return {manager:view(manager),hod:view(await activeHod(prisma,c))}
}
// --- The LOI of a review (the user, 2026-12-13) ---
// HR picks the LOI template when sending the review; it is kept in the round's encrypted snapshot (no column of its own),
// every reviewer may open the LOI (its Annexure shows the pay - the user's decision), and once approved it is the one sent.
export async function loiTemplateOf(requestId:number,db:DbClient=prisma) {
  const parsed=z.object({loiTemplateId:z.number().int()}).safeParse(await approvalsService.featureSnapshot(requestId,db))
  return parsed.success?parsed.data.loiTemplateId:null
}
async function loiView(requestId:number,c:Candidate) {
  const id=await loiTemplateOf(requestId)
  if(id===null)return null
  const listed=(await letterTemplatesService.listTemplatesToSend('LETTER_OF_INTENT',c.joiningType,c.company.id)).templates.find(t=>t.id===id)
  return {templateId:id,name:listed?.name??(await letterTemplatesService.getTemplate(id)).name,ready:!!listed?.ready}
}
// the LOI template the approved review was sent with - the only one the LOI may be sent from (null: approved before
// 2026-12-13, any template)
export async function approvedLoiTemplate(c:Candidate,db:DbClient=prisma) {
  const row=await recruitmentRepository.findCurrent(c.id,db)
  return row&&row.request.status==='APPROVED'?loiTemplateOf(row.requestId,db):null
}
// the candidate and LOI template of a review, for someone who sees the review (else NOT_FOUND)
export async function reviewLoiFor(viewer:CurrentUser,requestId:number) {
  const row=await recruitmentRepository.findByRequest(requestId)
  if(!row||!(await approvalsService.canSeeRequest(viewer,requestId)))throw new ORPCError('NOT_FOUND',{message:'No hiring review found'})
  const templateId=await loiTemplateOf(requestId)
  if(templateId===null)throw new ORPCError('NOT_FOUND',{message:'No LOI was chosen for this review - it was sent before LOIs were part of the review'})
  return {candidateId:row.candidateId,templateId}
}

export async function approvalView(id:number,viewer:CurrentUser) {
  const c=await getCandidateFor(viewer,id)
  const r=await recruitmentRepository.findCurrent(id)
  const people=r?await recruitmentRepository.listPeople([r.managerId,r.hodId]):[]
  const person=(id:number)=>{const p=people.find(p=>p.id===id);return{id,name:p?fullName(p):'Unavailable',code:p?.employeeCode??''}}
  return {
    // the chain a new review follows (2026-12-12); a sent review keeps the steps copied onto it (row.roles)
    route:{...await approvalsService.hiringRoute(c.company.id),companyName:c.company.name},
    // before a review is sent (2026-12-12): who its manager / HOD steps will be - the approved vacancy's reporting manager
    // (while eligible) and the HOD appointed to the post now; the same people "Choose approvers" suggests
    proposed:await proposedApprovers(c),
    candidateUpdatedAt:c.updatedAt.toISOString(),candidateStatus:c.status,offerNumber:c.offerNumber,
    loiConfirmed:await hasOnlineLoi(c,prisma),ready:!!r&&r.request.status==='APPROVED'&&(r.termsHash===approvalTermsHash(c)||['ACCEPTED','JOINED'].includes(c.status)),
    changed:!!r&&draft(c)&&r.termsHash!==approvalTermsHash(c),canSubmit:draft(c)&&hasLevelAt(viewer,'ONBOARDING',place(c),'WRITE'),
    row:r?{id:r.id,requestId:r.requestId,revision:r.revision,status:statusOf(r),stage:stageOf(r),submittedAt:r.createdAt,heldReason:r.request.heldReason,manager:person(r.managerId),hod:person(r.hodId),roles:r.request.steps.filter(s=>s.approverType==='ROLE').map(s=>s.roleName??'A removed role'),approvers:await namedApprovers(r.request.steps.filter(s=>s.approverType==='ROLE').map(s=>s.approverId)),
      // (2026-12-13) each step signed yet - a role step can be signed ahead with the Reporting Manager's / HOD's approval -
      // and, per role step, whose approval signs it (or will)
      signed:r.request.steps.map(s=>s.status==='APPROVED'),signedWith:await signedWith(c,r),loi:await loiView(r.requestId,c),decisions:await decisionView(r),replacementComparison:replacementComparison.canSeeBySalary(viewer,c)?await replacementComparison.read(r.requestId):null}:null,
    history:await Promise.all((await recruitmentRepository.listHistory(id)).map(async r=>({revision:r.revision,status:statusOf(r),decisions:await decisionView(r)}))),
  }
}
export async function submitApproval(id:number,managerId:number,hodId:number,loiTemplateId:number,viewer:CurrentUser,expected:number|null,expectedCandidate:string) {
  const result=await prisma.$transaction(async tx=>{
    await serializeAuditedDecision(tx)
    const c=await getCandidateFor(viewer,id,'WRITE',tx)
    if(c.updatedAt.toISOString()!==expectedCandidate)conflict('The candidate changed. Reload and review the updated terms before submitting.')
    if(!draft(c))conflict('Only a draft or LOI-accepted candidate can be submitted.')
    const approved = await validateCandidate(viewer, { approvedPositionId:c.approvedPositionId, companyId:c.company.id, plantId:c.plant.id,
      departmentId:c.department?.id, designationId:c.designation.id, gradeId:c.grade?.id, workLocationId:c.workLocation?.id, annualCtc:finalPayOf(c).annualCtc, ctcCurrency:c.ctcCurrency,
      hiringReason:c.hiringReason, replacementEmployeeCode:c.replacementEmployee?.employeeCode }, tx)
    if (managerId !== approved.position.managerId) conflict('The reporting manager must match the approved vacancy')
    const comparison = await replacementComparison.capture(c, viewer, tx)
    if(!c.personalEmail)conflict('Enter the candidate’s personal email so they can confirm the LOI and offer online.')
    if(!c.department)conflict('Set the candidate’s department before submitting.')
    // the LOI it is sent with: an active LOI template of the candidate's company or a shared one (2026-12-13)
    if(!(await letterTemplatesService.listTemplatesToSend('LETTER_OF_INTENT',c.joiningType,c.company.id)).templates.some(t=>t.id===loiTemplateId))throw new ORPCError('BAD_REQUEST',{message:'Choose an active Letter of Intent template of the candidate’s company'})
    assertCanSend(c)
    const hod=await activeHod(tx,c)
    if(hod?.id!==hodId||!await recruitmentRepository.findEligiblePerson({AND:[active,belongs(c),{id:managerId}]},tx))conflict('Select an active Reporting Manager at this site and the current appointed HOD. Configure a missing HOD in Organization.')
    const steps=await approvalsService.hiringChain(c.company.id)
    // anyone in the chain counts, the sender too - the Reporting Manager / HOD sign a role step with their own approval (2026-12-13)
    const [hr,ceo]=await Promise.all([stepPeople(tx,c,steps[2]!,[]),stepPeople(tx,c,steps[3]!,[])])
    // say which step has nobody and why, holder by holder (2026-12-13 - "Assign separate approvers" left HR guessing)
    if(!hr.length)conflict(await whyNobody(tx,steps[2]!,3))
    if(!ceo.length)conflict(await whyNobody(tx,steps[3]!,4))
    if(!hr.some(h=>ceo.some(x=>x.id!==h.id)))conflict(`Steps 3 (${steps[2]!.roleName??'role'}) and 4 (${steps[3]!.roleName??'role'}) need two different people, but the only one who can decide them is the same person. Give one of the roles to someone else on Roles & access.`)
    const row=await recruitmentRepository.findCurrent(id,tx)
    if((row?.id??null)!==expected)conflict('This approval changed. Reload before submitting again.')
    const termsHash=approvalTermsHash(c)
    if(row&&row.termsHash===termsHash&&row.managerId===managerId&&row.hodId===hodId&&['APPROVED','PENDING'].includes(row.request.status)&&!row.request.heldReason)conflict('This version is already submitted or approved.')
    if(row)await approvalsService.supersedeRequest(row.requestId,viewer.employeeId,tx)
    const raised=await approvalsService.raiseRequest({feature:'HIRING',kinds:['HIRING'],candidateId:id,requestedById:viewer.employeeId,summary:`Hiring review for ${fullName(c)} · ${c.designation.name}`,namedApprovers:{managerId,hodId},submissionSnapshot:{...c,replacementComparison:comparison,loiTemplateId}},tx)
    const review=await recruitmentRepository.create({candidateId:id,revision:(row?.revision??0)+1,termsHash,managerId,hodId,requestId:raised.id},viewer.employeeId,tx)
    return {...review,requestId:raised.id,outcome:raised.outcome}
  })
  await approvalsService.finishAndNotify(result.requestId,result.outcome)
  return {id:result.id,revision:result.revision}
}
export async function decideApproval(id:number,stage:number,action:'APPROVE'|'RETURN'|'REJECT',reason:string|undefined,viewer:CurrentUser) {
  const row=await recruitmentRepository.findById(id)
  if(!row||stageOf(row)!==stage||row.request.status!=='PENDING')conflict('An approval step changed. Refresh your inbox before trying again.')
  if(!await allowed(prisma,await getCandidate(row.candidateId),row,viewer))throw new ORPCError('FORBIDDEN',{message:'This approval is not assigned to you.'})
  if(action!=='APPROVE'&&!reason?.trim())conflict('Add a reason so HR knows what to change.')
  const stepId=row.request.steps.find(s=>s.status==='OPEN')!.id
  if(action==='RETURN')await approvalsService.sendBack(viewer,{id:row.requestId,reason:reason!,expectedStepId:stepId})
  else await approvalsService.decide(viewer,{id:row.requestId,approve:action==='APPROVE',...(reason?{comment:reason}:{}),expectedStepId:stepId})
  return {status:(await recruitmentRepository.findById(id))!.request.status}
}
export async function approveHiringBatch(items:{id:number;stage:number}[],viewer:CurrentUser) {
  if(!items.length||items.length>25||new Set(items.map(i=>i.id)).size!==items.length)conflict('Choose between 1 and 25 distinct requests.')
  const results=await prisma.$transaction(async tx=>{
    await serializeAuditedDecision(tx)
    const notices=[]
    for(const item of [...items].sort((a,b)=>a.id-b.id)) {
      const row=await recruitmentRepository.findById(item.id,tx)
      if(!row||stageOf(row)!==item.stage||row.request.status!=='PENDING')conflict('An approval step changed. Refresh your inbox before trying again.')
      if(!await allowed(tx,await getCandidate(row.candidateId,tx),row,viewer))throw new ORPCError('FORBIDDEN',{message:'This approval is not assigned to you.'})
      const result=await approvalsService.decide(viewer,{id:row.requestId,approve:true,expectedStepId:row.request.steps.find(s=>s.status==='OPEN')!.id},tx)
      notices.push({id:row.requestId,outcome:result.outcome})
    }
    return notices
  })
  for(const r of results)await approvalsService.finishAndNotify(r.id,r.outcome)
  return {count:results.length}
}
export async function recruitmentInbox(viewer:CurrentUser) {
  const authorized=(await approvalsService.listToDecide(viewer)).filter(r=>r.feature==='HIRING').map(r=>r.id)
  const output=[]
  for(const r of await recruitmentRepository.listForRequests(authorized)) {
    const c=await getCandidate(r.candidateId)
    if(!await allowed(prisma,c,r,viewer))continue
    const stage=stageOf(r)
    const caseComparison = c.hiringReason === 'REPLACEMENT' && (stage >= 1 || r.managerId === r.hodId || replacementComparison.canSeeBySalary(viewer,c)) ? await replacementComparison.read(r.requestId) : null
    // the role step this approval signs too (2026-12-13): "Reporting Manager + CEO"
    const ahead=stage<2?(await alsoSigns(prisma,c,r,viewer.employeeId)).map(n=>r.request.steps[n-1]?.roleName??names[n-1]!):[]
    output.push({id:r.id,requestId:r.requestId,loi:await loiView(r.requestId,c),stage,createdAt:r.createdAt,revision:r.revision,candidateId:c.id,name:fullName(c),stageLabel:[stage===0&&r.managerId===r.hodId?'Reporting Manager + HOD':stage>=2?r.request.steps[stage]?.roleName??names[stage]!:names[stage]!,...ahead].join(' + '),approvedPosition:c.approvedPosition?{id:c.approvedPosition.id,title:c.approvedPosition.title,reference:c.approvedPosition.approvalReference}:null,hiringReason:c.hiringReason,replacementComparison:caseComparison,company:c.company.name,site:c.plant.name,designation:c.designation.name,department:c.department?.name??null,joiningDate:c.proposedJoiningDate,employmentType:c.employmentType,grade:c.grade?.name??null,
      // every reviewer of their current step sees the candidate's proposed pay (the user, 2026-12-13: "how they will approve a
      // loi if cant see the salary" - an LOI often gives only the CTC); no salary access beyond this review. The later stages'
      // planned pay too (2026-12-12) - the offer's own is the first stage's
      pay:{annual:c.annualCtc,performance:c.performancePayAnnual,currency:c.ctcCurrency,lines:c.salaryLines.map(l=>({name:l.salaryComponent.name,monthly:l.monthlyAmount})),
        stages:c.stagePays.map(s=>({stage:s.stage,annual:s.annualCtc,performance:s.performancePayAnnual,lines:s.lines.map(l=>({name:l.salaryComponent.name,monthly:l.monthlyAmount}))}))},
      terms:{location:c.workLocation?.name??null,validUntil:c.offerValidUntil,contractEnd:c.contractEndDate,trainingMonths:c.trainingMonths,noticeTraining:c.noticeMonthsTraining,probationMonths:c.probationMonths,noticeProbation:c.noticeMonthsProbation,noticeConfirmed:c.noticeMonthsConfirmed},
      canViewCandidate:hasLevelAt(viewer,'ONBOARDING',place(c),'READ'),decisions:(await decisionView(r)).map(({actorName,stages,at,action})=>({actorName,stages,at,action})),
    })
  }
  return output
}
export async function requireApprovedOffer(c:Candidate,tx:DbClient) {
  const row=await recruitmentRepository.findCurrent(c.id,tx)
  if(!row||row.request.status!=='APPROVED'||row.termsHash!==approvalTermsHash(c)||row.request.steps.length!==4||row.request.steps.some(s=>s.status!=='APPROVED'||s.decidedById===null))conflict('CEO approval of the current offer terms is required before sending any letter.')
}
export async function invalidateRecruitment(previous:Candidate,next:Candidate,tx:DbClient,actorId:number) {
  if(['ACCEPTED','JOINED'].includes(previous.status)||approvalTermsHash(previous)===approvalTermsHash(next))return
  const row=await recruitmentRepository.findCurrent(next.id,tx)
  if(row)await approvalsService.supersedeRequest(row.requestId,actorId,tx)
}
export async function hasRecruitmentApproval(candidateId:number,db:DbClient=prisma) {return !!await recruitmentRepository.findCurrent(candidateId,db)}
export function hasOnlineLoi(c:Candidate,tx:DbClient) {return !!c.loiAcceptedAt&&c.loiAcceptedById===0?hasOnlineLetter(c.id,'LETTER_OF_INTENT',tx):Promise.resolve(false)}
export function hasOnlineOffer(c:Candidate,tx:DbClient) {return !!c.acceptedAt&&c.acceptedById===0?hasOnlineLetter(c.id,'OFFER_LETTER',tx):Promise.resolve(false)}
async function hasOnlineLetter(id:number,kind:'LETTER_OF_INTENT'|'OFFER_LETTER',tx:DbClient) {
  const letter=await recruitmentRepository.findLatestResponse(id,kind,tx)
  return letter?.response==='ACCEPTED'&&letter.respondedById===0&&!!letter.responseName
}
const noop=async()=>{}
approvalsService.registerFeature('HIRING',{
  label:'Hiring / LOI',
  canView:(viewer,p)=>hasLevelAt(viewer,'ONBOARDING',p,'READ'),canCancel:(viewer,p)=>hasLevelAt(viewer,'ONBOARDING',p,'WRITE'),link:()=>'',
  candidate:{canView:(viewer,p)=>hasLevelAt(viewer,'ONBOARDING',p,'READ'),canCancel:(viewer,p)=>hasLevelAt(viewer,'ONBOARDING',p,'WRITE'),link:id=>`/approvals?tab=hiring&candidate=${id}`,namedApprover:async(id,type,employeeId,db=prisma)=>{
    const c=await getCandidate(id,db)
    if(!employeeId||!await recruitmentRepository.findEligiblePerson({AND:[active,{id:employeeId},...(type==='REPORTING_MANAGER'?[belongs(c)]:[])]},db)||type==='HOD'&&(await activeHod(db,c))?.id!==employeeId)return {vacant:'The selected reviewer is no longer eligible. HR must review and resubmit the hiring route.'}
    return {id:employeeId}
  }},
  canDecide:async(viewer,requestId,db=prisma)=>{const row=await recruitmentRepository.findByRequest(requestId,db);return !!row&&allowed(db,await getCandidate(row.candidateId,db),row,viewer)},
  alsoSigns:async(requestId,deciderId,tx)=>{const row=await recruitmentRepository.findByRequest(requestId,tx);return row?alsoSigns(tx,await getCandidate(row.candidateId,tx),row,deciderId):[]},
  onApproved:async(requestId,_actor,tx)=>{const row=await recruitmentRepository.findByRequest(requestId,tx);if(!row||row.termsHash!==approvalTermsHash(await getCandidate(row.candidateId,tx)))conflict('The hiring terms changed. HR must submit a new review.')},
  onRejected:noop,onCancelled:noop,
  revision:{snapshot:async(id,tx)=>approvalsService.featureSnapshot(id,tx),correct:async()=>conflict('Review and resubmit from the candidate page.')},
})

// Closing a candidate ends unfinished review atomically; already-recorded sign-offs stay in history.
export async function cancelOpenRecruitment(candidateId: number, actorId: number, tx: DbClient) {
  const review = await recruitmentRepository.findCurrent(candidateId, tx)
  if (review) await approvalsService.cancelRequest(review.requestId, 'The candidate process was closed.', actorId, tx)
}
