import * as recruitment from './recruitment-approvals.service.js'
import * as offerLetters from '../offer-letters/offer-letters.service.js'
import * as schemas from './recruitment-approvals.schema.js'
import {accessProcedure,authedProcedure} from '#core/rpc/procedures'
const viewProcedure=accessProcedure('ONBOARDING','READ')
const changeProcedure=accessProcedure('ONBOARDING','WRITE')
export const recruitmentApprovalsRouter = {
    view: viewProcedure.input(schemas.candidateId).handler(({ input, context }) => recruitment.approvalView(input.id, context.user)),
    people: changeProcedure.input(schemas.people)
      .handler(({ input, context }) => recruitment.approverOptions(input.id, input.kind, input.q, context.user)),
    submit: changeProcedure.input(schemas.submit)
      .handler(({ input, context }) => recruitment.submitApproval(input.id, input.managerId, input.hodId, input.loiTemplateId, context.user, input.expected, input.expectedCandidate, { hrHeadId: input.hrHeadId, ceoId: input.ceoId })),
    // the LOI a review was sent with (2026-12-13): anyone who sees the review (checked in the service)
    loiPreview: authedProcedure.input(schemas.loiPreview).handler(({ input, context }) => offerLetters.previewReviewLoi(input.requestId, context.user)),
    // with requestId (2026-12-19): one pending review for a Super Admin / Master Control about to override it (in the service)
    inbox: authedProcedure.input(schemas.inbox).handler(({ input, context }) => recruitment.recruitmentInbox(context.user, input)),
    // the "LOI pending for approval" sheet (2026-12-28): the HR Head / CEO the reviews name (worked out in the service)
    pendingLois: authedProcedure.handler(({ context }) => recruitment.countPendingLois(context.user)),
    exportPendingLois: authedProcedure.handler(({ context }) => recruitment.exportPendingLois(context.user)),
    approveBatch: authedProcedure.input(schemas.batch)
      .handler(({ input, context }) => recruitment.approveHiringBatch(input.items, context.user)),
    // the review's documents (2026-12-18): anyone who sees the review; the HR Head approves them (checked in the service)
    documents: authedProcedure.input(schemas.reviewDocuments).handler(({ input, context }) => recruitment.reviewDocuments(context.user, input.requestId)),
    documentFile: authedProcedure.input(schemas.reviewDocumentFile).handler(({ input, context }) => recruitment.reviewDocumentFile(context.user, input.requestId, input.documentId)),
    decideDocument: authedProcedure.input(schemas.reviewDocumentDecision).handler(({ input, context }) => recruitment.decideReviewDocument(context.user, input)),
    decide: authedProcedure.input(schemas.decision)
      .handler(({ input, context }) => recruitment.decideApproval(input.id, input.stage, input.action, input.reason, context.user, input.expectedStepId)),
}
