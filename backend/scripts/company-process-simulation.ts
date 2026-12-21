// Opt-in simulation against configured application DB. Never resets data. Fictional rates start 2099 only.
import {writeFileSync,readFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {prisma} from '#core/db/prisma'
import {fullAccess} from '#core/auth/access'
import {employeesService,hodsService} from '#modules/employees'
import {companiesService,plantsService,salaryComponentsService} from '#modules/organization'
import {approvalsService} from '#modules/approvals'
import {payrollService} from '#modules/payroll'
import '#modules/leave'
import '#modules/attendance'
import * as shifts from '../src/modules/attendance/shifts/shifts.service.js'
import * as days from '../src/modules/attendance/days/days.service.js'
import * as locks from '../src/modules/attendance/locks/locks.service.js'
import * as punches from '../src/modules/attendance/punches/punches.service.js'
import * as regularizations from '../src/modules/attendance/regularizations/regularizations.service.js'
// its shift's regularization window: open a month from each shift's end - the month's requests are asked after it ends (2026-12-11)
import * as regularizationPolicies from '../src/modules/attendance/regularization-policies/regularization-policies.service.js'
import * as applications from '../src/modules/leave/applications/applications.service.js'
import * as balances from '../src/modules/leave/balances/balances.service.js'
import * as types from '../src/modules/leave/types/types.service.js'
import * as compoff from '../src/modules/leave/comp-off/comp-off.service.js'
import * as chains from '../src/modules/approvals/chains/chains.service.js'
import * as calculation from '../src/modules/payroll/calculation/calculation.service.js'
import * as checks from '../src/modules/payroll/checks/checks.service.js'
import * as payments from '../src/modules/payroll/payments/payments.service.js'
import {createCompany,createPlant,createDepartment} from '../tests/helpers/organization.js'
import {createRole,giveLogin} from '../tests/helpers/approvals.js'
import {madeUpSettings,roleComponents,workLocationIn} from '../tests/helpers/payroll.js'
import {row,userWith} from '../tests/helpers/users.js'
if(!process.argv.includes('--run-on-application-database')) throw new Error('Explicit --run-on-application-database is required; this script writes fictional company records and global attendance locks')
const RealDate=Date;let clock=RealDate.parse('2099-12-26T12:00:00Z')
globalThis.Date=new Proxy(RealDate,{construct(t,args){return Reflect.construct(t,args.length?args:[clock])},get(t,p){return p==='now'?()=>clock:Reflect.get(t,p)}})
const date=(s:string)=>new Date(s+'T00:00:00Z'), advance=(d:Date)=>{clock=d.getTime()+43200000}
if(existsSync('/tmp/hrms-company-simulation.json')&&!process.argv.includes('--resume')) throw new Error('An earlier run exists; inspect its report before choosing --resume. Do not silently create another cohort')
const resumed=existsSync('/tmp/hrms-company-simulation.json')?JSON.parse(readFileSync('/tmp/hrms-company-simulation.json','utf8')):null
const tag=resumed?.tag??('SIM'+RealDate.now().toString(36).toUpperCase()),by={createdById:0,updatedById:0}
const report: {tag:string;companyId:number;employees:{id:number;employeeCode:string;group:number}[];events:string[];months:unknown[];failure:string;originalLocks:unknown[]}=resumed??{tag,companyId:0,employees:[] as {id:number;employeeCode:string;group:number}[],events:[] as string[],months:[] as unknown[],failure:'',originalLocks:[] as unknown[]}
const save=()=>writeFileSync('/tmp/hrms-company-simulation.json',JSON.stringify(report,null,2))
const log=(s:string)=>{console.log(s);report.events.push(s);save()}
const admin=userWith({id:0,employeeCode:tag},[],{isSuperAdmin:true}),access=fullAccess()
const view=(p:{id:number;employeeCode:string},role?:number)=>({...userWith(p,role?[{access,rows:[row(report.companyId,null,null)]}]:[]),activeRoleId:role??null})
const reject=async(label:string,fn:()=>Promise<unknown>)=>{await assert.rejects(fn);log('PASS refused: '+label)}
const opened:number[]=[]
try{
 if(!resumed){
 report.originalLocks=await prisma.attendanceMonthLock.findMany({where:{unlockedAt:null}})
 const c=await createCompany();report.companyId=c.id
 await companiesService.updateCompany({id:c.id,name:tag+' DUMMY simulation',isIndiaPayroll:true,pfEstablishmentCode:'WBCAL0012345',esicEmployerCode:'12345678901234567'},0)
 const plant=await createPlant(c.id),deps=[]
 for(let i=0;i<5;i++)deps.push(await createDepartment())
 await plantsService.addPlantDepartments(plant.id,deps.map(d=>d.id),0)
 const roles:number[]=[]
 for(const name of ['Super Admin','HR','Payroll','Finance','CEO']){const r=await createRole(access);await prisma.role.update({where:{id:r.id},data:{name:tag+' '+name,...by}});roles.push(r.id)}
 for(let i=0;i<250;i++){
  const group=Math.floor(i/50),p=await employeesService.createEmployee({employeeCode:tag+String(i+1).padStart(3,'0'),firstName:'Dummy '+(i+1),lastName:tag,joiningType:'REGULAR',employmentType:'PERMANENT',workforceCategory:'WHITE_COLLAR',salesClassification:'NON_SALES',dateOfJoining:date('2099-12-01'),dateOfBirth:date('2070-01-01'),companyId:c.id,plantId:plant.id,departmentId:deps[group]!.id,status:'ACTIVE'},0)
  report.employees.push({...p,group});await giveLogin(p.id,i<5?[{roleId:roles[i]!,companyId:c.id}]:[])
  if((i+1)%50===0)log(`Created ${i+1}/250 dummy people and logins`)
 }
 const people=report.employees,hr=view(people[1]!,roles[1]),sa={...view(people[0]!,roles[0]),isSuperAdmin:true}
 for(let g=0;g<5;g++){
  const hod=people[g*50+5]!,manager=people[g*50+6]!,post=await prisma.plantDepartment.findUniqueOrThrow({where:{plantId_departmentId:{plantId:plant.id,departmentId:deps[g]!.id}}})
  await hodsService.appointHod({employeeCode:hod.employeeCode,postIds:[post.id],from:{day:date('2099-12-01')}},sa)
  for(const p of people.filter(p=>p.group===g&&people.indexOf(p)>=5)){const boss=p.id===hod.id?people[4]!:p.id===manager.id?hod:manager;if(p.id!==boss.id)await employeesService.updateEmployee({employeeCode:p.employeeCode,reportingManagerCode:boss.employeeCode},hr)}
 }
 for(const kind of ['LEAVE','LEAVE_CANCEL','REGULARIZATION','ON_DUTY','COMP_OFF'] as const)await chains.saveChain(sa,{kind,companyId:c.id,steps:[{approverType:'REPORTING_MANAGER'},{approverType:'HOD'},{approverType:'ROLE',roleId:roles[1]!}]})
 await chains.saveChain(sa,{kind:'PAY_RUN',companyId:c.id,steps:[{approverType:'ROLE',roleId:roles[3]!},{approverType:'ROLE',roleId:roles[4]!}]})
 const shift=await shifts.createShift({code:tag.slice(-9),name:tag+' day',start:540,end:1080,breakMinutes:60,regularizationPolicyId:(await regularizationPolicies.createPolicy({name:tag+' window',opensAfterMinutes:0,closeRule:'AFTER_OPENING',openForMinutes:31*1440,closeDaysAfter:null,closeAt:null},sa)).id},sa),pattern=await shifts.createPattern({name:tag+' six day',days:[shift.id,shift.id,shift.id,shift.id,shift.id,shift.id,0],halfDays:[6]},sa)
 await shifts.assignShift({employeeCodes:people.map(p=>p.employeeCode),patternId:pattern.id,startWeek:1,effectiveFrom:date('2099-12-01')},sa)
 const basic=await salaryComponentsService.createSalaryComponent({name:tag+' Basic',kind:'EARNING',displayOrder:10,pfWage:true,esiWage:true,taxable:true},0),location=await workLocationIn('ZX')
 await madeUpSettings(2099,'ZX');await roleComponents()
 for(const p of people){await prisma.employeeJobRecord.updateMany({where:{employeeId:p.id},data:{workLocationId:location.id}});await prisma.$transaction(tx=>employeesService.saveSalary(p.id,{salaryStructureId:null,effectiveFrom:date('2099-12-01'),annualCtc:360000,performancePayAnnual:null,currency:'INR',reason:'JOINING',jobChangeRequestId:null,approvedAt:null,approvedById:null,lines:[{salaryComponentId:basic.id,monthlyAmount:30000}]},false,0,tx))}
 const lt=await types.createType(sa,{code:tag.slice(-8),name:tag+' Paid',isPaid:true,creditPerMonth:0,creditAfterMonths:0,maxCarryForward:null,maxPerRequest:10,allowHalfDay:true,countsOffDays:false,genders:[],employmentTypes:[]})
 await balances.giveMany(hr,{leaveTypeId:lt.id,days:10,note:'Dummy simulation opening balance',employeeCodes:people.map(p=>p.employeeCode)})
 }
 const c={id:report.companyId},people=report.employees
 const roles=await Promise.all(['Super Admin','HR','Payroll','Finance','CEO'].map(async name=>(await prisma.role.findUniqueOrThrow({where:{name:tag+' '+name}})).id))
 const hr=view(people[1]!,roles[1]),payroll=view(people[2]!,roles[2]),finance=view(people[3]!,roles[3]),ceo=view(people[4]!,roles[4]),sa={...view(people[0]!,roles[0]),isSuperAdmin:true}
 const lt=await prisma.leaveType.findUniqueOrThrow({where:{name:tag+' Paid'}})
 const co=(await types.compOffType())!
 const unpaid=(await types.allTypes()).find(t=>t.code==='LWP')!
 assert.ok(unpaid,'Configure LWP before simulation')
 const finish=async(id:number)=>{for(let n=0;n<6;n++){const r=await approvalsService.getRequest(sa,id);if(r.status!=='PENDING'){assert.equal(r.status,'APPROVED');return}const s=r.steps.find(s=>s.status==='OPEN');assert.ok(s);const raw=await prisma.approvalRequestStep.findFirstOrThrow({where:{requestId:id,status:'OPEN'}});const named=(raw as unknown as {approverEmployeeId?:number;approverId?:number}).approverEmployeeId??(raw as unknown as {approverId?:number}).approverId;const actor=raw.approverType==='ROLE'?(raw.roleId===roles[1]?hr:raw.roleId===roles[3]?finance:ceo):view(people.find(p=>p.id===named)!);await approvalsService.decide(actor,{id,approve:true,comment:'Dummy simulation verified'})}throw Error('Approval incomplete')}
 for(const month of [1,2].filter(month=>!report.months.some(m=>(m as {month:number}).month===month))){
  const payMonth=new Date(Date.UTC(2100,month-1,1)),setup=await payrollService.getSetup(payroll,{payMonth}),from=setup.attendanceFrom,to=setup.attendanceTo,dates:Date[]=[]
  for(let t=from.getTime();t<=to.getTime();t+=86400000)dates.push(new Date(t))
  const work=dates.filter(d=>d.getUTCDay()>0&&d.getUTCDay()<6),missing=work[3]!,leaveDay=work[5]!,dutyDay=work[7]!,sun=dates.find(d=>d.getUTCDay()===0)!,rows=['Employee ID,Date,Time,Attendance Type']
  for(let i=0;i<250;i++)for(const d of dates){const k=i%10;if(d.getUTCDay()===0&&!(k===8&&+d===+sun))continue;if([4,5,6].includes(k)&&+d===+leaveDay||k===7&&+d===+dutyDay||k===3&&+d===+missing)continue;const stamp=String(d.getUTCDate()).padStart(2,'0')+'/'+String(d.getUTCMonth()+1).padStart(2,'0')+'/'+d.getUTCFullYear();rows.push(`${people[i]!.employeeCode},${stamp},09:00,in`);if(!([0,1,2].includes(k)&&+d===+missing))rows.push(`${people[i]!.employeeCode},${stamp},${d.getUTCDay()===6?'13:00':'18:00'},out`)}
  advance(new Date(+to+86400000));const file=new File([rows.join('\n')],tag+'-'+month+'.csv'),preview=await punches.previewPunches({file},sa);log(`Month ${month} import: `+JSON.stringify(await punches.uploadPunches({file,reviewToken:preview.reviewToken},sa)))
  for(let i=10;i<250;i++){
   const p=people[i]!,self=view(p),k=i%10
   if(k===0||k===1){const r=(await regularizations.listMine(self)).find(r=>r.kind==='MISSED_PUNCH'&&+r.fromDate===+missing)??await regularizations.createRequest(self,{kind:'MISSED_PUNCH',date:missing,fromTime:'09:00',toTime:'18:00',reason:'Dummy missed clock out'});if(k===0)await finish(r.approvalRequestId)}
   if(k===2)await days.correctDay({employeeCode:p.employeeCode,date:missing,firstHalf:'PRESENT',secondHalf:'PRESENT',reason:'Dummy security evidence checked'},hr)
   if([4,5,6].includes(k)){const r=await applications.apply(self,{leaveTypeId:k===6?unpaid.id:lt.id,fromDate:leaveDay,toDate:leaveDay,fromSecondHalf:false,toFirstHalf:false,reason:'Dummy leave'});if(k!==5)await finish(r.approvalRequestId)}
   if(k===7){const r=await regularizations.createRequest(self,{kind:'ON_DUTY',date:dutyDay,fromTime:'09:00',toTime:'18:00',reason:'Dummy official visit'});await finish(r.approvalRequestId)}
   if(k===8){const r=await compoff.claim(self,{workDate:sun,reason:'Dummy maintenance'});await finish(r.approvalRequestId);await reject('duplicate comp off',()=>compoff.claim(self,{workDate:sun,reason:'Dummy duplicate'}));if(month===2){const r=await applications.apply(self,{leaveTypeId:co.id,fromDate:dutyDay,toDate:dutyDay,fromSecondHalf:false,toFirstHalf:false,reason:'Use dummy earned comp off'});await finish(r.approvalRequestId)}}
  }
  log(`Month ${month}: hierarchy approvals complete`);const cutoff=await locks.getChecklist(sa,{year:2100,month});log('Cutoff '+JSON.stringify(cutoff))
  // a month is locked once its last days' regularization windows have closed (2026-12-17): the clock moves past them
  if(cutoff.lockableFrom)clock=cutoff.lockableFrom.getTime()+60000
  await locks.lockMonth(sa,{year:2100,month});opened.push(month)
  await reject('locked correction',()=>days.correctDay({employeeCode:people[22]!.employeeCode,date:missing,firstHalf:'PRESENT',reason:'Dummy locked edit'},hr))
  const run=await payrollService.createRun(payroll,{companyId:c.id,payMonth,expectedAttendanceFrom:from,expectedAttendanceTo:to});await calculation.compute(payroll,{runId:run.id,expectedComputedAt:null})
  const held=await prisma.payrollRunEmployee.findMany({where:{payrollRunId:run.id,NOT:{heldFor:{isEmpty:true}}},select:{employeeCode:true,heldFor:true}});log(`Month ${month} run ${run.id}: held ${JSON.stringify(held.slice(0,5))} (${held.length})`)
  if(!held.length){const warnings=await checks.listChecks(payroll,{runId:run.id});for(const [actor,items] of [[payroll,warnings.items.filter(w=>!w.own)],[hr,warnings.items.filter(w=>w.own)]] as const){if(items.length)await checks.acknowledge(actor,{runId:run.id,items:items.map(w=>({personId:w.personId,warning:w.warning})),comment:'Dummy independently reviewed warnings'})}const sent=await payrollService.sendRun(payroll,{runId:run.id});await finish(sent.approval!.requestId);const members=await prisma.payrollRunEmployee.findMany({where:{payrollRunId:run.id},select:{id:true,employeeId:true}});for(const [actor,subset] of [[finance,members.filter(p=>p.employeeId!==finance.employeeId)],[hr,members.filter(p=>p.employeeId===finance.employeeId)]] as const){const b=await payments.createBatch(actor,{companyId:c.id,method:'CASH',personIds:subset.map(p=>p.id),note:'SIMULATION ONLY no actual transfer'});await payments.sendBatch(actor,{id:b.id});await payments.markPaid(actor,{batchId:b.id,paidOn:new Date(+to+86400000),reference:'SIMULATION-'+month})}log(`Month ${month}: FINALISED and 250 fictional payments`)}
  report.months.push({month,runId:run.id,held,attendance:await prisma.attendanceDay.groupBy({by:['status'],where:{employeeId:{in:people.map(p=>p.id)},date:{gte:from,lte:to}},_count:true})});save();await locks.unlockMonth(sa,{year:2100,month,reason:tag+' restore original open state'});opened.splice(0)
 }
 log('COMPLETE two cycles')
}catch(e){report.failure=String(e);console.error(e);process.exitCode=1}finally{for(const month of opened)try{await locks.unlockMonth(admin,{year:2100,month,reason:tag+' cleanup'})}catch(e){console.error(e)}save();globalThis.Date=RealDate;await prisma.$disconnect();console.log('REPORT /tmp/hrms-company-simulation.json')}
