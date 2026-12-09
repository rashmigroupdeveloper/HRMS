import { accessProcedure } from '#core/rpc/procedures'
import { compareInput, explainInput, fileInput, readInput, reportInput, savedInput, saveInput, sendInput } from './comparison.schema.js'
import * as comparisonService from './comparison.service.js'

// The cut-over's register comparison (2026-12-08): the old payroll's salary register against what a pay run worked out.
// The run is reached through whole-company Payroll scope; the amounts also need Salary View over the whole company
// (both checked in the service). Comparing stores nothing; keeping a comparison, its reasons and its sign-off
// (2026-12-09) need Payroll Edit over the whole company as well.
export const comparisonRouter = {
  // The register's column headings, with what each probably is
  read: accessProcedure('PAYROLL', 'READ').input(readInput).handler(({ input, context }) => comparisonService.read(context.user, input)),
  // The figures that differ, measure by measure, and the people to look at
  compare: accessProcedure('PAYROLL', 'READ').input(compareInput).handler(({ input, context }) => comparisonService.compare(context.user, input)),
  // Every difference, as Excel
  report: accessProcedure('PAYROLL', 'READ').input(reportInput).handler(({ input, context }) => comparisonService.report(context.user, input)),
  // Keeps the comparison with its register file (the run's current one is replaced until it is signed off)
  save: accessProcedure('PAYROLL', 'WRITE').input(saveInput).handler(({ input, context }) => comparisonService.save(context.user, input)),
  // The run's kept comparison with a page of its differences and their reasons
  saved: accessProcedure('PAYROLL', 'READ').input(savedInput).handler(({ input, context }) => comparisonService.saved(context.user, input)),
  // HR's reason on one or many differences
  explain: accessProcedure('PAYROLL', 'WRITE').input(explainInput).handler(({ input, context }) => comparisonService.explain(context.user, input)),
  // Sends it for sign-off through the approval service (deciding and withdrawing: approvals.decide / approvals.cancel)
  send: accessProcedure('PAYROLL', 'WRITE').input(sendInput).handler(({ input, context }) => comparisonService.send(context.user, input)),
  // The kept register file
  file: accessProcedure('PAYROLL', 'READ').input(fileInput).handler(({ input, context }) => comparisonService.file(context.user, input)),
}
