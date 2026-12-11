import { accessAllProcedure } from '#core/rpc/procedures'
import { checkInput, readInput, reportInput } from './bulk-revisions.schema.js'
import * as bulkRevisionsService from './bulk-revisions.service.js'

// Bulk annual salary increments from HR's Excel sheet: needs Request salary changes Edit, Salary View and Employees View
// (also verified row-by-row for every matched employee).
const requester = accessAllProcedure(['SALARY_CHANGE_REQUEST', 'WRITE'], ['SALARY', 'READ'], ['EMPLOYEES', 'READ'])

export const bulkRevisionsRouter = {
  read: requester.input(readInput).handler(({ input, context }) => bulkRevisionsService.read(context.user, input)),
  check: requester.input(checkInput).handler(({ input, context }) => bulkRevisionsService.check(context.user, input)),
  report: requester.input(reportInput).handler(({ input, context }) => bulkRevisionsService.report(context.user, input)),
}
