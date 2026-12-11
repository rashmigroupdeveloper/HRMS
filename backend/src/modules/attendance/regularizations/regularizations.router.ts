import { authedProcedure, selfServiceProcedure } from '#core/rpc/procedures'
import { createRegularizationInput, regularizationApprovalInput, regularizationIdInput, regularizationWindowsInput } from './regularizations.schema.js'
import * as regularizationsService from './regularizations.service.js'

// attendance.regularizations.* (2026-11-22) - any employee asks / withdraws / lists their own missed-punch regularizations
// and on-duty requests. Deciding is on the Approvals page (the approval service, kinds REGULARIZATION and ON_DUTY).
export const regularizationsRouter = {
  create: selfServiceProcedure.input(createRegularizationInput).handler(({ input, context }) => regularizationsService.createRequest(context.user, input)),
  cancel: selfServiceProcedure.input(regularizationIdInput).handler(({ input, context }) => regularizationsService.cancelRequest(context.user, input.id)),
  forApproval: authedProcedure.input(regularizationApprovalInput).handler(({ input, context }) => regularizationsService.getForApproval(context.user, input.approvalRequestId)),
  mine: authedProcedure.handler(({ context }) => regularizationsService.listMine(context.user)),
  // when each of one's own working days may be regularized or asked on duty (2026-12-11)
  windows: authedProcedure.input(regularizationWindowsInput).handler(({ input, context }) => regularizationsService.listWindows(context.user, input.from, input.to)),
}
