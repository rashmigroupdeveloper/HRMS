import { accessProcedure } from '#core/rpc/procedures'
import * as arrearsService from './arrears.service.js'
import { listInput } from './arrears.schema.js'

// Arrears (payroll stage 7): worked out with the run's pay ("Work out pay"); read here. The run is found with whole-company
// Payroll scope; the amounts need Salary View over the whole company too (checked in the service).
export const arrearsRouter = {
  list: accessProcedure('PAYROLL', 'READ').input(listInput).handler(({ context, input }) => arrearsService.listArrears(context.user, input)),
}
