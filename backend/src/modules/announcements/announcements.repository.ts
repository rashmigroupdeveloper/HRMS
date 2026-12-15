import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'

// Data access layer of announcements: the only place with Prisma queries. Announcements are not people's records - who
// may see or change one is worked out in the service from its audience rows (CLAUDE.md section 8, rule 6).

export type AudienceRow = { companyId: number | null; plantId: number | null; departmentId: number | null }
// A place someone belongs to (employeesService.workPlacesOf): a cost centre without a plant gives plantId null
export type Place = { companyId: number; plantId: number | null; departmentId: number | null }

const announcementSelect = {
  id: true,
  title: true,
  body: true,
  showFrom: true,
  showUntil: true,
  withdrawnAt: true,
  withdrawnById: true,
  createdAt: true,
  createdById: true,
  updatedAt: true,
  audience: {
    select: {
      companyId: true,
      plantId: true,
      departmentId: true,
      company: { select: { code: true, name: true } },
      plant: { select: { plantCode: true, name: true } },
      department: { select: { name: true } },
    },
    orderBy: { id: 'asc' },
  },
  files: { select: { id: true, fileName: true, mimeType: true, sizeBytes: true }, orderBy: { id: 'asc' } },
} satisfies Prisma.AnnouncementSelect

// The announcements a reader sees: not withdrawn, started by `today`, and not ended before `endedSince` - addressed to one
// of their places. A row fits a place when each of its levels is "all" or the place's own.
function readerWhere(places: Place[], today: Date, endedSince: Date): Prisma.AnnouncementWhereInput {
  return {
    AND: [
      { withdrawnAt: null },
      { showFrom: { lte: today } },
      { OR: [{ showUntil: null }, { showUntil: { gte: endedSince } }] },
      {
        audience: {
          some: {
            OR: places.map((place) => ({
              AND: [
                { OR: [{ companyId: null }, { companyId: place.companyId }] },
                { OR: [{ plantId: null }, ...(place.plantId === null ? [] : [{ plantId: place.plantId }])] },
                { OR: [{ departmentId: null }, ...(place.departmentId === null ? [] : [{ departmentId: place.departmentId }])] },
              ],
            })),
          },
        },
      },
    ],
  }
}

// data access: announcements are not people's records - the service keeps those whose whole audience the viewer's
// Announcements View covers
export function list(db: DbClient = prisma) {
  return db.announcement.findMany({ select: announcementSelect, orderBy: [{ showFrom: 'desc' }, { id: 'desc' }] })
}

// data access: the logged-in reader's own announcements - the service passes their own places
export function listForReader(places: Place[], today: Date, endedSince: Date, db: DbClient = prisma) {
  if (!places.length) return Promise.resolve([])
  return db.announcement.findMany({ where: readerWhere(places, today, endedSince), select: announcementSelect, orderBy: [{ showFrom: 'desc' }, { id: 'desc' }] })
}

// Whether this announcement is one the reader sees (listForReader's rule) - for opening its files
export async function isForReader(id: number, places: Place[], today: Date, endedSince: Date, db: DbClient = prisma) {
  if (!places.length) return false
  const found = await db.announcement.findFirst({ where: { AND: [{ id }, readerWhere(places, today, endedSince)] }, select: { id: true } })
  return found !== null
}

export function findById(id: number, db: DbClient = prisma) {
  return db.announcement.findUnique({ where: { id }, select: announcementSelect })
}

type Fields = { title: string; body: string; showFrom: Date; showUntil: Date | null }

export function create(data: Fields & { audience: AudienceRow[] }, actorId: ActorId, db: DbClient = prisma) {
  const { audience, ...fields } = data
  return db.announcement.create({
    data: { ...fields, ...createdBy(actorId), audience: { create: audience.map((row) => ({ ...row, ...createdBy(actorId) })) } },
    select: { id: true, updatedAt: true },
  })
}

// Changes it only while it is as the form opened it (`expectedUpdatedAt`) and not withdrawn - count 0 otherwise
export function update(id: number, expectedUpdatedAt: Date, data: Fields, actorId: ActorId, db: DbClient = prisma) {
  return db.announcement.updateMany({ where: { id, updatedAt: expectedUpdatedAt, withdrawnAt: null }, data: { ...data, ...updatedBy(actorId) } })
}

export async function replaceAudience(id: number, audience: AudienceRow[], actorId: ActorId, db: DbClient = prisma) {
  await db.announcementAudience.deleteMany({ where: { announcementId: id } })
  await db.announcementAudience.createMany({ data: audience.map((row) => ({ ...row, announcementId: id, ...createdBy(actorId) })) })
}

export function withdraw(id: number, expectedUpdatedAt: Date, actorId: ActorId, db: DbClient = prisma) {
  return db.announcement.updateMany({
    where: { id, updatedAt: expectedUpdatedAt, withdrawnAt: null },
    data: { withdrawnAt: new Date(), withdrawnById: actorId, ...updatedBy(actorId) },
  })
}

// Read again after a change, for its new version
export function findVersion(id: number, db: DbClient = prisma) {
  return db.announcement.findUnique({ where: { id }, select: { id: true, updatedAt: true } })
}

// --- files ---

export function findFile(id: number, db: DbClient = prisma) {
  return db.announcementFile.findUnique({ where: { id }, select: { id: true, announcementId: true, storageKey: true, fileName: true, mimeType: true } })
}

export function countFiles(announcementId: number, db: DbClient = prisma) {
  return db.announcementFile.count({ where: { announcementId } })
}

export function createFile(
  data: { announcementId: number; storageKey: string; fileName: string; mimeType: string; sizeBytes: number },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.announcementFile.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function deleteFile(id: number, db: DbClient = prisma) {
  return db.announcementFile.delete({ where: { id }, select: { id: true } })
}
