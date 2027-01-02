import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { candidateRevisionsInput, raiseRevisionInput, revisionRequestInput } from './salary-revisions.schema.js'
import * as salaryRevisionsService from './salary-revisions.service.js'

export const salaryRevisionsRouter = {
  list: accessProcedure('ONBOARDING', 'READ').input(candidateRevisionsInput).handler(({ input, context }) => salaryRevisionsService.listRevisions(context.user, input.candidateId)),
  raise: accessProcedure('ONBOARDING', 'WRITE').input(raiseRevisionInput).handler(({ input, context }) => salaryRevisionsService.raiseRevision(input, context.user)),
  // whoever sees the approval request (checked in the service); the amounts only to those who may
  get: authedProcedure.input(revisionRequestInput).handler(({ input, context }) => salaryRevisionsService.getRevision(context.user, input.requestId)),
}
