import { ORPCError } from '@orpc/server'
import { readdir } from 'node:fs/promises'
import { env } from '#core/config/env'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { assertPasswordConfirmed } from '#core/auth/confirm'
import { isDue, retryFailedRun } from '#core/jobs/scheduler'
import { backup, drill, recoveryReady } from '#core/diagnostics/recovery'
import { verifyTransport } from '#core/mail/mailer'
import { jobs } from './master-controls.jobs.js'
import type { ActionInput, IncidentInput, QueueInput } from './master-controls.schema.js'
import { accountsService } from '#modules/accounts'
import { employeesService } from '#modules/employees'
import type { CurrentUser } from '#core/rpc/procedures'
import { runtimeStatus, storageStatus } from '#core/diagnostics/runtime'
import * as controlsRepository from './master-controls.repository.js'
import type { OrganisationInput, RunsInput } from './master-controls.schema.js'

// Error text can contain employee details or credentials. Return only a fixed diagnosis; raw errors stay server-side.
export function failureAdvice(error: string | null) {
  const text = (error ?? '').toLowerCase()
  if (/timeout|timed out|etimedout/.test(text))
    return { category: 'Timed out', next: 'Check the dependency and worker logs before retrying the owning workflow.' }
  if (/econn|connection|unreachable|enotfound|eai_again/.test(text))
    return { category: 'Connection failed', next: 'Check database or mail connectivity from the server.' }
  if (/permission|eacces|authentication|credentials/.test(text))
    return { category: 'Access refused', next: 'Check service credentials and filesystem permissions on the server.' }
  if (/worker stopped/.test(text))
    return {
      category: 'Worker interrupted',
      next: 'Check worker supervision and confirm the original operation before resuming.',
    }
  return { category: 'Job failed', next: 'Inspect server logs for this job and start time. Use its owning workflow to recover.' }
}

export async function getOverview(viewer: CurrentUser) {
  await accountsService.assertMasterControl(viewer)
  const checkedAt = new Date()
  const since = new Date(checkedAt.getTime() - 24 * 60 * 60_000)
  const started = performance.now()
  await controlsRepository.ping()
  const databaseMs = Math.round(performance.now() - started)
  const [counts, timeline, worker, mail, waiting, storage, migrations] = await Promise.all([
    controlsRepository.jobCounts(since),
    controlsRepository.jobTimeline(since),
    controlsRepository.latestRun('worker.heartbeat'),
    controlsRepository.mailCounts(),
    controlsRepository.waitingMail(),
    storageStatus(),
    controlsRepository.migrations().catch(() => null),
  ])
  const count = (status: string) => counts.find((row) => row.status === status)?._count._all ?? 0
  const pending = mail.find((row) => row.status === 'PENDING')
  const failed = mail.find((row) => row.status === 'FAILED')
  // The heartbeat is independent of job success.
  const workerRecent = Boolean(worker && checkedAt.getTime() - worker.startedAt.getTime() <= 3 * 60_000)
  return {
    maintenance: await controlsRepository.maintenance(),
    checkedAt,
    since,
    databaseMs,
    runtime: runtimeStatus(),
    storage,
    migrations,
    jobs: {
      ok: count('OK'),
      failed: count('FAILED'),
      running: count('RUNNING'),
      total: counts.reduce((n, row) => n + row._count._all, 0),
      timeline,
    },
    worker: { evidence: worker, recent: workerRecent },
    mail: {
      pending: pending?._count._all ?? 0,
      failed: failed?._count._all ?? 0,
      oldestPendingAt: pending?._min.createdAt ?? null,
      items: waiting,
    },
  }
}

export async function listRuns(viewer: CurrentUser, input: RunsInput) {
  await accountsService.assertMasterControl(viewer)
  const since = new Date(Date.now() - input.hours * 60 * 60_000)
  const result = await controlsRepository.listRuns(input, since)
  return {
    ...result,
    pageSize: 20,
    items: result.items.map(({ error, ...run }) => ({
      ...run,
      durationMs: run.finishedAt ? Math.max(0, run.finishedAt.getTime() - run.startedAt.getTime()) : null,
      failure: run.status === 'FAILED' ? failureAdvice(error) : null,
    })),
  }
}

// Master identity permits the technical workspace, not broader workforce data. Reuse the active-role board.
export async function getOrganisation(viewer: CurrentUser, input: OrganisationInput) {
  await accountsService.assertMasterControl(viewer)
  return employeesService.organisationBoard(viewer, input)
}

