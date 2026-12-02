import { BankAccountType, createdBy, IdentityDocumentType, prisma, type ActorId, type DbClient, type EmployeeImportStatus, type Prisma } from '#core/db/prisma'

// Data access for the employee import: checks of a whole file at once (one query per check, not one per row).

// Which of these (upper-case) employee codes are already used
// data access: whole group on purpose - an employee code must be unique in every company
export async function listUsedCodes(codes: string[], db: DbClient = prisma) {
  if (!codes.length) return new Set<string>()
  const rows = await db.employee.findMany({ where: { employeeCode: { in: codes } }, select: { employeeCode: true } })
  return new Set(rows.map((row) => row.employeeCode))
}

// Which of these (lower-case) work e-mails are already used, with the employee using each
// data access: whole group on purpose - a work e-mail must be unique in every company
export async function listUsedWorkEmails(emails: string[], db: DbClient = prisma) {
  if (!emails.length) return new Map<string, string>()
  const rows = await db.employee.findMany({ where: { workEmail: { in: emails } }, select: { workEmail: true, employeeCode: true } })
  return new Map(rows.map((row) => [row.workEmail ?? '', row.employeeCode]))
}

// The employees with these codes who could be reporting managers: id and status
// data access: whole group on purpose - a reporting manager may work in another company / plant
export async function listManagersByCodes(codes: string[], db: DbClient = prisma) {
  if (!codes.length) return new Map<string, { id: number; status: string }>()
  const rows = await db.employee.findMany({ where: { employeeCode: { in: codes } }, select: { id: true, employeeCode: true, status: true } })
  return new Map(rows.map((row) => [row.employeeCode, { id: row.id, status: row.status }]))
}

// The employees with these codes, with what an update by the import is checked against
// data access: the import then checks each row's employee against the uploader's data access (imports.service)
export async function listExistingByCodes(codes: string[], db: DbClient = prisma) {
  if (!codes.length) return new Map<string, ExistingEmployee>()
  const rows = await db.employee.findMany({
    // a code someone had before a company transfer names them too (2026-11-20 - never a new employee)
    where: { OR: [{ employeeCode: { in: codes } }, { formerCodes: { some: { employeeCode: { in: codes } } } }] },
    select: {
      id: true,
      employeeCode: true,
      companyId: true,
      plantId: true,
      departmentId: true,
      dateOfBirth: true,
      dateOfJoining: true,
      employmentType: true,
      contractEndDate: true,
      probationEndDate: true,
      confirmationDate: true,
      // the job details - a row changing them needs "Approve job & salary changes" (D7, 2026-11-20)
      workLocationId: true,
      designationId: true,
      gradeId: true,
      positionId: true,
      costCenterId: true,
      oumisPostId: true,
      oumisPost: { select: { plantId: true, departmentId: true } },
      workforceCategory: true,
      reportingManager: { select: { employeeCode: true } },
      functionalManager: { select: { employeeCode: true } },
      formerCodes: { select: { employeeCode: true } },
      // Current saved IDs, salary bank account and statutory numbers so the import can validate masked values and merge safely.
      identityDocuments: {
        where: { type: { in: ['AADHAAR', 'PAN'] } },
        select: { type: true, numberLast4: true, numberHash: true, numberEncrypted: true, nameOnDocument: true, issuingCountry: true, validFrom: true, validUntil: true },
      },
      bankAccounts: {
        where: { isSalaryAccount: true },
        orderBy: { id: 'desc' },
        take: 1,
        select: { bankName: true, branch: true, accountHolderName: true, accountNumberLast4: true, accountNumberEncrypted: true, ifsc: true, accountType: true },
      },
      statutory: {
        select: { uan: true, pfNumber: true, esicIpNumber: true },
      },
    },
  })
  return new Map(rows.flatMap(({ formerCodes, ...row }) => [[row.employeeCode, row] as const, ...formerCodes.map((f) => [f.employeeCode, row] as const)]))
}
export type ExistingEmployee = {
  id: number
  employeeCode: string
  companyId: number
  plantId: number
  departmentId: number | null
  dateOfBirth: Date | null
  dateOfJoining: Date
  employmentType: Prisma.EmployeeGetPayload<{ select: { employmentType: true } }>['employmentType']
  contractEndDate: Date | null
  probationEndDate: Date | null
  confirmationDate: Date | null
  workLocationId: number | null
  designationId: number | null
  gradeId: number | null
  positionId: number | null
  costCenterId: number | null
  oumisPostId: number | null
  oumisPost: { plantId: number; departmentId: number } | null
  workforceCategory: Prisma.EmployeeGetPayload<{ select: { workforceCategory: true } }>['workforceCategory']
  reportingManager: { employeeCode: string } | null
  functionalManager: { employeeCode: string } | null
  identityDocuments: {
    type: IdentityDocumentType
    numberLast4: string
    numberHash: string
    numberEncrypted: string
    nameOnDocument: string | null
    issuingCountry: string | null
    validFrom: Date | null
    validUntil: Date | null
  }[]
  bankAccounts: {
    bankName: string
    branch: string | null
    accountHolderName: string
    accountNumberLast4: string
    accountNumberEncrypted: string
    ifsc: string | null
    accountType: BankAccountType
  }[]
  statutory: {
    uan: string | null
    pfNumber: string | null
    esicIpNumber: string | null
  } | null
}

