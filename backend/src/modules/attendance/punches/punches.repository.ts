import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma, type PunchDirection } from '#core/db/prisma'
import { scopeWhere, type DataScope } from '#core/auth/scope'

// Self-service only. The service supplies the authenticated employee's id, never a submitted code.
export function mobilePlacement(employeeId: number, db: DbClient = prisma) {
  return db.employee.findUnique({
    where: { id: employeeId },
    select: {
      employeeCode: true, status: true, dateOfJoining: true, dateOfLeaving: true,
      workLocation: { select: { id: true, name: true, timezone: true, isActive: true, latitude: true, longitude: true, radiusMeters: true } },
    },
  })
}

export function recentMobilePunch(employeeId: number, since: Date, db: DbClient = prisma) {
  return db.punch.findFirst({
    where: { employeeId, source: 'MOBILE', punchedAt: { gte: since } },
    select: { direction: true }, orderBy: { punchedAt: 'desc' },
  })
}

export function createUpload(data: { fileName: string; rowCount: number }, actorId: ActorId, db: DbClient = prisma) {
  return db.punchUpload.create({ data: { ...data, addedCount: 0, duplicateCount: 0, unmatchedCount: 0, ...createdBy(actorId) }, select: { id: true } })
}

export function finishUpload(id: number, counts: { addedCount: number; duplicateCount: number; unmatchedCount: number }, actorId: ActorId, db: DbClient = prisma) {
  return db.punchUpload.update({ where: { id }, data: { ...counts, ...updatedBy(actorId) }, select: { id: true } })
}

// Adds punches; the same code + time already kept is skipped. Returns how many were added.
export async function addPunches(rows: Omit<Prisma.PunchCreateManyInput, 'createdById' | 'updatedById'>[], actorId: ActorId, db: DbClient = prisma) {
  let added = 0
  for (let i = 0; i < rows.length; i += 2000) {
    const result = await db.punch.createMany({ data: rows.slice(i, i + 2000).map((r) => ({ ...r, ...createdBy(actorId) })), skipDuplicates: true })
    added += result.count
  }
  return added
}

// data access: group operators see ingestion history; scoped operators see only files they supplied, not other companies' filenames/counts.
export function listUploads(take: number, createdById: number | null, db: DbClient = prisma) {
  return db.punchUpload.findMany({
    where: createdById === null ? {} : { createdById },
    orderBy: { id: 'desc' },
    take,
    select: { id: true, fileName: true, rowCount: true, addedCount: true, duplicateCount: true, unmatchedCount: true, createdAt: true, createdById: true },
  })
}

// The codes that matched no employee: how many punches each, the first and the last
// data access: unplaced machine codes have no trusted company; service requires group-wide Attendance setup View.
export async function listUnmatched(db: DbClient = prisma) {
  const rows = await db.punch.groupBy({ by: ['employeeCode'], where: { employeeId: null }, _count: { _all: true }, _min: { punchedAt: true }, _max: { punchedAt: true }, orderBy: { employeeCode: 'asc' } })
  return rows.map((r) => ({ code: r.employeeCode, punches: r._count._all, first: r._min.punchedAt, last: r._max.punchedAt }))
}

// Gives every unmatched punch of a code to an employee; returns their times
export async function linkCode(code: string, employeeId: number, actorId: ActorId, db: DbClient = prisma) {
  const punches = await db.punch.findMany({ where: { employeeCode: code, employeeId: null }, select: { punchedAt: true } })
  await db.punch.updateMany({ where: { employeeCode: code, employeeId: null }, data: { employeeId, ...updatedBy(actorId) } })
  return punches.map((p) => p.punchedAt)
}

// data access: uniqueness/conflict check limited to codes provided in the file after the service's per-row scope gate; never returned directly.
export async function findExisting(keys: { employeeCode: string; employeeId: number | null; punchedAt: Date }[], db: DbClient = prisma) {
  const found = new Map<number, { employeeCode: string; employeeId: number | null; punchedAt: Date; direction: PunchDirection | null; device: string | null }>()
  // Exact keys, in bounded batches: a wide date range must not load years of unrelated history or exceed bind limits.
  for (let i = 0; i < keys.length; i += 500) {
    const rows = await db.punch.findMany({
      where: { OR: keys.slice(i, i + 500).map(r => ({ punchedAt: r.punchedAt, OR: [{ employeeCode: r.employeeCode }, ...(r.employeeId === null ? [] : [{ employeeId: r.employeeId }])] })) },
      select: { id: true, employeeCode: true, employeeId: true, punchedAt: true, direction: true, device: true },
    })
    for (const { id, ...r } of rows) found.set(id, r)
  }
  return [...found.values()]
}

// Serialize file commits/linking so conflicting duplicate evidence cannot race with another import.
export async function holdImport(db: DbClient) {
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('attendance-raw-import'))::text AS locked`
}

export function findUpload(id: number, db: DbClient = prisma) {
  return db.punchUpload.findUnique({ where: { id }, select: { id: true, createdById: true } })
}

export function listUploadPunches(uploadId: number, scope: DataScope, db: DbClient = prisma) {
  return db.punch.findMany({ where: { uploadId, employee: { is: scopeWhere(scope) } }, select: { employeeId: true, punchedAt: true } })
}

// data access: authorization-only count after own-source/group upload access; never returned. Refuse partial-scope recalculation.
export function countUploadMatched(uploadId: number, db: DbClient = prisma) {
  return db.punch.count({ where: { uploadId, employeeId: { not: null } } })
}

export function countUnmatched(db: DbClient = prisma) {
  return db.punch.count({ where: { employeeId: null } })
}
