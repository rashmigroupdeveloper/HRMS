import { accessProcedure } from '#core/rpc/procedures'
import * as service from './canteen.service.js'
import * as schema from './canteen.schema.js'
export const canteenRouter = {
  setup: accessProcedure('CANTEEN', 'READ').handler(({ context }) => service.setup(context.user)),
  savePolicy: accessProcedure('CANTEEN', 'WRITE').input(schema.policyInput).handler(({ input, context }) => service.savePolicy(input, context.user)),
  list: accessProcedure('CANTEEN', 'READ').input(schema.rangeInput).handler(({ input, context }) => service.list(input, context.user)),
  export: accessProcedure('CANTEEN', 'READ').input(schema.rangeInput).handler(({ input, context }) => service.exportRegister(input, context.user)),
  previewImport: accessProcedure('CANTEEN', 'WRITE').input(schema.importInput).handler(({ input, context }) => service.previewImport(input, context.user)),
  importFile: accessProcedure('CANTEEN', 'WRITE').input(schema.importInput).handler(({ input, context }) => service.importFile(input, context.user)),
  exportImportReview: accessProcedure('CANTEEN', 'WRITE').input(schema.importInput).handler(({ input, context }) => service.exportImportReview(input, context.user)),
  importHistory: accessProcedure('CANTEEN', 'READ').handler(({ context }) => service.importHistory(context.user)),
  downloadOriginal: accessProcedure('CANTEEN', 'READ').input(schema.idInput).handler(({ input, context }) => service.downloadOriginal(input.id, context.user)),
  correctPrice: accessProcedure('CANTEEN', 'WRITE').input(schema.correctionInput).handler(({ input, context }) => service.correctPrice(input, context.user)),
  previewRelease: accessProcedure('CANTEEN', 'WRITE').input(schema.releasePreviewInput).handler(({ input, context }) => service.previewRelease(input.ids, context.user)),
  release: accessProcedure('CANTEEN', 'WRITE').input(schema.releaseInput).handler(({ input, context }) => service.release(input, context.user)),
  voidCharge: accessProcedure('CANTEEN', 'WRITE').input(schema.voidInput).handler(({ input, context }) => service.voidCharge(input.id, input.expectedChargeId, input.reason, context.user)),
}
