import { accessProcedure, selfServiceProcedure } from '#core/rpc/procedures'
import * as service from './assets.service.js'
import * as schema from './assets.schema.js'
const read = accessProcedure('ASSETS', 'READ'), write = accessProcedure('ASSETS', 'WRITE')
export const assetsRouter = {
  recover: accessProcedure('ASSETS', 'WRITE').input(schema.recoverInput).handler(({ context, input }) => service.recover(context.user, input)),
  setup: read.handler(({ context }) => service.setup(context.user)),
  list: read.input(schema.listInput).handler(({ context, input }) => service.list(context.user, input)),
  get: read.input(schema.detailInput).handler(({ context, input }) => service.get(context.user, input.id, input.historyPage, input.maintenancePage)),
  save: write.input(schema.assetInput).handler(({ context, input }) => service.save(context.user, input)),
  saveCategory: write.input(schema.categoryInput).handler(({ context, input }) => service.saveCategory(context.user, input)),
  assignees: write.input(schema.assigneeInput).handler(({ context, input }) => service.assignees(context.user, input.search)),
  issue: write.input(schema.issueInput).handler(({ context, input }) => service.issue(context.user, input)),
  recordReturn: write.input(schema.returnInput).handler(({ context, input }) => service.recordReturn(context.user, input)),
  logMaintenance: write.input(schema.maintenanceInput).handler(({ context, input }) => service.logMaintenance(context.user, input)),
  resolveMaintenance: write.input(schema.resolveMaintenanceInput).handler(({ context, input }) => service.resolveMaintenance(context.user, input)),
  own: selfServiceProcedure.handler(({ context }) => service.own(context.user)),
  acknowledge: selfServiceProcedure.input(schema.idInput).handler(({ context, input }) => service.acknowledge(context.user, input.id)),
  image: read.input(schema.idInput).handler(({ context, input }) => service.image(context.user, input.id)),
  uploadImage: write.input(schema.uploadInput).handler(({ context, input }) => service.uploadImage(context.user, input)),
  removeImage: write.input(schema.idInput).handler(({ context, input }) => service.removeImage(context.user, input.id)),
  imageSuggestions: write.input(schema.imageSearchInput).handler(({ context, input }) => service.imageSuggestions(context.user, input.query)),
  selectImage: write.input(schema.selectImageInput).handler(({ context, input }) => service.selectImage(context.user, input)),
  export: read.input(schema.listInput).handler(({ context, input }) => service.exportRegister(context.user, input)),
}
