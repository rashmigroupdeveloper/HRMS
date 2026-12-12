import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { createLayoffInput, layoffIdInput, listLayoffsInput, registerLayoffsInput, updateLayoffInput } from './layoffs.schema.js'
import * as layoffsService from './layoffs.service.js'

// employees.layoffs.* - routes + controller layer. Own lay offs: any logged-in employee; anyone else's and the register:
// "Employee · Directory & job" View covering them (checked in the service). Entering them: Edit.
const read = accessProcedure('EMPLOYEES', 'READ')
const change = accessProcedure('EMPLOYEES', 'WRITE')
export const layoffsRouter = {
  list: authedProcedure.input(listLayoffsInput).handler(({ input, context }) => layoffsService.listLayoffs(context.user, input.employeeCode)),
  register: read.input(registerLayoffsInput).handler(({ input, context }) => layoffsService.listRegister(context.user, input)),
  create: change.input(createLayoffInput).handler(({ input, context }) => layoffsService.createLayoff(input, context.user)),
  update: change.input(updateLayoffInput).handler(({ input, context }) => layoffsService.updateLayoff(input, context.user)),
  delete: change.input(layoffIdInput).handler(({ input, context }) => layoffsService.deleteLayoff(input.id, context.user)),
}
