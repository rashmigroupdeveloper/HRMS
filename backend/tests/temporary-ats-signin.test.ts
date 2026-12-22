import { once } from 'node:events'
import { createRequire } from 'node:module'
import { randomBytes } from 'node:crypto'
import { it } from 'vitest'
import { createApp } from '../src/app.js'
import { env } from '#core/config/env'
import { prisma, updatedBy } from '#core/db/prisma'
import { hashPassword } from '#core/auth/password'
import { createCompany,createPlant,createEmployee } from './helpers/organization.js'
import { createRole,giveLogin } from './helpers/approvals.js'
it('temporary browser pilot',{timeout:150000},async({onTestFinished})=>{
 const company=await createCompany(),plant=await createPlant(company.id)
 const pass=randomBytes(24).toString('base64url')+'!a1'
 const role=await createRole({ACCESS:'WRITE'})
 async function make(admin:boolean){
  const emp=await createEmployee({companyId:company.id,plantId:plant.id})
  const login=await giveLogin(emp.id,admin?[{roleId:role.id,companyId:null}]:[])
  const email=emp.employeeCode.toLowerCase()+'@example.invalid'
  await prisma.employee.update({where:{id:emp.id},data:{workEmail:email,...updatedBy(0)}})
  await prisma.userAccount.update({where:{id:login.id},data:{passwordHash:await hashPassword(pass),...updatedBy(0)}})
  return {email,code:emp.employeeCode,id:login.id}
 }
 const admin=await make(true),user=await make(false)
 const srv=createApp().listen(0,'127.0.0.1')
 onTestFinished(()=>{srv.close()})
 await once(srv,'listening')
 const address=srv.address()
 if(!address||typeof address==='string')throw Error()
 await createRequire(import.meta.url)('/private/tmp/ats-sso-browser.cjs')({admin,user,pass,role,env,base:'http://127.0.0.1:'+address.port})
})
