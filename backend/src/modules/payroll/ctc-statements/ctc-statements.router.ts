import { accessProcedure } from '#core/rpc/procedures'
import * as statementsService from './ctc-statements.service.js'
import { companyInput, listInput, personInput } from './ctc-statements.schema.js'

// B3, the annual CTC statement (approved by the user 2026-12-10): Payroll + Salary View over the whole company to read and
// preview, Payroll Edit + Salary View to issue (checked in the service)
export const ctcStatementsRouter = {
  list: accessProcedure('PAYROLL', 'READ').input(listInput).handler(({ context, input }) => statementsService.listStatements(context.user, input)),
  preview: accessProcedure('PAYROLL', 'READ').input(personInput).handler(({ context, input }) => statementsService.previewStatement(context.user, input)),
  issue: accessProcedure('PAYROLL', 'WRITE').input(personInput).handler(({ context, input }) => statementsService.issueStatement(context.user, input)),
  issueCompany: accessProcedure('PAYROLL', 'WRITE').input(companyInput).handler(({ context, input }) => statementsService.issueCompany(context.user, input)),
}
