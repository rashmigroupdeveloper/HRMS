import { createHash } from 'node:crypto'
import { ORPCError } from '@orpc/server'
import { serializeAuditedDecision } from '#core/audit/capture'
import { hasLevelAt } from '#core/auth/scope'
import { currentHodFilter, searchAppointedHods, validateCandidate } from '../approved-positions/approved-positions.service.js'
import * as replacementComparison from './replacement-comparison.service.js'
import { prisma, type DbClient, type Prisma } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { accountsService } from '#modules/accounts'
import { env } from '#core/config/env'
import { sendMail } from '#core/mail/mailer'
import { type SheetValue, writeBorderedSheet } from '#core/excel/bordered-sheet'
import { today, yearsOld } from '#shared/utils/dates'
import { employeesService } from '#modules/employees'
import { letterTemplatesService } from '#modules/letter-templates'
import { z } from 'zod'
import { noticeText, parseNotice } from '#shared/utils/notice'
import { assertCanSend, finalPayOf, getCandidate, getCandidateFor, hasConfirmedPay, seesPhoto } from '../candidates.service.js'
import * as recruitmentRepository from './recruitment-approvals.repository.js'
import * as documentsService from '../documents/documents.service.js'
import * as offerLettersService from '../offer-letters/offer-letters.service.js'
import * as salaryRevisionsService from '../salary-revisions/salary-revisions.service.js'

type Candidate = Awaited<ReturnType<typeof getCandidate>>
type Review = NonNullable<Awaited<ReturnType<typeof recruitmentRepository.findById>>>
const names = ['Reporting Manager', 'HOD', 'HR Head', 'CEO'] as const
export const place = (c: Candidate) => ({ companyId:c.company.id,plantId:c.plant.id,departmentId:c.department?.id??null })
const draft = (c: Candidate) => c.status === 'DRAFT' || c.status === 'LOI_ACCEPTED'
function conflict(message:string):never { throw new ORPCError('CONFLICT',{message}) }
const active = {status:'ACTIVE',dateOfLeaving:null,account:{is:{disabledAt:null}}} satisfies Prisma.EmployeeWhereInput
export const fullName = (p:Pick<Candidate,'firstName'|'middleName'|'lastName'>) => [p.firstName,p.middleName,p.lastName].filter(Boolean).join(' ')
type Step = Review['request']['steps'][number]
// a role step signed ahead by the Reporting Manager's / HOD's own approval (2026-12-13) - on reviews sent before 2026-12-18
const signedAhead = (r:Routed,s:Step) => s.stepNo>2&&s.status==='APPROVED'&&!s.isOverride&&s.decidedById!==null&&r.request.steps.some(x=>x.stepNo<=2&&x.decidedById===s.decidedById)
// what deciding a step needs of a review - a salary revision (2027-01-02) is decided the same way
type Routed = Pick<Review,'managerId'|'hodId'|'hrHeadId'|'ceoId'>&{request:Pick<Review['request'],'status'|'steps'>}
const stageOf = (r:Routed) => {
  const next=r.request.steps.find(s=>s.status==='OPEN'||s.status==='WAITING')
  if(next)return next.stepNo-1
  return r.request.status==='APPROVED'?4:Math.max(0,r.request.steps.findLast(s=>s.decidedById!==null&&!signedAhead(r,s))?.stepNo??1)-1
}
const statusOf = (r:Review) => r.request.status
// A notice in the terms' hash as it was before days came (2026-12-22): months as the number they were stored as, so every
// review approved before keeps its hash; days only as "30D"
const hashNotice = (notice:string|null) => { const n=parseNotice(notice); return n===null?notice:n.unit==='M'?n.count:`${n.count}D` }
export function approvalTermsHash(c: Candidate) {
  return createHash('sha256').update(JSON.stringify([
    c.salutation, c.firstName, c.middleName, c.lastName, c.personalEmail, c.mobile, c.address,
    c.company.id, c.plant.id, c.department?.id, c.workLocation?.id, c.designation.id, c.grade?.id,
    c.joiningType, c.employmentType, c.workforceCategory, c.proposedJoiningDate, c.offerValidUntil,
    c.contractEndDate, c.probationMonths, hashNotice(c.noticeMonthsProbation), hashNotice(c.noticeMonthsConfirmed),
    c.annualCtc, c.performancePayAnnual, c.ctcCurrency,
    ...(c.approvedPositionId ? [c.approvedPositionId, c.hiringReason, c.replacementEmployeeId] : []),
    // the candidate's own position (2026-12-18) - only when it has one, so reviews approved before keep their hash
    ...(c.position ? [['position', c.position.id]] : []),
    c.salaryLines.map(l => [l.salaryComponent.id, l.monthlyAmount]).sort((a, b) => a[0]! - b[0]!),
    // employment stages (2026-12-12) - only when the offer has them, so the terms of offers made before keep their hash
    ...(c.trainingMonths !== null || c.noticeMonthsTraining !== null || c.stagePays.length ? [[
      c.trainingMonths, hashNotice(c.noticeMonthsTraining),
      c.stagePays.map(s => [s.stage, s.annualCtc, s.performancePayAnnual, s.lines.map(l => [l.salaryComponent.id, l.monthlyAmount]).sort((a, b) => a[0]! - b[0]!)]),
    ]] : []),
  ])).digest('hex')
}

