import { accessProcedure } from '#core/rpc/procedures'
import * as schema from './approved-positions.schema.js'
import * as service from './approved-positions.service.js'
const view = accessProcedure('ONBOARDING', 'READ')
const change = accessProcedure('ONBOARDING', 'WRITE')
export const approvedPositionsRouter = {
  list: view.input(schema.listPositionsInput).handler(({ input, context }) => service.listPositions(context.user, input)),
  get: view.input(schema.positionIdInput).handler(({ input, context }) => service.getPosition(context.user, input.id)),
  create: change.input(schema.createPositionInput).handler(({ input, context }) => service.createPosition(context.user, input)),
  update: change.input(schema.updatePositionInput).handler(({ input, context }) => service.updatePosition(context.user, input)),
  close: change.input(schema.closePositionInput).handler(({ input, context }) => service.closePosition(context.user, input)),
  people: change.input(schema.peopleInput).handler(({ input, context }) => service.peopleOptions(context.user, input)),
  replacement: change.input(schema.replacementInput).handler(({ input, context }) => service.replacementPreview(context.user, input)),
}
