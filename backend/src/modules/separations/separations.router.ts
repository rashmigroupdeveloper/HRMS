import { accessProcedure, authedProcedure, selfServiceProcedure } from '#core/rpc/procedures'
import * as service from './separations.service.js'
import { caseInput, getInput, companyInput, listInput, resolveNoticeInput, savePolicyInput, submitInput } from './separations.schema.js'
export const separationsRouter = {
  setup: accessProcedure('EXIT_MANAGEMENT', 'READ').handler(({ context }) => service.setup(context.user)),
  policy: accessProcedure('EXIT_MANAGEMENT', 'READ').input(companyInput).handler(({ input, context }) => service.getPolicy(context.user, input.companyId)),
  savePolicy: accessProcedure('EXIT_MANAGEMENT', 'WRITE').input(savePolicyInput).handler(({ input, context }) => service.savePolicy(context.user, input)),
  mine: selfServiceProcedure.handler(({ context }) => service.mine(context.user)),
  submit: selfServiceProcedure.input(submitInput).handler(({ input, context }) => service.submit(context.user, input)),
  withdraw: selfServiceProcedure.input(caseInput).handler(({ input, context }) => service.withdraw(context.user, input.id)),
  get: authedProcedure.input(getInput).handler(({ input, context }) => service.getBy(context.user, input)),
  export: accessProcedure('EXIT_MANAGEMENT', 'READ').input(listInput).handler(({ input, context }) => service.exportCases(context.user, input)),
  list: accessProcedure('EXIT_MANAGEMENT', 'READ').input(listInput).handler(({ input, context }) => service.list(context.user, input)),
  resolveNotice: accessProcedure('EXIT_MANAGEMENT', 'WRITE').input(resolveNoticeInput).handler(({ input, context }) => service.resolveNotice(context.user, input)),
}
