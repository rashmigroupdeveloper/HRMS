import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type NewRow, type Prisma } from '#core/db/prisma'

// Database access for offer letters (and the offer number sequence) - the only file that queries those tables.

const letterSelect = {
  id: true,
  candidateId: true,
  revision: true,
  kind: true,
  letterTemplate: { select: { id: true, name: true } },
  storageKey: true,
  sha256: true,
  sentAt: true,
  sentById: true,
  emailedAt: true,
  emailedById: true,
  otpHash: true,
  otpValidUntil: true,
  otpFailedAttempts: true,
  otpSentCount: true,
  otpSentAt: true,
  response: true,
  respondedAt: true,
  responseName: true,
  responseIp: true,
  responseUserAgent: true,
  signatureStorageKey: true,
  signedStorageKey: true,
  signedSha256: true,
  declineReason: true,
} satisfies Prisma.OfferLetterSelect

export function listByCandidate(candidateId: number, db: DbClient = prisma) {
  return db.offerLetter.findMany({ where: { candidateId }, orderBy: { revision: 'desc' }, select: letterSelect })
}

// The letter with this id, or null.
export function findById(id: number, db: DbClient = prisma) {
  return db.offerLetter.findUnique({ where: { id }, select: letterSelect })
}

// The letter whose link token has this SHA-256, or null.
export function findByTokenHash(linkTokenHash: string, db: DbClient = prisma) {
  return db.offerLetter.findUnique({ where: { linkTokenHash }, select: letterSelect })
}

// The newest letter of the candidate, or null
// How many letters of this kind were sent before this one (the LOI and the full offer share the revision numbers)
export function countEarlier(candidateId: number, kind: Prisma.OfferLetterWhereInput['kind'], revision: number, db: DbClient = prisma) {
  return db.offerLetter.count({ where: { candidateId, kind, revision: { lt: revision } } })
}

export function findLatest(candidateId: number, db: DbClient = prisma) {
  return db.offerLetter.findFirst({ where: { candidateId }, orderBy: { revision: 'desc' }, select: letterSelect })
}

export function create(data: NewRow<Prisma.OfferLetterUncheckedCreateInput>, actorId: ActorId, db: DbClient = prisma) {
  return db.offerLetter.create({ data: { ...data, ...createdBy(actorId) }, select: letterSelect })
}

// Takes one try of the live code (`otpHash`) before it is compared - false when there is none left, or the code was
// replaced or used meanwhile. Counted in the database itself, so guesses sent at the same moment each count (2026-11-23:
// each read the same count and wrote count + 1). Returns the tries used, with this one.
export async function takeCodeTry(id: number, otpHash: string, maxTries: number, actorId: ActorId, db: DbClient = prisma) {
  const [row] = await db.offerLetter.updateManyAndReturn({
    where: { id, otpHash, otpFailedAttempts: { lt: maxTries } },
    data: { otpFailedAttempts: { increment: 1 }, ...updatedBy(actorId) },
    select: { otpFailedAttempts: true },
  })
  return row?.otpFailedAttempts ?? null
}

// Gives back the try a right code took (the code was known: it never counts as a wrong one)
export function giveBackCodeTry(id: number, actorId: ActorId, db: DbClient = prisma) {
  return db.offerLetter.updateMany({ where: { id, otpFailedAttempts: { gt: 0 } }, data: { otpFailedAttempts: { decrement: 1 }, ...updatedBy(actorId) } })
}

export function update(id: number, data: Prisma.OfferLetterUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.offerLetter.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: letterSelect })
}

// The colleagues copied on a letter's e-mail become exactly these (the user, 2026-12-23: a new link's CC replaces the list)
export async function replaceCcs(offerLetterId: number, employeeIds: number[], actorId: ActorId, db: DbClient = prisma) {
  await db.offerLetterCc.deleteMany({ where: { offerLetterId, employeeId: { notIn: employeeIds } } })
  await db.offerLetterCc.createMany({
    data: employeeIds.map((employeeId) => ({ offerLetterId, employeeId, ...createdBy(actorId) })),
    skipDuplicates: true,
  })
}

// The employee ids copied on this letter's e-mail
// data access: the colleagues HR chose to copy on one letter - read only to address the candidate's answer to them
export async function listCcEmployeeIds(offerLetterId: number, db: DbClient = prisma) {
  const rows = await db.offerLetterCc.findMany({ where: { offerLetterId }, orderBy: { id: 'asc' }, select: { employeeId: true } })
  return rows.map((r) => r.employeeId)
}

// Gives out the next running number of the company's offers in `year` (1, 2, 3...)
// Every letter's storage key with what its readable name is built from (scripts/rename-stored-files.ts).
// data access: a one-off script (scripts/rename-stored-files.ts) - every file
export function listStorageKeys(db: DbClient = prisma) {
  return db.offerLetter.findMany({
    orderBy: { id: 'asc' },
    select: { id: true, revision: true, storageKey: true, createdAt: true, candidate: { select: { offerNumber: true, company: { select: { code: true } } } } },
  })
}

