import { accessProcedure, retainedEmployeeProcedure, retainedSelfServiceProcedure } from '#core/rpc/procedures'
import * as service from './interviews.service.js'
import * as schema from './interviews.schema.js'
export const interviewsRouter = {
  inbox: accessProcedure('EXIT_INTERVIEWS', 'READ').handler(({ context }) => service.inbox(context.user)),
  questions: accessProcedure('EXIT_INTERVIEWS', 'WRITE').input(schema.scopeInput).handler(({ context, input }) => service.questions(context.user, input.companyId)),
  saveQuestion: accessProcedure('EXIT_INTERVIEWS', 'WRITE').input(schema.questionInput).handler(({ context, input }) => service.saveQuestion(context.user, input)),
  get: retainedEmployeeProcedure.input(schema.caseInput).handler(({ context, input }) => service.get(context.user, input.id)),
  save: retainedSelfServiceProcedure.input(schema.responseInput).handler(({ context, input }) => service.saveResponse(context.user, input)),
  decline: retainedSelfServiceProcedure.input(schema.caseInput).handler(({ context, input }) => service.decline(context.user, input.id)),
  review: accessProcedure('EXIT_INTERVIEWS', 'WRITE').input(schema.reviewInput).handler(({ context, input }) => service.review(context.user, input)),
}
