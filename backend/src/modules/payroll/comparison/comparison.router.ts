import { accessProcedure } from '#core/rpc/procedures'
import { compareInput, readInput, reportInput } from './comparison.schema.js'
import * as comparisonService from './comparison.service.js'

// The cut-over's register comparison (2026-12-08): the old payroll's salary register against what a pay run worked out.
// The run is reached through whole-company Payroll scope; the amounts also need Salary View over the whole company
// (both checked in the service). Nothing is stored.
export const comparisonRouter = {
  // The register's column headings, with what each probably is
  read: accessProcedure('PAYROLL', 'READ').input(readInput).handler(({ input, context }) => comparisonService.read(context.user, input)),
  // The figures that differ, measure by measure, and the people to look at
  compare: accessProcedure('PAYROLL', 'READ').input(compareInput).handler(({ input, context }) => comparisonService.compare(context.user, input)),
  // Every difference, as Excel
  report: accessProcedure('PAYROLL', 'READ').input(reportInput).handler(({ input, context }) => comparisonService.report(context.user, input)),
}
