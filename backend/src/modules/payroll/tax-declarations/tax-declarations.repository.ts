import { prisma, createdBy, updatedBy, type ActorId, type DbClient, type TaxRegime, type TaxReviewStatus } from '#core/db/prisma'
import { scopeWhere, type DataScope } from '#core/auth/scope'

// Database access for the tax year (payroll stage 7, part 1): the regime choice period of a tax year (a setting of the
// group), and people's records - each employee's regime of a tax year and what they declared. Lists take a DataScope.

// --- The regime choice period (one row a tax year, for the whole group) ---

const settingSelect = { taxYearFrom: true, regimeChoiceFrom: true, regimeChoiceTo: true, joinerChoiceDays: true, proofFrom: true, proofTo: true, updatedAt: true, updatedById: true } as const

export function findSetting(taxYearFrom: Date, db: DbClient = prisma) {
  return db.taxYearSetting.findUnique({ where: { taxYearFrom }, select: settingSelect })
}

// (the proof period left out = it stays as it is)
export function saveSetting(taxYearFrom: Date, data: { regimeChoiceFrom: Date; regimeChoiceTo: Date; joinerChoiceDays: number; proofFrom?: Date | null; proofTo?: Date | null }, actorId: ActorId, db: DbClient = prisma) {
  return db.taxYearSetting.upsert({ where: { taxYearFrom }, create: { taxYearFrom, ...data, ...createdBy(actorId) }, update: { ...data, ...updatedBy(actorId) }, select: settingSelect })
}

// --- One employee's regime and declaration of a tax year (the service checked whose it is first) ---

const regimeSelect = { regime: true, note: true, createdById: true, updatedAt: true, updatedById: true } as const
// HR's review of a line and the proof files attached to it (part 2)
const reviewSelect = {
  reviewStatus: true,
  acceptedAmount: true,
  reviewNote: true,
  reviewedAt: true,
  reviewedById: true,
  proofs: { orderBy: { id: 'asc' }, select: { id: true, fileName: true, mimeType: true, sizeBytes: true, sha256: true, confirmedChecklist: true } },
} as const
// (the answers to the head's details - the user, 2026-12-22)
const claimSelect = { id: true, headId: true, description: true, amount: true, details: { orderBy: { fieldId: 'asc' }, select: { id: true, fieldId: true, value: true } }, ...reviewSelect } as const
// (never the encrypted PAN - only its last 4 characters)
const rentSelect = { id: true, headId: true, fromMonth: true, toMonth: true, monthlyRent: true, inListedCity: true, landlordName: true, landlordAddress: true, landlordPanLast4: true, ...reviewSelect } as const
// a line changed after its review is to be reviewed again
const NOT_REVIEWED = { reviewStatus: 'PENDING' as const, acceptedAmount: null, reviewNote: null, reviewedAt: null, reviewedById: null }
export type Review = { reviewStatus: TaxReviewStatus; acceptedAmount: number | null; reviewNote: string | null; reviewedAt: Date | null; reviewedById: number | null }

export function findRegime(employeeId: number, taxYearFrom: Date, db: DbClient = prisma) {
  return db.taxRegimeChoice.findUnique({ where: { employeeId_taxYearFrom: { employeeId, taxYearFrom } }, select: regimeSelect })
}

export function saveRegime(employeeId: number, taxYearFrom: Date, regime: TaxRegime, note: string | null, actorId: ActorId, db: DbClient = prisma) {
  return db.taxRegimeChoice.upsert({
    where: { employeeId_taxYearFrom: { employeeId, taxYearFrom } },
    create: { employeeId, taxYearFrom, regime, note, ...createdBy(actorId) },
    update: { regime, note, ...updatedBy(actorId) },
    select: regimeSelect,
  })
}

export function listClaims(employeeId: number, taxYearFrom: Date, db: DbClient = prisma) {
  return db.taxClaim.findMany({ where: { employeeId, taxYearFrom }, orderBy: { id: 'asc' }, select: claimSelect })
}

