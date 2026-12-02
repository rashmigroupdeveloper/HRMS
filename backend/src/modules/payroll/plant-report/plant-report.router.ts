import { authedProcedure } from '#core/rpc/procedures'
import { plantReportInput } from './plant-report.schema.js'
import * as plantReportService from './plant-report.service.js'

// Stage 3: Plant-based headcount and total salary report (table + Excel download).
// Service enforces PAYROLL + whole-company SALARY View for monthly payroll runs,
// and EMPLOYEES + SALARY View over legal placement for active workforce salaries.
export const plantReportRouter = {
  get: authedProcedure.input(plantReportInput).handler(({ context, input }) => plantReportService.getPlantReport(context.user, input)),
  export: authedProcedure.input(plantReportInput).handler(({ context, input }) => plantReportService.exportPlantReport(context.user, input)),
}
