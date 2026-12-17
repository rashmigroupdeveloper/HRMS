import { accessProcedure } from '#core/rpc/procedures'
import * as schema from './intake-drafts.schema.js'
import * as service from './intake-drafts.service.js'

const edit = accessProcedure('ONBOARDING', 'WRITE')
export const intakeDraftsRouter = {
  get: edit.input(schema.draftKey).handler(({ input, context }) => service.get(context.user, input.kind)),
  save: edit.input(schema.saveDraft).handler(({ input, context }) => service.save(context.user, input.kind, input.details, input.expected)),
  discard: edit.input(schema.removeDraft).handler(({ input, context }) => service.discard(context.user, input.kind, input.expected)),
}
