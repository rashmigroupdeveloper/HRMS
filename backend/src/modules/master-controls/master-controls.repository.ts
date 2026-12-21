import { createdBy, updatedBy, prisma, type DbClient } from '#core/db/prisma'
import type { QueueInput, IncidentInput, RunsInput } from './master-controls.schema.js'

// Operational records only. The service authorizes the pinned developer account before any of these reads.
export async function ping(db: DbClient = prisma) {
  await db.$queryRaw`SELECT 1`
}

export function jobCounts(since: Date, db: DbClient = prisma) {
  return db.jobRun.groupBy({
    by: ['status'],
    where: { job: { not: 'worker.heartbeat' }, startedAt: { gte: since } },
    _count: { _all: true },
  })
}

// Exact hourly bins; no limit that could make chart totals disagree with the headline.
export function jobTimeline(since: Date, db: DbClient = prisma) {
  return db.$queryRaw<{ hour: Date; status: string; count: number }[]>`
    SELECT date_trunc('hour', started_at) AS hour, status::text AS status, count(*)::int AS count
    FROM job_runs WHERE job <> 'worker.heartbeat' AND started_at >= ${since}
    GROUP BY 1, 2 ORDER BY 1`
}

// No recipients, subjects, bodies, attachments, reset codes or tokens are selected.
export function waitingMail(db: DbClient = prisma) {
  return db.mailRetry.findMany({
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: 12,
    select: { id: true, status: true, attempts: true, createdAt: true, nextAttemptAt: true },
  })
}

// Migration metadata only; never executes a migration from a web request.
export async function migrations(db: DbClient = prisma) {
  const rows = await db.$queryRaw<{ applied: number; unresolved: number; latest: Date | null }[]>`
    SELECT count(*) FILTER (WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL)::int AS applied,
      count(*) FILTER (WHERE finished_at IS NULL AND rolled_back_at IS NULL)::int AS unresolved,
      max(finished_at) FILTER (WHERE rolled_back_at IS NULL) AS latest FROM _prisma_migrations`
  return rows[0] ?? { applied: 0, unresolved: 0, latest: null }
}

export async function listRuns(input: RunsInput, since: Date, db: DbClient = prisma) {
  const where = {
    NOT: { job: 'worker.heartbeat' },
    startedAt: { gte: since },
    ...(input.status !== 'ALL' && { status: input.status }),
    ...(input.search && { job: { contains: input.search, mode: 'insensitive' as const } }),
  }
  const [items, total] = await Promise.all([
    db.jobRun.findMany({
      where,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      skip: (input.page - 1) * 20,
      take: 20,
      select: { id: true, job: true, status: true, startedAt: true, finishedAt: true, error: true },
    }),
    db.jobRun.count({ where }),
  ])
  return { items, total }
}

const operationSelect = {
  id: true,
  action: true,
  target: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  expiresAt: true,
  result: true,
  reason: true,
  createdById: true,
} as const
export function history(db: DbClient = prisma) {
  return db.masterOperation.findMany({ orderBy: { id: 'desc' }, take: 30, select: operationSelect })
}
export function latest(action: string, target?: string, db: DbClient = prisma) {
  return db.masterOperation.findFirst({ where: { action, target }, orderBy: { id: 'desc' }, select: operationSelect })
}
export function maintenance(db: DbClient = prisma) {
  return db.masterOperation.findFirst({
    where: { action: 'MAINTENANCE', status: 'ACTIVE', expiresAt: { gt: new Date() } },
    orderBy: { id: 'desc' },
    select: { id: true, expiresAt: true },
  })
}
export function operation(id: number, db: DbClient = prisma) {
  return db.masterOperation.findUnique({ where: { id }, select: operationSelect })
}
export function pending(db: DbClient = prisma) {
  return db.masterOperation.findFirst({
    where: { status: { in: ['QUEUED', 'RUNNING'] } },
    orderBy: { id: 'asc' },
    select: operationSelect,
  })
}
export async function lock(db: DbClient) {
  await db.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('master-control:operations'))`
}
export function createOperation(
  action: string,
  target: string,
  status: string,
  reason: string,
  expiresAt: Date | null,
  actorId: number,
  db: DbClient = prisma,
) {
  return db.masterOperation.create({
    data: { action, target, status, reason, expiresAt, ...createdBy(actorId) },
    select: { id: true, status: true },
  })
}
export function transition(id: number, expected: string, status: string, result: string, actorId: number, db: DbClient = prisma) {
  return db.masterOperation.updateMany({ where: { id, status: expected }, data: { status, result, ...updatedBy(actorId) } })
}
export function queue(input: QueueInput, db: DbClient = prisma) {
  const where = input.status === 'ALL' ? {} : { status: input.status }
  return Promise.all([
    db.mailRetry.findMany({
      where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: 12,
      skip: (input.page - 1) * 12,
      select: { id: true, status: true, attempts: true, nextAttemptAt: true, createdAt: true },
    }),
    db.mailRetry.count({ where }),
  ])
}
export function expedite(id: number, attempts: number, actorId: number, db: DbClient = prisma) {
  const now = new Date()
  return db.mailRetry.updateMany({
    where: { id, status: 'PENDING', attempts, nextAttemptAt: { gt: now }, messageEncrypted: { not: null } },
    data: { nextAttemptAt: now, ...updatedBy(actorId) },
  })
}
export function runById(id: number, db: DbClient = prisma) {
  return db.jobRun.findUnique({ where: { id }, select: { id: true, job: true, status: true, startedAt: true } })
}
export function latestRun(job: string, db: DbClient = prisma) {
  return db.jobRun.findFirst({
    where: { job, startedAt: { lte: new Date() } },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    select: { id: true, startedAt: true, finishedAt: true, status: true },
  })
}
export function failedRuns(input: IncidentInput, db: DbClient = prisma) {
  return db.$queryRaw<
    { id: number; job: string; startedAt: Date; error: string | null; state: string; reason: string | null; total: number }[]
  >`
 SELECT r.id,r.job,r.started_at AS "startedAt",r.error,COALESCE(m.status,'OPEN') AS state,m.reason,count(*) OVER()::int AS total
 FROM job_runs r LEFT JOIN LATERAL (
 SELECT status,reason FROM master_operations WHERE action IN ('ACKNOWLEDGE','RESOLVE') AND target=r.id::text ORDER BY id DESC LIMIT 1
 ) m ON true WHERE r.status='FAILED' AND (${input.state}='ALL' OR COALESCE(m.status,'OPEN')=${input.state})
 ORDER BY r.started_at DESC,r.id DESC LIMIT 15 OFFSET ${(input.page - 1) * 15}`
}
export function appliedNames(db: DbClient = prisma) {
  return db.$queryRaw<
    { name: string }[]
  >`SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`
}
export function mailCounts(db: DbClient = prisma) {
  return db.mailRetry.groupBy({ by: ['status'], _count: { _all: true }, _min: { createdAt: true } })
}
