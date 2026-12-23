import { authedProcedure } from '#core/rpc/procedures'
import { rateInput } from './currency.schema.js'
import * as currencyService from './currency.service.js'

// Any logged-in employee: a market rate, nobody's salary. The screens that show a salary already decided who may see it.
export const currencyRouter = {
  rate: authedProcedure.input(rateInput).handler(({ input }) => currencyService.getRate(input)),
}