// Which employees already hold these Aadhaar / PAN hashes (keyed `${type}:${hash}`).
// data access: whole group on purpose - identity numbers (Aadhaar/PAN) must be unique across all companies
export async function findIdentityOwnersByHashes(entries: { type: IdentityDocumentType; hash: string }[], db: DbClient = prisma) {
  if (!entries.length) return new Map<string, number>()
  const rows = await db.employeeIdentityDocument.findMany({
    where: { OR: entries.map((e) => ({ type: e.type, numberHash: e.hash })) },
    select: { type: true, numberHash: true, employeeId: true },
  })
  return new Map(rows.map((r) => [`${r.type}:${r.numberHash}`, r.employeeId] as const))
}

// Which employees already hold these UAN or ESIC IP numbers.
// data access: whole group on purpose - UAN and ESIC IP numbers must be unique across all companies
export async function findStatutoryOwners(uans: string[], esics: string[], db: DbClient = prisma) {
  const [uanRows, esicRows] = await Promise.all([
    uans.length ? db.employeeStatutory.findMany({ where: { uan: { in: uans } }, select: { employeeId: true, uan: true } }) : [],
    esics.length ? db.employeeStatutory.findMany({ where: { esicIpNumber: { in: esics } }, select: { employeeId: true, esicIpNumber: true } }) : [],
  ])
  return {
    uans: new Map(uanRows.flatMap((r) => (r.uan ? [[r.uan, r.employeeId] as const] : []))),
    esics: new Map(esicRows.flatMap((r) => (r.esicIpNumber ? [[r.esicIpNumber, r.employeeId] as const] : []))),
  }
}

// Upserts one Aadhaar / PAN record for an employee without clearing optional metadata already on file.
// data access: employee id is already verified against EMPLOYEES WRITE and EMPLOYEE_IDS_BANK WRITE by imports.service
export async function saveImportedIdentity(
  employeeId: number,
  type: IdentityDocumentType,
  fields: { numberEncrypted: string; numberLast4: string; numberHash: string },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.employeeIdentityDocument.upsert({
    where: { employeeId_type: { employeeId, type } },
    create: { employeeId, type, ...fields, ...createdBy(actorId) },
    update: { ...fields, updatedById: actorId },
    select: { id: true },
  })
}

// Replaces the current active salary account while preserving earlier salary accounts as history (employee-statutory.prisma).
// data access: employee id is already verified against EMPLOYEES WRITE and EMPLOYEE_IDS_BANK WRITE by imports.service
export async function saveImportedBankAccount(
  employeeId: number,
  data: {
    bankName: string
    branch: string | null
    accountHolderName: string
    accountNumberEncrypted: string
    accountNumberLast4: string
    ifsc: string | null
    accountType: BankAccountType
  },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  await db.employeeBankAccount.updateMany({
    where: { employeeId, isSalaryAccount: true },
    data: { isSalaryAccount: false, updatedById: actorId },
  })
  return db.employeeBankAccount.create({
    data: { employeeId, ...data, isSalaryAccount: true, ...createdBy(actorId) },
    select: { id: true },
  })
}

// --- the history of imports ---

const importSelect = {
  id: true,
  fileName: true,
  status: true,
  rowCount: true,
  createdCount: true,
  updatedCount: true,
  createdAt: true,
  createdById: true,
} satisfies Prisma.EmployeeImportSelect

export function createImport(
  data: { fileName: string; status: EmployeeImportStatus; rowCount: number; createdCount: number; updatedCount: number; errors?: Prisma.InputJsonValue },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.employeeImport.create({ data: { ...data, ...createdBy(actorId) }, select: importSelect })
}

export function listImports(take: number, db: DbClient = prisma) {
  return db.employeeImport.findMany({ orderBy: { id: 'desc' }, take, select: importSelect })
}

export function findImportErrors(id: number, db: DbClient = prisma) {
  return db.employeeImport.findUnique({ where: { id }, select: { id: true, fileName: true, createdAt: true, errors: true } })
}
