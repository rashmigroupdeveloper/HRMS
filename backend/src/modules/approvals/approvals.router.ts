import { delegationsRouter } from './delegations/delegations.router.js'
import { reportsRouter } from './reports/reports.router.js'
import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { returnApprovalInput, resubmitApprovalInput, approvalIdInput, cancelApprovalInput, decideApprovalInput, exportApprovalsInput, listAllPendingInput, overrideApprovalInput } from './approvals.schema.js'
import * as approvalsService from './approvals.service.js'
import { chainsRouter } from './chains/chains.router.js'

// approvals.* - routes + controller layer. Any logged-in employee sees what waits for them and what they raised; whether
// they may see, decide or cancel a request is checked in the service (it depends on the request). Held requests:
// Approval chains Edit (covering the employee - in the service). Override queue & override: active Super Admin or
// verified Master Control (checked in the service).
export const approvalsRouter = {
  delegations: delegationsRouter,
  sendBack: authedProcedure.input(returnApprovalInput).handler(({ input, context }) => approvalsService.sendBack(context.user, input)),
  resubmit: authedProcedure.input(resubmitApprovalInput).handler(({ input, context }) => approvalsService.resubmit(context.user, input)),
  report: reportsRouter.list,
  export: authedProcedure.input(exportApprovalsInput).handler(({ input, context }) => approvalsService.exportApprovals(context.user, input)),
  listToDecide: authedProcedure.handler(({ context }) => approvalsService.listToDecide(context.user)),
  countToDecide: authedProcedure.handler(({ context }) => approvalsService.countToDecide(context.user)),
  listMine: authedProcedure.handler(({ context }) => approvalsService.listMine(context.user)),
  listDecided: authedProcedure.handler(({ context }) => approvalsService.listDecided(context.user)),
  listAllPending: authedProcedure.input(listAllPendingInput).handler(({ input, context }) => approvalsService.listAllPending(context.user, input)),
  get: authedProcedure.input(approvalIdInput).handler(({ input, context }) => approvalsService.getRequest(context.user, input.id)),
  decide: authedProcedure.input(decideApprovalInput).handler(({ input, context }) => approvalsService.decide(context.user, input)),
  override: authedProcedure.input(overrideApprovalInput).handler(({ input, context }) => approvalsService.override(context.user, input)),
  cancel: authedProcedure.input(cancelApprovalInput).handler(({ input, context }) => approvalsService.cancel(context.user, input)),
  listHeld: accessProcedure('APPROVAL_CHAINS', 'WRITE').handler(({ context }) => approvalsService.listHeld(context.user)),
  retryRouting: accessProcedure('APPROVAL_CHAINS', 'WRITE').input(approvalIdInput).handler(({ input, context }) => approvalsService.retryRouting(context.user, input.id)),
  chains: chainsRouter,
}
