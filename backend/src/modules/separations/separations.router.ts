import { accessProcedure, selfServiceProcedure, retainedEmployeeProcedure, retainedSelfServiceProcedure } from '#core/rpc/procedures'
import * as service from './separations.service.js'
import { caseInput, getInput, companyInput, listInput, resolveNoticeInput, savePolicyInput, submitInput } from './separations.schema.js'
import * as schema from './separations.schema.js'
import { interviewsRouter } from './interviews/interviews.router.js'
export const separationsRouter = {
  interviews: interviewsRouter,
  subjects: accessProcedure('EXIT_TERMINATIONS', 'WRITE').input(schema.subjectsInput).handler(({ context, input }) => service.subjects(context.user, input.search)),
  terminate: accessProcedure('EXIT_TERMINATIONS', 'WRITE').input(schema.terminationInput).handler(({ context, input }) => service.terminate(context.user, input)),
  clearance: retainedEmployeeProcedure.input(caseInput).handler(({ context, input }) => service.clearance(context.user, input.id)),
  referAsset: accessProcedure('EXIT_CLEARANCE', 'WRITE').input(schema.referAssetInput).handler(({ context, input }) => service.referAsset(context.user, input)),
  resolveFinance: accessProcedure('EXIT_CLEARANCE', 'WRITE').input(schema.financeInput).handler(({ context, input }) => service.resolveFinance(context.user, input)),
  reopenClearance: accessProcedure('EXIT_MANAGEMENT', 'WRITE').input(schema.noteInput).handler(({ context, input }) => service.reopenClearance(context.user, input)),
  applyPolicy: accessProcedure('EXIT_MANAGEMENT', 'WRITE').input(schema.noteInput).handler(({ context, input }) => service.applyPolicy(context.user, input)),
  requestWaiver: accessProcedure('EXIT_MANAGEMENT', 'WRITE').input(schema.waiverInput).handler(({ context, input }) => service.requestWaiver(context.user, input)),
  finalise: accessProcedure('EXIT_MANAGEMENT', 'WRITE').input(schema.noteInput).handler(({ context, input }) => service.finalise(context.user, input)),
  setup: accessProcedure('EXIT_MANAGEMENT', 'READ').handler(({ context }) => service.setup(context.user)),
  policy: accessProcedure('EXIT_MANAGEMENT', 'READ').input(companyInput).handler(({ input, context }) => service.getPolicy(context.user, input.companyId)),
  savePolicy: accessProcedure('EXIT_MANAGEMENT', 'WRITE').input(savePolicyInput).handler(({ input, context }) => service.savePolicy(context.user, input)),
  mine: retainedSelfServiceProcedure.handler(({ context }) => service.mine(context.user)),
  submit: selfServiceProcedure.input(submitInput).handler(({ input, context }) => service.submit(context.user, input)),
  withdraw: selfServiceProcedure.input(caseInput).handler(({ input, context }) => service.withdraw(context.user, input.id)),
  get: retainedEmployeeProcedure.input(getInput).handler(({ input, context }) => service.getBy(context.user, input)),
  export: accessProcedure('EXIT_MANAGEMENT', 'READ').input(listInput).handler(({ input, context }) => service.exportCases(context.user, input)),
  list: accessProcedure('EXIT_MANAGEMENT', 'READ').input(listInput).handler(({ input, context }) => service.list(context.user, input)),
  resolveNotice: accessProcedure('EXIT_MANAGEMENT', 'WRITE').input(resolveNoticeInput).handler(({ input, context }) => service.resolveNotice(context.user, input)),
}
