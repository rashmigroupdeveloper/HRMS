import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { listInput } from '#shared/schemas/common.schema'
import { createSalaryComponentInput, updateSalaryComponentInput } from './salary-components.schema.js'
import * as salaryComponentsService from './salary-components.service.js'

// Routes + controller layer. Lists: any logged-in employee (inactive entries: SALARY_SETUP READ);
// create / update: SALARY_SETUP WRITE (for all companies - checked in the service; Organization until 2026-12-19).
const changeProcedure = accessProcedure('SALARY_SETUP', 'WRITE')

export const salaryComponentsRouter = {
  list: authedProcedure
    .input(listInput)
    .handler(({ input, context }) => salaryComponentsService.listSalaryComponentsFor(context.user, input?.includeInactive)),
  create: changeProcedure
    .input(createSalaryComponentInput)
    .handler(({ input, context }) => salaryComponentsService.createSalaryComponentFor(context.user, input)),
  update: changeProcedure
    .input(updateSalaryComponentInput)
    .handler(({ input, context }) => salaryComponentsService.updateSalaryComponentFor(context.user, input)),
}
