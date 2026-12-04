import { prisma, createdBy, updatedBy, type ActorId, type DbClient, type TaxRegime } from '#core/db/prisma'
import { scopeWhere, type DataScope } from '#core/auth/scope'

// Database access for the tax year (payroll stage 7, part 1): the regime choice period of a tax year (a setting of the
// group), and people's records - each employee's regime of a tax year and what they declared. Lists take a DataScope.

// --- The regime choice period (one row a tax year, for the whole group) ---

const settingSelect = { taxYearFrom: true, regimeChoiceFrom: true, regimeChoiceTo: true, joinerChoiceDays: true, updatedAt: true, updatedById: true } as const

export function findSetting(taxYearFrom: Date, db: DbClient = prisma) {
  return db.taxYearSetting.findUnique({ where: { taxYearFrom }, select: settingSelect })
}

export function saveSetting(taxYearFrom: Date, data: { regimeChoiceFrom: Date; regimeChoiceTo: Date; joinerChoiceDays: number }, actorId: ActorId, db: DbClient = prisma) {
  return db.taxYearSetting.upsert({ where: { taxYearFrom }, create: { taxYearFrom, ...data, ...createdBy(actorId) }, update: { ...data, ...updatedBy(actorId) }, select: settingSelect })
}

// --- One employee's regime and declaration of a tax year (the service checked whose it is first) ---

const regimeSelect = { regime: true, note: true, createdById: true, updatedAt: true, updatedById: true } as const
const claimSelect = { id: true, headId: true, description: true, amount: true } as const
// (never the encrypted PAN - only its last 4 characters)
const rentSelect = { id: true, headId: true, fromMonth: true, toMonth: true, monthlyRent: true, inListedCity: true, landlordName: true, landlordAddress: true, landlordPanLast4: true } as const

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

export function updateClaim(id: number, data: { headId: number; description: string; amount: number }, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaim.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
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

// (`pan` left out = the saved PAN stays)
export function updateRent(id: number, data: RentData & { headId: number }, pan: PanData | undefined, actorId: ActorId, db: DbClient = prisma) {
  return db.taxRentClaim.update({ where: { id }, data: { ...data, ...pan, ...updatedBy(actorId) }, select: { id: true } })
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
    db.taxClaim.findMany({ where: { employeeId: { in: employeeIds }, taxYearFrom }, select: { employeeId: true, headId: true, amount: true } }),
    db.taxRentClaim.findMany({ where: { employeeId: { in: employeeIds }, taxYearFrom }, select: { employeeId: true, fromMonth: true, toMonth: true, monthlyRent: true, inListedCity: true } }),
  ])
  return { regimes, claims, rents }
}

// --- HR's list ---

// The people of one company in a tax year (on its rolls on at least one day of it) inside the scope (whole-company
// Payroll scope), with their regime and what they declared - by code, paged here
export async function listPeople(
  scope: DataScope,
  filter: { companyId: number; taxYearFrom: Date; yearEnd: Date; search?: string | undefined; regime?: TaxRegime | undefined; declared?: boolean | undefined; page: number; pageSize: number },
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
        taxClaims: { where: { taxYearFrom }, select: { amount: true, updatedAt: true } },
        taxRentClaims: { where: { taxYearFrom }, select: { fromMonth: true, toMonth: true, monthlyRent: true, updatedAt: true } },
      },
    }),
    db.employee.count({ where }),
  ])
  return { items, total }
}
