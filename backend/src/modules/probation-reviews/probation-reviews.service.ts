import { assertSelfService, inSelfService } from '#core/auth/access'
import { hasLevelAt, scopeOf, SYSTEM_SCOPE } from '#core/auth/scope'
import { prisma, SYSTEM_ACTOR, type ActorId, type DbClient, type EvaluationCriterion } from '#core/db/prisma'
import { enqueueMail } from '#core/mail/mailer'
import { env } from '#core/config/env'
import { reportFile, reportSheet } from '#core/excel/report'
import type { CurrentUser } from '#core/rpc/procedures'
import { accountsService } from '#modules/accounts'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { employeeLettersService } from '#modules/employee-letters'
import { letterTemplatesService } from '#modules/letter-templates'
import { payrollService } from '#modules/payroll'
import { salaryComponentsService, salaryStructuresService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { addDays, DAY_MS } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as repository from './probation-reviews.repository.js'
import { proposalInput, type listInput, type evaluationInput, type getInput, type pfInput } from './probation-reviews.schema.js'
type Review = NonNullable<Awaited<ReturnType<typeof repository.find>>>
// Employment stages (approved by the user 2026-12-12): a trainee's TRAINING review (CONFIRM = move into probation, its own
// approval chain - kind TRAINING_REVIEW) and the PROBATION review (CONFIRM = confirmation). Each move is decided here,
// never automatic. The new salary may start earlier than the decision - back to the first day of the stage reviewed - and
// the next pay run pays the difference as arrears.
type Person = Review['employee']
const reviewStageOf = (e: Person) => (employeesService.stageOf(e) === 'TRAINEE' ? 'TRAINING' as const : 'PROBATION' as const)
const dueOf = (e: Person) => (reviewStageOf(e) === 'TRAINING' ? e.trainingEndDate : e.probationEndDate)
const STAGE_WORD = { TRAINING: 'Training', PROBATION: 'Probation' } as const
// The manager's ratings (the user, 2026-12-13: 1-10 on the standard criteria), in this order; the frontend has the same
// labels (probation-reviews/components/labels.ts - change both together)
export const CRITERIA: [EvaluationCriterion, string][] = [
 ['JOB_KNOWLEDGE','Job knowledge'],['QUALITY_OF_WORK','Quality of work'],['PRODUCTIVITY','Productivity'],['LEARNING_ABILITY','Learning ability'],
 ['INITIATIVE','Initiative'],['TEAMWORK','Teamwork'],['COMMUNICATION','Communication'],['DEPENDABILITY','Dependability'],
 ['ATTENDANCE_PUNCTUALITY','Attendance & punctuality'],['CONDUCT_SAFETY','Conduct, discipline & safety'],
]
const averageOf = (ratings: { score: number }[]) => (ratings.length ? Math.round((ratings.reduce((t, r) => t + r.score, 0) / ratings.length) * 10) / 10 : null)
// the first day of the stage a review closes: training starts on joining, probation on its start (or joining)
const stageStartOf = (r: Review) => (r.stage === 'TRAINING' ? r.employee.dateOfJoining : (r.employee.probationStartDate ?? r.employee.dateOfJoining))
// An approved move into probation whose PF details are not recorded yet (the user, 2026-12-13: HR fills them after the
// approval, for the approved employee only - a rejected move asks for nothing)
const pfPending = (r: Review) => r.stage === 'TRAINING' && r.proposedOutcome === 'CONFIRM' && r.approvalRequest?.status === 'APPROVED' && r.pfApplicable === null
// the salary the move puts them on: its proposed salary, else the one in force
const moveLines = (r: Review) => (r.annualCtc !== null ? r.salaryLines.map((l) => ({ salaryComponentId: l.salaryComponentId, monthlyAmount: l.monthlyAmount.toNumber() })) : null)
// A training move's PF (the user, 2026-12-12): EPS by the rule, on the salary they move on (the proposed one, else the one
// in force) - null when the rule cannot say (no PF wage ceiling in force)
async function epsByRule(r: Review, onDate: Date, lines: { salaryComponentId: number; monthlyAmount: number }[] | null, db?: DbClient) {
  const facts = await employeesService.pfFactsOf(r.employeeId, db)
  const salary = lines ?? (await employeesService.listSalaries(r.employeeId, db))[0]?.lines.map((l) => ({ salaryComponentId: l.salaryComponent.id, monthlyAmount: l.monthlyAmount })) ?? []
  return payrollService.epsMembershipFor({
    onDate,
    dateOfBirth: facts?.dateOfBirth ?? null,
    wasEpfMember: facts?.statutory?.wasEpfMember ?? null,
    wasEpsMember: facts?.statutory?.wasEpsMember ?? null,
    firstEpfEnrolledOn: facts?.statutory?.firstEpfEnrolledOn ?? null,
    memberBeforeSep2014: facts?.statutory?.isEpfMemberBeforeSep2014 ?? null,
    firstEpfWages: facts?.statutory?.firstEpfWages ?? null,
    hasUan: !!facts?.statutory?.uan,
    lines: salary,
  }, db)
}
function mayManage(viewer:CurrentUser, employee:Review['employee'], write=false) {return hasLevelAt(viewer,'PROBATION_REVIEWS',employee,write?'WRITE':'READ')}
function manager(viewer:CurrentUser, r:Review) {return inSelfService(viewer) && r.managerId===viewer.employeeId && r.employee.reportingManagerId===viewer.employeeId && r.employeeId!==viewer.employeeId}
async function visible(viewer:CurrentUser,id:number,db?:DbClient) {
 const r=await repository.find(id,db)
 if(!r || !(mayManage(viewer,r.employee)||(inSelfService(viewer)&&r.employee.reportingManagerId===viewer.employeeId)||r.employeeId===viewer.employeeId|| (r.approvalRequestId && await approvalsService.canSeeRequest(viewer,r.approvalRequestId)))) throw new ORPCError('NOT_FOUND',{message:'No probation review found'})
 return r
}
function writable(viewer:CurrentUser,r:Review) {
 if(!mayManage(viewer,r.employee,true)) throw new ORPCError('FORBIDDEN',{message:'Probation reviews Edit is required for this employee'})
 if(r.employeeId===viewer.employeeId) throw new ORPCError('FORBIDDEN',{message:'Someone else must propose your probation decision'})
 if(r.appliedAt || r.approvalRequestId) throw new ORPCError('CONFLICT',{message:'This decision has already been submitted. Use the approval correction or withdraw it first.'})
}
async function view(viewer:CurrentUser,r:Review) {
 const salaryVisible=hasLevelAt(viewer,'SALARY',r.employee,'READ') || !!(r.approvalRequestId && await approvalsService.seesConfidential(viewer,r.approvalRequestId))
 const people=await employeesService.lookupPeople([r.managerId,r.evaluatedById,r.appliedById])
 const {salaryLines,annualCtc,performancePayAnnual,currency,employee,managerId,evaluatedById,appliedById,uan,ratings,...record}=r
 const seesIds=hasLevelAt(viewer,'EMPLOYEE_IDS_BANK',r.employee,'READ')
 // the planned pay of the stage this review moves into (from the offer, or as HR changed it) - pre-fills the proposal
 const planned=salaryVisible&&!r.appliedAt?(await employeesService.listStagePays(r.employeeId)).find(s=>s.stage===(r.stage==='TRAINING'?'PROBATION':'CONFIRMED'))??null:null
 const rated=CRITERIA.flatMap(([criterion])=>ratings.filter(x=>x.criterion===criterion))
 const needsPf=pfPending(r)
 return {...record, ratings:rated, averageRating:averageOf(rated), uan:seesIds?uan:null, uanGiven:!!uan, canEnterUan:hasLevelAt(viewer,'EMPLOYEE_IDS_BANK',r.employee,'WRITE'), needsPf, canRecordPf:needsPf&&mayManage(viewer,r.employee,true)&&r.employeeId!==viewer.employeeId, stageStart:stageStartOf(r), plannedPay:planned&&{annualCtc:planned.annualCtc,performancePayAnnual:planned.performancePayAnnual,currency:planned.currency,lines:planned.lines.map(l=>({salaryComponentId:l.salaryComponent.id,monthlyAmount:l.monthlyAmount}))},
  // the kind of employee the new salary is for - the salary structure its breakup is worked out (again) from at the review
  // (the user, 2026-12-13: the rules may have changed since the offer); a move out of training makes them Permanent
  salaryKind:{joiningType:employee.joiningType,employmentType:r.stage==='TRAINING'?'PERMANENT' as const:employee.employmentType,workforceCategory:employee.workforceCategory}, employee:{employeeCode:employee.employeeCode,name:employeesService.fullName(employee),company:employee.company.name,department:employee.department?.name??null},manager:people(managerId),evaluatedBy:people(evaluatedById),appliedBy:people(appliedById),salary:salaryVisible && annualCtc!==null?{annualCtc,performancePayAnnual,currency,lines:salaryLines.map(l=>({...l,monthlyAmount:l.monthlyAmount.toNumber()}))}:null,hasSalaryProposal:annualCtc!==null,refreshManager:!r.evaluatedAt&&!r.approvalRequestId&&r.managerId!==employee.reportingManagerId&&(mayManage(viewer,employee,true)||(inSelfService(viewer)&&employee.reportingManagerId===viewer.employeeId)),canEvaluate:manager(viewer,r)&&!r.approvalRequestId&&!r.appliedAt,canProposeSalary:hasLevelAt(viewer,'SALARY',employee,'WRITE'),canPropose:mayManage(viewer,employee,true)&&employee.id!==viewer.employeeId&&!r.approvalRequestId&&!r.appliedAt,canRetry:mayManage(viewer,employee,true)&&r.approvalRequest?.status==='APPROVED'&&!!r.applyError}
}
export async function list(viewer:CurrentUser,input:z.infer<typeof listInput>) {
 const ownManager=inSelfService(viewer)
 const people=await repository.listPeople(ownManager?SYSTEM_SCOPE:scopeOf(viewer,'PROBATION_REVIEWS','READ'),input,ownManager?viewer.employeeId:undefined)
 if(people.length>2000) throw new ORPCError('BAD_REQUEST',{message:'Narrow the dates or search to fewer than 2,000 employees'})
 const rows=[]
 for(const e of people.filter(e=>e.id!==viewer.employeeId)) {
  const reviews=[...e.probationReviews]
  const base={employeeCode:e.employeeCode,name:employeesService.fullName(e),company:e.company.name,department:e.department?.name??null}
  for(const r of reviews) rows.push({...base,stage:r.stage,dueDate:r.dueDate,review:await view(viewer,r)})
  // the cycle open now: training for a trainee, else probation (a trainee's planned probation end is not due yet)
  const stage=reviewStageOf(e), due=dueOf(e)
  if(!e.confirmationDate&&due&&due>=input.from&&due<=input.to&&!reviews.some(r=>r.stage===stage&&r.dueDate.getTime()===due.getTime())) rows.push({...base,stage,dueDate:due,review:null})
 }
 if(rows.length>2000) throw new ORPCError('BAD_REQUEST',{message:'Narrow the dates to fewer than 2,000 review cycles'})
 return rows.sort((a,b)=>a.dueDate.getTime()-b.dueDate.getTime())
}
export async function start(viewer:CurrentUser,employeeCode:string) {
 const e=await repository.findPerson(employeeCode)
 if(!e || !(mayManage(viewer,e)|| (inSelfService(viewer)&&e.reportingManagerId===viewer.employeeId))) throw new ORPCError('NOT_FOUND',{message:'No employee found'})
 if(e.id===viewer.employeeId || !dueOf(e) || e.confirmationDate || !['ACTIVE','ON_NOTICE'].includes(e.status)) throw new ORPCError('CONFLICT',{message:'This employee has no open training or probation cycle'})
 if(!mayManage(viewer,e,true) && !(inSelfService(viewer)&&e.reportingManagerId===viewer.employeeId)) throw new ORPCError('FORBIDDEN',{message:'Probation reviews Edit is required'})
 const record=await prisma.$transaction(async tx=>{
  await repository.lock(e.id,tx)
  const r=await repository.ensure(e.id,reviewStageOf(e),dueOf(e)!,e.reportingManagerId,viewer.employeeId,tx)
  if(!r.evaluatedAt&&!r.approvalRequestId&&r.managerId!==e.reportingManagerId) await repository.update(r.id,{managerId:e.reportingManagerId},viewer.employeeId,tx)
  return (await repository.find(r.id,tx))!
 })
 return view(viewer,record)
}
export async function get(viewer:CurrentUser,input:z.infer<typeof getInput>) {
 const r='id' in input?await visible(viewer,input.id):await repository.findByApproval(input.approvalRequestId)
 if(!r) throw new ORPCError('NOT_FOUND',{message:'No probation review found'})
 await visible(viewer,r.id)
 const templates=mayManage(viewer,r.employee,true)&&r.stage==='PROBATION'?await letterTemplatesService.listTemplatesToSend('CONFIRMATION_LETTER',r.employee.joiningType,r.employee.companyId):null
 const shown=await view(viewer,r)
 // an approved move waiting for its PF details (2026-12-13): the PF in force and EPS by the rule on the move's salary - its
 // reason tells the PF wages against the ceiling, so only with the salary access
 const pending=pfPending(r)
 const facts=pending?await employeesService.pfFactsOf(r.employeeId):null
 const salaryVisible=hasLevelAt(viewer,'SALARY',r.employee,'READ')
 return {...shown,templates,
  pfNow:facts?{applicable:facts.statutory?.pfApplicable??false,hasUan:!!facts.statutory?.uan}:null,
  epsByRule:pending&&salaryVisible?await epsByRule(r,r.effectiveFrom??today(),moveLines(r)):null}
}
export async function evaluate(viewer:CurrentUser,input:z.infer<typeof evaluationInput>) {
 assertSelfService(viewer)
 await prisma.$transaction(async tx=>{
  const r=await visible(viewer,input.id,tx);await repository.lock(r.employeeId,tx)
  const fresh=await visible(viewer,input.id,tx)
  if(!manager(viewer,fresh)) throw new ORPCError('FORBIDDEN',{message:'Only the assigned current reporting manager may evaluate'})
  if(fresh.approvalRequestId||fresh.appliedAt) throw new ORPCError('CONFLICT',{message:'The decision has already been submitted'})
  await repository.update(r.id,{recommendation:input.recommendation,evaluationNotes:input.notes,evaluatedAt:new Date(),evaluatedById:viewer.employeeId},viewer.employeeId,tx)
  await repository.replaceRatings(r.id,input.ratings,viewer.employeeId,tx)
 })
 return get(viewer,{id:input.id})
}
async function checkProposal(viewer:CurrentUser,r:Review,input:z.infer<typeof proposalInput>,tx:DbClient) {
 if(!mayManage(viewer,r.employee,true)||r.employeeId===viewer.employeeId) throw new ORPCError('FORBIDDEN',{message:'Another authorized HR employee must propose this decision'})
 if(!r.evaluatedAt||!r.recommendation) throw new ORPCError('CONFLICT',{message:'Ask the reporting manager to complete the evaluation first'})
 if(r.employee.confirmationDate||reviewStageOf(r.employee)!==r.stage||dueOf(r.employee)?.getTime()!==r.dueDate.getTime()||r.employee.status==='EXITED') throw new ORPCError('CONFLICT',{message:`The employee's ${STAGE_WORD[r.stage].toLowerCase()} cycle changed`})
 if(input.effectiveFrom<stageStartOf(r)) throw new ORPCError('BAD_REQUEST',{message:`The effective date cannot precede the start of the ${STAGE_WORD[r.stage].toLowerCase()} (${stageStartOf(r).toISOString().slice(0,10)})`})
 if(input.outcome==='EXTEND' && input.extendedUntil!<=r.dueDate) throw new ORPCError('BAD_REQUEST',{message:`The extension must end after the current ${STAGE_WORD[r.stage].toLowerCase()} end date`})
 if(r.stage==='TRAINING'&&input.outcome==='CONFIRM'&&(!input.probationEndDate||input.probationEndDate<=input.effectiveFrom)) throw new ORPCError('BAD_REQUEST',{message:'Give the planned end of the probation, after the day it starts'})
 if(r.stage==='PROBATION'&&input.probationEndDate) throw new ORPCError('BAD_REQUEST',{message:'A probation review has no new probation end date - extend it instead'})
 if(r.stage==='TRAINING'&&input.templateId) throw new ORPCError('BAD_REQUEST',{message:'A move into probation writes no confirmation letter'})
 if(r.stage==='PROBATION'&&input.outcome==='CONFIRM'&&!input.templateId) throw new ORPCError('BAD_REQUEST',{message:'Choose a confirmation letter template'})
 if(r.stage==='PROBATION'&&input.outcome==='CONFIRM') {
  const available=await letterTemplatesService.listTemplatesToSend('CONFIRMATION_LETTER',r.employee.joiningType,r.employee.companyId)
  if(!available.templates.some(t=>t.id===input.templateId&&t.ready)) throw new ORPCError('BAD_REQUEST',{message:'Choose a ready confirmation letter template for this employee'})
 }
 if((input.salary || r.annualCtc!==null) && !hasLevelAt(viewer,'SALARY',r.employee,'WRITE')) throw new ORPCError('FORBIDDEN',{message:'Salary Edit is required to change or remove a salary proposal'})
 if(input.salary) {
  if(!hasLevelAt(viewer,'SALARY',r.employee,'WRITE')) throw new ORPCError('FORBIDDEN',{message:'Salary Edit is required to propose a salary switch'})
  await salaryComponentsService.checkBreakup(input.salary.lines,input.salary.annualCtc)
  const salaryFrom=input.salaryFrom??input.effectiveFrom
  if(salaryFrom<stageStartOf(r)) throw new ORPCError('BAD_REQUEST',{message:`The new salary cannot start before the ${STAGE_WORD[r.stage].toLowerCase()} did (${stageStartOf(r).toISOString().slice(0,10)})`})
  const latest=(await employeesService.listSalaries(r.employeeId,tx))[0]
  if(latest&&latest.effectiveFrom>=salaryFrom) throw new ORPCError('CONFLICT',{message:`The new salary must start after the latest recorded salary (from ${latest.effectiveFrom.toISOString().slice(0,10)})`})
  // each stage's pay is at least the one before (the user, 2026-12-12)
  if(latest&&input.salary.annualCtc<latest.annualCtc) throw new ORPCError('BAD_REQUEST',{message:`The new salary (${input.salary.annualCtc} a year) cannot be less than the salary in force (${latest.annualCtc} a year)`})
 }
}
async function saveProposal(r:Review,input:z.infer<typeof proposalInput>,actorId:ActorId,tx:DbClient) {
 // a record only (2026-12-19): the structure the form used, when the lines are exactly what it gives
 const salaryStructureId=input.salary?await salaryStructuresService.structureUsed(input.salary.salaryStructureId,input.salary.annualCtc,input.salary.lines):null
 // (a move's PF is recorded after its approval - recordPf; a new proposal clears any)
 const pf={pfApplicable:null,uan:null,epsMember:null}
 await repository.update(r.id,{proposalCompanyId:r.employee.companyId,proposalPlantId:r.employee.plantId,proposalDepartmentId:r.employee.departmentId,proposedOutcome:input.outcome,decisionNotes:input.notes,effectiveFrom:input.effectiveFrom,extendedUntil:input.outcome==='EXTEND'?input.extendedUntil!:null,probationEndDate:r.stage==='TRAINING'&&input.outcome==='CONFIRM'?input.probationEndDate!:null,salaryFrom:input.salary?input.salaryFrom??null:null,...pf,letterTemplateId:r.stage==='PROBATION'&&input.outcome==='CONFIRM'?input.templateId!:null,annualCtc:input.salary?.annualCtc??null,performancePayAnnual:input.salary?.performancePayAnnual??null,currency:input.salary?.currency??null,salaryStructureId,applyError:null},actorId,tx)
 await repository.replaceSalary(r.id,input.salary?.lines??[],actorId,tx)
 const what=r.stage==='TRAINING'?{CONFIRM:'Training - move into probation',EXTEND:'Training extend',SEPARATE:'Training separate'}[input.outcome]:`Probation ${input.outcome.toLowerCase()}`
 return `${what} · ${r.employee.employeeCode} · from ${input.effectiveFrom.toISOString().slice(0,10)}${input.salary&&input.salaryFrom&&input.salaryFrom<input.effectiveFrom?` · salary from ${input.salaryFrom.toISOString().slice(0,10)}`:''}`
}
export async function propose(viewer:CurrentUser,input:z.infer<typeof proposalInput>) {
 const approval=await prisma.$transaction(async tx=>{
  const r=await visible(viewer,input.id,tx);await repository.lock(r.employeeId,tx)
  const fresh=await visible(viewer,input.id,tx);writable(viewer,fresh)
  await checkProposal(viewer,fresh,input,tx)
  const summary=await saveProposal(fresh,input,viewer.employeeId,tx)
  const raised=await approvalsService.raiseRequest({feature:'PROBATION_REVIEW',kinds:[fresh.stage==='TRAINING'?'TRAINING_REVIEW':'PROBATION_REVIEW'],employeeId:r.employeeId,requestedById:viewer.employeeId,summary},tx)
  await repository.update(r.id,{approvalRequestId:raised.id},viewer.employeeId,tx)
  return raised
 })
 await approvalsService.finishAndNotify(approval.id,approval.outcome)
 return get(viewer,{id:input.id})
}
// HR records an approved move's PF (Probation reviews Edit covering the employee, never one's own; a UAN with IDs, bank &
// statutory Edit as well): once, then the PF & ESIC tab. Applied at once when the move has applied, else with the move.
export async function recordPf(viewer:CurrentUser,input:z.infer<typeof pfInput>) {
 await prisma.$transaction(async tx=>{
  const first=await visible(viewer,input.id,tx);await repository.lock(first.employeeId,tx)
  const r=await visible(viewer,input.id,tx)
  if(!mayManage(viewer,r.employee,true)||r.employeeId===viewer.employeeId) throw new ORPCError('FORBIDDEN',{message:'Another authorized HR employee must record the PF details'})
  if(r.stage!=='TRAINING'||r.proposedOutcome!=='CONFIRM'||r.approvalRequest?.status!=='APPROVED') throw new ORPCError('CONFLICT',{message:'PF details are recorded once a move into probation is approved'})
  if(r.pfApplicable!==null) throw new ORPCError('CONFLICT',{message:'The PF details of this move are recorded - change them on the PF & ESIC tab'})
  if(input.pf.applicable&&input.pf.uan) {
   if(!hasLevelAt(viewer,'EMPLOYEE_IDS_BANK',r.employee,'WRITE')) throw new ORPCError('FORBIDDEN',{message:'Employee · IDs, bank & statutory Edit is required to enter a UAN - leave it empty for the PF team'})
   await employeesService.assertUanFree(r.employeeId,input.pf.uan,tx)
   const facts=await employeesService.pfFactsOf(r.employeeId,tx)
   if(facts?.statutory?.uan&&facts.statutory.uan!==input.pf.uan) throw new ORPCError('CONFLICT',{message:`The employee already has UAN ${facts.statutory.uan}`})
  }
  let pf={pfApplicable:false,uan:null as string|null,epsMember:null as boolean|null}
  if(input.pf.applicable) {
   const eps=input.pf.epsMember??(await epsByRule(r,r.effectiveFrom??today(),moveLines(r),tx))?.member
   if(eps===undefined) throw new ORPCError('BAD_REQUEST',{message:'The EPS rule cannot say - no PF wage ceiling is in force on Statutory settings. Choose EPS member or not.'})
   pf={pfApplicable:true,uan:input.pf.uan??null,epsMember:eps}
  }
  await repository.update(r.id,pf,viewer.employeeId,tx)
  // the move has applied: PF on now (else apply() turns it on with the move)
  if(r.appliedAt&&pf.pfApplicable) await employeesService.applyPfFromMove(r.employeeId,{uan:pf.uan,epsMember:pf.epsMember!},viewer.employeeId,tx)
 })
 return get(viewer,{id:input.id})
}
async function apply(id:number,actorId:ActorId=SYSTEM_ACTOR) {
 try {
  await prisma.$transaction(async tx=>{
   const first=await repository.find(id,tx);if(!first) return
   await repository.lock(first.employeeId,tx)
   const r=(await repository.find(id,tx))!
   if(r.appliedAt||r.approvalRequest?.status!=='APPROVED'||!r.effectiveFrom||r.effectiveFrom>today()) return
   if(r.employee.companyId!==r.proposalCompanyId||r.employee.plantId!==r.proposalPlantId||r.employee.departmentId!==r.proposalDepartmentId) throw new ORPCError('CONFLICT',{message:'The employee placement changed after this proposal. Review the decision before applying it.'})
   if(r.proposedOutcome==='CONFIRM'||r.proposedOutcome==='EXTEND') {
    if(r.stage==='TRAINING') {
     await employeesService.applyTrainingDates(r.employeeId,r.dueDate,r.proposedOutcome,{effectiveFrom:r.effectiveFrom,extendedUntil:r.extendedUntil,probationEndDate:r.probationEndDate},actorId,tx)
     // PF from the move (2026-12-12): deducted from then, deposited once the UAN is recorded
     if(r.proposedOutcome==='CONFIRM'&&r.pfApplicable) await employeesService.applyPfFromMove(r.employeeId,{uan:r.uan,epsMember:r.epsMember??true},actorId,tx)
    }
    else await employeesService.applyProbationDates(r.employeeId,r.dueDate,r.proposedOutcome,r.effectiveFrom,r.extendedUntil,actorId,tx)
   }
   if(r.proposedOutcome==='CONFIRM'&&r.annualCtc!==null) {
    // from the day HR chose - back to the stage's start (2026-12-12): an approved month it reaches is paid as arrears
    const salaryFrom=r.salaryFrom??r.effectiveFrom
    const latest=(await employeesService.listSalaries(r.employeeId,tx))[0]
    if(latest&&latest.effectiveFrom>=salaryFrom) throw new ORPCError('CONFLICT',{message:"A salary now overlaps the new salary's start. HR must resolve it before retrying."})
    const lines=r.salaryLines.map(l=>({salaryComponentId:l.salaryComponentId,monthlyAmount:l.monthlyAmount.toNumber()}))
    await salaryComponentsService.checkBreakup(lines,r.annualCtc)
    await employeesService.saveSalary(r.employeeId,{effectiveFrom:salaryFrom,annualCtc:r.annualCtc,performancePayAnnual:r.performancePayAnnual,currency:r.currency!,reason:r.stage==='TRAINING'?'PROBATION_START':'CONFIRMATION',jobChangeRequestId:null,approvedAt:r.approvalRequest.closedAt,approvedById:r.approvalRequest.closedById,salaryStructureId:r.salaryStructureId,lines},false,actorId,tx)
   }
   // SEPARATE records the approved recommendation. Employment and notice changes belong to the exit workflow.
   await repository.update(r.id,{appliedAt:new Date(),appliedById:actorId,applyError:null},actorId,tx)
  })
  const r=(await repository.find(id))!
  if(r.appliedAt&&r.stage==='PROBATION'&&r.proposedOutcome==='CONFIRM'&&!r.confirmationLetter) {
   await employeeLettersService.issueConfirmationForReview(r.employee.employeeCode,r.letterTemplateId!,r.id,r.effectiveFrom!,actorId)
   await repository.update(r.id,{applyError:null},actorId)
  }
  return true
 } catch(error) {
  console.error('[probation] application failed',id,error)
  await repository.update(id,{applyError:error instanceof ORPCError?error.message:'Application or letter generation failed. Retry after checking the employee and letter template.'},actorId)
  return false
 }
}
export async function retry(viewer:CurrentUser,id:number) { const r=await visible(viewer,id);if(!mayManage(viewer,r.employee,true)) throw new ORPCError('FORBIDDEN');if(r.approvalRequest?.status!=='APPROVED') throw new ORPCError('CONFLICT',{message:'Only an approved decision can be applied'});await apply(id,viewer.employeeId);return get(viewer,{id}) }
export async function applyDue() { const due=await repository.listDue(today());let done=0;for(const r of due) if(await apply(r.id)) done++;return `${done} of ${due.length} due probation decisions processed` }
export async function remind(onlyEmployeeIds?: number[]) {
 let queued=0
 for(const e of await repository.listReminderPeople(today(),addDays(today(),30),onlyEmployeeIds)) {
  const stage=reviewStageOf(e), due=dueOf(e)!
  const left=Math.round((due.getTime()-today().getTime())/DAY_MS)
  const threshold=left<=7?7:left<=14?14:30
  await prisma.$transaction(async tx=>{
   await repository.lock(e.id,tx)
   const r=await repository.ensure(e.id,stage,due,e.reportingManagerId,SYSTEM_ACTOR,tx)
   const key=threshold===7?'reminder7QueuedAt':threshold===14?'reminder14QueuedAt':'reminder30QueuedAt'
   if(r[key]||r.appliedAt) return
   const recipients=await accountsService.mailRecipients('PROBATION_REVIEWS','WRITE',e)
   const canSignIn=e.reportingManagerId?(await accountsService.listSignInIds([e.reportingManagerId])).has(e.reportingManagerId):false
   const managerContact=canSignIn&&e.reportingManagerId?await employeesService.findMailContact(e.reportingManagerId):null
   const emails=[...new Set([...recipients.map(r=>r.email),...(managerContact?.email?[managerContact.email]:[])])]
   if(!emails.length) return
   // (null: these reminders are switched off - the checkpoint below is still saved, so none is sent later)
   const kept=await enqueueMail({kind:'PROBATION_REVIEW_DUE',to:emails.join(','),subject:`${STAGE_WORD[stage]} review due · ${e.employeeCode}`,text:`${employeesService.fullName(e)} (${e.employeeCode}) is due for ${STAGE_WORD[stage].toLowerCase()} review on ${due.toISOString().slice(0,10)}. ${left} days remain.\n\nReview: ${env.APP_URL}/manage/probation-reviews\nManagers: ${env.APP_URL}/ess/probation-reviews`},SYSTEM_ACTOR,tx)
   await repository.update(r.id,threshold===7?{reminder7QueuedAt:new Date(),reminder7QueuedById:SYSTEM_ACTOR}:threshold===14?{reminder14QueuedAt:new Date(),reminder14QueuedById:SYSTEM_ACTOR}:{reminder30QueuedAt:new Date(),reminder30QueuedById:SYSTEM_ACTOR},SYSTEM_ACTOR,tx)
   if(kept) queued++
  })
 }
 return `${queued} probation reminders queued`
}
export async function exportReviews(viewer:CurrentUser,input:z.infer<typeof listInput>) {const rows=await list(viewer,input);return reportFile([reportSheet('Probation reviews',rows,[{header:'Employee code',value:r=>r.employeeCode},{header:'Employee',value:r=>r.name},{header:'Company',value:r=>r.company},{header:'Department',value:r=>r.department},{header:'Review',value:r=>STAGE_WORD[r.stage]},{header:'Due date',date:true,value:r=>r.dueDate},{header:'Manager recommendation',value:r=>r.review?.recommendation},...CRITERIA.map(([criterion,label])=>({header:label,value:(r:(typeof rows)[number])=>r.review?.ratings.find(x=>x.criterion===criterion)?.score})),{header:'Average rating',value:r=>r.review?.averageRating},{header:'Proposal',value:r=>r.review?.proposedOutcome},{header:'Approval status',value:r=>r.review?.approvalRequest?.status},{header:'Applied',dateTime:true,value:r=>r.review?.appliedAt},{header:'Confirmation letter',value:r=>r.review?.confirmationLetter?.letterNumber}])],{title:'Probation reviews',preparedBy:viewer.name,coverage:'Review history and current unconfirmed cycles within the same reporting-manager relationship or Probation reviews scope as the page. Salary proposals are excluded.'},'probation-reviews')}
approvalsService.registerFeature('PROBATION_REVIEW',{
 label:'Probation review',
 onApproved:async()=>{},onRejected:async()=>{},onCancelled:async()=>{},
 afterClosed:async(requestId,status)=>{if(status==='APPROVED'){const r=await repository.findByApproval(requestId);if(r) await apply(r.id)}},
 canView:(viewer,placement)=>hasLevelAt(viewer,'PROBATION_REVIEWS',placement,'READ'),canCancel:(viewer,placement)=>hasLevelAt(viewer,'PROBATION_REVIEWS',placement,'WRITE'),link:()=>'/probation-reviews',
 revision:{snapshot:async(requestId,tx)=>{const r=(await repository.findByApproval(requestId,tx))!;return {outcome:r.proposedOutcome,notes:r.decisionNotes,effectiveFrom:r.effectiveFrom,extendedUntil:r.extendedUntil,probationEndDate:r.probationEndDate,salaryFrom:r.salaryFrom,annualCtc:r.annualCtc,performancePayAnnual:r.performancePayAnnual,currency:r.currency,lines:r.salaryLines.map(l=>({salaryComponentId:l.salaryComponentId,monthlyAmount:l.monthlyAmount.toNumber()}))}},correct:async(requestId,viewer,input,tx)=>{const r=(await repository.findByApproval(requestId,tx))!;await repository.lock(r.employeeId,tx);const parsed=proposalInput.parse({...input,id:r.id});await checkProposal(viewer,r,parsed,tx);return saveProposal(r,parsed,viewer.employeeId,tx)}},
})
// a pay run warns about the people moved into probation whose PF details are not recorded yet (2026-12-13)
payrollService.registerMovePfPending(async (employeeIds, to, db) => new Set((await repository.listPfPending(employeeIds, to, db)).map((r) => r.employeeId)))