// The same headcount as an Excel file
export async function exportOrganisation(viewer: CurrentUser, input: OrganisationInput) {
  await accountsService.assertMasterControl(viewer)
  return employeesService.exportOrganisationBoard(viewer, input)
}

const retryable = 'accounts.removeExpiredSessions'
export async function queue(viewer: CurrentUser, input: QueueInput) {
  await accountsService.assertMasterControl(viewer)
  const [items, total] = await controlsRepository.queue(input)
  return { items, total }
}
export async function incidents(viewer: CurrentUser, input: IncidentInput) {
  await accountsService.assertMasterControl(viewer)
  const rows = await controlsRepository.failedRuns(input)
  return {
    total: rows[0]?.total ?? 0,
    items: rows.map(({ error, total, ...run }) => ({ ...run, ...failureAdvice(error), retryable: run.job === retryable })),
  }
}
export async function checkMail(viewer: CurrentUser) {
  await accountsService.assertMasterControl(viewer)
  return { status: await verifyTransport(), checkedAt: new Date() }
}
async function alignment() {
  const [recorded, entries] = await Promise.all([
    controlsRepository.appliedNames(),
    readdir('prisma/migrations', { withFileTypes: true }),
  ])
  const expected = entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
  const applied = new Set(recorded.map((row) => row.name))
  return expected.length
    ? {
        expected: expected.length,
        missing: expected.filter((name) => !applied.has(name)).length,
        extra: [...applied].filter((name) => !expected.includes(name)).length,
      }
    : null
}
export async function operations(viewer: CurrentUser) {
  await accountsService.assertMasterControl(viewer)
  const now = new Date()
  const [inventory, history, ready, release, lastBackup, lastDrill, maintenance, pending] = await Promise.all([
    Promise.all(
      jobs.map(async (job) => {
        const last = await controlsRepository.latestRun(job.name)
        const schedule = job.schedule
        const when =
          'everyMinutes' in schedule
            ? `Every ${schedule.everyMinutes} min`
            : 'dailyAt' in schedule
              ? 'Daily · ' + schedule.dailyAt
              : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][schedule.weeklyOn] + ' · ' + schedule.at
        return {
          name: job.name,
          when,
          last,
          due: isDue(schedule, last?.startedAt, now),
          overdue: isDue(schedule, last?.startedAt, new Date(now.getTime() - 120000)),
          stuck: last?.status === 'RUNNING' && now.getTime() - last.startedAt.getTime() > 1800000,
        }
      }),
    ),
    controlsRepository.history(),
    recoveryReady(),
    alignment().catch(() => null),
    controlsRepository.latest('BACKUP'),
    controlsRepository.latest('DRILL'),
    controlsRepository.maintenance(),
    controlsRepository.pending(),
  ])
  const person = await employeesService.lookupPeople(history.map((row) => row.createdById))
  const summary = (op: typeof lastBackup) => op && { id: op.id, status: op.status, at: op.updatedAt, target: op.target }
  return {
    inventory,
    release,
    maintenance,
    pending: summary(pending),
    ready,
    lastBackup: summary(lastBackup),
    lastDrill: summary(lastDrill),
    kent: { webhook: !!env.KENT_WEBHOOK_PROFILE, swipe: !!env.KENT_SWIPE_API_ID },
    history: history.map(({ createdById, result, ...op }) => ({
      ...op,
      by: person(createdById),
      result: op.action === 'BACKUP' && op.status === 'DONE' ? 'Database and files copied' : result,
    })),
  }
}

