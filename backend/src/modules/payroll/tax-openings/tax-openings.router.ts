import { accessProcedure } from '#core/rpc/procedures'
import * as openingsService from './tax-openings.service.js'
import { deleteOpeningInput, openingsListInput, saveOpeningInput, sheetCheckInput, sheetReadInput, sheetReportInput } from './tax-openings.schema.js'

// Opening tax figures (payroll stage 4): whole-company Payroll scope by the employee's company; changes need Payroll
// Edit covering it, never for one's own record (checked in the service)
export const taxOpeningsRouter = {
  list: accessProcedure('PAYROLL', 'READ').input(openingsListInput).handler(({ context, input }) => openingsService.listOpenings(context.user, input)),
  save: accessProcedure('PAYROLL', 'WRITE').input(saveOpeningInput).handler(({ context, input }) => openingsService.saveOpening(context.user, input)),
  delete: accessProcedure('PAYROLL', 'WRITE').input(deleteOpeningInput).handler(({ context, input }) => openingsService.deleteOpening(context.user, input)),
  // from a sheet (the cut-over, 2026-12-09): its columns; every row checked - with save: true also saved, all the rows
  // that can be loaded or none; every row with what loading it would do, as Excel (no amounts)
  sheetRead: accessProcedure('PAYROLL', 'WRITE').input(sheetReadInput).handler(({ context, input }) => openingsService.sheetRead(context.user, input)),
  sheetCheck: accessProcedure('PAYROLL', 'WRITE').input(sheetCheckInput).handler(({ context, input }) => openingsService.sheetCheck(context.user, input)),
  sheetReport: accessProcedure('PAYROLL', 'WRITE').input(sheetReportInput).handler(({ context, input }) => openingsService.sheetReport(context.user, input)),
}
