// Register resignation and family/nominee change handlers for approval retries/time limits in this process.
import '#modules/approvals'
import '#modules/attendance'
import '#modules/job-changes'
import '#modules/separations'
import { profileRequestsService } from '#modules/employees'
// Runs before every test file (vitest setupFiles): loads the leave module, as the API and the worker do (src/router.ts,
// src/worker.ts) - attendance's day calculation asks it for everyone's leave and refuses to work without it (2026-11-22);
// changing holidays asks it to check the leave taking on-application holidays (2026-11-24).
import '#modules/leave'

profileRequestsService.ensureFeatureRegistered()
