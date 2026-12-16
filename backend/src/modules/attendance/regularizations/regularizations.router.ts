import { authedProcedure, selfServiceProcedure } from '#core/rpc/procedures'
import { createRegularizationInput, previewRegularizationInput, regularizationApprovalInput, regularizationIdInput, regularizationWindowsInput } from './regularizations.schema.js'
import * as regularizationsService from './regularizations.service.js'

// attendance.regularizations.* (2026-11-22) - any employee asks / withdraws / lists their own regularization and on-duty
// requests - by time since 2026-12-16. Deciding is on the Approvals page (the approval service, kinds REGULARIZATION and
// ON_DUTY).
export const regularizationsRouter = {
  create: selfServiceProcedure.input(createRegularizationInput).handler(({ input, context }) => regularizationsService.createRequest(context.user, input)),
  cancel: selfServiceProcedure.input(regularizationIdInput).handler(({ input, context }) => regularizationsService.cancelRequest(context.user, input.id)),
  forApproval: authedProcedure.input(regularizationApprovalInput).handler(({ input, context }) => regularizationsService.getForApproval(context.user, input.approvalRequestId)),
  mine: authedProcedure.handler(({ context }) => regularizationsService.listMine(context.user)),
  // one's own day before asking: what the machines have, and what a time asked would make of it (2026-12-16)
  preview: authedProcedure.input(previewRegularizationInput).handler(({ input, context }) => regularizationsService.previewRequest(context.user, input)),
  // when each of one's own days may be regularized or asked on duty (2026-12-11)
  windows: authedProcedure.input(regularizationWindowsInput).handler(({ input, context }) => regularizationsService.listWindows(context.user, input.from, input.to)),
}
