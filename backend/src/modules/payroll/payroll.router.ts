import { accessProcedure } from '#core/rpc/procedures'
import * as payrollService from './payroll.service.js'
import { setupInput, listInput, getInput, createInput, sendInput } from './payroll.schema.js'
import { peopleRouter } from './people/people.router.js'
import { calculationRouter } from './calculation/calculation.router.js'
import { checksRouter } from './checks/checks.router.js'
import { inputsRouter } from './inputs/inputs.router.js'
import { statutoryRouter } from './statutory/statutory.router.js'
import { ctcStatementsRouter } from './ctc-statements/ctc-statements.router.js'
import { taxOpeningsRouter } from './tax-openings/tax-openings.router.js'
import { taxDeclarationsRouter } from './tax-declarations/tax-declarations.router.js'
import { payslipsRouter } from './payslips/payslips.router.js'
import { registerRouter } from './register/register.router.js'
import { paymentsRouter } from './payments/payments.router.js'
import { depositsRouter } from './deposits/deposits.router.js'
import { arrearsRouter } from './arrears/arrears.router.js'
import { settlementsRouter } from './settlements/settlements.router.js'
import { varianceRouter } from './variance/variance.router.js'
import { comparisonRouter } from './comparison/comparison.router.js'
import { heldRouter } from './held/held.router.js'
import { monthCloseRouter } from './month-close/month-close.router.js'
import { plantReportRouter } from './plant-report/plant-report.router.js'
import { outsideRouter } from './outside/outside.router.js'
import { readinessRouter } from './readiness/readiness.router.js'
import { variablePayRouter } from './variable-pay/variable-pay.router.js'

export const payrollRouter = {
  setup: accessProcedure('PAYROLL', 'READ').input(setupInput).handler(({ context, input }) => payrollService.getSetup(context.user, input)),
  list: accessProcedure('PAYROLL', 'READ').input(listInput).handler(({ context, input }) => payrollService.listRuns(context.user, input)),
  get: accessProcedure('PAYROLL', 'READ').input(getInput).handler(({ context, input }) => payrollService.getRun(context.user, input)),
  create: accessProcedure('PAYROLL', 'WRITE').input(createInput).handler(({ context, input }) => payrollService.createRun(context.user, input)),
  // stage 5: send a draft for approval (deciding and withdrawing go through approvals.decide / approvals.cancel)
  send: accessProcedure('PAYROLL', 'WRITE').input(sendInput).handler(({ context, input }) => payrollService.sendRun(context.user, input)),
  // stage 2: who is in a run and their salary copy; the month's inputs
  people: peopleRouter,
  inputs: inputsRouter,
  // stage 3: "Work out pay" - the days from the locked attendance and the earnings worked out from them
  calculation: calculationRouter,
  // stage 4: the statutory rates and slabs, and opening tax figures
  statutory: statutoryRouter,
  // B3: the annual CTC statement (2026-12-10)
  ctcStatements: ctcStatementsRouter,
  taxOpenings: taxOpeningsRouter,
  // stage 7, the tax year: the regime of each tax year, what employees declare, the tax sheet
  taxDeclarations: taxDeclarationsRouter,
  // stage 5: the warnings to acknowledge before sending
  checks: checksRouter,
  // stage 6: payslips (released on a final run; one's own in self-service) and the salary register
  payslips: payslipsRouter,
  register: registerRouter,
  // stage 6 slice 2: paying the approved runs - batches, holds and what is owed ("Payroll payments" area)
  payments: paymentsRouter,
  // stage 6 slice 3: what the approved runs must deposit to PF, ESIC, professional tax and LWF ("Statutory deposits" area)
  deposits: depositsRouter,
  // stage 7: arrears of earlier approved months, worked out with the run's pay
  arrears: arrearsRouter,
  // month-over-month variance vs previous finalised regular run
  variance: varianceRouter,
  // the cut-over: the old payroll's salary register against what a run worked out
  comparison: comparisonRouter,
  // closing a company's pay month once its books match (2026-12-09)
  monthClose: monthCloseRouter,
  // Stage 3: plant-based headcount & total salary summary + Excel download
  plantReport: plantReportRouter,
  // Pre-payroll readiness & missing employee data follow-up
  readiness: readinessRouter,
  // Variable pay & incentives: who ever received performance pay, bonus or allowances across the salary structure or monthly inputs
  variablePay: variablePayRouter,
  // who is kept out of the pay runs because their payroll is done outside HRMS (2026-12-31, its own area)
  outside: outsideRouter,
  // salaries HR held back whole: who waits, and paying them in a run of their own (2026-12-31)
  held: heldRouter,
  // stage 7: a leaver's final settlement - a run of its own
  settlements: settlementsRouter,
}
