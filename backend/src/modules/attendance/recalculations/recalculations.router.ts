import { accessProcedure } from '#core/rpc/procedures'
import { retryRecalculationInput } from './recalculations.schema.js'
import * as recalculationsService from './recalculations.service.js'

// attendance.recalculations.* (2026-12-15) - days being worked out again in the background, and retrying a failed run
export const recalculationsRouter = {
  list: accessProcedure('ATTENDANCE_SETUP', 'READ').handler(({ context }) => recalculationsService.listRecalculations(context.user)),
  retry: accessProcedure('ATTENDANCE_SETUP', 'WRITE')
    .input(retryRecalculationInput)
    .handler(({ input, context }) => recalculationsService.retryRecalculation(context.user, input.id)),
}
