import { accessProcedure } from '#core/rpc/procedures'
import * as settlementsService from './settlements.service.js'
import { createInput, leaversInput, runInput, updateInput } from './settlements.schema.js'

// Final settlements (payroll stage 7, approved by the user 2026-11-29). A settlement is a run of its own (kind SETTLEMENT):
// worked out, sent, approved, paid and read with the run APIs; here what only a settlement has. Whole-company Payroll scope
// (checked in the service); the amounts need Salary View over the whole company too.
export const settlementsRouter = {
  leavers: accessProcedure('PAYROLL', 'WRITE').input(leaversInput).handler(({ context, input }) => settlementsService.listLeavers(context.user, input)),
  create: accessProcedure('PAYROLL', 'WRITE').input(createInput).handler(({ context, input }) => settlementsService.createSettlement(context.user, input)),
  get: accessProcedure('PAYROLL', 'READ').input(runInput).handler(({ context, input }) => settlementsService.getSettlement(context.user, input)),
  update: accessProcedure('PAYROLL', 'WRITE').input(updateInput).handler(({ context, input }) => settlementsService.updateSettlement(context.user, input)),
  remove: accessProcedure('PAYROLL', 'WRITE').input(runInput).handler(({ context, input }) => settlementsService.removeSettlement(context.user, input)),
}
