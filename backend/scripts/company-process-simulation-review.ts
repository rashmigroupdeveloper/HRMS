// Reconcile the opt-in company simulation against independently computed expectations, then issue dummy payslips.
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import assert from 'node:assert/strict'
import {approvalsService} from '#modules/approvals'
import * as regularizations from '../src/modules/attendance/regularizations/regularizations.service.js'
import {prisma} from '#core/db/prisma'
import {fullAccess} from '#core/auth/access'
import {letterTemplatesService} from '#modules/letter-templates'
import * as payslips from '../src/modules/payroll/payslips/payslips.service.js'
import * as calculation from '../src/modules/payroll/calculation/calculation.service.js'
import * as days from '../src/modules/attendance/days/days.service.js'
import {userWith,row} from '../tests/helpers/users.js'
import '#modules/leave'
import '#modules/attendance'
if(!process.argv.includes('--run-on-application-database')) throw new Error('Explicit --run-on-application-database required: this issues payslips and changes synthetic attendance')
const RealDate=Date
const clock=RealDate.parse('2100-02-27T12:00:00Z')
globalThis.Date=new Proxy(RealDate,{construct(t,args){return Reflect.construct(t,args.length?args:[clock])},get(t,p){return p==='now'?()=>clock:Reflect.get(t,p)}})
const r=JSON.parse(readFileSync('/tmp/hrms-company-simulation.json','utf8')) as {tag:string;companyId:number;employees:{id:number;employeeCode:string}[]}
const viewer=userWith(r.employees[1]!,[{access:fullAccess(),rows:[row(r.companyId,null,null)]}])
const results:unknown[]=existsSync('/tmp/hrms-company-reconciliation.json')?JSON.parse(readFileSync('/tmp/hrms-company-reconciliation.json','utf8')):[]
try{
const runs=await prisma.payrollRun.findMany({where:{companyId:r.companyId},orderBy:{payMonth:'asc'}})
assert.equal(runs.length,2)
const component=await prisma.salaryComponent.findUniqueOrThrow({where:{name:r.tag+' Basic'}})
for(const run of runs.filter(()=>!existsSync('/tmp/hrms-company-reconciliation.json'))){
 assert.equal(run.status,'FINALISED')
 const members=await prisma.payrollRunEmployee.findMany({where:{payrollRunId:run.id},include:{days:true,lines:true,payments:true}})
 assert.equal(members.length,250)
 const cohorts:Record<number,unknown[]>={}
 for(const member of members){
  const i=r.employees.findIndex(p=>p.id===member.employeeId),cohort=i%10
  const paidHalves=member.days.reduce((n,d)=>n+Number(d.firstHalf==='PAID')+Number(d.secondHalf==='PAID'),0)
  const expected=Math.round(30000*paidHalves/(member.days.length*2))
  const basic=member.lines.find(l=>l.salaryComponentId===component.id&&!l.arrearsOfRunId)
  assert.equal(Number(basic?.amount),expected,member.employeeCode+' independent proration')
  const net=member.lines.reduce((n,l)=>n+(l.kind==='EARNING'?Number(l.amount):l.kind==='DEDUCTION'?-Number(l.amount):0),0)
  assert.equal(member.payments.filter(p=>p.status==='PAID').length,1)
  assert.equal(Number(member.payments.find(p=>p.status==='PAID')!.amount),net)
  ;(cohorts[cohort]??=[]).push({employeeCode:member.employeeCode,paidDays:paidHalves/2,basic:expected,net})
 }
 await assert.rejects(()=>calculation.compute(viewer,{runId:run.id,expectedComputedAt:run.computedAt}))
 const frozen=await prisma.payrollRunLine.findMany({where:{runEmployee:{payrollRunId:run.id}},orderBy:{id:'asc'}})
 const day=await prisma.attendanceDay.findFirstOrThrow({where:{employeeId:r.employees[23]!.id,date:{gte:run.attendanceFrom,lte:run.attendanceTo},status:'ABSENT'}})
 await days.correctDay({employeeCode:r.employees[23]!.employeeCode,date:day.date,firstHalf:'PRESENT',secondHalf:'PRESENT',reason:'Dummy late HR correction after payroll finalisation'},viewer)
 assert.deepEqual(await prisma.payrollRunLine.findMany({where:{runEmployee:{payrollRunId:run.id}},orderBy:{id:'asc'}}),frozen)
 const template=await letterTemplatesService.createTemplate({kind:'PAYSLIP',name:r.tag+' payslip '+run.id,companyId:r.companyId,body:{type:'doc',content:[{type:'letterBlock',attrs:{name:'employee_details'}},{type:'letterBlock',attrs:{name:'pay_table'}},{type:'paragraph',content:[{type:'text',text:'Net pay '},{type:'field',attrs:{name:'net_pay'}}]}]}},0)
 await payslips.release(viewer,{runId:run.id,templateId:template.id})
 const made=await payslips.makeDue({runIds:[run.id]},300)
 results.push({runId:run.id,independentSalaryAndPaymentChecks:250,cohorts:Object.fromEntries(Object.entries(cohorts).map(([k,v])=>[k,{count:v.length,sample:v.slice(1,3)}])),payslipJob:made})
 console.log('VERIFIED run',run.id,JSON.stringify(results.at(-1)))
}
// Negative decisions and correction rounds use the same named hierarchy as the monthly workflows.
const self=userWith(r.employees[20]!,[]), manager=userWith(r.employees[6]!,[]), hod=userWith(r.employees[5]!,[])
const hrRole=await prisma.role.findUniqueOrThrow({where:{name:r.tag+' HR'}})
const hr={...viewer,activeRoleId:hrRole.id}
const request=async(day:string)=>regularizations.createRequest(self,{kind:'ON_DUTY',fromDate:new Date(day),toDate:new Date(day),portion:'FULL_DAY',reason:'Dummy correction-round verification'})
const returned=await request('2100-03-01')
await assert.rejects(()=>approvalsService.decide(self,{id:returned.approvalRequestId,approve:true}))
await approvalsService.sendBack(manager,{id:returned.approvalRequestId,reason:'Dummy supporting explanation required'})
await approvalsService.resubmit(self,{id:returned.approvalRequestId,correction:{kind:'ON_DUTY',fromDate:new Date('2100-03-01'),toDate:new Date('2100-03-01'),portion:'FULL_DAY',reason:'Dummy explanation corrected with customer evidence'}})
for(const actor of [manager,hod,hr])await approvalsService.decide(actor,{id:returned.approvalRequestId,approve:true,comment:'Dummy corrected evidence verified'})
const refused=await request('2100-03-02')
await approvalsService.decide(manager,{id:refused.approvalRequestId,approve:false,comment:'Dummy unsupported official visit'})
const withdrawn=await request('2100-03-03')
await regularizations.cancelRequest(self,withdrawn.id)
results.push({negativeWorkflows:'self approval refused; sent back, corrected and reapproved; rejected; withdrawn'})
assert.deepEqual((await prisma.attendanceMonthLock.findMany({where:{unlockedAt:null},select:{year:true,month:true}})).sort((a,b)=>a.year-b.year||a.month-b.month),[{year:2026,month:5}])
console.log('Original lock state restored')
writeFileSync('/tmp/hrms-company-reconciliation.json',JSON.stringify(results,null,2))
}finally{globalThis.Date=RealDate;await prisma.$disconnect()}
