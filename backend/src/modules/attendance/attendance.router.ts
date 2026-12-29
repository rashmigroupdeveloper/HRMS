import { reportsRouter } from './reports/reports.router.js'
import { exportSetupInput } from './shifts/shifts.schema.js'
import { accessProcedure, authedProcedure } from '#core/rpc/procedures'
import * as attendanceService from './attendance.service.js'
import { daysRouter } from './days/days.router.js'
import { exemptionsRouter } from './exemptions/exemptions.router.js'
import { geofencingRouter } from './geofencing/geofencing.router.js'
import { holidayCategoriesRouter } from './holiday-categories/holiday-categories.router.js'
import { holidayListsRouter } from './holiday-lists/holiday-lists.router.js'
import { holidaysRouter } from './holidays/holidays.router.js'
import { locksRouter } from './locks/locks.router.js'
import { policiesRouter } from './policies/policies.router.js'
import { punchesRouter } from './punches/punches.router.js'
import { recalculationsRouter } from './recalculations/recalculations.router.js'
import { regularizationPoliciesRouter } from './regularization-policies/regularization-policies.router.js'
import { regularizationsRouter } from './regularizations/regularizations.router.js'
import { rostersRouter } from './rosters/rosters.router.js'
import { shiftChangesRouter } from './shift-changes/shift-changes.router.js'
import { shiftsRouter } from './shifts/shifts.router.js'
import { trackingRouter } from './tracking/tracking.router.js'

// attendance.* (2026-11-16): one's own attendance for everyone; a manager's reporting tree; the "Attendance" area for
// everyone's (View) and the setup, corrections and HR's approvals (Edit).
export const attendanceRouter = {
  exportSetup: accessProcedure('ATTENDANCE_SETUP','READ').input(exportSetupInput).handler(({input,context})=>attendanceService.exportSetup(context.user,input)),
  // the viewer's today, team size, what waits for them, what they may do
  overview: authedProcedure.handler(({ context }) => attendanceService.getOverview(context.user)),
  days: daysRouter,
  reports: reportsRouter,
  shifts: shiftsRouter,
  // "attendance not tracked": who counts present without punches (2026-11-27)
  exemptions: exemptionsRouter,
  // how people punch from their phone, by work location or employee (2026-12-29)
  geofencing: geofencingRouter,
  // tracked duty: the punches and the route of employees whose punch type is TRACKED (2026-12-29)
  tracking: trackingRouter,
  policies: policiesRouter,
  // the attendance month lock (2026-11-22)
  locks: locksRouter,
  holidays: holidaysRouter,
  // named holiday lists with the plants' defaults, and HR's holiday categories (2026-11-24)
  holidayLists: holidayListsRouter,
  holidayCategories: holidayCategoriesRouter,
  punches: punchesRouter,
  // days worked out again in the background, and retrying a failed run (2026-12-15)
  recalculations: recalculationsRouter,
  rosters: rostersRouter,
  shiftChanges: shiftChangesRouter,
  // missed-punch regularizations and on-duty requests (2026-11-22)
  regularizations: regularizationsRouter,
  // when a day may be regularized or asked on duty - one policy per shift (2026-12-11)
  regularizationPolicies: regularizationPoliciesRouter,
}