export function createClaim(data: { employeeId: number; taxYearFrom: Date; headId: number; description: string; amount: number }, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaim.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

// (`again`: what the review looked at changed - the line is to be reviewed again)
export function updateClaim(id: number, data: { headId: number; description: string; amount: number }, again: boolean, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaim.update({ where: { id }, data: { ...data, ...(again && NOT_REVIEWED), ...updatedBy(actorId) }, select: { id: true } })
}

// The answers of a line to its head's details (the user, 2026-12-22) - the service worked out which change
export function createDetail(claimId: number, fieldId: number, value: string, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaimDetail.create({ data: { claimId, fieldId, value, ...createdBy(actorId) }, select: { id: true } })
}
export function updateDetail(id: number, value: string, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaimDetail.update({ where: { id }, data: { value, ...updatedBy(actorId) }, select: { id: true } })
}
export function deleteDetail(id: number, db: DbClient = prisma) {
  return db.taxClaimDetail.delete({ where: { id }, select: { id: true } })
}

// The verification of a declaration (the user, 2026-12-22): the last save's time and who made it
export function findVerification(employeeId: number, taxYearFrom: Date, db: DbClient = prisma) {
  return db.taxDeclarationVerification.findUnique({ where: { employeeId_taxYearFrom: { employeeId, taxYearFrom } }, select: { verifiedAt: true, verifiedById: true } })
}
export function saveVerification(employeeId: number, taxYearFrom: Date, actorId: ActorId, db: DbClient = prisma) {
  const verified = { verifiedAt: new Date(), verifiedById: actorId }
  return db.taxDeclarationVerification.upsert({
    where: { employeeId_taxYearFrom: { employeeId, taxYearFrom } },
    create: { employeeId, taxYearFrom, ...verified, ...createdBy(actorId) },
    update: { ...verified, ...updatedBy(actorId) },
    select: { id: true },
  })
}

export function reviewClaim(id: number, review: Review, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaim.update({ where: { id }, data: { ...review, ...updatedBy(actorId) }, select: { id: true } })
}

export function deleteClaim(id: number, db: DbClient = prisma) {
  return db.taxClaim.delete({ where: { id }, select: { id: true } })
}

export function listRents(employeeId: number, taxYearFrom: Date, db: DbClient = prisma) {
  return db.taxRentClaim.findMany({ where: { employeeId, taxYearFrom }, orderBy: { fromMonth: 'asc' }, select: rentSelect })
}

type RentData = { fromMonth: Date; toMonth: Date; monthlyRent: number; inListedCity: boolean; landlordName: string; landlordAddress: string }
type PanData = { landlordPanEncrypted: string | null; landlordPanLast4: string | null }

export function createRent(data: RentData & PanData & { employeeId: number; taxYearFrom: Date; headId: number }, actorId: ActorId, db: DbClient = prisma) {
  return db.taxRentClaim.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

// (`pan` left out = the saved PAN stays; `again`: what the review looked at changed)
export function updateRent(id: number, data: RentData & { headId: number }, pan: PanData | undefined, again: boolean, actorId: ActorId, db: DbClient = prisma) {
  return db.taxRentClaim.update({ where: { id }, data: { ...data, ...pan, ...(again && NOT_REVIEWED), ...updatedBy(actorId) }, select: { id: true } })
}

export function reviewRent(id: number, review: Review, actorId: ActorId, db: DbClient = prisma) {
  return db.taxRentClaim.update({ where: { id }, data: { ...review, ...updatedBy(actorId) }, select: { id: true } })
}

// --- Proof files (part 2) - the service checked whose line it is first ---

// One line with whose it is, its review and how many proofs it has (to attach a proof to it)
// (with its head's proof checklist - the user, 2026-12-22)
const lineSelect = { employeeId: true, taxYearFrom: true, reviewStatus: true, head: { select: { proofChecklist: true } }, _count: { select: { proofs: true } } } as const
export async function findClaim(id: number, db: DbClient = prisma) {
  const row = await db.taxClaim.findUnique({ where: { id }, select: lineSelect })
  return row && { employeeId: row.employeeId, taxYearFrom: row.taxYearFrom, reviewStatus: row.reviewStatus, proofs: row._count.proofs, checklist: row.head.proofChecklist }
}
export async function findRent(id: number, db: DbClient = prisma) {
  const row = await db.taxRentClaim.findUnique({ where: { id }, select: lineSelect })
  return row && { employeeId: row.employeeId, taxYearFrom: row.taxYearFrom, reviewStatus: row.reviewStatus, proofs: row._count.proofs, checklist: row.head.proofChecklist }
}

const proofSelect = { id: true, employeeId: true, taxYearFrom: true, claimId: true, rentClaimId: true, storageKey: true, fileName: true, mimeType: true, sizeBytes: true, claim: { select: { reviewStatus: true } }, rentClaim: { select: { reviewStatus: true } } } as const

export function createProof(
  data: { employeeId: number; taxYearFrom: Date; claimId: number | null; rentClaimId: number | null; storageKey: string; fileName: string; mimeType: string; sizeBytes: number; sha256: string; confirmedChecklist: string[] },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.taxProof.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

// The proofs with the same file (the same SHA-256) as these - to flag a file attached to two lines or by two employees
// (the user, 2026-12-22)
// data access: every employee on purpose - the service shows only how many lines of the same employee and how many other
// employees have the file, never who they are; it found the employee in the viewer's scope (or the viewer's own) first
export function listSameFiles(sha256s: string[], db: DbClient = prisma) {
  if (!sha256s.length) return Promise.resolve([])
  return db.taxProof.findMany({ where: { sha256: { in: sha256s } }, select: { id: true, sha256: true, employeeId: true, claimId: true, rentClaimId: true } })
}

export function findProof(id: number, db: DbClient = prisma) {
  return db.taxProof.findUnique({ where: { id }, select: proofSelect })
}

export function deleteProof(id: number, db: DbClient = prisma) {
  return db.taxProof.delete({ where: { id }, select: { storageKey: true } })
}

// The stored files of these lines - to remove them from file storage when the lines go
// data access: the lines of one employee's declaration - the service checked whose it is (their own, or Payroll Edit over
// their whole company) before removing them
export async function proofKeysOf(lines: { claimIds: number[]; rentClaimIds: number[] }, db: DbClient = prisma) {
  const rows = await db.taxProof.findMany({ where: { OR: [{ claimId: { in: lines.claimIds } }, { rentClaimId: { in: lines.rentClaimIds } }] }, select: { storageKey: true } })
  return rows.map((r) => r.storageKey)
}

// A line back to "to be reviewed" (the employee attached another proof after it was reviewed)
export async function reviewAgain(line: { claimId: number | null; rentClaimId: number | null }, actorId: ActorId, db: DbClient = prisma) {
  if (line.claimId) await db.taxClaim.update({ where: { id: line.claimId }, data: { ...NOT_REVIEWED, ...updatedBy(actorId) }, select: { id: true } })
  if (line.rentClaimId) await db.taxRentClaim.update({ where: { id: line.rentClaimId }, data: { ...NOT_REVIEWED, ...updatedBy(actorId) }, select: { id: true } })
}

export function deleteRent(id: number, db: DbClient = prisma) {
  return db.taxRentClaim.delete({ where: { id }, select: { id: true } })
}

// --- For a pay run ---

// The regime and the declaration of a tax year of these employees (working out their income tax)
// data access: the people of one pay run - the payroll service found the run with whole-company Payroll scope first (or
// one employee's own tax sheet)
export async function listForEmployees(employeeIds: number[], taxYearFrom: Date, db: DbClient = prisma) {
  const [regimes, claims, rents] = await Promise.all([
    db.taxRegimeChoice.findMany({ where: { employeeId: { in: employeeIds }, taxYearFrom }, select: { employeeId: true, regime: true } }),
    db.taxClaim.findMany({ where: { employeeId: { in: employeeIds }, taxYearFrom }, select: { employeeId: true, headId: true, amount: true, acceptedAmount: true } }),
    db.taxRentClaim.findMany({ where: { employeeId: { in: employeeIds }, taxYearFrom }, select: { employeeId: true, fromMonth: true, toMonth: true, monthlyRent: true, inListedCity: true, acceptedAmount: true } }),
  ])
  return { regimes, claims, rents }
}

// --- HR's list ---

// The people of one company in a tax year (on its rolls on at least one day of it) inside the scope (whole-company
// Payroll scope), with their regime and what they declared - by code, paged here
export async function listPeople(
  scope: DataScope,
  filter: { companyId: number; taxYearFrom: Date; yearEnd: Date; search?: string | undefined; regime?: TaxRegime | undefined; declared?: boolean | undefined; toReview?: boolean | undefined; page: number; pageSize: number },
  db: DbClient = prisma,
) {
  const { taxYearFrom } = filter
  const text = filter.search
  const declared = { OR: [{ taxClaims: { some: { taxYearFrom } } }, { taxRentClaims: { some: { taxYearFrom } } }] }
  const where = {
    AND: [
      scopeWhere(scope),
      { companyId: filter.companyId, dateOfJoining: { lte: filter.yearEnd } },
      { OR: [{ dateOfLeaving: null }, { dateOfLeaving: { gte: taxYearFrom } }] },
      ...(text ? [{ OR: [{ employeeCode: { contains: text, mode: 'insensitive' as const } }, { firstName: { contains: text, mode: 'insensitive' as const } }, { lastName: { contains: text, mode: 'insensitive' as const } }] }] : []),
      ...(filter.regime === 'OLD' ? [{ taxRegimeChoices: { some: { taxYearFrom, regime: 'OLD' as const } } }] : []),
      ...(filter.regime === 'NEW' ? [{ taxRegimeChoices: { none: { taxYearFrom, regime: 'OLD' as const } } }] : []),
      ...(filter.declared === true ? [declared] : []),
      ...(filter.declared === false ? [{ NOT: declared }] : []),
      // someone with a line HR has not reviewed yet (part 2)
      ...(filter.toReview ? [{ OR: [{ taxClaims: { some: { taxYearFrom, reviewStatus: 'PENDING' as const } } }, { taxRentClaims: { some: { taxYearFrom, reviewStatus: 'PENDING' as const } } }] }] : []),
    ],
  }
  const [items, total] = await Promise.all([
    db.employee.findMany({
      where,
      orderBy: { employeeCode: 'asc' },
      skip: (filter.page - 1) * filter.pageSize,
      take: filter.pageSize,
      select: {
        id: true,
        employeeCode: true,
        firstName: true,
        middleName: true,
        lastName: true,
        taxRegimeChoices: { where: { taxYearFrom }, select: { regime: true, updatedAt: true } },
        taxClaims: { where: { taxYearFrom }, select: { amount: true, reviewStatus: true, updatedAt: true } },
        taxRentClaims: { where: { taxYearFrom }, select: { fromMonth: true, toMonth: true, monthlyRent: true, reviewStatus: true, updatedAt: true } },
      },
    }),
    db.employee.count({ where }),
  ])
  return { items, total }
}
