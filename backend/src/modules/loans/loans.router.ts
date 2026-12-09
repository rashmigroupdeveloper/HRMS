import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { z } from 'zod'
import * as loansService from './loans.service.js'
import { applyInput, bringOverInput, loanSheetCheckInput, loanSheetReadInput, loanSheetReportInput, takeBackInput, disburseInput, idInput, listInput, modeInput, pauseInput, prepayInput, previewInput, saveTypeInput, unpauseInput, writeOffInput } from './loans.schema.js'

// Loans and advances (payroll stage 7, approved by the user 2026-12-02). One's own loans: any logged-in employee (asking
// is a self-service action - checked in the service, as HR may ask for an employee in the role portal). Managing them:
// Payroll over the employee's whole company (checked in the service); the loan types: Payroll for every company.
export const loansRouter = {
  types: authedProcedure.input(z.object({ includeInactive: z.boolean().optional() }).strict()).handler(({ context, input }) => loansService.listTypes(context.user, input)),
  typeSetup: accessProcedure('PAYROLL', 'READ').handler(({ context }) => loansService.typeSetup(context.user)),
  saveType: accessProcedure('PAYROLL', 'WRITE').input(saveTypeInput).handler(({ context, input }) => loansService.saveType(context.user, input)),
  preview: authedProcedure.input(previewInput).handler(({ context, input }) => loansService.preview(context.user, input)),
  apply: authedProcedure.input(applyInput).handler(({ context, input }) => loansService.apply(context.user, input)),
  mine: authedProcedure.handler(({ context }) => loansService.listMine(context.user)),
  list: accessProcedure('PAYROLL', 'READ').input(listInput).handler(({ context, input }) => loansService.list(context.user, input)),
  get: authedProcedure.input(idInput).handler(({ context, input }) => loansService.get(context.user, input)),
  forApproval: authedProcedure.input(z.object({ approvalRequestId: z.number().int().positive() }).strict()).handler(({ context, input }) => loansService.getForApproval(context.user, input)),
  setMode: accessProcedure('PAYROLL', 'WRITE').input(modeInput).handler(({ context, input }) => loansService.setMode(context.user, input)),
  disburse: accessProcedure('PAYROLL', 'WRITE').input(disburseInput).handler(({ context, input }) => loansService.disburse(context.user, input)),
  cancel: accessProcedure('PAYROLL', 'WRITE').input(idInput).handler(({ context, input }) => loansService.cancel(context.user, input)),
  pause: accessProcedure('PAYROLL', 'WRITE').input(pauseInput).handler(({ context, input }) => loansService.pause(context.user, input)),
  unpause: accessProcedure('PAYROLL', 'WRITE').input(unpauseInput).handler(({ context, input }) => loansService.unpause(context.user, input)),
  prepay: accessProcedure('PAYROLL', 'WRITE').input(prepayInput).handler(({ context, input }) => loansService.prepay(context.user, input)),
  writeOff: accessProcedure('PAYROLL', 'WRITE').input(writeOffInput).handler(({ context, input }) => loansService.writeOff(context.user, input)),
  bringOver: accessProcedure('PAYROLL', 'WRITE').input(bringOverInput).handler(({ context, input }) => loansService.bringOver(context.user, input)),
  // from a sheet (the cut-over, 2026-12-09): its columns; every row checked - with save: true also brought over, all
  // the rows that can be loaded or none; every row with what loading it would do, as Excel (no amounts)
  sheetRead: accessProcedure('PAYROLL', 'WRITE').input(loanSheetReadInput).handler(({ context, input }) => loansService.sheetRead(context.user, input)),
  sheetCheck: accessProcedure('PAYROLL', 'WRITE').input(loanSheetCheckInput).handler(({ context, input }) => loansService.sheetCheck(context.user, input)),
  sheetReport: accessProcedure('PAYROLL', 'WRITE').input(loanSheetReportInput).handler(({ context, input }) => loansService.sheetReport(context.user, input)),
  // a loan brought over by mistake, while nothing has been recovered on it here: cancelled, never deleted
  takeBack: accessProcedure('PAYROLL', 'WRITE').input(takeBackInput).handler(({ context, input }) => loansService.takeBack(context.user, input)),
}
