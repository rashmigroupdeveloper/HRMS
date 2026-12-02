import type { Job } from '#core/jobs/scheduler'
import * as service from './separations.service.js'
export const separationsJobs: Job[] = [{ name: 'separations.closeDueAccess', schedule: { everyMinutes: 5 }, run: () => service.closeDueAccess() }]
