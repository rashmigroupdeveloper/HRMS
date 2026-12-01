import { accessProcedure } from '#core/rpc/procedures'
import { varianceInput } from './variance.schema.js'
import * as varianceService from './variance.service.js'

// Month-over-month variance vs the previous finalised regular run: whole-company Payroll View required;
// salary amounts/exports also require Salary View covering the whole company (checked in service).
export const varianceRouter = {
  get: accessProcedure('PAYROLL', 'READ').input(varianceInput).handler(({ context, input }) => varianceService.getVariance(context.user, input)),
  export: accessProcedure('PAYROLL', 'READ').input(varianceInput).handler(({ context, input }) => varianceService.exportVariance(context.user, input)),
}
