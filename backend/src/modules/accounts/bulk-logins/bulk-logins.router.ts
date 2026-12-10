import { accessProcedure } from '#core/rpc/procedures'
import * as bulkLoginsService from './bulk-logins.service.js'
import { candidatesInput, createInput, sheetCheckInput, sheetReadInput } from './bulk-logins.schema.js'

// A2 (the user, 2026-12-10): logins for many employees at once - Roles & access: Edit, each person inside the viewer's
// Roles & access Edit range (checked per person in the service). No role is ever given.
export const bulkLoginsRouter = {
  candidates: accessProcedure('ACCESS', 'WRITE').input(candidatesInput).handler(({ context, input }) => bulkLoginsService.listCandidates(context.user, input)),
  create: accessProcedure('ACCESS', 'WRITE').input(createInput).handler(({ context, input }) => bulkLoginsService.createLogins(context.user, input)),
  sheetRead: accessProcedure('ACCESS', 'WRITE').input(sheetReadInput).handler(({ input }) => bulkLoginsService.sheetRead(input)),
  sheetCheck: accessProcedure('ACCESS', 'WRITE').input(sheetCheckInput).handler(({ context, input }) => bulkLoginsService.sheetCheck(context.user, input)),
}