function eligibleReviewer(id: number, hod: boolean, db: DbClient) {
  return recruitmentRepository.findEligiblePerson({ ...active, id, ...(hod && currentHodFilter()) }, db)
}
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
// --- One approval a person, at their highest step (the user, 2026-12-18 - replaces "one approval for several steps" of
// 2026-12-13, where the Reporting Manager's / HOD's approval signed a role step ahead) ---
// The HR Head and CEO are named when the review is sent: the role's one eligible holder, or the one HR chooses when there
// are several. A person on several steps approves once, at the highest: the lower steps are skipped when the review is
// raised, each with why. The HR Head and the CEO stay two different people.
const roleSteps = (r:Review) => r.request.steps.filter(s=>s.approverType==='ROLE'&&s.roleId!==null)
// the step labels of a review: Reporting Manager, HOD, then the role steps by their role's name
const labelsOf = (steps:{roleName:string|null}[]) => names.map((n,i)=>i>1?steps[i]?.roleName??n:n)
export function skippedSteps(persons:number[], labels:string[], personName:(id:number)=>string) {
  const skipped:Record<number,string>={}
  persons.forEach((id,i)=>{
    const top=persons.lastIndexOf(id)
    if(top>i)skipped[i+1]=`Skipped: ${personName(id)} is also the ${labels[top]} - one approval, at the ${labels[top]} step`
  })
  return skipped
}
// a review sent before 2026-12-18: role steps signed with the Reporting Manager's / HOD's approval (2026-12-13), for the timeline
async function signedWith(_c:Candidate,r:Review) {
  return roleSteps(r).map(s=>signedAhead(r,s)?(s.decidedById===r.managerId?(r.managerId===r.hodId?'Reporting Manager + HOD':'Reporting Manager'):'HOD'):null)
}
// who may be chosen for the HR Head / CEO step of a review about to be sent
async function roleCandidates(db:DbClient,c:Candidate,s:RoleStep) {
  const ids=(await stepPeople(db,c,s,[])).map(p=>p.id)
  return ids.length?(await recruitmentRepository.listPeople(ids,db)).map(p=>({id:p.id,name:fullName(p),code:p.employeeCode})):[]
}
export async function approverOptions(id:number,kind:'manager'|'hod'|'hrHead'|'ceo',q:string,viewer:CurrentUser) {
  const c=await getCandidateFor(viewer,id,'WRITE')
  // the HR Head / CEO (2026-12-18): who may decide that role step for this candidate - chosen when there are several
  if(kind==='hrHead'||kind==='ceo') {
    const steps=await approvalsService.hiringChain(c.company.id)
    const people=await roleCandidates(prisma,c,steps[kind==='hrHead'?2:3]!)
    const term=q.trim().toLowerCase()
    return {suggested:people.length===1?people[0]!:null,people:people.filter(p=>!term||`${p.name} ${p.code}`.toLowerCase().includes(term))}
  }
  const suggested = (await proposedApprovers(c))[kind]
  const term = q.trim().toLowerCase()
  if (kind === 'hod' && term) {
    const matches = await searchAppointedHods(term)
    return { suggested, people: matches.map(p => ({ id: p.id, name: fullName(p), code: p.employeeCode })) }
  }
  const matches = suggested && [suggested.name, suggested.code].some(value => value.toLowerCase().includes(term))
  return { suggested, people: matches ? [suggested] : [] }
}
async function allowed(db:DbClient,c:Candidate,r:Review,viewer:CurrentUser) {
  return r.termsHash===approvalTermsHash(c)&&draft(c)&&mayDecideStep(db,c,r,viewer)
}
// Whether the open step is the viewer's - a hiring review's, or a salary revision's (2027-01-02: of any offer not joined yet)
export async function mayDecideStep(db:DbClient,c:Candidate,r:Routed,viewer:CurrentUser) {
  if(r.request.status!=='PENDING')return false
  const stage=stageOf(r)
  // the sender may decide any step that is theirs - a Reporting Manager / HOD step named to them (2026-12-11), the HR Head /
  // CEO step with that role active (the user, 2026-12-13: "allow the person to send the review even though they are in
  // approval chain")
  if(stage<2) {
    if(viewer.activeRoleId!==null||viewer.employeeId!==(stage===0?r.managerId:r.hodId))return false
    return !!await eligibleReviewer(viewer.employeeId, stage === 1 || r.managerId === r.hodId, db)
  }
  const roleId=r.request.steps[stage]?.roleId
  // named HR Head / CEO (2026-12-18): only that person, with the step's role active and still covering the candidate
  if(r.hrHeadId!==null) {
    const named=stage===2?r.hrHeadId:r.ceoId
    return !!roleId&&viewer.activeRoleId===roleId&&viewer.employeeId===named&&(await rolePeople(db,c,roleId,[])).some(p=>p.id===viewer.employeeId)
  }
  // a review sent before 2026-12-18: the Reporting Manager / HOD signed a role step only with their own approval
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
  const manager=c.approvedPosition?(await recruitmentRepository.listEligiblePeople({AND:[active,{id:c.approvedPosition.managerId}]}))[0]:null
  const hod = c.approvedPosition ? (await recruitmentRepository.listEligiblePeople({
    ...active, id: c.approvedPosition.hodId, ...currentHodFilter(),
  }))[0] : null
  return {manager:view(manager),hod:view(hod)}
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
    // (while eligible) and the vacancy HOD if still appointed; the same people "Choose approvers" suggests
    proposed:await proposedApprovers(c),
    candidateUpdatedAt:c.updatedAt.toISOString(),candidateStatus:c.status,offerNumber:c.offerNumber,
    loiConfirmed:await hasOnlineLoi(c,prisma),ready:!!r&&r.request.status==='APPROVED'&&(r.termsHash===approvalTermsHash(c)||['ACCEPTED','JOINED'].includes(c.status)),
    changed:!!r&&draft(c)&&r.termsHash!==approvalTermsHash(c),canSubmit:draft(c)&&hasLevelAt(viewer,'ONBOARDING',place(c),'WRITE'),
    editor: {
      writable: hasLevelAt(viewer,'ONBOARDING',place(c),'WRITE'),
      master: await accountsService.canUseMasterControl(viewer),
      approved: r?.request.status === 'APPROVED',
    },
    row:r?{id:r.id,requestId:r.requestId,revision:r.revision,status:statusOf(r),stage:stageOf(r),submittedAt:r.createdAt,heldReason:r.request.heldReason,manager:person(r.managerId),hod:person(r.hodId),hrHeadId:r.hrHeadId,ceoId:r.ceoId,roles:r.request.steps.filter(s=>s.approverType==='ROLE').map(s=>s.roleName??'A removed role'),approvers:await namedApprovers(r.request.steps.filter(s=>s.approverType==='ROLE').map(s=>s.approverId)),
      // (2026-12-13) each step signed yet - a role step can be signed ahead with the Reporting Manager's / HOD's approval -
      // and, per role step, whose approval signs it (or will)
      signed:r.request.steps.map(s=>s.status==='APPROVED'),signedWith:await signedWith(c,r),loi:await loiView(r.requestId,c),decisions:await decisionView(r),replacementComparison:replacementComparison.canSeeBySalary(viewer,c)?await replacementComparison.read(r.requestId):null,
      // (2026-12-18) per step why it was skipped (one approval a person), and the changes made while it ran
      skips:r.request.steps.map(s=>s.status==='SKIPPED'?s.note:null),changes:await changesOf(r.id)}:null,
    // what keeps the review from being sent (2026-12-18), and where the offer no longer fits its approved vacancy (a vacancy
    // edited by a Super Admin / Master Control - shown, never blocking: the user's "flag only")
    documentsMissing:await documentsService.reviewDocumentsMissing(c.id),vacancyMismatch:vacancyMismatch(c),
    history:await Promise.all((await recruitmentRepository.listHistory(id)).map(async r=>({revision:r.revision,status:statusOf(r),decisions:await decisionHistory(r)}))),
  }
}
async function decisionHistory(review: Review) {
  const rounds = [...new Set(review.request.steps.map(step => step.roundNo))]
  const decisions = (await Promise.all(rounds.map(roundNo => decisionView({
    ...review, request: { ...review.request, steps: review.request.steps.filter(step => step.roundNo === roundNo) },
  })))).flat()
  const unique = new Map(decisions.map(decision => [
    JSON.stringify([decision.actorId,decision.at,decision.action,decision.stages]), decision,
  ]))
  return [...unique.values()].sort((a,b) => a.at.localeCompare(b.at))
}
async function changesOf(reviewId:number) {
  const rows=await recruitmentRepository.listChanges([reviewId]), who=await employeesService.lookupPeople(rows.map(r=>r.createdById))
  return rows.map(r=>({at:r.createdAt,by:who(r.createdById),summary:r.summary,atStepNo:r.atStepNo,reopenedFromStepNo:r.reopenedFromStepNo}))
}
// where the offer differs from its approved vacancy (after a vacancy edit) - the fields, never amounts
function vacancyMismatch(c:Candidate) {
  const p=c.approvedPosition
  if(!p)return []
  const out:string[]=[]
  if(p.companyId!==c.company.id||p.plantId!==c.plant.id||p.departmentId!==(c.department?.id??null))out.push('company, plant or department')
  if(p.workLocationId&&p.workLocationId!==c.workLocation?.id)out.push('work location')
  if(p.positionId&&p.positionId!==c.position?.id)out.push('position')
  if(p.gradeId&&p.gradeId!==c.grade?.id)out.push('grade')
  const pay=finalPayOf(c).annualCtc
  if(pay<p.annualCtcMin||pay>p.annualCtcMax||c.ctcCurrency!==p.currency)out.push('annual fixed CTC range')
  return out
}
export async function submitApproval(id:number,managerId:number,hodId:number,loiTemplateId:number,viewer:CurrentUser,expected:number|null,expectedCandidate:string,chosen:{hrHeadId?:number;ceoId?:number}={}) {
  // the LOI it is sent with: an active LOI template of the candidate's company or a shared one (2026-12-13), and one that
  // can be written now (the user, 2026-12-22 - a missing field refused only the approvers' View LOI). Written outside the
  // transaction (a PDF takes time) from the version HR saw; the transaction checks that version is still the one sent.
  const seen=await getCandidateFor(viewer,id,'WRITE')
  if(seen.updatedAt.toISOString()!==expectedCandidate)conflict('The candidate changed. Reload and review the updated terms before submitting.')
  if(!(await letterTemplatesService.listTemplatesToSend('LETTER_OF_INTENT',seen.joiningType,seen.company.id)).templates.some(t=>t.id===loiTemplateId))throw new ORPCError('BAD_REQUEST',{message:'Choose an active Letter of Intent template of the candidate’s company'})
  await offerLettersService.assertLoiWritable(seen,loiTemplateId)
  const result=await prisma.$transaction(async tx=>{
    await serializeAuditedDecision(tx)
    const c=await getCandidateFor(viewer,id,'WRITE',tx)
    if(c.updatedAt.toISOString()!==expectedCandidate)conflict('The candidate changed. Reload and review the updated terms before submitting.')
    if(!draft(c))conflict('Only a draft or LOI-accepted candidate can be submitted.')
    const approved = await validateCandidate(viewer, { approvedPositionId:c.approvedPositionId, companyId:c.company.id, plantId:c.plant.id,
      departmentId:c.department?.id, designationId:c.designation.id, gradeId:c.grade?.id, workLocationId:c.workLocation?.id, positionId:c.position?.id, annualCtc:finalPayOf(c).annualCtc, ctcCurrency:c.ctcCurrency,
      hiringReason:c.hiringReason, replacementEmployeeCode:c.replacementEmployee?.employeeCode }, tx)
    if (managerId !== approved.position.managerId) conflict('The reporting manager must match the approved vacancy')
    const comparison = await replacementComparison.capture(c, viewer, tx)
    if(!c.personalEmail)conflict('Enter the candidate’s personal email so they can confirm the LOI and offer online.')
    if(!c.department)conflict('Set the candidate’s department before submitting.')
    assertCanSend(c)
    // checked here, not when a letter is sent: an offer approved before the rule still goes out (the user, 2026-12-27)
    if(!hasConfirmedPay(c.stagePays))throw new ORPCError('BAD_REQUEST',{message:'Enter the pay after confirmation'})
    if (!await eligibleReviewer(managerId, false, tx)) conflict('The vacancy’s reporting manager needs an active login.')
    if (!await eligibleReviewer(hodId, true, tx)) conflict('Choose a current appointed HOD with an active login from any company.')
    const steps=await approvalsService.hiringChain(c.company.id)
    // anyone in the chain counts, the sender too (2026-12-13)
    const [hr,ceo]=await Promise.all([stepPeople(tx,c,steps[2]!,[]),stepPeople(tx,c,steps[3]!,[])])
    // say which step has nobody and why, holder by holder (2026-12-13 - "Assign separate approvers" left HR guessing)
    if(!hr.length)conflict(await whyNobody(tx,steps[2]!,3))
    if(!ceo.length)conflict(await whyNobody(tx,steps[3]!,4))
    // the HR Head and the CEO are named now (2026-12-18): the role's one holder, else the one HR chose; two different people
    const pick=(people:{id:number}[],id:number|undefined,label:string)=>{
      if(id!==undefined){if(!people.some(p=>p.id===id))conflict(`The chosen ${label} cannot decide this candidate's review - choose again`);return id}
      if(people.length===1)return people[0]!.id
      return conflict(`Choose the ${label} - ${people.length} people can decide that step`)
    }
    const labels=labelsOf(steps)
    const hrHeadId=pick(hr,chosen.hrHeadId,labels[2]!), ceoId=pick(ceo,chosen.ceoId,labels[3]!)
    if(hrHeadId===ceoId)conflict(`Steps 3 (${labels[2]}) and 4 (${labels[3]}) need two different people - choose another ${labels[3]}${ceo.length<2&&hr.length<2?', or give one of the roles to someone else on Roles & access':''}`)
    // the review's documents: payslips or a labelled qualification, or both (2026-12-18)
    const missing=await documentsService.reviewDocumentsMissing(id,tx)
    if(missing)conflict(missing)
    const row=await recruitmentRepository.findCurrent(id,tx)
    if((row?.id??null)!==expected)conflict('This approval changed. Reload before submitting again.')
    const termsHash=approvalTermsHash(c)
    if(row&&row.termsHash===termsHash&&(await loiTemplateOf(row.requestId,tx))===loiTemplateId&&row.managerId===managerId&&row.hodId===hodId&&(row.hrHeadId===null||row.hrHeadId===hrHeadId&&row.ceoId===ceoId)&&['APPROVED','PENDING'].includes(row.request.status)&&!row.request.heldReason)conflict('This version is already submitted or approved.')
    if(row)await approvalsService.supersedeRequest(row.requestId,viewer.employeeId,tx)
    const persons=[managerId,hodId,hrHeadId,ceoId], who=await employeesService.lookupPeople(persons)
    const skipped=skippedSteps(persons,labels,id=>who(id)?.name??'The same person')
    const raised=await approvalsService.raiseRequest({feature:'HIRING',kinds:['HIRING'],candidateId:id,requestedById:viewer.employeeId,summary:`Hiring review for ${fullName(c)} · ${c.designation.name}`,namedApprovers:{managerId,hodId,hrHeadId,ceoId,skipped},submissionSnapshot:{...c,replacementComparison:comparison,loiTemplateId}},tx)
    const review=await recruitmentRepository.create({candidateId:id,revision:(row?.revision??0)+1,termsHash,managerId,hodId,hrHeadId,ceoId,requestId:raised.id},viewer.employeeId,tx)
    return {...review,requestId:raised.id,outcome:raised.outcome}
  })
  await approvalsService.finishAndNotify(result.requestId,result.outcome)
  return {id:result.id,revision:result.revision}
}
export async function decideApproval(id:number,stage:number,action:'APPROVE'|'RETURN'|'REJECT',reason:string|undefined,viewer:CurrentUser,expectedStepId?:number) {
  const row=await recruitmentRepository.findById(id)
  if(!row||stageOf(row)!==stage||row.request.status!=='PENDING')conflict('An approval step changed. Refresh your inbox before trying again.')
  if(!await allowed(prisma,await getCandidate(row.candidateId),row,viewer))throw new ORPCError('FORBIDDEN',{message:'This approval is not assigned to you.'})
  if(action!=='APPROVE'&&!reason?.trim())conflict('Add a reason so HR knows what to change.')
  const stepId=row.request.steps.find(s=>s.status==='OPEN')?.id
  if(!stepId || (expectedStepId !== undefined && expectedStepId !== stepId)) conflict('This review changed. Refresh and read the updated terms before deciding.')
  if(action==='RETURN')await approvalsService.sendBack(viewer,{id:row.requestId,reason:reason!,expectedStepId:stepId})
  else await approvalsService.decide(viewer,{id:row.requestId,approve:action==='APPROVE',...(reason?{comment:reason}:{}),expectedStepId:stepId})
  return {status:(await recruitmentRepository.findById(id))!.request.status}
}
export async function approveHiringBatch(items:{id:number;stage:number;expectedStepId?:number}[],viewer:CurrentUser) {
  if(!items.length||items.length>25||new Set(items.map(i=>i.id)).size!==items.length)conflict('Choose between 1 and 25 distinct requests.')
  const results=await prisma.$transaction(async tx=>{
    await serializeAuditedDecision(tx)
    const notices=[]
    for(const item of [...items].sort((a,b)=>a.id-b.id)) {
      const row=await recruitmentRepository.findById(item.id,tx)
      if(!row||stageOf(row)!==item.stage||row.request.status!=='PENDING')conflict('An approval step changed. Refresh your inbox before trying again.')
      if(!await allowed(tx,await getCandidate(row.candidateId,tx),row,viewer))throw new ORPCError('FORBIDDEN',{message:'This approval is not assigned to you.'})
      const stepId=row.request.steps.find(s=>s.status==='OPEN')?.id
      if(!stepId || (item.expectedStepId !== undefined && item.expectedStepId !== stepId)) conflict('A review changed. Refresh and read the updated terms before approving the batch.')
      const result=await approvalsService.decide(viewer,{id:row.requestId,approve:true,expectedStepId:stepId},tx)
      notices.push({id:row.requestId,outcome:result.outcome})
    }
    return notices
  })
  for(const r of results)await approvalsService.finishAndNotify(r.id,r.outcome)
  return {count:results.length}
}
export async function recruitmentInbox(viewer:CurrentUser,input?:{requestId?:number}) {
  if(input?.requestId!==undefined)return overrideReview(viewer,input.requestId)
  const authorized=(await approvalsService.listToDecide(viewer)).filter(r=>r.feature==='HIRING').map(r=>r.id)
  const output=[]
  for(const r of await recruitmentRepository.listForRequests(authorized)) {
    const c=await getCandidate(r.candidateId)
    if(!await allowed(prisma,c,r,viewer))continue
    const expectedStepId=r.request.steps.find(step=>step.status==='OPEN')?.id
    if (!expectedStepId) continue
    output.push(await inboxRow(viewer,r,c,expectedStepId,false))
  }
  return output
}
// --- "LOI pending for approval" (the user, 2026-12-28): HR's own sheet, column for column, for the HR Head and CEO ---
// The reviews waiting with the viewer now (the user, 2026-12-28): the HR Head's once the HOD step is done, the CEO's once
// the HR Head has approved. A review from before 2026-12-18 names nobody: whoever may decide it.
async function pendingLoiReviews(viewer:CurrentUser) {
  const toDecide=(await approvalsService.listToDecide(viewer)).filter(r=>r.feature==='HIRING').map(r=>r.id)
  const unnamed=(await recruitmentRepository.listForRequests(toDecide)).filter(r=>r.hrHeadId===null&&r.ceoId===null)
  const named=await recruitmentRepository.listPendingNamed(viewer.employeeId)
  const withMe=(r:Review)=>{const open=r.request.steps.find(s=>s.status==='OPEN')?.stepNo;return open===3?r.hrHeadId===viewer.employeeId:open===4&&r.ceoId===viewer.employeeId}
  return [...named.filter(withMe),...unnamed.filter(r=>stageOf(r)>=2)].filter(r=>r.request.status==='PENDING').sort((a,b)=>+a.createdAt-+b.createdAt)
}
export async function countPendingLois(viewer:CurrentUser) {
  return {count:(await pendingLoiReviews(viewer)).length}
}
const TITLE={MR:'Mr.',MS:'Ms.',MRS:'Mrs.',DR:'Dr.'} as const
const NA='NA'
// The pay the offer finally reaches, fixed + performance: what the sheet and the review compare the existing CTC with
const agreedCtcOf=(c:Candidate)=>{const final=finalPayOf(c);return final.annualCtc+(final.performancePayAnnual??0)}
// Who gave the HOD-level approval. An HOD who is also the HR Head / CEO approves once, at that step: until then the
// remark says so (the user, 2026-12-28), never "NA".
function hodRemark(r:Review,nameOf:(id:number)=>string|undefined) {
  const steps=r.request.steps, own=steps.find(s=>s.stepNo===2)
  const step=own?.status==='SKIPPED'?steps.find(s=>s.stepNo>2&&s.approverId===r.hodId):own
  if(step?.status==='APPROVED')return `Approved by ${nameOf(step.decidedById??0)??NA}`
  const hod=nameOf(r.hodId)
  return hod?`${hod} (HOD${step&&step.stepNo>2?` & ${step.stepNo===3?'HR Head':'CEO'}`:''}) - approval pending`:NA
}
export async function exportPendingLois(viewer:CurrentUser) {
  const reviews=await pendingLoiReviews(viewer)
  const people=new Map((await recruitmentRepository.listPeople(reviews.flatMap(r=>[r.hodId,...r.request.steps.flatMap(s=>s.decidedById??[])]))).map(p=>[p.id,`${p.salutation?`${TITLE[p.salutation]} `:''}${fullName(p)}`]))
  const candidates=new Map((await Promise.all(reviews.map(r=>getCandidate(r.candidateId)))).map(c=>[c.id,c]))
  // the recruiter is the person who entered the candidate, unless another is named (the user, 2026-12-28)
  const enteredBy=await employeesService.lookupPeople([...candidates.values()].map(c=>c.createdById))
  const rows:SheetValue[][]=[]
  for(const r of reviews) {
    const c=candidates.get(r.candidateId)!, agreed=agreedCtcOf(c), existing=c.existingAnnualCtc, line=rows.length+2
    rows.push([
      rows.length+1, c.workforceCategory==='WHITE_COLLAR'?'White-Collar':'Blue-Collar', c.company.name, c.workLocation?.name??c.plant.name,
      fullName(c), c.dateOfBirth?yearsOld(c.dateOfBirth):NA, c.department?.name??NA, c.designation.name,
      c.totalExperienceYears===null?NA:`${c.totalExperienceYears} Yrs`, c.lastCompany??NA, existing??NA, agreed,
      existing?{formula:`(L${line}-K${line})/K${line}`,result:(agreed-existing)/existing}:NA,
      `${c.ctcCurrency} (Annual)`, c.finalInterviewer??NA, c.proposedJoiningDate, c.recruiterName??enteredBy(c.createdById)?.name??NA, hodRemark(r,id=>people.get(id)),
    ])
  }
  const bytes=await writeBorderedSheet([
    {header:'SL No.',align:'center'},{header:'Category'},{header:'Hiring Division'},{header:'Location'},{header:'Name of Candidate',bold:true},
    {header:'Age (Yrs)',align:'center'},{header:'Department'},{header:'Designation'},{header:'Total Exp.',align:'center'},{header:'Last Company'},
    {header:'Existing CTC',align:'right',numFmt:'#,##0'},{header:'Agreed CTC',numFmt:'#,##0'},{header:'% Hike',align:'center',numFmt:'0%'},
    {header:'CTC Currency',align:'center'},{header:'Final Interviewer'},{header:'DOJ',align:'center',numFmt:'d-mmm-yy'},{header:'Recruiter Name'},{header:'Remarks'},
  ],rows)
  const day=today().toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).replace('Sept','Sep')
  return new File([new Uint8Array(bytes)],`LOI Pending for approval dated ${day}.xlsx`,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
}
// One pending hiring review, read-only, for an active Super Admin / verified Master Control about to override it (the
// user, 2026-12-19: they see what they approve) - the reviewer's view of its step; a held review shows the step it is
// stuck at. Nobody else: 404, as for a review one cannot see.
async function overrideReview(viewer:CurrentUser,requestId:number) {
  const r=(await recruitmentRepository.listForRequests([requestId]))[0]
  const step=r?.request.status==='PENDING'?r.request.steps.find(s=>s.status==='OPEN')??r.request.steps.find(s=>s.status==='WAITING'):undefined
  if(!r||!step||!await approvalsService.hasOverrideAuthority(viewer))throw new ORPCError('NOT_FOUND',{message:'No pending hiring review found'})
  return [await inboxRow(viewer,r,await getCandidate(r.candidateId),step.id,true)]
}
async function inboxRow(viewer:CurrentUser,r:Review,c:Candidate,expectedStepId:number,override:boolean) {
    const stage=stageOf(r)
    // a Super Admin / Master Control about to override sees the comparison too, Salary access or not (the user, 2026-12-19)
    const caseComparison = c.hiringReason === 'REPLACEMENT' && (override || stage >= 1 || r.managerId === r.hodId || replacementComparison.canSeeBySalary(viewer,c)) ? await replacementComparison.read(r.requestId) : null
    // the role step this approval signs too (2026-12-13): "Reporting Manager + CEO"
    // the lower steps skipped for this approver (2026-12-18): "HOD (also Reporting Manager)"
    const labels=labelsOf(r.request.steps), own=r.request.steps[stage]?.approverId
    const ahead=r.request.steps.filter(s=>s.status==='SKIPPED'&&s.stepNo-1<stage&&own!=null&&s.approverId===own).map(s=>`also ${labels[s.stepNo-1]}`)
    return {id:r.id,requestId:r.requestId,expectedStepId,loi:await loiView(r.requestId,c),stage,createdAt:r.createdAt,revision:r.revision,candidateId:c.id,name:fullName(c),stageLabel:[stage===0&&r.managerId===r.hodId&&r.hrHeadId===null?'Reporting Manager + HOD':stage>=2?r.request.steps[stage]?.roleName??names[stage]!:names[stage]!].join('')+(ahead.length?` (${ahead.join(', ')})`:''),approvedPosition:c.approvedPosition?{id:c.approvedPosition.id,title:c.approvedPosition.title,reference:c.approvedPosition.approvalReference}:null,hiringReason:c.hiringReason,replacementComparison:caseComparison,company:c.company.name,site:c.plant.name,designation:c.designation.name,department:c.department?.name??null,joiningDate:c.proposedJoiningDate,employmentType:c.employmentType,grade:c.grade?.name??null,
      // every reviewer of their current step sees the candidate's proposed pay (the user, 2026-12-13: "how they will approve a
      // loi if cant see the salary" - an LOI often gives only the CTC); no salary access beyond this review. The later stages'
      // planned pay too (2026-12-12) - the offer's own is the first stage's
      pay:{annual:c.annualCtc,performance:c.performancePayAnnual,currency:c.ctcCurrency,lines:c.salaryLines.map(l=>({name:l.salaryComponent.name,monthly:l.monthlyAmount})),
        stages:c.stagePays.map(s=>({stage:s.stage,annual:s.annualCtc,performance:s.performancePayAnnual,lines:s.lines.map(l=>({name:l.salaryComponent.name,monthly:l.monthlyAmount}))}))},
      terms:{location:c.workLocation?.name??null,position:(c.position??c.approvedPosition?.position)?.name??null,validUntil:c.offerValidUntil,contractEnd:c.contractEndDate,trainingMonths:c.trainingMonths,noticeTraining:c.noticeMonthsTraining,probationMonths:c.probationMonths,noticeProbation:c.noticeMonthsProbation,noticeConfirmed:c.noticeMonthsConfirmed},
      // the background at the interview (the user, 2026-12-29): every reviewer sees the pay now beside the pay agreed. A record -
      // null where HR has not filled it; the recruiter is who entered the candidate unless another is named
      background:{existingAnnual:c.existingAnnualCtc,agreedAnnual:agreedCtcOf(c),age:c.dateOfBirth?yearsOld(c.dateOfBirth):null,experienceYears:c.totalExperienceYears,lastCompany:c.lastCompany,finalInterviewer:c.finalInterviewer,
        recruiter:c.recruiterName??(await employeesService.lookupPeople([c.createdById]))(c.createdById)?.name??null},
      canViewCandidate:hasLevelAt(viewer,'ONBOARDING',place(c),'READ'),canEditCandidate:hasLevelAt(viewer,'ONBOARDING',place(c),'WRITE'),decisions:(await decisionView(r)).map(({actorName,stages,at,action})=>({actorName,stages,at,action})),
      // the override view (2026-12-19 - "all details"): the review's own record as well - every decision with its reason,
      // the changes made while it ran, why it is held and where it no longer fits its approved vacancy
      ...(override?{record:{decisions:await decisionView(r),changes:await changesOf(r.id),heldReason:r.request.heldReason,vacancyMismatch:vacancyMismatch(c),submittedAt:r.createdAt}}:{}),
    }
}
export async function requireApprovedOffer(c:Candidate,tx:DbClient) {
  const row=await recruitmentRepository.findCurrent(c.id,tx)
  // every step approved by a person - or skipped for one approval a person (2026-12-18), the last one never
  const steps=row?.request.steps??[]
  if(!row||row.request.status!=='APPROVED'||row.termsHash!==approvalTermsHash(c)||steps.length!==4||steps[3]!.status!=='APPROVED'||steps.some(s=>s.status==='SKIPPED'?!s.note:s.status!=='APPROVED'||s.decidedById===null))conflict('CEO approval of the current offer terms is required before sending any letter.')
}
// --- A change keeps the review in its place (the user, 2026-12-18 - replaces "a material edit supersedes the review") ---
// Anyone with Onboarding Edit may change the offer while its review runs. Someone in the chain who changes it after the steps
// above them approved opens those steps again, from the one above them; anyone else's change leaves the review at its step.
// The approvers who already approved are e-mailed what changed (salary only "higher" / "lower"). After the CEO's approval
// only Master Control changes the offer - the approval stays, no e-mail - except the joining date, filling a missing
// department, the designation and position, and the documents asked for, which HR still changes.
// what HR still changes after the CEO's approval: the joining date, the documents asked for and (the user, 2026-12-22) the
// whole "Dates, probation and notice" section - recorded on the review, nobody e-mailed. Since 2027-01-02 (the user) the
// designation and position too: a letter already sent goes out again, as for any changed term
const OPEN_AFTER_APPROVAL = new Set(['designationId','positionId','proposedJoiningDate','offerValidUntil','contractEndDate','trainingMonths','noticeMonthsTraining','probationMonths','noticeMonthsProbation','noticeMonthsConfirmed','extraRequiredDocuments','joiningFormOnAcceptance',
  // the background at the interview (2026-12-28) - a record, not something the CEO approved
  'dateOfBirth','totalExperienceYears','lastCompany','existingAnnualCtc','finalInterviewer','recruiterName'])
