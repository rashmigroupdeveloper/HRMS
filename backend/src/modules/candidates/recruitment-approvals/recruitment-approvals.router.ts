import * as recruitment from './recruitment-approvals.service.js'
import * as schemas from './recruitment-approvals.schema.js'
import {accessProcedure,authedProcedure} from '#core/rpc/procedures'
const viewProcedure=accessProcedure('ONBOARDING','READ')
const changeProcedure=accessProcedure('ONBOARDING','WRITE')
export const recruitmentApprovalsRouter = {
    view: viewProcedure.input(schemas.candidateId).handler(({ input, context }) => recruitment.approvalView(input.id, context.user)),
    people: changeProcedure.input(schemas.people)
      .handler(({ input, context }) => recruitment.approverOptions(input.id, input.kind, input.q, context.user)),
    submit: changeProcedure.input(schemas.submit)
      .handler(({ input, context }) => recruitment.submitApproval(input.id, input.managerId, input.hodId, context.user, input.expected, input.expectedCandidate)),
    inbox: authedProcedure.handler(({ context }) => recruitment.recruitmentInbox(context.user)),
    approveBatch: authedProcedure.input(schemas.batch)
      .handler(({ input, context }) => recruitment.approveHiringBatch(input.items, context.user)),
    decide: authedProcedure.input(schemas.decision)
      .handler(({ input, context }) => recruitment.decideApproval(input.id, input.stage, input.action, input.reason, context.user)),
}
