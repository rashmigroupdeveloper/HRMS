import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { exportSalariesInput, getSalaryInput, listSalariesInput } from './salaries.schema.js'
import * as salariesService from './salaries.service.js'

// Routes + controller layer. The Salaries page's list (the user, 2026-12-19): "Salary · Details" View; whose salaries - the
// employees its data access covers by their legal placement - is decided in the service.
const viewer = accessProcedure('SALARIES', 'READ')

export const salariesRouter = {
  // One page of employees with their current salary
  list: viewer.input(listSalariesInput).handler(({ input, context }) => salariesService.listSalaries(context.user, input)),
  // One employee's salary as the profile's Salary tab shows it - one's own by default; whose else is checked in the service
  // (Salary · Details covering them, or Employee · Salary as on the profile)
  get: authedProcedure.input(getSalaryInput).handler(({ input, context }) => salariesService.getSalary(context.user, input)),
  // Every matching employee with their current salary, as Excel
  export: viewer.input(exportSalariesInput).handler(({ input, context }) => salariesService.exportSalaries(context.user, input)),
}
