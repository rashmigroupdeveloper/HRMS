import { authedProcedure } from '#core/rpc/procedures'
import * as service from './delegations.service.js'
import { delegationIdInput, delegationListInput, saveDelegationInput } from './delegations.schema.js'
// Own authority in ESS; company administration through whole-company Approval chains scope. Checks are in services.
export const delegationsRouter = {
  options: authedProcedure.handler(({ context }) => service.options(context.user)),
  list: authedProcedure.input(delegationListInput).handler(({ input, context }) => service.list(context.user, input)),
  save: authedProcedure.input(saveDelegationInput).handler(({ input, context }) => service.save(context.user, input)),
  export: authedProcedure.input(delegationListInput).handler(({ input, context }) => service.exportDelegations(context.user, input)),
  revoke: authedProcedure.input(delegationIdInput).handler(({ input, context }) => service.revoke(context.user, input.id)),
}