// Returns whether the offer is approved by the CEO
export async function assertMayChange(current:Candidate, changed:string[], master:boolean, tx:DbClient) {
  const row=await recruitmentRepository.findCurrent(current.id,tx)
  if(!row||row.request.status!=='APPROVED')return false
  const locked=changed.filter(f=>!OPEN_AFTER_APPROVAL.has(f)&&!(f==='departmentId'&&!current.department))
  if(locked.length&&!master)throw new ORPCError('FORBIDDEN',{message:`The CEO has approved this offer - only Master Control can change it now (${locked.join(', ')}). HR can still change the designation and position, the dates, probation and notice and the documents asked for.`})
  return true
}
const day=(d:Date|null)=>d?d.toISOString().slice(0,10):'none'
const way=(a:number,b:number)=>b>a?'higher':'lower'
const STAGE_NAME={PROBATION:'Pay during probation',CONFIRMED:'Pay after confirmation'} as const
// What changed, without an amount: a salary is only "higher" / "lower" than before (the user, 2026-12-18)
export function describeChanges(a:Candidate,b:Candidate) {
  const out:string[]=[]
  const field=(label:string,x:unknown,y:unknown)=>{if(JSON.stringify(x??null)!==JSON.stringify(y??null))out.push(`${label}: ${x??'none'} → ${y??'none'}`)}
  field('Name',fullName(a),fullName(b));field('Salutation',a.salutation,b.salutation);field('Mobile',a.mobile,b.mobile);field('E-mail',a.personalEmail,b.personalEmail)
  if((a.address??'')!==(b.address??''))out.push('Address changed')
  field('Approved vacancy',a.approvedPosition?.title,b.approvedPosition?.title);field('Hiring reason',a.hiringReason,b.hiringReason);field('Replaced employee',a.replacementEmployee?.employeeCode,b.replacementEmployee?.employeeCode)
  field('Company',a.company.name,b.company.name);field('Plant',a.plant.name,b.plant.name);field('Department',a.department?.name,b.department?.name)
  field('Work location',a.workLocation?.name,b.workLocation?.name);field('Position',a.position?.name,b.position?.name);field('Designation',a.designation.name,b.designation.name);field('Grade',a.grade?.name,b.grade?.name)
  field('Joining type',a.joiningType,b.joiningType);field('Employment type',a.employmentType,b.employmentType);field('Workforce',a.workforceCategory,b.workforceCategory)
  field('Joining date',day(a.proposedJoiningDate),day(b.proposedJoiningDate));field('Offer valid until',day(a.offerValidUntil),day(b.offerValidUntil));field('Contract end',day(a.contractEndDate),day(b.contractEndDate))
  field('Training (months)',a.trainingMonths,b.trainingMonths);field('Notice during training',noticeText(a.noticeMonthsTraining),noticeText(b.noticeMonthsTraining));field('Probation (months)',a.probationMonths,b.probationMonths)
  field('Notice during probation',noticeText(a.noticeMonthsProbation),noticeText(b.noticeMonthsProbation));field('Notice after confirmation',noticeText(a.noticeMonthsConfirmed),noticeText(b.noticeMonthsConfirmed))
  field('Currency',a.ctcCurrency,b.ctcCurrency)
  if(a.annualCtc!==b.annualCtc)out.push(`Salary (annual fixed CTC): ${way(a.annualCtc,b.annualCtc)} than before`)
  else if(JSON.stringify(a.salaryLines.map(l=>[l.salaryComponent.id,l.monthlyAmount]))!==JSON.stringify(b.salaryLines.map(l=>[l.salaryComponent.id,l.monthlyAmount])))out.push('Salary breakup changed')
  if((a.performancePayAnnual??0)!==(b.performancePayAnnual??0))out.push(`Performance pay: ${way(a.performancePayAnnual??0,b.performancePayAnnual??0)} than before`)
  for(const stage of ['PROBATION','CONFIRMED'] as const) {
    const x=a.stagePays.find(s=>s.stage===stage), y=b.stagePays.find(s=>s.stage===stage)
    if(!x&&y)out.push(`${STAGE_NAME[stage]}: added`);else if(x&&!y)out.push(`${STAGE_NAME[stage]}: removed`)
    else if(x&&y&&x.annualCtc!==y.annualCtc)out.push(`${STAGE_NAME[stage]}: ${way(x.annualCtc,y.annualCtc)} than before`)
    else if(x&&y&&JSON.stringify(x.lines)!==JSON.stringify(y.lines))out.push(`${STAGE_NAME[stage]}: breakup changed`)
  }
  return out.length?out:['The hiring terms changed']
}
export type ReviewChange = { requestId:number; outcome:Awaited<ReturnType<typeof approvalsService.amendRequest>>['outcome']; notify:number[]; lines:string[]; candidateId:number; candidateName:string; nowAt:string; changedById:number }
// An edit while the review runs or after its approval (the user, 2026-12-22): it may not leave the review's LOI unable to be
// made - blanking a field the template prints is refused, so an approver never meets "The letter needs: ...". Only while the
// LOI is still a letter to come (no formal offer sent, not accepted), and only when this edit breaks it: an LOI that already
// failed before (a template that lost its signature) does not stop unrelated edits. Inside the edit's transaction, after
// keepReviewInPlace (a review it superseded is no longer checked).
export async function assertReviewLoiStillWritable(previous:Candidate,next:Candidate,tx:DbClient) {
  if(next.offerNumber||next.status==='ACCEPTED')return
  const row=await recruitmentRepository.findCurrent(next.id,tx)
  if(!row||!['PENDING','APPROVED'].includes(row.request.status))return
  // no LOI template chosen for the review (sent before 2026-12-13): nothing to keep writable - edits go on (the user)
  const templateId=await loiTemplateOf(row.requestId,tx)
  if(templateId===null)return
  const problem=await offerLettersService.loiProblem(next,templateId)
  if(problem&&!(await offerLettersService.loiProblem(previous,templateId)))throw new ORPCError('BAD_REQUEST',{message:`This change cannot be saved - the hiring review's Letter of Intent could not be made with it. ${problem}`})
}
// Inside the candidate change's transaction; send its e-mails after it (afterReviewChange)
export async function keepReviewInPlace(previous:Candidate,next:Candidate,viewer:CurrentUser,tx:DbClient):Promise<ReviewChange|null> {
  const before=approvalTermsHash(previous), after=approvalTermsHash(next)
  if(before===after)return null
  const row=await recruitmentRepository.findCurrent(next.id,tx)
  if(!row)return null
  // a review sent back waits for HR to send it again - as before
  if(row.request.status==='SENT_BACK'){await approvalsService.supersedeRequest(row.requestId,viewer.employeeId,tx);return null}
  if(row.termsHash!==before||!['PENDING','APPROVED'].includes(row.request.status))return null
  const lines=describeChanges(previous,next)
  const routeChanged = previous.approvedPositionId !== next.approvedPositionId || previous.company.id !== next.company.id ||
    previous.plant.id !== next.plant.id || previous.department?.id !== next.department?.id
  if(routeChanged && (row.request.status === 'PENDING' || previous.approvedPositionId !== next.approvedPositionId)) {
    await approvalsService.supersedeRequest(row.requestId,viewer.employeeId,tx)
    await recruitmentRepository.createChange({recruitmentApprovalId:row.id,roundNo:row.request.currentRound,atStepNo:null,reopenedFromStepNo:null,summary:`Approval route needs confirmation: ${lines.join('; ')}`},viewer.employeeId,tx)
    return null
  }
  if(row.request.status==='APPROVED') {
    await recruitmentRepository.updateTermsHash(row.id,after,viewer.employeeId,tx)
    await recruitmentRepository.createChange({recruitmentApprovalId:row.id,roundNo:row.request.currentRound,atStepNo:null,reopenedFromStepNo:null,summary:lines.join('; ')},viewer.employeeId,tx)
    return null
  }
  const steps=row.request.steps
  const open=steps.find(s=>s.status==='OPEN'||s.status==='WAITING')?.stepNo??steps.length
  const own=steps.filter(s=>s.approverId===viewer.employeeId||s.decidedById===viewer.employeeId).map(s=>s.stepNo)
  const changer=own.length?Math.max(...own):0
  const reopenFrom=changer>0&&changer<open?changer+1:open
  const earlier=z.object({replacementComparison:z.unknown()}).safeParse(await approvalsService.featureSnapshot(row.requestId,tx))
  const comparison=await replacementComparison.capture(next,viewer,tx).catch(()=>earlier.success?earlier.data.replacementComparison:null)
  const {roundNo,outcome}=await approvalsService.amendRequest(row.requestId,{reopenFromStepNo:reopenFrom,summary:row.request.summary,snapshot:{...next,replacementComparison:comparison,loiTemplateId:await loiTemplateOf(row.requestId,tx)}},viewer.employeeId,tx)
  await recruitmentRepository.updateTermsHash(row.id,after,viewer.employeeId,tx)
  await recruitmentRepository.createChange({recruitmentApprovalId:row.id,roundNo,atStepNo:open,reopenedFromStepNo:reopenFrom<open?reopenFrom:null,summary:lines.join('; ')},viewer.employeeId,tx)
  const notify=[...new Set(steps.flatMap(s=>s.status==='APPROVED'&&s.decidedById!==null&&s.decidedById!==viewer.employeeId?[s.decidedById]:[]))]
  return {requestId:row.requestId,outcome,notify,lines,candidateId:next.id,candidateName:fullName(next),nowAt:labelsOf(steps)[reopenFrom-1]??'the next step',changedById:viewer.employeeId}
}
// After the change is saved: the step now waiting is told as usual, and those who approved before get what changed
export async function afterReviewChange(change:ReviewChange|null) {
  if(!change)return
  await approvalsService.finishAndNotify(change.requestId,change.outcome)
  await mailChange(change.notify,change.candidateName,change.candidateId,[`${(await employeesService.lookupPeople([change.changedById]))(change.changedById)?.name??'Someone'} changed the hiring terms you approved:`,'',...change.lines.map(l=>`  - ${l}`),'',`The review is now with: ${change.nowAt}.`])
}
// A vacancy edit (2026-12-18): recorded on each of its candidates' reviews; the reviews waiting keep their place and their
// approvers who already approved are told
export async function vacancyChanged(vacancyId:number,lines:string[],viewer:CurrentUser,tx:DbClient) {
  const mails:{ids:number[];candidateId:number;candidateName:string;nowAt:string}[]=[]
  for(const r of await recruitmentRepository.listForVacancy(vacancyId,tx)) {
    const steps=r.request.steps, open=steps.find(s=>s.status==='OPEN'||s.status==='WAITING')?.stepNo??null
    const pending=r.request.status==='PENDING'
    await recruitmentRepository.createChange({recruitmentApprovalId:r.id,roundNo:r.request.currentRound,atStepNo:pending?open:null,reopenedFromStepNo:null,summary:`Approved vacancy changed: ${lines.join(', ')}`},viewer.employeeId,tx)
    if(!pending)continue
    const c=await getCandidate(r.candidateId,tx)
    mails.push({ids:[...new Set(steps.flatMap(s=>s.status==='APPROVED'&&s.decidedById!==null&&s.decidedById!==viewer.employeeId?[s.decidedById]:[]))],candidateId:c.id,candidateName:fullName(c),nowAt:open?labelsOf(steps)[open-1]??'its step':'its step'})
  }
  return mails.map(m=>({...m,lines}))
}
export async function afterVacancyChange(mails:{ids:number[];candidateId:number;candidateName:string;nowAt:string;lines:string[]}[],changedById:number) {
  const name=(await employeesService.lookupPeople([changedById]))(changedById)?.name??'Someone'
  for(const m of mails)await mailChange(m.ids,m.candidateName,m.candidateId,[`${name} changed the approved vacancy of ${m.candidateName}'s hiring review you approved: ${m.lines.join(', ')}.`,'',`The review stays where it was - now with: ${m.nowAt}.`])
}
async function mailChange(ids:number[],candidateName:string,candidateId:number,lines:string[]) {
  for(const id of ids) {
    const contact=await employeesService.findMailContact(id)
    if(!contact?.email)continue
    await sendMail({kind:'HIRING_TERMS_CHANGED',to:contact.email,subject:`Hiring terms changed - ${candidateName}`,text:[...lines,'',`Open the review: ${env.APP_URL}/ess/approvals?tab=hiring&candidate=${candidateId}`].join('\n')})
      .catch(error=>console.error('[mail] hiring terms changed:',error))
  }
}
export async function hasRecruitmentApproval(candidateId:number,db:DbClient=prisma) {return !!await recruitmentRepository.findCurrent(candidateId,db)}
// The HOD named on the candidate's newest review (HR may pick one for this candidate alone - 2026-12-17), or null without a
// review: the joining day gives the new employee this HOD (the user, 2026-12-23)
export async function reviewHodOf(candidateId:number,db:DbClient=prisma) {
  return (await recruitmentRepository.findCurrent(candidateId,db))?.hodId??null
}
// The HR Head of the candidate's newest review, told of the candidate's answer (2026-12-23): the one it names, or on a
// review sent before 2026-12-18 (no name) whoever decided the HR Head step; null without a review
export async function reviewHrHeadOf(candidateId:number,db:DbClient=prisma) {
  const row=await recruitmentRepository.findCurrent(candidateId,db)
  return row?.hrHeadId??row?.request.steps.find(s=>s.stepNo===3)?.decidedById??null
}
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
  candidate:{canView:(viewer,p)=>hasLevelAt(viewer,'ONBOARDING',p,'READ'),canCancel:(viewer,p)=>hasLevelAt(viewer,'ONBOARDING',p,'WRITE'),link:(id,request)=>request.kinds.includes('CANDIDATE_SALARY_REVISION')?`/approvals?request=${request.id}`:`/approvals?tab=hiring&candidate=${id}`,namedApprover:async(_id,type,employeeId,db=prisma)=>{
    if(!employeeId || !await eligibleReviewer(employeeId, type === 'HOD', db))return {vacant:'The selected reviewer is no longer eligible. HR must review and resubmit the hiring route.'}
    return {id:employeeId}
  }},
  // a salary revision (2027-01-02) has no review row of its own: the same approvers, decided in its own service
  canDecide:async(viewer,requestId,db=prisma)=>{if(await salaryRevisionsService.isRevision(requestId,db))return salaryRevisionsService.mayDecide(viewer,requestId,db);const row=await recruitmentRepository.findByRequest(requestId,db);return !!row&&allowed(db,await getCandidate(row.candidateId,db),row,viewer)},
  // the HR Head approves the review's documents before the HR Head / CEO step is approved (2026-12-18) - or a Super Admin /
  // Master Control who overrode the HR Head step did it in their place (2026-12-19)
  beforeApprove:async(requestId,stepNo,tx)=>{const row=await recruitmentRepository.findByRequest(requestId,tx);if(row?.hrHeadId&&stepNo>=3)await documentsService.assertReviewDocumentsApproved(row.candidateId,[row.hrHeadId,...await recruitmentRepository.listHrHeadOverriders(row.candidateId,tx)],tx)},
  // overriding the HR Head step (alone or with the whole request) approves the review's documents too, rejected ones
  // included, under the overrider's name (the user, 2026-12-19); reviews sent before 2026-12-18 name no HR Head and check none
  onOverrideApproved:async(requestId,stepNos,actor,tx)=>{const row=await recruitmentRepository.findByRequest(requestId,tx);if(row?.hrHeadId&&stepNos.includes(3))await documentsService.approveReviewDocumentsForOverride(row.candidateId,actor,tx)},
  onApproved:async(requestId,actor,tx)=>{
    if(await salaryRevisionsService.isRevision(requestId,tx))return salaryRevisionsService.applyRevision(requestId,actor,tx)
    const row=await recruitmentRepository.findByRequest(requestId,tx)
    if(!row||row.termsHash!==approvalTermsHash(await getCandidate(row.candidateId,tx)))conflict('The hiring terms changed. HR must submit a new review.')
    const snapshot = await approvalsService.featureSnapshot(requestId,tx)
    if (snapshot && typeof snapshot === 'object') {
      const approvedDocuments = (await documentsService.listReviewDocuments(row.candidateId,tx)).map(reviewDocumentView)
      await approvalsService.finalizeFeatureSnapshot(requestId,row.request.currentRound,{ ...snapshot, approvedDocuments },actor,tx)
    }
  },
  onRejected:noop,onCancelled:noop,
  // (a salary revision is approved or rejected - HR asks again with other figures)
  revision:{kinds:['HIRING'],snapshot:async(id,tx)=>approvalsService.featureSnapshot(id,tx),correct:async()=>conflict('Review and resubmit from the candidate page.')},
})

