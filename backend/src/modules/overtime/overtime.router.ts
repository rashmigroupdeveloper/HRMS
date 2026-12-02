import { authedProcedure,accessProcedure,selfServiceProcedure } from '#core/rpc/procedures'
import * as service from './overtime.service.js'
import * as schema from './overtime.schema.js'
export const overtimeRouter={
 setup:accessProcedure('OVERTIME','READ').handler(({context})=>service.setup(context.user)),
 policy:accessProcedure('OVERTIME','READ').input(schema.companyInput).handler(({context,input})=>service.policy(context.user,input.companyId)),
 savePolicy:accessProcedure('OVERTIME','WRITE').input(schema.policyInput).handler(({context,input})=>service.savePolicy(context.user,input)),
 preview:selfServiceProcedure.input(schema.previewInput).handler(({context,input})=>service.preview(context.user,input.workDate)),
 submit:selfServiceProcedure.input(schema.claimInput).handler(({context,input})=>service.submit(context.user,input)),
 get:authedProcedure.input(schema.getInput).handler(({context,input})=>service.get(context.user,input.approvalRequestId)),
 list:authedProcedure.input(schema.listInput).handler(({context,input})=>service.list(context.user,input)),
 export:authedProcedure.input(schema.listInput).handler(({context,input})=>service.exportEntries(context.user,input)),
}
