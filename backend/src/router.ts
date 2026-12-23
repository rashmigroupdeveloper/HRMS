import { travelBudgetsRouter } from '#modules/travel-budgets'
import { guestHousesRouter } from '#modules/guest-houses'
import { canteenRouter } from '#modules/canteen'
import { assetsRouter } from '#modules/assets'
import { overtimeRouter } from '#modules/overtime'
import { loansRouter } from '#modules/loans'
import { probationReviewsRouter } from '#modules/probation-reviews'
import { separationsRouter } from '#modules/separations'
import { masterControlsRouter } from '#modules/master-controls'
import { dailyMovementReportsRouter } from '#modules/daily-movement-reports'
import { payrollRouter } from '#modules/payroll'
import { accountsRouter } from '#modules/accounts'
import { announcementsRouter } from '#modules/announcements'
import { approvalsRouter } from '#modules/approvals'
import { attendanceRouter } from '#modules/attendance'
import { leaveRouter } from '#modules/leave'
import { candidatesRouter } from '#modules/candidates'
import { changeHistoryRouter } from '#modules/change-history'
import { employeeLettersRouter } from '#modules/employee-letters'
import { employeesRouter, profileRequestsService } from '#modules/employees'
import { healthRouter } from '#modules/health'
import { jobChangesRouter } from '#modules/job-changes'
import { joiningTasksRouter } from '#modules/joining-tasks'
import { letterTemplatesRouter } from '#modules/letter-templates'
import { currencyRouter } from '#modules/currency'
import { mailSettingsRouter } from '#modules/mail-settings'
import { organizationRouter } from '#modules/organization'

profileRequestsService.ensureFeatureRegistered()

// The whole API. Every module's router is added here.
// The frontend imports the *type* of this object, so it always knows every input and output.
export const router = {
  travelBudgets: travelBudgetsRouter,
  canteen: canteenRouter,
  guestHouses: guestHousesRouter,
  assets: assetsRouter,
  masterControl: masterControlsRouter,
  health: healthRouter,
  overtime: overtimeRouter,
  loans: loansRouter,
  probationReviews: probationReviewsRouter,
  separations: separationsRouter,
  accounts: accountsRouter,
  announcements: announcementsRouter,
  mailSettings: mailSettingsRouter,
  payroll: payrollRouter,
  dailyMovementReports: dailyMovementReportsRouter,
  organization: organizationRouter,
  currency: currencyRouter,
  employees: employeesRouter,
  candidates: candidatesRouter,
  letterTemplates: letterTemplatesRouter,
  changeHistory: changeHistoryRouter,
  employeeLetters: employeeLettersRouter,
  joiningTasks: joiningTasksRouter,
  attendance: attendanceRouter,
  leave: leaveRouter,
  approvals: approvalsRouter,
  jobChanges: jobChangesRouter,
}

export type AppRouter = typeof router
