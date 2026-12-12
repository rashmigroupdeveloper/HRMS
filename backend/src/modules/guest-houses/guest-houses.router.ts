import { accessProcedure } from '#core/rpc/procedures'
import { changeInput, checkImportInput, listInput, readImportInput, releaseInput, releaseManyInput, saveInput } from './guest-houses.schema.js'
import * as guestHousesService from './guest-houses.service.js'

const view = accessProcedure('GUEST_HOUSE', 'READ')
const edit = accessProcedure('GUEST_HOUSE', 'WRITE')

export const guestHousesRouter = {
  list: view.input(listInput).handler(({ context, input }) => guestHousesService.list(context.user, input)),
  save: edit.input(saveInput).handler(({ context, input }) => guestHousesService.save(context.user, input)),
  setReleased: edit.input(releaseInput).handler(({ context, input }) => guestHousesService.setReleased(context.user, input)),
  discard: edit.input(changeInput).handler(({ context, input }) => guestHousesService.discard(context.user, input)),
  readImport: edit.input(readImportInput).handler(({ input }) => guestHousesService.readImport(input)),
  checkImport: edit.input(checkImportInput).handler(({ context, input }) => guestHousesService.checkImport(context.user, input)),
  releaseMany: edit.input(releaseManyInput).handler(({ context, input }) => guestHousesService.releaseMany(context.user, input)),
}
