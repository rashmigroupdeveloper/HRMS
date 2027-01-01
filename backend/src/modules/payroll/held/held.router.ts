import { accessProcedure } from '#core/rpc/procedures'
import { heldCreateInput, heldListInput, heldRemoveInput, heldTakeOutInput } from './held.schema.js'
import * as heldService from './held.service.js'

// Salaries HR held back whole, and paying them in a run of their own (the user, 2026-12-31). Holding and releasing are
// payroll.people.hold / releaseHold
const edit = accessProcedure('PAYROLL', 'WRITE')

export const heldRouter = {
  // who an approved month was approved without and nobody has paid yet
  list: accessProcedure('PAYROLL', 'READ').input(heldListInput).handler(({ context, input }) => heldService.listHeld(context.user, input)),
  // "Pay now": a small run of the same month with the people picked
  create: edit.input(heldCreateInput).handler(({ context, input }) => heldService.createRun(context.user, input)),
  takeOut: edit.input(heldTakeOutInput).handler(({ context, input }) => heldService.takeOut(context.user, input)),
  remove: edit.input(heldRemoveInput).handler(({ context, input }) => heldService.removeRun(context.user, input)),
}
