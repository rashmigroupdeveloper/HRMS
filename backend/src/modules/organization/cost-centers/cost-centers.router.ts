import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { createCostCenterInput, deleteCostCenterInput, listCostCentersInput, updateCostCenterInput } from './cost-centers.schema.js'
import * as costCentersService from './cost-centers.service.js'

// Routes + controller layer. Lists: any logged-in employee (inactive entries: ORGANIZATION READ);
// create / update / delete: ORGANIZATION WRITE.
const changeProcedure = accessProcedure('ORGANIZATION', 'WRITE')

export const costCentersRouter = {
  list: authedProcedure.input(listCostCentersInput).handler(({ input, context }) => costCentersService.listCostCentersFor(context.user, input)),
  create: changeProcedure
    .input(createCostCenterInput)
    .handler(({ input, context }) => costCentersService.createCostCenterFor(context.user, input)),
  update: changeProcedure
    .input(updateCostCenterInput)
    .handler(({ input, context }) => costCentersService.updateCostCenterFor(context.user, input)),
  delete: changeProcedure.input(deleteCostCenterInput).handler(({ input, context }) => costCentersService.deleteCostCenterFor(context.user, input)),
}