// --- The review's documents (the user, 2026-12-18) ---
// Everyone who sees the review opens its documents (payslips, education, other - never an ID, bank or medical one); the
// review's HR Head approves or rejects each, with their role active, once the review has reached their step.
async function reviewOfRequest(viewer:CurrentUser,requestId:number,db:DbClient=prisma) {
  const row=await recruitmentRepository.findByRequest(requestId,db)
  if(!row||!(await approvalsService.canSeeRequest(viewer,requestId)))throw new ORPCError('NOT_FOUND',{message:'No hiring review found'})
  return row
}
function mayReviewDocuments(viewer:CurrentUser,row:Review) {
  return row.request.status==='PENDING'&&row.hrHeadId!==null&&viewer.employeeId===row.hrHeadId&&stageOf(row)>=2&&viewer.activeRoleId===row.request.steps[2]?.roleId
}
function reviewDocumentView(d: Awaited<ReturnType<typeof documentsService.listReviewDocuments>>[number]) {
  const { id,type,label,fileName,mimeType,sizeBytes,verificationStatus,rejectionReason,reviewedAt,reviewedBy,uploadedBy,createdAt } = d
  return { id,type,label,fileName,mimeType,sizeBytes,verificationStatus,rejectionReason,reviewedAt,reviewedBy,uploadedBy,createdAt }
}
type ReviewDocument = ReturnType<typeof reviewDocumentView>
export async function approvedReviewDocuments(requestId: number, db: DbClient = prisma) {
  const snapshot = await approvalsService.featureSnapshot(requestId,db) as { approvedDocuments?: ReviewDocument[] } | null
  return snapshot?.approvedDocuments?.map(document => ({
    ...document,
    createdAt: new Date(document.createdAt),
    reviewedAt: document.reviewedAt && new Date(document.reviewedAt),
  }))
}
export async function reviewDocuments(viewer:CurrentUser,requestId:number) {
  const row=await reviewOfRequest(viewer,requestId)
  const frozen = await approvedReviewDocuments(requestId)
  const current = await documentsService.listReviewDocuments(row.candidateId)
  const documents = (frozen ?? current.map(reviewDocumentView)).map(document => ({
    ...document, available: current.some(file => file.id === document.id),
  }))
  // the candidate's photo (2026-12-19): its approvers see and change it here, without the Onboarding area
  const status = (await documentsService.listForCandidate(row.candidateId)).filter(d => d.type === 'PHOTO' && d.verificationStatus !== 'REJECTED' && d.mimeType.startsWith('image/')).at(-1)?.verificationStatus
  const candidate = await getCandidate(row.candidateId)
  const photo = { candidateId: row.candidateId, name: fullName(candidate), status: candidate.status, verificationStatus: status ?? null, seesPhoto: await seesPhoto(viewer,row.candidateId) }
  return {documents,canDecide:mayReviewDocuments(viewer,row),hrHeadNamed:row.hrHeadId!==null,photo}
}
export async function reviewDocumentFile(viewer:CurrentUser,requestId:number,documentId:number) {
  const row = await reviewOfRequest(viewer,requestId)
  const frozen = await approvedReviewDocuments(requestId)
  if (frozen && !frozen.some(document => document.id === documentId)) throw new ORPCError('NOT_FOUND',{message:'Document not found in this review'})
  return documentsService.reviewDocumentFile(row.candidateId,documentId)
}
export async function decideReviewDocument(viewer:CurrentUser,input:{requestId:number;documentId:number;approve:boolean;reason?:string}) {
  const result=await prisma.$transaction(async tx=>{
    await serializeAuditedDecision(tx)
    const row=await reviewOfRequest(viewer,input.requestId,tx)
    if(!mayReviewDocuments(viewer,row))throw new ORPCError('FORBIDDEN',{message:'Only the review’s HR Head approves its documents, with their HR Head role active, once the review reaches them'})
    return {row,document:await documentsService.decideReviewDocument(row.candidateId,input.documentId,input,viewer.employeeId,tx)}
  })
  // HR (who sent the review) replaces a rejected document
  if(!input.approve) {
    const contact=await employeesService.findMailContact(result.row.createdById), c=await getCandidate(result.row.candidateId)
    if(contact?.email)await sendMail({kind:'HIRING_DOCUMENT_REJECTED',to:contact.email,subject:`A hiring review document was rejected - ${fullName(c)}`,text:[`The HR Head rejected "${result.document.label??result.document.fileName}" of ${fullName(c)}'s hiring review:`,'',`  ${input.reason}`,'','Upload a new file and remove the rejected one on the candidate page; the review waits at its step.',`${env.APP_URL}/manage/onboarding/${c.id}`].join('\n')}).catch(error=>console.error('[mail] review document rejected:',error))
  }
  return result.document
}

