import { accessProcedure } from '#core/rpc/procedures'
import { readinessExportInput, readinessInput } from './readiness.schema.js'
import * as readinessService from './readiness.service.js'

// Pre-payroll readiness checklist + scoped active employee follow-up export:
// configuration gaps require PAYROLL: READ; employee field audits additionally enforce EMPLOYEES, SALARY,
// EMPLOYEE_IDS_BANK, and EMPLOYEE_PERSONAL_DETAILS row-by-row inside readinessService.
export const readinessRouter = {
  get: accessProcedure('PAYROLL', 'READ').input(readinessInput).handler(({ context, input }) => readinessService.getReadiness(context.user, input)),
  export: accessProcedure('PAYROLL', 'READ').input(readinessExportInput).handler(({ context, input }) => readinessService.exportReadiness(context.user, input)),
}
