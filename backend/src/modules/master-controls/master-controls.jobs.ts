import { probationReviewsJobs } from '#modules/probation-reviews'
// Register resignation and family/nominee change handlers for approval retries/time limits in this process.
import { separationsJobs } from '#modules/separations'
import { mailJobs } from '#core/mail/mailer'
import { accountsJobs } from '#modules/accounts'
import { approvalsJobs } from '#modules/approvals'
import { attendanceJobs } from '#modules/attendance'
import { candidatesJobs } from '#modules/candidates'
import { jobChangesJobs } from '#modules/job-changes'
import { joiningTasksJobs } from '#modules/joining-tasks'
import { leaveJobs } from '#modules/leave'
// (loading it also registers its approval handler - a pay run's approval time limits run here)
import { payrollJobs } from '#modules/payroll'

// Both the scheduler and the operator inventory use this exact registration list.
export const jobs = [
  ...separationsJobs,
  ...probationReviewsJobs,
  ...mailJobs,
  ...accountsJobs,
  ...candidatesJobs,
  ...joiningTasksJobs,
  ...attendanceJobs,
  ...leaveJobs,
  ...approvalsJobs,
  ...jobChangesJobs,
  ...payrollJobs,
]