// --- A salary revision of an approved offer (the user, 2027-01-02) ---
// The offer as it stands is the one the CEO approved
export async function isApproved(c: Candidate, db: DbClient = prisma) {
  const row = await recruitmentRepository.findCurrent(c.id, db)
  return !!row && row.request.status === 'APPROVED' && row.termsHash === approvalTermsHash(c)
}
// Who decides it: the people of the approved review who still can, else the vacancy's manager / HOD and the role's one
// holder; null where nobody is found or HR has to choose
async function revisionPeople(c: Candidate, db: DbClient) {
  const row = await recruitmentRepository.findCurrent(c.id, db)
  const steps = await approvalsService.hiringChain(c.company.id)
  const firstEligible = async (ids: (number | undefined)[], hod: boolean) => {
    for (const id of ids) if (id && (await eligibleReviewer(id, hod, db))) return id
    return null
  }
  const ofRole = async (step: RoleStep, named: number | null | undefined) => {
    const people = await stepPeople(db, c, step, [])
    return { people, id: people.find((p) => p.id === named)?.id ?? (people.length === 1 ? people[0]!.id : null) }
  }
  return {
    steps,
    managerId: await firstEligible([row?.managerId, c.approvedPosition?.managerId], false),
    hodId: await firstEligible([row?.hodId, c.approvedPosition?.hodId], true),
    hrHead: await ofRole(steps[2]!, row?.hrHeadId),
    ceo: await ofRole(steps[3]!, row?.ceoId),
  }
}
// For the form: names and codes; a chain that is not set up shows as nobody named (sending says why)
export async function revisionRoute(c: Candidate) {
  if (!(await approvalsService.hiringRoute(c.company.id)).usable) return null
  const p = await revisionPeople(c, prisma)
  const [manager, hod, hrHead, ceo] = await namedApprovers([p.managerId, p.hodId, p.hrHead.id, p.ceo.id])
  const labels = labelsOf(p.steps)
  return [manager, hod, hrHead, ceo].map((person, i) => ({ label: labels[i]!, person: person ?? null }))
}
// One approval a person at their highest step, and two different people at the last two - as for the hiring review
export async function nameRevisionApprovers(c: Candidate, chosen: { hrHeadId?: number | undefined; ceoId?: number | undefined }, tx: DbClient) {
  const p = await revisionPeople(c, tx)
  const labels = labelsOf(p.steps)
  if (!p.managerId) return conflict('The reporting manager of this offer has no active login - correct the approved vacancy first.')
  if (!p.hodId) return conflict('The HOD of this offer is no longer an appointed HOD with an active login - correct the approved vacancy first.')
  const pick = async (role: typeof p.hrHead, id: number | undefined, step: 2 | 3) => {
    if (!role.people.length) return conflict(await whyNobody(tx, p.steps[step]!, step + 1))
    if (id !== undefined) return role.people.some((x) => x.id === id) ? id : conflict(`The chosen ${labels[step]} cannot decide this candidate's revision - choose again`)
    return role.id ?? conflict(`Choose the ${labels[step]} - ${role.people.length} people can decide that step`)
  }
  const hrHeadId = await pick(p.hrHead, chosen.hrHeadId, 2)
  const ceoId = await pick(p.ceo, chosen.ceoId, 3)
  if (hrHeadId === ceoId) return conflict(`Steps 3 (${labels[2]}) and 4 (${labels[3]}) need two different people`)
  const persons = [p.managerId, p.hodId, hrHeadId, ceoId]
  const who = await employeesService.lookupPeople(persons)
  return { managerId: p.managerId, hodId: p.hodId, hrHeadId, ceoId, skipped: skippedSteps(persons, labels, (id) => who(id)?.name ?? 'The same person') }
}
// The review stays approved, now for the new pay - written on its change log without an amount
export async function recordRevision(previous: Candidate, next: Candidate, actorId: number, tx: DbClient) {
  const row = await recruitmentRepository.findCurrent(next.id, tx)
  if (!row || row.request.status !== 'APPROVED' || row.termsHash !== approvalTermsHash(previous)) conflict('The hiring terms changed since this revision was asked for. Reject it, so HR can ask again.')
  await recruitmentRepository.updateTermsHash(row.id, approvalTermsHash(next), actorId, tx)
  await recruitmentRepository.createChange({ recruitmentApprovalId: row.id, roundNo: row.request.currentRound, atStepNo: null, reopenedFromStepNo: null, summary: `Salary revision approved: ${describeChanges(previous, next).join('; ')}` }, actorId, tx)
}

// Closing a candidate ends unfinished review atomically; already-recorded sign-offs stay in history.
export async function cancelOpenRecruitment(candidateId: number, actorId: number, tx: DbClient) {
  await salaryRevisionsService.cancelWaiting(candidateId, actorId, tx)
  const review = await recruitmentRepository.findCurrent(candidateId, tx)
  if (review) await approvalsService.cancelRequest(review.requestId, 'The candidate process was closed.', actorId, tx)
}
