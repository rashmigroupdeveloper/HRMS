import { accessProcedure, authedProcedure, selfServiceProcedure } from '#core/rpc/procedures'
import { approvalInput, approvalQueueInput, budgetSchema, employeeCodeInput, idInput, levelsInput, listInput, recordInput, reviewCostsInput, reviseApprovedInput, saveBatchInput, saveInput } from './travel-budgets.schema.js'
import * as service from './travel-budgets.service.js'

export const travelBudgetsRouter = {
  options: authedProcedure.handler(({ context }) => service.options(context.user)),
  estimate: selfServiceProcedure.input(budgetSchema).handler(({ context, input }) => service.estimate(context.user, input)),
  getLevels: accessProcedure('TRAVEL_BUDGETS', 'READ').input(employeeCodeInput).handler(({ context, input }) => service.getLevels(context.user, input.employeeCode)),
  mine: selfServiceProcedure.input(listInput).handler(({ context, input }) => service.listMine(context.user, input)),
  list: accessProcedure('TRAVEL_BUDGETS', 'READ').input(listInput).handler(({ context, input }) => service.list(context.user, input)),
  get: authedProcedure.input(idInput).handler(({ context, input }) => service.get(context.user, input.id)),
  seaRollup: authedProcedure.handler(({ context }) => service.seaRollup(context.user)),
  approvalQueue: authedProcedure.input(approvalQueueInput).handler(({ context, input }) => service.approvalQueue(context.user, input)),
  exportApprovals: authedProcedure.input(approvalQueueInput).handler(({ context, input }) => service.exportApprovalQueue(context.user, input)),
  forApproval: authedProcedure.input(approvalInput).handler(({ context, input }) => service.forApproval(context.user, input.approvalRequestId)),
  download: authedProcedure.input(idInput).handler(({ context, input }) => service.download(context.user, input.id)),
  save: selfServiceProcedure.input(saveInput).handler(({ context, input }) => service.save(context.user, input)),
  saveBatch: selfServiceProcedure.input(saveBatchInput).handler(({ context, input }) => service.saveBatch(context.user, input)),
  discard: selfServiceProcedure.input(recordInput).handler(({ context, input }) => service.discard(context.user, input)),
  withdraw: selfServiceProcedure.input(recordInput).handler(({ context, input }) => service.withdraw(context.user, input)),
  amendApproved: accessProcedure('TRAVEL_BUDGETS', 'WRITE').input(saveInput).handler(({ context, input }) => service.amendApproved(context.user, input)),
  reviseApproved: accessProcedure('TRAVEL_BUDGETS', 'WRITE').input(reviseApprovedInput).handler(({ context, input }) => service.reviseApproved(context.user, input)),
  reviewCosts: authedProcedure.input(reviewCostsInput).handler(({ context, input }) => service.reviewCosts(context.user, input)),
  setLevels: accessProcedure('TRAVEL_BUDGETS', 'WRITE').input(levelsInput).handler(({ context, input }) => service.setLevels(context.user, input)),
}
