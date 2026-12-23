import { accessProcedure } from '#core/rpc/procedures'
import { blockAddressInput, setSwitchesInput, unblockAddressInput } from './mail-settings.schema.js'
import * as mailSettingsService from './mail-settings.service.js'

// Routes + controller layer. E-mail settings: View reads, Edit changes - the service asks for the area over every
// company (one set of switches for the whole group).
const viewProcedure = accessProcedure('EMAIL_SETTINGS', 'READ')
const changeProcedure = accessProcedure('EMAIL_SETTINGS', 'WRITE')

export const mailSettingsRouter = {
  get: viewProcedure.handler(({ context }) => mailSettingsService.getSettings(context.user)),
  setSwitches: changeProcedure.input(setSwitchesInput).handler(({ input, context }) => mailSettingsService.setSwitches(context.user, input)),
  blockAddress: changeProcedure.input(blockAddressInput).handler(({ input, context }) => mailSettingsService.blockAddress(context.user, input)),
  unblockAddress: changeProcedure.input(unblockAddressInput).handler(({ input, context }) => mailSettingsService.unblockAddress(context.user, input)),
}
