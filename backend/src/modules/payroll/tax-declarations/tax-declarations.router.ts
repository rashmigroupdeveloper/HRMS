import { accessProcedure, authedProcedure, selfServiceProcedure } from '#core/rpc/procedures'
import * as taxDeclarationsService from './tax-declarations.service.js'
import { chooseRegimeInput, getInput, listInput, mineInput, saveInput, saveMineInput, saveYearSettingInput, setRegimeInput } from './tax-declarations.schema.js'

// The tax year, part 1 (payroll stage 7): the regime of each tax year, what employees declare, the tax sheet. One's own
// is read in both portals and changed in Employee self-service only; HR's side follows whole-company Payroll scope by the
// employee's company (checked in the service), never one's own.
export const taxDeclarationsRouter = {
  mine: authedProcedure.input(mineInput).handler(({ context, input }) => taxDeclarationsService.mine(context.user, input)),
  chooseRegime: selfServiceProcedure.input(chooseRegimeInput).handler(({ context, input }) => taxDeclarationsService.chooseRegime(context.user, input)),
  saveMine: selfServiceProcedure.input(saveMineInput).handler(({ context, input }) => taxDeclarationsService.saveMine(context.user, input)),
  list: accessProcedure('PAYROLL', 'READ').input(listInput).handler(({ context, input }) => taxDeclarationsService.list(context.user, input)),
  get: accessProcedure('PAYROLL', 'READ').input(getInput).handler(({ context, input }) => taxDeclarationsService.get(context.user, input)),
  save: accessProcedure('PAYROLL', 'WRITE').input(saveInput).handler(({ context, input }) => taxDeclarationsService.save(context.user, input)),
  setRegime: accessProcedure('PAYROLL', 'WRITE').input(setRegimeInput).handler(({ context, input }) => taxDeclarationsService.setRegime(context.user, input)),
  saveYearSetting: accessProcedure('PAYROLL', 'WRITE').input(saveYearSettingInput).handler(({ context, input }) => taxDeclarationsService.saveYearSetting(context.user, input)),
}