function conflict(message = 'The record changed. Refresh and check its current state.'): never {
  throw new ORPCError('CONFLICT', { message })
}
export async function act(viewer: CurrentUser, input: ActionInput) {
  await accountsService.assertMasterControl(viewer)
  assertPasswordConfirmed(viewer)
  const actor = viewer.employeeId
  const { action, reason } = input
  const target = 'id' in input ? String(input.id) : 'system'
  return prisma.$transaction(async (tx) => {
    await controlsRepository.lock(tx)
    const maintenance = await controlsRepository.maintenance(tx)
    const save = (status: string, expiresAt: Date | null = null) =>
      controlsRepository.createOperation(action, target, status, reason, expiresAt, actor, tx)
    if (input.action === 'MAINTENANCE') {
      if (maintenance) conflict()
      return save('ACTIVE', new Date(Date.now() + input.minutes * 60000))
    }
    if (input.action === 'RESUME') {
      if (maintenance?.id !== input.id) conflict()
      await controlsRepository.transition(input.id, 'ACTIVE', 'ENDED', 'Resumed', actor, tx)
      return save('DONE')
    }
    if (input.action === 'RETRY_MAIL') {
      if (maintenance) conflict('Resume service before expediting retries.')
      if (!(await controlsRepository.expedite(input.id, input.attempts, actor, tx)).count)
        conflict('Only a waiting retry with an intact payload can be brought forward.')
      return save('DUE')
    }
    if (action === 'BACKUP' || action === 'DRILL') {
      if (!(await recoveryReady())) conflict('Configure a private backup volume on the API and worker.')
      if (action === 'DRILL') {
        const source = await controlsRepository.operation(input.id, tx)
        if (source?.action !== 'BACKUP' || source.status !== 'DONE') conflict('Select a completed backup.')
      }
    } else {
      const run = await controlsRepository.runById(input.id, tx)
      if (run?.status !== 'FAILED') conflict()
      if (action === 'ACKNOWLEDGE' || action === 'RESOLVE') {
        if (await controlsRepository.latest('RESOLVE', target, tx)) conflict()
        const acknowledged = await controlsRepository.latest('ACKNOWLEDGE', target, tx)
        if ((action === 'RESOLVE') !== !!acknowledged) conflict()
        return save(action === 'RESOLVE' ? 'RESOLVED' : 'ACKNOWLEDGED')
      }
      if (
        maintenance ||
        run.job !== retryable ||
        (await controlsRepository.latestRun(run.job, tx))?.id !== run.id ||
        (await controlsRepository.latest('RETRY_JOB', target, tx))
      )
        conflict('Only the latest failed session cleanup can be retried once.')
    }
    if (await controlsRepository.pending(tx)) conflict('A worker operation is already queued or running.')
    return save('QUEUED', new Date(Date.now() + 3600000))
  })
}

// Claim once across workers. An interrupted operation is never silently re-executed.
export async function workerTick() {
  const request = await prisma.$transaction(async (tx) => {
    await controlsRepository.lock(tx)
    const row = await controlsRepository.pending(tx)
    if (!row) return null
    if (row.expiresAt && row.expiresAt <= new Date()) {
      await controlsRepository.transition(
        row.id,
        row.status,
        'FAILED',
        'Timed out. Verify server state before starting another request.',
        SYSTEM_ACTOR,
        tx,
      )
      return null
    }
    if (row.status !== 'QUEUED' || (row.action === 'RETRY_JOB' && (await controlsRepository.maintenance(tx)))) return null
    await controlsRepository.transition(row.id, 'QUEUED', 'RUNNING', 'Worker started', SYSTEM_ACTOR, tx)
    return row
  })
  if (request) {
    let result = 'Completed'
    let status = 'DONE'
    try {
      if (request.action === 'BACKUP') result = await backup(request.id)
      else if (request.action === 'DRILL') {
        const source = await controlsRepository.operation(Number(request.target))
        if (source?.action !== 'BACKUP' || source.status !== 'DONE' || !source.result) throw Error()
        await drill(source.id, source.result)
        result = 'Database restored and file checks passed'
      } else if (request.action === 'RETRY_JOB') {
        const job = jobs.find((j) => j.name === retryable)
        if (!job || !(await retryFailedRun(job, Number(request.target)))) throw Error()
        result = 'Session cleanup completed'
      } else throw Error()
    } catch {
      status = 'FAILED'
      result =
        request.action === 'RETRY_JOB'
          ? 'Retry failed, busy or superseded. Check run history.'
          : 'Check the private volume, PostgreSQL tools, permissions and snapshot integrity.'
    }
    await controlsRepository.transition(request.id, 'RUNNING', status, result, SYSTEM_ACTOR)
  }
  return !(await controlsRepository.maintenance())
}

export async function enforceMaintenance(path: readonly string[]) {
  if (
    path[0] === 'masterControl' ||
    path[0] === 'health' ||
    (path[0] === 'accounts' &&
      path.length === 2 &&
      ['login', 'logout', 'me', 'confirmPassword', 'changePassword'].includes(path[1]!))
  )
    return
  const window = await controlsRepository.maintenance()
  if (window)
    throw new ORPCError('SERVICE_UNAVAILABLE', {
      message:
        'Scheduled maintenance. Try again after ' +
        window.expiresAt!.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) +
        ' IST.',
    })
}
