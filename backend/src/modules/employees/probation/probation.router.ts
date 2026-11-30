import { accessProcedure } from '#core/rpc/procedures'
import { probationFilter, probationInput } from './probation.schema.js'
import * as probationService from './probation.service.js'

export const probationRouter = {
  list: accessProcedure('EMPLOYEES', 'READ').input(probationInput).handler(({ input, context }) => probationService.listProbation(context.user, input)),
  export: accessProcedure('EMPLOYEES', 'READ').input(probationFilter).handler(({ input, context }) => probationService.exportProbation(context.user, input)),
}
