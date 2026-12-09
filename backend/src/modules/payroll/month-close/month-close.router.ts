import { accessAllProcedure } from '#core/rpc/procedures'
import { closeInput, monthInput, reopenInput } from './month-close.schema.js'
import * as monthCloseService from './month-close.service.js'

// Closing a company's pay month (2026-12-09): Payroll, Payroll payments and Statutory deposits - each at View over the
// whole company to read it, at Edit to close or reopen it (checked in the service)
const monthProcedure = accessAllProcedure(['PAYROLL', 'READ'], ['PAYROLL_PAYMENTS', 'READ'], ['STATUTORY_DEPOSITS', 'READ'])

export const monthCloseRouter = {
  // The month's runs, books, what stops closing it, and its closes
  get: monthProcedure.input(monthInput).handler(({ input, context }) => monthCloseService.getMonth(context.user, input)),
  // Closes it once the books match
  close: monthProcedure.input(closeInput).handler(({ input, context }) => monthCloseService.close(context.user, input)),
  // Reopens it with the reason
  reopen: monthProcedure.input(reopenInput).handler(({ input, context }) => monthCloseService.reopen(context.user, input)),
}
