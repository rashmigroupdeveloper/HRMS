import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { listInput } from '#shared/schemas/common.schema'
import { calculateInput, createSalaryStructureInput, updateSalaryStructureInput } from './salary-structures.schema.js'
import * as salaryStructuresService from './salary-structures.service.js'

// Routes + controller layer. List: any logged-in employee (retired ones: SALARY_SETUP READ); create / update: SALARY_SETUP WRITE (for all companies - checked in
// the service; Organization until 2026-12-19); calculate: any logged-in employee (the offer and salary forms - a calculation, nobody's record).
const changeProcedure = accessProcedure('SALARY_SETUP', 'WRITE')

export const salaryStructuresRouter = {
  list: authedProcedure
    .input(listInput)
    .handler(({ input, context }) => salaryStructuresService.listSalaryStructuresFor(context.user, input?.includeInactive)),
  create: changeProcedure
    .input(createSalaryStructureInput)
    .handler(({ input, context }) => salaryStructuresService.createSalaryStructureFor(context.user, input)),
  update: changeProcedure
    .input(updateSalaryStructureInput)
    .handler(({ input, context }) => salaryStructuresService.updateSalaryStructureFor(context.user, input)),
  calculate: authedProcedure.input(calculateInput).handler(({ input }) => salaryStructuresService.calculateBreakup(input)),
}
