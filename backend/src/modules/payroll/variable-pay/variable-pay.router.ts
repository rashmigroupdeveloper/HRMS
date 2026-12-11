import { authedProcedure } from '#core/rpc/procedures';
import { variablePayInput } from './variable-pay.schema.js';
import * as variablePayService from './variable-pay.service.js';
// Variable pay & incentives report: who ever received performance pay, bonus or allowances.
// Access is enforced inside the service (EMPLOYEES + SALARY for SALARY source; whole-company PAYROLL + SALARY for PAYROLL source).
export const variablePayRouter = {
    get: authedProcedure.input(variablePayInput).handler(({ context, input }) => variablePayService.getVariablePay(context.user, input)),
    export: authedProcedure.input(variablePayInput).handler(({ context, input }) => variablePayService.exportVariablePay(context.user, input)),
};
