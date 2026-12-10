import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import * as statutoryService from './statutory.service.js'
import { deleteClaimHeadInput, deleteDueDateInput, deleteLwfInput, deletePtSlabsInput, deleteRateInput, deleteTaxSlabsInput, saveClaimHeadInput, saveDueDateInput, saveLwfInput, savePtSlabsInput, saveRateInput, saveSettingsInput, saveTaxSlabsInput, wageCheckInput } from './statutory.schema.js'

// The statutory settings (payroll stage 4): dated rates, professional-tax and income-tax slabs, labour welfare fund.
// Also the due dates of the statutory deposits (stage 6 slice 3). One list for the group: Payroll View reads it; a change
// needs Payroll Edit for every company (checked in the service).
export const statutoryRouter = {
  list: accessProcedure('PAYROLL', 'READ').handler(({ context }) => statutoryService.listSettings(context.user)),
  saveRate: accessProcedure('PAYROLL', 'WRITE').input(saveRateInput).handler(({ context, input }) => statutoryService.saveRate(context.user, input)),
  deleteRate: accessProcedure('PAYROLL', 'WRITE').input(deleteRateInput).handler(({ context, input }) => statutoryService.deleteRate(context.user, input)),
  savePtSlabs: accessProcedure('PAYROLL', 'WRITE').input(savePtSlabsInput).handler(({ context, input }) => statutoryService.savePtSlabs(context.user, input)),
  deletePtSlabs: accessProcedure('PAYROLL', 'WRITE').input(deletePtSlabsInput).handler(({ context, input }) => statutoryService.deletePtSlabs(context.user, input)),
  saveLwf: accessProcedure('PAYROLL', 'WRITE').input(saveLwfInput).handler(({ context, input }) => statutoryService.saveLwf(context.user, input)),
  deleteLwf: accessProcedure('PAYROLL', 'WRITE').input(deleteLwfInput).handler(({ context, input }) => statutoryService.deleteLwf(context.user, input)),
  saveTaxSlabs: accessProcedure('PAYROLL', 'WRITE').input(saveTaxSlabsInput).handler(({ context, input }) => statutoryService.saveTaxSlabs(context.user, input)),
  deleteTaxSlabs: accessProcedure('PAYROLL', 'WRITE').input(deleteTaxSlabsInput).handler(({ context, input }) => statutoryService.deleteTaxSlabs(context.user, input)),
  // stage 7, the tax year: what an employee may claim against income tax
  saveClaimHead: accessProcedure('PAYROLL', 'WRITE').input(saveClaimHeadInput).handler(({ context, input }) => statutoryService.saveClaimHead(context.user, input)),
  deleteClaimHead: accessProcedure('PAYROLL', 'WRITE').input(deleteClaimHeadInput).handler(({ context, input }) => statutoryService.deleteClaimHead(context.user, input)),
  // stage 5: the payroll settings row
  // stage 6 slice 3: when the statutory deposits are due
  saveDueDate: accessProcedure('PAYROLL', 'WRITE').input(saveDueDateInput).handler(({ context, input }) => statutoryService.saveDueDate(context.user, input)),
  deleteDueDate: accessProcedure('PAYROLL', 'WRITE').input(deleteDueDateInput).handler(({ context, input }) => statutoryService.deleteDueDate(context.user, input)),
  saveSettings: accessProcedure('PAYROLL', 'WRITE').input(saveSettingsInput).handler(({ context, input }) => statutoryService.saveSettings(context.user, input)),
  // B1, the wage rule: any salary breakup a screen shows, checked by the dated figure - for whoever sees that screen (the
  // amounts come from the caller; no one's records)
  wageCheck: authedProcedure.input(wageCheckInput).handler(({ input }) => statutoryService.checkWages(input)),
}
