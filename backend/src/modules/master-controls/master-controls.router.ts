import { authedProcedure } from '#core/rpc/procedures'
import * as controlsService from './master-controls.service.js'
import { actionInput, queueInput, incidentInput, organisationInput, runsInput } from './master-controls.schema.js'

// This technical capability is exclusive to the pinned developer account, never inherited from a role.
export const masterControlsRouter = {
  operations: authedProcedure.handler(({ context }) => controlsService.operations(context.user)),
  incidents: authedProcedure.input(incidentInput).handler(({ context, input }) => controlsService.incidents(context.user, input)),
  queue: authedProcedure.input(queueInput).handler(({ context, input }) => controlsService.queue(context.user, input)),
  act: authedProcedure.input(actionInput).handler(({ context, input }) => controlsService.act(context.user, input)),
  checkMail: authedProcedure.handler(({ context }) => controlsService.checkMail(context.user)),
  overview: authedProcedure.handler(({ context }) => controlsService.getOverview(context.user)),
  runs: authedProcedure.input(runsInput).handler(({ context, input }) => controlsService.listRuns(context.user, input)),
  organisation: authedProcedure
    .input(organisationInput)
    .handler(({ context, input }) => controlsService.getOrganisation(context.user, input)),
  exportOrganisation: authedProcedure
    .input(organisationInput)
    .handler(({ context, input }) => controlsService.exportOrganisation(context.user, input)),
}
