import { accessAllProcedure } from '#core/rpc/procedures'
import { checkInput, readInput, reportInput } from './opening-salaries.schema.js'
import * as openingSalariesService from './opening-salaries.service.js'

// Opening salaries at the cut-over (2026-12-08): HR's own salary sheet loaded once as each person's opening salary.
// Salary Edit with Employee View - and both covering each row's person, checked row by row in the service.
const loader = accessAllProcedure(['SALARY', 'WRITE'], ['EMPLOYEES', 'READ'])

export const openingSalariesRouter = {
  // The sheet's column headings, with what each probably is
  read: loader.input(readInput).handler(({ input, context }) => openingSalariesService.read(context.user, input)),
  // Checks every row against the chosen columns; with save: true also saves (all the rows that can be loaded, or none)
  check: loader.input(checkInput).handler(({ input, context }) => openingSalariesService.check(context.user, input)),
  // Every row with what loading it would do, as Excel (no amounts)
  report: loader.input(reportInput).handler(({ input, context }) => openingSalariesService.report(context.user, input)),
}
