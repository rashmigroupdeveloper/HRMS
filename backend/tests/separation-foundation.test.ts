import { afterAll, expect, it } from 'vitest'
import { prisma } from '#core/db/prisma'
import { createCompany, createEmployee, createPlant } from './helpers/organization.js'
import { createRole } from './helpers/approvals.js'
import { row, userWith } from './helpers/users.js'
import * as history from '../src/modules/change-history/change-history.service.js'

afterAll(() => prisma.$disconnect())
it('retains case history, prevents concurrent open cases and does not guess notice or change employment', async () => {
  const company=await createCompany(), plant=await createPlant(company.id)
  const employee=await createEmployee({companyId:company.id,plantId:plant.id})
  const by={createdById:0,updatedById:0}
  const data={employeeId:employee.id,companyId:company.id,kind:'RESIGNATION' as const,reason:'Synthetic personal reason',filedOn:new Date('2026-11-30'),requestedLwd:new Date('2027-02-28'),...by}
  const first=await prisma.separationCase.create({data,select:{id:true,noticeMonths:true,approvedLwd:true,accessClosedAt:true}})
  expect(first).toMatchObject({noticeMonths:null,approvedLwd:null,accessClosedAt:null})
  await expect(prisma.separationCase.create({data,select:{id:true}})).rejects.toMatchObject({code:'P2002'})
  const restricted=userWith(employee,[{access:{CHANGE_HISTORY:'READ'},rows:[row(null,null,null)]}])
  const view=await history.listChangeHistory(restricted,{model:'SeparationCase',pageSize:100})
  const event=view.items.find(x=>x.recordId===first.id)
  expect(event).toBeDefined()
  expect(event!.changes.find(c=>c.field==='reason')?.after).toBe('(hidden)')
  const authorized=userWith(employee,[{access:{CHANGE_HISTORY:'READ',EXIT_MANAGEMENT:'READ'},rows:[row(null,null,null)]}])
  expect((await history.listChangeHistory(authorized,{model:'SeparationCase',pageSize:100})).items.find(x=>x.recordId===first.id)?.changes.find(c=>c.field==='reason')?.after).toBe(data.reason)
  await prisma.separationCase.update({where:{id:first.id},data:{state:'WITHDRAWN',updatedById:0}})
  await expect(prisma.separationCase.create({data,select:{id:true}})).resolves.toBeDefined()
  expect((await prisma.employee.findUniqueOrThrow({where:{id:employee.id},select:{status:true,dateOfLeaving:true}}))).toEqual({status:'ACTIVE',dateOfLeaving:null})
})
it('copies clearance responsibilities so policy edits cannot rewrite a case decision', async () => {
  const company=await createCompany(), plant=await createPlant(company.id)
  const employee=await createEmployee({companyId:company.id,plantId:plant.id}), role=await createRole()
  const by={createdById:0,updatedById:0}
  const policy=await prisma.companyExitPolicy.create({data:{companyId:company.id,...by},select:{id:true,notificationsEnabled:true,reminderTime:true}})
  expect(policy).toMatchObject({notificationsEnabled:false,reminderTime:null})
  const rule=await prisma.exitClearanceRule.create({data:{policyId:policy.id,label:'Equipment return',roleId:role.id,...by},select:{id:true,label:true,roleId:true,isRequired:true}})
  const separation=await prisma.separationCase.create({data:{employeeId:employee.id,companyId:company.id,kind:'CONTRACT_END',reason:'Synthetic contract end',filedOn:new Date('2026-11-30'),requestedLwd:new Date('2027-01-01'),...by},select:{id:true}})
  const clearance=await prisma.exitClearance.create({data:{separationCaseId:separation.id,label:rule.label,roleId:rule.roleId,isRequired:rule.isRequired,...by},select:{id:true}})
  await prisma.exitClearanceRule.update({where:{id:rule.id},data:{label:'Revised equipment check',isRequired:false,updatedById:0}})
  expect(await prisma.exitClearance.findUniqueOrThrow({where:{id:clearance.id},select:{label:true,isRequired:true,state:true}})).toEqual({label:'Equipment return',isRequired:true,state:'PENDING'})
})
