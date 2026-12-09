import { accessProcedure } from '#core/rpc/procedures'
import * as inputsService from './inputs.service.js'
import { closeInputsInput, createInputInput, deleteInputInput, inputsListInput, reopenInputsInput, sheetCheckInput, sheetReadInput, sheetReportInput, updateInputInput } from './inputs.schema.js'

// A pay run's monthly inputs (payroll stage 2): reading needs Payroll View over the whole company; changing needs Payroll
// Edit over the whole company and a draft run (checked in the service).
export const inputsRouter = {
  list: accessProcedure('PAYROLL', 'READ').input(inputsListInput).handler(({ context, input }) => inputsService.listInputs(context.user, input)),
  create: accessProcedure('PAYROLL', 'WRITE').input(createInputInput).handler(({ context, input }) => inputsService.createInput(context.user, input)),
  update: accessProcedure('PAYROLL', 'WRITE').input(updateInputInput).handler(({ context, input }) => inputsService.updateInput(context.user, input)),
  delete: accessProcedure('PAYROLL', 'WRITE').input(deleteInputInput).handler(({ context, input }) => inputsService.deleteInput(context.user, input)),
  // from a sheet (the user, 2026-12-09): its columns; every row checked - with save: true also saved, all the rows that
  // can be loaded or none; every row with what loading it would do, as Excel
  sheetRead: accessProcedure('PAYROLL', 'WRITE').input(sheetReadInput).handler(({ context, input }) => inputsService.sheetRead(context.user, input)),
  sheetCheck: accessProcedure('PAYROLL', 'WRITE').input(sheetCheckInput).handler(({ context, input }) => inputsService.sheetCheck(context.user, input)),
  sheetReport: accessProcedure('PAYROLL', 'WRITE').input(sheetReportInput).handler(({ context, input }) => inputsService.sheetReport(context.user, input)),
  // closing the month's inputs (2026-12-09) - nothing typed changes after it; sending for approval needs it - and reopening
  close: accessProcedure('PAYROLL', 'WRITE').input(closeInputsInput).handler(({ context, input }) => inputsService.closeInputs(context.user, input)),
  reopen: accessProcedure('PAYROLL', 'WRITE').input(reopenInputsInput).handler(({ context, input }) => inputsService.reopenInputs(context.user, input)),
}
