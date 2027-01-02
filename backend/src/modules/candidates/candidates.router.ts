import { atsMastersInput, atsVacancyInput } from './approved-positions/approved-positions.schema.js'
import { atsMasters, registerAtsVacancy } from './approved-positions/approved-positions.service.js'
import { recruitmentApprovalsRouter } from './recruitment-approvals/recruitment-approvals.router.js'
import { approvedPositionsRouter } from './approved-positions/approved-positions.router.js'
import { accessProcedure, atsBridgeProcedure } from '#core/rpc/procedures'
import {
  atsDraftInput,
  atsProgressInput,
  candidateIdInput,
  closeCandidateInput,
  createCandidateInput,
  listCandidatesInput,
  exportCandidatesInput,
  declareMedicalInput,
  duplicatesInput,
  recordMedicalInput,
  updateCandidateInput,
} from './candidates.schema.js'
import * as candidatesService from './candidates.service.js'
import { backgroundChecksRouter } from './background-checks/background-checks.router.js'
import { documentsRouter } from './documents/documents.router.js'
import { joiningFormRouter } from './joining-form/joining-form.router.js'
import { joiningRouter } from './joining/joining.router.js'
import { offerLettersRouter, offerResponseRouter } from './offer-letters/offer-letters.router.js'
import { sendOfferInput } from './offer-letters/offer-letters.schema.js'
import * as offerLettersService from './offer-letters/offer-letters.service.js'
import { portalRouter } from './portal/portal.router.js'
import { salaryRevisionsRouter } from './salary-revisions/salary-revisions.router.js'
import { printedFormsRouter } from './printed-forms/printed-forms.router.js'

// Routes + controller layer: input validation -> service -> result. No business logic here.
// Viewing: ONBOARDING READ; anything that changes data: ONBOARDING WRITE.
const viewProcedure = accessProcedure('ONBOARDING', 'READ')
const changeProcedure = accessProcedure('ONBOARDING', 'WRITE')

import { intakeDraftsRouter } from './intake-drafts/intake-drafts.router.js'

export const candidatesRouter = {
  ats: {
    masters: atsBridgeProcedure.input(atsMastersInput).handler(({ input }) => atsMasters(input)),
    vacancy: atsBridgeProcedure.input(atsVacancyInput).handler(({ input }) => registerAtsVacancy(input)),
    draft: atsBridgeProcedure.input(atsDraftInput).handler(({ input }) => candidatesService.acceptAtsDraft(input)),
    progress: atsBridgeProcedure.input(atsProgressInput).handler(async ({ input }) => 'selectionId' in input
      ? candidatesService.getAtsProgress(input.selectionId)
      : candidatesService.getAtsVacancyProgress(input.approvedPositionId, input.approvalReference)),
  },
  intakeDrafts: intakeDraftsRouter,
  approvedPositions: approvedPositionsRouter,
  recruitment: recruitmentApprovalsRouter,
  // new pay for a candidate whose offer the CEO approved (2027-01-02)
  salaryRevisions: salaryRevisionsRouter,
  list: viewProcedure.input(listCandidatesInput).handler(({ input, context }) => candidatesService.listCandidates(input, context.user)),
  // The offers and candidates (same filters as list) as an Excel file - the "Offers & candidates" report
  export: viewProcedure.input(exportCandidatesInput).handler(({ input, context }) => candidatesService.exportCandidates(input, context.user)),
  get: viewProcedure.input(candidateIdInput).handler(({ input, context }) => candidatesService.getCandidateDetails(input.id, context.user)),
  // employees already using the mobile / e-mail typed on a new offer (before it is saved)
  duplicates: changeProcedure.input(duplicatesInput).handler(({ input, context }) => candidatesService.findPossibleDuplicates(input, context.user)),
  create: changeProcedure.input(createCandidateInput).handler(({ input, context }) => candidatesService.createCandidate(input, context.user)),
  update: changeProcedure.input(updateCandidateInput.required({ expectedUpdatedAt: true })).handler(({ input, context }) => candidatesService.updateCandidate(input, context.user)),
  // writes the offer letter from the template HR picked, gives the offer number, e-mails the letter + the candidate's link
  send: changeProcedure
    .input(sendOfferInput)
    .handler(({ input, context }) => offerLettersService.sendOffer(input.id, input.templateId, context.user, input.cc)),
  // accepted on paper - needs the signed copy uploaded (online acceptance: offerResponse.accept)
  accept: changeProcedure.input(candidateIdInput).handler(({ input, context }) => offerLettersService.acceptOnPaper(input.id, context.user)),
  close: changeProcedure.input(closeCandidateInput).handler(({ input, context }) => candidatesService.closeCandidateFor(input, context.user)),
  offerLetters: offerLettersRouter,
  // the candidate's own page (public, secret link)
  offerResponse: offerResponseRouter,
  // the candidate's own joining-form page (offer link + one-time code -> candidate session)
  portal: portalRouter,
  // pre-joining (after acceptance)
  declareMedical: changeProcedure.input(declareMedicalInput).handler(({ input, context }) => candidatesService.declareMedical(input, context.user)),
  recordMedical: changeProcedure.input(recordMedicalInput).handler(({ input, context }) => candidatesService.recordMedical(input, context.user)),
  confirmJoining: changeProcedure.input(candidateIdInput).handler(({ input, context }) => candidatesService.confirmJoining(input.id, context.user)),
  joiningForm: joiningFormRouter,
  // HR's paper forms (joining form, Form F, ESIC Form 1, EPF Form 11, medical pages) printed filled in, to be signed
  printedForms: printedFormsRouter,
  documents: documentsRouter,
  backgroundChecks: backgroundChecksRouter,
  // joining day: candidate -> employee
  joining: joiningRouter,
}
