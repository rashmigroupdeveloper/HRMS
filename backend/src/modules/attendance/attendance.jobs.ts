import type { Job } from '#core/jobs/scheduler'
import * as attendanceService from './attendance.service.js'

// The attendance module's scheduled jobs (registered in src/worker.ts; IST wall clock)
export const attendanceJobs: Job[] = [
  {
    // at 04:00 IST: yesterday (plus any missed open days across worker downtime) settles for everyone — working day with no punch = absent
    name: 'attendance.closeYesterday',
    schedule: { dailyAt: '04:00' },
    run: () => attendanceService.closeYesterday(),
  },
  {
    // every 2 hours: refresh intraday punch/leave/correction data while keeping today "Not in yet" and respecting 04:00 IST cutoff for yesterday
    name: 'attendance.refreshOpenDays',
    schedule: { everyMinutes: 120 },
    run: () => attendanceService.refreshOpenDays(),
  },
  {
    // every minute: days waiting to be worked out again after a change to shifts, patterns, policies, schedules,
    // rosters or a punch file (2026-12-15) - at most a few minutes a run, the rest next minute
    name: 'attendance.runRecalculations',
    schedule: { everyMinutes: 1 },
    run: () => attendanceService.runRecalculations(),
  },
]
