import {z} from 'zod'
import {authedProcedure,accessProcedure,selfServiceProcedure} from '#core/rpc/procedures'
import * as service from './benefits.service.js'
import * as schema from './benefits.schema.js'
export const benefitsRouter={
 setup:accessProcedure('LEAVE_ENCASHMENT','READ').handler(({context})=>service.setup(context.user)),
 policies:accessProcedure('LEAVE_ENCASHMENT','READ').input(schema.companyInput).handler(({context,input})=>service.policies(context.user,input.companyId)),
 savePolicy:accessProcedure('LEAVE_ENCASHMENT','WRITE').input(schema.policyInput).handler(({context,input})=>service.savePolicy(context.user,input)),
 options:selfServiceProcedure.handler(({context})=>service.ownOptions(context.user)),
 submit:selfServiceProcedure.input(schema.requestInput).handler(({context,input})=>service.submit(context.user,input)),
 get:authedProcedure.input(schema.getInput).handler(({context,input})=>service.get(context.user,input.approvalRequestId)),
 list:authedProcedure.input(schema.listInput).handler(({context,input})=>service.list(context.user,input)),
 export:authedProcedure.input(schema.listInput).handler(({context,input})=>service.exportRequests(context.user,input)),
 transferOptions:authedProcedure.input(z.object({employeeCode:z.string().trim().min(1).max(30)})).handler(({context,input})=>service.transferOptions(context.user,input.employeeCode)),
}
