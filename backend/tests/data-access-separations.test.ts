import ExcelJS from 'exceljs'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { approvalsService } from '#modules/approvals'
import * as exits from '../src/modules/separations/separations.service.js'
import { savePolicyInput, submitInput } from '../src/modules/separations/separations.schema.js'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { createRole, giveLogin } from './helpers/approvals.js'
import { row, userWith } from './helpers/users.js'
import { today } from '#shared/utils/dates'
import type { CurrentUser } from '#core/rpc/procedures'
let companyA:number,companyB:number,plantA:number,plantB:number,roleId:number
let a:Awaited<ReturnType<typeof createEmployee>>,b:typeof a,hr:CurrentUser,other:CurrentUser,readOnly:CurrentUser,managerActor:CurrentUser,hodActor:CurrentUser
const by={createdById:0,updatedById:0}
async function makeChain(companyId:number){await prisma.approvalChain.create({data:{kind:'SEPARATION',companyId,...by,steps:{create:[{stepNo:1,approverType:'REPORTING_MANAGER',...by},{stepNo:2,approverType:'HOD',...by},{stepNo:3,approverType:'ROLE',roleId,...by}]}},select:{id:true}})}
async function signManagers(id:number){await approvalsService.decide(managerActor,{id,approve:true});await approvalsService.decide(hodActor,{id,approve:true})}
const future=()=>{const d=today();d.setUTCMonth(d.getUTCMonth()+3);return d}
beforeAll(async()=>{
 companyA=(await createCompany()).id;companyB=(await createCompany()).id;plantA=(await createPlant(companyA)).id;plantB=(await createPlant(companyB)).id
 a=await createEmployee({companyId:companyA,plantId:plantA});b=await createEmployee({companyId:companyB,plantId:plantB})
 const manager=await createEmployee({companyId:companyA,plantId:plantA})
 roleId=(await createRole({EXIT_MANAGEMENT:'WRITE',EXIT_CLEARANCE:'WRITE'})).id
 await giveLogin(manager.id,[{roleId,companyId:companyA}])
 hr={...userWith(manager,[{access:{EXIT_MANAGEMENT:'WRITE'},rows:[row(companyA,null,null)]}]),activeRoleId:roleId}
 other=userWith(b,[{access:{EXIT_MANAGEMENT:'WRITE'},rows:[row(companyB,null,null)]}])
 readOnly=userWith(manager,[{access:{EXIT_MANAGEMENT:'READ'},rows:[row(companyA,null,null)]}])
 const m=await createEmployee({companyId:companyA,plantId:plantA}),h=await createEmployee({companyId:companyA,plantId:plantA});await giveLogin(m.id,[]);await giveLogin(h.id,[]);managerActor=userWith(m,[]);hodActor=userWith(h,[])
 for(const e of [a,b]){await prisma.employee.update({where:{id:e.id},data:{reportingManagerId:m.id,...by}});const subject=await prisma.employee.findUniqueOrThrow({where:{id:e.id},select:{hodPostId:true}});await prisma.hodAppointment.create({data:{postId:subject.hodPostId!,employeeId:h.id,startsAt:new Date(Date.now()-86400000),...by}})}
 await makeChain(companyA)
})
afterAll(()=>prisma.$disconnect())
it('requires whole-company policy access, validates roles and prevents stale overwrite',async()=>{
 const limited=userWith(a,[{access:{EXIT_MANAGEMENT:'WRITE'},rows:[row(companyA,plantA,null)]}])
 expect((await exits.setup(limited)).companies).toEqual([expect.objectContaining({id:companyA,canViewPolicy:false,canEdit:false})])
 await expect(exits.getPolicy(other,companyA)).rejects.toMatchObject({code:'NOT_FOUND'})
 await expect(exits.savePolicy(limited,{companyId:companyA,updatedAt:null,rules:[]})).rejects.toMatchObject({code:'FORBIDDEN'})
 await expect(exits.savePolicy(readOnly,{companyId:companyA,updatedAt:null,rules:[]})).rejects.toMatchObject({code:'FORBIDDEN'})
 const invalidRole=await createRole()
 await expect(exits.savePolicy(hr,{companyId:companyA,updatedAt:null,rules:[{label:'Assets',roleId:invalidRole.id,isRequired:true,isActive:true}]})).rejects.toMatchObject({code:'BAD_REQUEST'})
 const first=await exits.savePolicy(hr,{companyId:companyA,updatedAt:null,rules:[{label:'Equipment return',stage:'IT',roleId,isRequired:true,isActive:true}]})
 const saved=await exits.savePolicy(hr,{companyId:companyA,updatedAt:first.updatedAt,rules:[{label:'Equipment return',stage:'IT',roleId,isRequired:true,isActive:true}]})
 await expect(exits.savePolicy(hr,{companyId:companyA,updatedAt:first.updatedAt,rules:[]})).rejects.toMatchObject({code:'CONFLICT'})
 expect(saved.rules).toHaveLength(1)
 expect(savePolicyInput.safeParse({companyId:companyA,updatedAt:null,rules:[{label:'Assets',roleId,isRequired:true,isActive:true},{label:'assets',roleId,isRequired:true,isActive:true}]}).success).toBe(false)
})
it('submits only for session identity, snapshots clearances, enforces scope on list/get/export and withdraws atomically',async()=>{
 await prisma.employee.update({where:{id:a.id},data:{noticeMonthsProbation:'1M',...by}})
 const self=userWith(a,[])
 await expect(exits.submit({...self,activeRoleId:roleId},{requestedLwd:future(),reason:'Synthetic resignation reason'})).rejects.toMatchObject({code:'FORBIDDEN'})
 const record=await exits.submit(self,{requestedLwd:future(),reason:'Synthetic resignation reason'})
 expect(record.noticeMonths).toBe('1M');expect(record.clearances.map(c=>c.label)).toContain('Equipment return');expect(record.approvalRequestId).toBeTruthy()
 await expect(exits.submit(self,{requestedLwd:future(),reason:'Duplicate submission test'})).rejects.toBeDefined()
 expect((await exits.list(hr,{page:1})).items.some(r=>r.id===record.id)).toBe(true)
 expect((await exits.list(other,{page:1,companyId:companyA})).total).toBe(0)
 await expect(exits.getCase(other,record.id)).rejects.toMatchObject({code:'NOT_FOUND'})
 const file=await exits.exportCases(other,{page:1,companyId:companyA});expect(file.size).toBeGreaterThan(100);const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(await file.arrayBuffer());expect(workbook.worksheets[0]!.rowCount).toBe(1)
 const policy=await exits.getPolicy(hr,companyA)
 await exits.savePolicy(hr,{companyId:companyA,updatedAt:policy.updatedAt,rules:[]})
 expect((await exits.getCase(hr,record.id)).clearances).toHaveLength(1)
 expect((await exits.withdraw(self,record.id)).state).toBe('WITHDRAWN')
 expect((await prisma.approvalRequest.findUniqueOrThrow({where:{id:record.approvalRequestId!},select:{status:true}})).status).toBe('CANCELLED')
 await expect(approvalsService.decide(hr,{id:record.approvalRequestId!,approve:true})).rejects.toMatchObject({code:'CONFLICT'})
 expect((await prisma.employee.findUniqueOrThrow({where:{id:a.id},select:{status:true,dateOfLeaving:true}}))).toEqual({status:'ACTIVE',dateOfLeaving:null})
})
it('blocks missing notice approval, allows scoped HR resolution and shares the approval result',async()=>{
 const policy=await exits.getPolicy(hr,companyA);await exits.savePolicy(hr,{companyId:companyA,updatedAt:policy.updatedAt,rules:['IT','ADMIN','FINANCE'].map(stage=>({label:stage,stage:stage as 'IT'|'ADMIN'|'FINANCE',roleId,isRequired:true,isActive:true}))})
 await prisma.employee.update({where:{id:a.id},data:{noticeMonthsProbation:null,...by}})
 const self=userWith(a,[]),record=await exits.submit(self,{requestedLwd:future(),reason:'Synthetic unknown terms example'})
 await signManagers(record.approvalRequestId!)
 await expect(approvalsService.decide(hr,{id:record.approvalRequestId!,approve:true})).rejects.toMatchObject({code:'CONFLICT'})
 expect((await exits.getCase(self,record.id)).state).toBe('SUBMITTED')
 await expect(exits.resolveNotice(other,{id:record.id,noticeMonths:'1M',reason:'Appointment letter source'})).rejects.toMatchObject({code:'NOT_FOUND'})
 await expect(exits.resolveNotice(self,{id:record.id,noticeMonths:'0M',reason:'I should not resolve myself'})).rejects.toMatchObject({code:'FORBIDDEN'})
 await exits.resolveNotice(hr,{id:record.id,noticeMonths:'1M',reason:'Synthetic appointment letter reviewed'})
 await approvalsService.decide(hr,{id:record.approvalRequestId!,approve:true})
 expect((await exits.getCase(self,record.id))).toMatchObject({state:'APPROVED',approvedLwd:record.requestedLwd})
 await expect(exits.withdraw(self,record.id)).rejects.toMatchObject({code:'CONFLICT'})
})
it('does not silently waive short notice, validates submission and clamps calendar month ends',async()=>{
 expect(exits.noticeEnd(new Date('2027-01-31'),1)).toEqual(new Date('2027-02-28'))
 expect(submitInput.safeParse({requestedLwd:'2027-02-28T12:00:00Z',reason:'Synthetic reason'}).success).toBe(false)
 expect(submitInput.safeParse({requestedLwd:'2027-02-28',reason:'short'}).success).toBe(false)
 await prisma.employee.update({where:{id:b.id},data:{noticeMonthsProbation:'2M',...by}})
 await makeChain(companyB)
 const tomorrow=today();tomorrow.setUTCDate(tomorrow.getUTCDate()+1)
 const approver=await createEmployee({companyId:companyB,plantId:plantB});await giveLogin(approver.id,[{roleId,companyId:companyB}])
 const who={...userWith(approver,[{access:{EXIT_MANAGEMENT:'WRITE'},rows:[row(companyB,null,null)]}]),activeRoleId:roleId}
 const self=userWith(b,[]),record=await exits.submit(self,{requestedLwd:tomorrow,reason:'Synthetic short notice request'})
 await signManagers(record.approvalRequestId!)
 expect((await approvalsService.getRequest(who,record.approvalRequestId!)).canDecide).toBe(true)
 await expect(approvalsService.decide(who,{id:record.approvalRequestId!,approve:true})).rejects.toMatchObject({code:'CONFLICT',message:expect.stringContaining('shorter')})
 await exits.withdraw(self,record.id)
})
it('keeps plant-limited registers and exports scoped without combining plant rows into policy access',async()=>{
 const secondPlant=await createPlant(companyA), employee=await createEmployee({companyId:companyA,plantId:secondPlant.id})
 const self=userWith(employee,[]),record=await exits.submit(self,{requestedLwd:future(),reason:'Synthetic second plant resignation'})
 const limited=userWith(a,[{access:{EXIT_MANAGEMENT:'READ'},rows:[row(companyA,plantA,null)]}])
 expect((await exits.list(limited,{page:1,companyId:companyA})).items.some(r=>r.id===record.id)).toBe(false)
 await expect(exits.getCase(limited,record.id)).rejects.toMatchObject({code:'NOT_FOUND'})
 const file=await exits.exportCases(limited,{page:1,companyId:companyA}),book=new ExcelJS.Workbook();await book.xlsx.load(await file.arrayBuffer())
 const values:string[]=[];book.worksheets[0]!.eachRow(r=>r.eachCell(c=>values.push(c.text)));expect(values).not.toContain(employee.employeeCode)
 const union=userWith(a,[{access:{EXIT_MANAGEMENT:'WRITE'},rows:[row(companyA,plantA,null),row(companyA,secondPlant.id,null)]}])
 expect((await exits.setup(union)).companies.find(c=>c.id===companyA)?.canViewPolicy).toBe(false)
 await expect(exits.savePolicy(union,{companyId:companyA,updatedAt:null,rules:[]})).rejects.toMatchObject({code:'FORBIDDEN'})
 await exits.withdraw(self,record.id)
})
