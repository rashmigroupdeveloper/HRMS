import '#modules/travel-budgets'
import { profileRequestsService } from '#modules/employees'
import { prisma } from '#core/db/prisma'
import { startScheduler } from '#core/jobs/scheduler'
import { masterControlsJobs as jobs, masterControlsService } from '#modules/master-controls'

profileRequestsService.ensureFeatureRegistered()

// The background worker (phase 5, 2026-11-16): runs every module's scheduled jobs (<module>.jobs.ts). A process of its
// own next to the API (npm run worker); a second worker is harmless - each job runs once at a time.
const stop = await startScheduler(jobs, masterControlsService.workerTick)
console.log(`Worker ready - ${jobs.length} jobs: ${jobs.map((j) => j.name).join(', ')}`)

async function shutdown(signal: string) {
  console.log(`${signal} received, stopping the worker...`)
  stop()
  await prisma.$disconnect()
  process.exit(0)
}

process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
