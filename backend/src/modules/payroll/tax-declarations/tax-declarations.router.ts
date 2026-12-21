import { accessProcedure, authedProcedure, selfServiceProcedure } from '#core/rpc/procedures'
import * as taxDeclarationsService from './tax-declarations.service.js'
import { calculateInput, chooseRegimeInput, getInput, listInput, mineInput, proofInput, reviewInput, saveInput, saveMineInput, saveYearSettingInput, setRegimeInput, uploadProofInput, yearSheetInput } from './tax-declarations.schema.js'

// The tax year, part 1 (payroll stage 7): the regime of each tax year, what employees declare, the tax sheet. One's own
// is read in both portals and changed in Employee self-service only; HR's side follows whole-company Payroll scope by the
// employee's company (checked in the service), never one's own.
export const taxDeclarationsRouter = {
  mine: authedProcedure.input(mineInput).handler(({ context, input }) => taxDeclarationsService.mine(context.user, input)),
  // the tax calculator: a what-if on one's own facts, nothing saved (Pay & career, 2026-12-21)
  calculate: authedProcedure.input(calculateInput).handler(({ context, input }) => taxDeclarationsService.calculate(context.user, input)),
  chooseRegime: selfServiceProcedure.input(chooseRegimeInput).handler(({ context, input }) => taxDeclarationsService.chooseRegime(context.user, input)),
  saveMine: selfServiceProcedure.input(saveMineInput).handler(({ context, input }) => taxDeclarationsService.saveMine(context.user, input)),
  list: accessProcedure('PAYROLL', 'READ').input(listInput).handler(({ context, input }) => taxDeclarationsService.list(context.user, input)),
  get: accessProcedure('PAYROLL', 'READ').input(getInput).handler(({ context, input }) => taxDeclarationsService.get(context.user, input)),
  save: accessProcedure('PAYROLL', 'WRITE').input(saveInput).handler(({ context, input }) => taxDeclarationsService.save(context.user, input)),
  setRegime: accessProcedure('PAYROLL', 'WRITE').input(setRegimeInput).handler(({ context, input }) => taxDeclarationsService.setRegime(context.user, input)),
  // part 2: the proofs of a declaration's lines (one's own in Employee self-service, or HR for an employee - checked in
  // the service) and HR's review of the lines
  uploadProof: authedProcedure.input(uploadProofInput).handler(({ context, input }) => taxDeclarationsService.uploadProof(context.user, input)),
  deleteProof: authedProcedure.input(proofInput).handler(({ context, input }) => taxDeclarationsService.deleteProof(context.user, input)),
  downloadProof: authedProcedure.input(proofInput).handler(({ context, input }) => taxDeclarationsService.downloadProof(context.user, input)),
  review: accessProcedure('PAYROLL', 'WRITE').input(reviewInput).handler(({ context, input }) => taxDeclarationsService.review(context.user, input)),
  saveYearSetting: accessProcedure('PAYROLL', 'WRITE').input(saveYearSettingInput).handler(({ context, input }) => taxDeclarationsService.saveYearSetting(context.user, input)),
  // part 4: the yearly tax sheet of a company as Excel (also needs Salary View over the whole company - in the service)
  yearSheet: accessProcedure('PAYROLL', 'READ').input(yearSheetInput).handler(({ context, input }) => taxDeclarationsService.yearSheet(context.user, input)),
}
