import { selfServiceProcedure } from '#core/rpc/procedures'
import { addPointsInput, trackedPunchInput } from './tracking.schema.js'
import * as trackingService from './tracking.service.js'

// attendance.tracking.* - tracked duty from the mobile app (2026-12-29): one's own punches and route only.
export const trackingRouter = {
  punch: selfServiceProcedure.input(trackedPunchInput).handler(({ input, context }) => trackingService.punch(input, context.user)),
  addPoints: selfServiceProcedure.input(addPointsInput).handler(({ input, context }) => trackingService.addPoints(input, context.user)),
}
