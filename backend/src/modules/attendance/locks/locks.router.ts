import { accessProcedure } from '#core/rpc/procedures'
import { cycleStartInput, monthLockInput, unlockMonthInput, yearInput } from './locks.schema.js'
import * as locksService from './locks.service.js'

// attendance.locks.* (2026-11-22) - the attendance month lock, one for the whole group. Since 2026-12-17 (the user) a
// payroll step with its own area, Payroll month lock, for all companies (checked in the service): View reads the months
// and the checklist, Edit locks and opens again. The month's start day stays Attendance setup Edit for all companies.
const viewProcedure = accessProcedure('PAYROLL_MONTH_LOCK', 'READ')
const lockProcedure = accessProcedure('PAYROLL_MONTH_LOCK', 'WRITE')

export const locksRouter = {
  months: viewProcedure.input(yearInput).handler(({ input, context }) => locksService.listMonths(context.user, input.year)),
  checklist: viewProcedure.input(monthLockInput).handler(({ input, context }) => locksService.getChecklist(context.user, input)),
  export: viewProcedure.input(yearInput).handler(({ input, context }) => locksService.exportMonths(context.user, input.year)),
  lock: lockProcedure.input(monthLockInput).handler(({ input, context }) => locksService.lockMonth(context.user, input)),
  unlock: lockProcedure.input(unlockMonthInput).handler(({ input, context }) => locksService.unlockMonth(context.user, input)),
  setCycleStart: accessProcedure('ATTENDANCE_SETUP', 'WRITE').input(cycleStartInput).handler(({ input, context }) => locksService.setCycleStart(context.user, input)),
}
