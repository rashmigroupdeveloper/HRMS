import { prisma, createdBy, updatedBy, type ActorId, type DbClient, type Gender, type StatutoryParameter, type StatutoryRole, type StatutoryScheme, type TaxClaimFieldType, type TaxClaimKind, type TaxRegime } from '#core/db/prisma'

// Database access for the statutory settings (payroll stage 4): one list for the whole group - not people's records.

const audit = { createdAt: true, createdById: true, updatedAt: true, updatedById: true } as const
const num = (d: { toNumber(): number }) => d.toNumber()

// --- The payroll settings row (stage 5): one row, id 1 ---

export function findPayrollSetting(db: DbClient = prisma) {
  return db.payrollSetting.findUnique({
    where: { id: 1 },
    select: { tdsCountsDraftRuns: true, bigChangePercent: true, epsAgeSoonMonths: true, paymentDueDays: true, depositReminderDays: true, arrearsMonths: true, updatedAt: true, updatedById: true },
  })
}

export function savePayrollSetting(
  data: { tdsCountsDraftRuns: boolean; bigChangePercent: number; epsAgeSoonMonths: number; paymentDueDays: number; depositReminderDays: number; arrearsMonths: number },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.payrollSetting.upsert({ where: { id: 1 }, create: { id: 1, ...data, ...createdBy(actorId) }, update: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

// --- Rates ---

export async function listRates(db: DbClient = prisma) {
  const rows = await db.statutoryRate.findMany({ orderBy: [{ parameter: 'asc' }, { effectiveFrom: 'desc' }], select: { id: true, parameter: true, effectiveFrom: true, value: true, reference: true, ...audit } })
  return rows.map((r) => ({ ...r, value: num(r.value) }))
}

export function createRate(data: { parameter: StatutoryParameter; effectiveFrom: Date; value: number; reference: string }, actorId: ActorId, db: DbClient = prisma) {
  return db.statutoryRate.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function updateRate(id: number, data: { parameter: StatutoryParameter; effectiveFrom: Date; value: number; reference: string }, actorId: ActorId, db: DbClient = prisma) {
  return db.statutoryRate.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

export function deleteRate(id: number, db: DbClient = prisma) {
  return db.statutoryRate.delete({ where: { id }, select: { id: true } })
}

// --- Professional tax slabs ---

export type PtSlabRow = { gender: Gender | null; wagesFrom: number; wagesTo: number | null; amount: number; specialMonth: number | null; specialAmount: number | null }

export function listPtSlabs(db: DbClient = prisma) {
  return db.professionalTaxSlab.findMany({
    orderBy: [{ stateCode: 'asc' }, { effectiveFrom: 'desc' }, { gender: 'asc' }, { wagesFrom: 'asc' }],
    select: { id: true, stateCode: true, effectiveFrom: true, gender: true, wagesFrom: true, wagesTo: true, amount: true, specialMonth: true, specialAmount: true, reference: true, ...audit },
  })
}

export function deletePtSet(stateCode: string, effectiveFrom: Date, db: DbClient) {
  return db.professionalTaxSlab.deleteMany({ where: { stateCode, effectiveFrom } })
}

export function createPtSet(stateCode: string, effectiveFrom: Date, reference: string, slabs: PtSlabRow[], actorId: ActorId, db: DbClient) {
  return db.professionalTaxSlab.createMany({ data: slabs.map((s) => ({ ...s, stateCode, effectiveFrom, reference, ...createdBy(actorId) })) })
}

// --- Labour welfare fund ---

export async function listLwf(db: DbClient = prisma) {
  const rows = await db.labourWelfareRate.findMany({
    orderBy: [{ stateCode: 'asc' }, { effectiveFrom: 'desc' }],
    select: { id: true, stateCode: true, effectiveFrom: true, employeeAmount: true, employerAmount: true, months: true, reference: true, ...audit },
  })
  return rows.map((r) => ({ ...r, employeeAmount: num(r.employeeAmount), employerAmount: num(r.employerAmount) }))
}

type LwfData = { stateCode: string; effectiveFrom: Date; employeeAmount: number; employerAmount: number; months: number[]; reference: string }

export function createLwf(data: LwfData, actorId: ActorId, db: DbClient = prisma) {
  return db.labourWelfareRate.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function updateLwf(id: number, data: LwfData, actorId: ActorId, db: DbClient = prisma) {
  return db.labourWelfareRate.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

export function deleteLwf(id: number, db: DbClient = prisma) {
  return db.labourWelfareRate.delete({ where: { id }, select: { id: true } })
}

// --- Due dates of the statutory deposits (stage 6 slice 3) ---

export function listDueDates(db: DbClient = prisma) {
  return db.statutoryDueDate.findMany({
    orderBy: [{ scheme: 'asc' }, { stateCode: 'asc' }, { effectiveFrom: 'desc' }],
    select: { id: true, scheme: true, stateCode: true, effectiveFrom: true, day: true, specialMonth: true, specialDay: true, reference: true, ...audit },
  })
}

type DueDateData = { scheme: StatutoryScheme; stateCode: string | null; effectiveFrom: Date; day: number; specialMonth: number | null; specialDay: number | null; reference: string }

export function createDueDate(data: DueDateData, actorId: ActorId, db: DbClient = prisma) {
  return db.statutoryDueDate.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function updateDueDate(id: number, data: DueDateData, actorId: ActorId, db: DbClient = prisma) {
  return db.statutoryDueDate.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

export function deleteDueDate(id: number, db: DbClient = prisma) {
  return db.statutoryDueDate.delete({ where: { id }, select: { id: true } })
}

// --- Income-tax slabs ---

export type TaxSlabRow = { incomeFrom: number; incomeTo: number | null; ratePercent: number }

export async function listTaxSlabs(db: DbClient = prisma) {
  const rows = await db.incomeTaxSlab.findMany({
    orderBy: [{ taxYearFrom: 'desc' }, { regime: 'asc' }, { ageFrom: 'asc' }, { incomeFrom: 'asc' }],
    select: { id: true, regime: true, taxYearFrom: true, ageFrom: true, incomeFrom: true, incomeTo: true, ratePercent: true, reference: true, ...audit },
  })
  return rows.map((r) => ({ ...r, ratePercent: num(r.ratePercent) }))
}

// (a set: one regime, one tax year, one starting age - stage 7, the tax year)
export function deleteTaxSet(regime: TaxRegime, taxYearFrom: Date, ageFrom: number, db: DbClient) {
  return db.incomeTaxSlab.deleteMany({ where: { regime, taxYearFrom, ageFrom } })
}

export function createTaxSet(regime: TaxRegime, taxYearFrom: Date, ageFrom: number, reference: string, slabs: TaxSlabRow[], actorId: ActorId, db: DbClient) {
  return db.incomeTaxSlab.createMany({ data: slabs.map((s) => ({ ...s, regime, taxYearFrom, ageFrom, reference, ...createdBy(actorId) })) })
}

// --- Claim heads (stage 7, the tax year - approved by the user 2026-12-04): what an employee may claim against income tax ---

const claimHeadSelect = {
  id: true,
  name: true,
  kind: true,
  yearlyLimit: true,
  payrollRole: true,
  newRegimeToo: true,
  reference: true,
  help: true,
  fromTaxYear: true,
  toTaxYear: true,
  proofChecklist: true,
  // the details a line asks for (the user, 2026-12-22), in the form's order
  fields: { orderBy: { position: 'asc' }, select: { id: true, label: true, type: true, choices: true, required: true } },
  ...audit,
} as const
export type ClaimHeadData = { name: string; kind: TaxClaimKind; yearlyLimit: number | null; payrollRole: StatutoryRole | null; newRegimeToo: boolean; reference: string; help: string | null; fromTaxYear: Date; toTaxYear: Date | null; proofChecklist: string[] }

export function listClaimHeads(db: DbClient = prisma) {
  return db.taxClaimHead.findMany({ orderBy: [{ fromTaxYear: 'desc' }, { name: 'asc' }], select: claimHeadSelect })
}

export function findClaimHead(id: number, db: DbClient = prisma) {
  return db.taxClaimHead.findUnique({ where: { id }, select: claimHeadSelect })
}

export function createClaimHead(data: ClaimHeadData, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaimHead.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function updateClaimHead(id: number, data: ClaimHeadData, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaimHead.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

// --- The details a head's lines ask for (the user, 2026-12-22) ---

export type ClaimFieldData = { label: string; type: TaxClaimFieldType; choices: string[]; required: boolean; position: number }

// A head's fields with how many lines answered each
export async function listFieldsInUse(headId: number, db: DbClient = prisma) {
  const rows = await db.taxClaimField.findMany({ where: { headId }, select: { id: true, label: true, type: true, _count: { select: { details: true } } } })
  return rows.map((r) => ({ id: r.id, label: r.label, type: r.type, answers: r._count.details }))
}

export function createClaimField(headId: number, data: ClaimFieldData, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaimField.create({ data: { headId, ...data, ...createdBy(actorId) }, select: { id: true } })
}

export function updateClaimField(id: number, data: ClaimFieldData, actorId: ActorId, db: DbClient = prisma) {
  return db.taxClaimField.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

export function deleteClaimField(id: number, db: DbClient = prisma) {
  return db.taxClaimField.delete({ where: { id }, select: { id: true } })
}

export function deleteClaimHead(id: number, db: DbClient = prisma) {
  return db.taxClaimHead.delete({ where: { id }, select: { id: true } })
}

// The first and the last tax year a head is declared under (typed amounts and rent), or null when nobody declared under
// it - a head with declarations keeps its kind and goes on covering their tax years
// data access: every company on purpose - a setting shared by the group must not be changed under anyone's declaration
export async function claimYearsOf(headId: number, db: DbClient = prisma) {
  const [claims, rents] = await Promise.all([
    db.taxClaim.aggregate({ where: { headId }, _min: { taxYearFrom: true }, _max: { taxYearFrom: true } }),
    db.taxRentClaim.aggregate({ where: { headId }, _min: { taxYearFrom: true }, _max: { taxYearFrom: true } }),
  ])
  const days = [claims._min.taxYearFrom, claims._max.taxYearFrom, rents._min.taxYearFrom, rents._max.taxYearFrom].filter((d): d is Date => d !== null)
  if (!days.length) return null
  return { from: new Date(Math.min(...days.map((d) => d.getTime()))), to: new Date(Math.max(...days.map((d) => d.getTime()))) }
}
