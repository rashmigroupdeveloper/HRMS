import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import { listInput } from '#shared/schemas/common.schema'
import { createPositionInput, deletePositionInput, updatePositionInput } from './positions.schema.js'
import * as positionsService from './positions.service.js'

// Routes + controller layer. Lists: any logged-in employee (inactive entries: ORGANIZATION READ);
// update / delete: ORGANIZATION WRITE; create: ORGANIZATION WRITE, or ONBOARDING WRITE (checked in the service - 2026-12-18).
const changeProcedure = accessProcedure('ORGANIZATION', 'WRITE')

export const positionsRouter = {
  list: authedProcedure.input(listInput).handler(({ input, context }) => positionsService.listPositionsFor(context.user, input?.includeInactive)),
  create: authedProcedure.input(createPositionInput).handler(({ input, context }) => positionsService.createPositionFor(context.user, input)),
  update: changeProcedure.input(updatePositionInput).handler(({ input, context }) => positionsService.updatePositionFor(context.user, input)),
  delete: changeProcedure.input(deletePositionInput).handler(({ input, context }) => positionsService.deletePositionFor(context.user, input)),
}
