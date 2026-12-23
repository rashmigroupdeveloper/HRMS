import { type DataScope, directoryScopeWhere, scopeWhere } from '#core/auth/scope'
import { hodPeopleWhere } from './hods/hods.repository.js'
import {
  createdBy,
  IDS_AT_ONCE,
  inOrderOf,
  linesAsNumbers,
  readInBatches,
  updatedBy,
  prisma,
  type ActorId,
  type DbClient,
  type EmployeeStatus,
  type EmploymentType,
  type IdentityDocumentType,
  type JoiningType,
  type MedicalResult,
  type NewRow,
  type Prisma,
  type SalesClassification,
  type WorkforceCategory,
} from '#core/db/prisma'

import { jobDetailsOf, joiningRecord } from './job-history/job-history.repository.js'

// Database access for employees - the only file that queries the employees table (and its joining-form records).

const costCenterSelect = {
  select: {
    id: true,
    code: true,
    name: true,
    company: { select: { id: true, code: true, name: true } },
    plant: { select: { id: true, plantCode: true, name: true } },
  },
} as const

const oumisSelect = {
  select: {
    id: true,
    plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true, name: true } } } },
    department: { select: { id: true, code: true, name: true } },
  },
} as const

// Columns returned to callers. Listing them explicitly means sensitive columns added later
// (bank account, PAN, salary) are never returned by accident.
const employeeSelect = {
  id: true,
  // official / employment
  employeeCode: true,
  joiningType: true,
  employmentType: true,
  workforceCategory: true,
  salesClassification: true,
  dateOfJoining: true,
  contractEndDate: true,
  probationEndDate: true,
  noticeMonthsProbation: true,
  noticeMonthsConfirmed: true,
  confirmationDate: true,
  dateOfLeaving: true,
  status: true,
  // placement
  company: { select: { id: true, code: true, name: true } },
  plant: { select: { id: true, plantCode: true, name: true } },
  workLocation: { select: { id: true, name: true, countryCode: true, address: true, postalCode: true, region: { select: { name: true } } } },
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, name: true } },
  grade: { select: { id: true, name: true } },
  position: { select: { id: true, name: true } },
  costCenter: costCenterSelect,
  oumisPost: oumisSelect,
  functionalManager: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
  reportingManager: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
  // the HOD post: the plant-department they are placed in (BACKLOG 3e)
  hodPostId: true,
  // personal
  salutation: true,
  firstName: true,
  middleName: true,
  lastName: true,
  fatherName: true,
  motherName: true,
  gender: true,
  dateOfBirth: true,
  placeOfBirth: true,
  maritalStatus: true,
  spouseName: true,
  marriageDate: true,
  countryOfOrigin: true,
  nationality: true,
  religion: true,
  category: true,
  bloodGroup: true,
  heightCm: true,
  weightKg: true,
  identificationMark: true,
  hobbies: true,
  isPhysicallyDisabled: true,
  disabilityType: true,
  disabilityPercent: true,
  // contact
  workEmail: true,
  personalEmail: true,
  mobile: true,
  alternateMobile: true,
} satisfies Prisma.EmployeeSelect

// The profile page: the employee plus the joining-form records. Identity and bank numbers ONLY as their last 4
// digits - the encrypted columns are never selected here.
const profileSelect = {
  ...employeeSelect,
  createdAt: true,
  createdById: true,
  updatedAt: true,
  updatedById: true,
  addresses: {
    select: {
      type: true,
      houseNo: true,
      locality: true,
      cityOrVillage: true,
      district: true,
      state: true,
      countryCode: true,
      postalCode: true,
      postOffice: true,
      policeStation: true,
      subDivision: true,
    },
    orderBy: { type: 'asc' },
  },
  emergencyContacts: {
    select: { name: true, relationship: true, mobile: true, alternateMobile: true, address: true },
    orderBy: { id: 'asc' },
  },
  identityDocuments: {
    select: { id: true, type: true, numberLast4: true, nameOnDocument: true, issuingCountry: true, validFrom: true, validUntil: true },
    orderBy: { type: 'asc' },
  },
  bankAccounts: {
    select: {
      id: true,
      bankName: true,
      branch: true,
      accountHolderName: true,
      accountNumberLast4: true,
      ifsc: true,
      accountType: true,
      isSalaryAccount: true,
    },
    orderBy: { id: 'asc' },
  },
  statutory: {
    select: {
      pfApplicable: true,
      uan: true,
      pfNumber: true,
      epfRelative: true,
      aadhaarMobile: true,
      isInternationalWorker: true,
      wasEpfMember: true,
      wasEpsMember: true,
      previousPfNumber: true,
      previousExitDate: true,
      schemeCertificateNumber: true,
      ppoNumber: true,
      firstEpfEnrolledOn: true,
      firstEpfWages: true,
      isEpfMemberBeforeSep2014: true,
      epfWithdrawn: true,
      epsWithdrawn: true,
      epsWithdrawnAfterSep2014: true,
      esicApplicable: true,
      esicIpNumber: true,
      // payroll facts set by HR (stage 4)
      pfOnFullWages: true,
      epsMember: true,
      esicBranchOffice: true,
      esicDispensary: true,
      previousEsicIpNumber: true,
      previousEmployerCode: true,
      previousEmployerName: true,
      previousEmployerAddress: true,
    },
  },
  qualifications: {
    select: { qualification: true, institute: true, yearOfPassing: true, specialization: true, score: true },
    orderBy: { yearOfPassing: 'desc' },
  },
  certifications: {
    select: { name: true, issuedBy: true, certifiedOn: true, specialization: true, score: true },
    orderBy: { id: 'asc' },
  },
  previousJobs: {
    select: { employerName: true, designation: true, fromDate: true, toDate: true, reasonForLeaving: true },
    orderBy: { fromDate: 'desc' },
  },
  // the family member's Aadhaar only as its last 4 digits
  familyMembers: {
    select: {
      name: true,
      relationship: true,
      gender: true,
      dateOfBirth: true,
      aadhaarLast4: true,
      preExistingDisease: true,
      livesWithEmployee: true,
      residenceTown: true,
      residenceState: true,
    },
    orderBy: { id: 'asc' },
  },
  nominees: {
    select: { scheme: true, name: true, relationship: true, dateOfBirth: true, address: true, sharePercent: true, guardianName: true, guardianAddress: true },
    orderBy: [{ scheme: 'asc' }, { id: 'asc' }],
  },
  onboarding: {
    select: {
      completedAt: true,
      completedById: true,
      formDate: true,
      declarationAcceptedAt: true,
      declarationAcceptedById: true,
      joiningFormalitiesCompletedAt: true,
      joiningFormalitiesCompletedById: true,
      payrollUpdatedAt: true,
      payrollUpdatedById: true,
      idCardIssuedAt: true,
      idCardIssuedById: true,
      inductionDate: true,
      medicalDeclaration: true,
      medicalDeclarationNote: true,
      medicalDeclaredAt: true,
      medicalDeclaredById: true,
      medicalResult: true,
      medicalExamDate: true,
      medicalExaminer: true,
      medicalRestrictions: true,
    },
  },
  // health data - the service returns it only to the employee and to MEDICAL READ
  medicalInfo: { omit: { id: true, employeeId: true, createdById: true, updatedById: true, createdAt: true } },
  candidate: { select: { id: true } },
} satisfies Prisma.EmployeeSelect

// The employee's HOD post (a plant-department) with its appointments not over at `now` - the one going on and the upcoming
// ones, earliest first (BACKLOG 3e)
const hodPostSelect = (now: Date) =>
  ({
    select: {
      id: true,
      plant: { select: { plantCode: true, name: true, company: { select: { code: true } } } },
      department: { select: { name: true } },
      hodAppointments: {
        where: { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
        orderBy: { startsAt: 'asc' },
        select: { startsAt: true, endsAt: true, employee: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } } },
      },
    },
  }) satisfies Prisma.Employee$hodPostArgs

// The HOD HR chose for the employee (the user, 2026-12-23), with whether they head a post at `now` - the choice counts
// only while they do
const chosenHodSelect = (now: Date) =>
  ({
    select: {
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      hodAppointments: { where: { startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] }, take: 1, select: { id: true } },
    },
  }) satisfies Prisma.Employee$chosenHodArgs

// One row of the employee directory
const directorySelect = {
  id: true,
  employeeCode: true,
  firstName: true,
  middleName: true,
  lastName: true,
  status: true,
  employmentType: true,
  joiningType: true,
  workforceCategory: true,
  salesClassification: true,
  dateOfJoining: true,
  // to flag PF / ESIC numbers still to be recorded
  statutory: { select: { pfApplicable: true, uan: true, pfNumber: true, esicApplicable: true, esicIpNumber: true } },
  company: { select: { id: true, code: true, name: true } },
  plant: { select: { id: true, plantCode: true, name: true } },
  workLocation: { select: { id: true, name: true } },
  department: { select: { id: true, name: true } },
  grade: { select: { id: true, code: true, name: true } },
  designation: { select: { id: true, name: true } },
  position: { select: { name: true } },
  costCenter: costCenterSelect,
  oumisPost: oumisSelect,
  reportingManager: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
  functionalManager: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
} satisfies Prisma.EmployeeSelect

// With the first entry of the job timeline: the details they join with, from the date of joining.
export function create(data: NewRow<Prisma.EmployeeUncheckedCreateInput>, actorId: ActorId, db: DbClient = prisma) {
  const jobRecords = { create: [joiningRecord(jobDetailsOf(data), { companyId: data.companyId, employeeCode: data.employeeCode }, new Date(data.dateOfJoining), actorId)] }
  return db.employee.create({ data: { ...data, ...createdBy(actorId), jobRecords }, select: employeeSelect })
}

// Changes the employee's own columns (not the joining-form records).
export function update(id: number, data: Prisma.EmployeeUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.employee.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: employeeSelect })
}

// Who an employee reports to, to follow the reporting line upwards (loops, a manager who left), or null.
const managerLinkSelect = { id: true, employeeCode: true, status: true, reportingManagerId: true } satisfies Prisma.EmployeeSelect
export function findManagerLinkById(id: number, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { id }, select: managerLinkSelect })
}
export function findManagerLinkByCode(employeeCode: string, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { employeeCode }, select: managerLinkSelect })
}

// The joining-form records created together with the employee on the joining day
export type JoiningRows = {
  employee: NewRow<Prisma.EmployeeUncheckedCreateInput>
  addresses: NewRow<Prisma.EmployeeAddressCreateWithoutEmployeeInput>[]
  emergencyContacts: NewRow<Prisma.EmployeeEmergencyContactCreateWithoutEmployeeInput>[]
  identityDocuments: NewRow<Prisma.EmployeeIdentityDocumentCreateWithoutEmployeeInput>[]
  bankAccounts: NewRow<Prisma.EmployeeBankAccountCreateWithoutEmployeeInput>[]
  statutory: NewRow<Prisma.EmployeeStatutoryCreateWithoutEmployeeInput> | null
  qualifications: NewRow<Prisma.EmployeeQualificationCreateWithoutEmployeeInput>[]
  certifications: NewRow<Prisma.EmployeeCertificationCreateWithoutEmployeeInput>[]
  previousJobs: NewRow<Prisma.EmployeePreviousEmploymentCreateWithoutEmployeeInput>[]
  familyMembers: NewRow<Prisma.EmployeeFamilyMemberCreateWithoutEmployeeInput>[]
  nominees: NewRow<Prisma.EmployeeNomineeCreateWithoutEmployeeInput>[]
  medicalInfo: NewRow<Prisma.EmployeeMedicalInfoCreateWithoutEmployeeInput> | null
  // when joining was completed (EmployeeOnboarding.completedAt; completedById = the actor)
  completedAt: Date
  // the employee's declaration (JF §10) signed with the joining form, and the form's date
  declaration: { acceptedAt: Date; acceptedById: ActorId; formDate: Date } | null
  // HR's fitness declaration (2026-12-14) and the pre-employment medical recorded before joining
  medicalDeclaration: { declaration: MedicalResult; note: string | null; declaredAt: Date; declaredById: ActorId } | null
  preEmploymentMedical: { result: MedicalResult; examDate: Date | null; examiner: string | null; restrictions: string | null } | null
  // the first salary (the offer's), from the date of joining, with its monthly breakup
  salary: {
    effectiveFrom: Date
    annualCtc: number
    performancePayAnnual: number | null
    currency: string
    // the structure the offer's breakup was worked out by (a record only - 2026-12-19)
    salaryStructureId?: number | null
    lines: { salaryComponentId: number; monthlyAmount: number }[]
  }
}

// Creates the employee with every joining-form record and the joining record, all by the same person.
export function createWithJoiningRecords(rows: JoiningRows, actorId: ActorId, db: DbClient = prisma) {
  const by = createdBy(actorId)
  const withBy = <T extends object>(items: T[]) => items.map((item) => ({ ...item, ...by }))
  return db.employee.create({
    data: {
      ...rows.employee,
      ...by,
      // the first entry of the job timeline
      jobRecords: {
        create: [joiningRecord(jobDetailsOf(rows.employee), { companyId: rows.employee.companyId, employeeCode: rows.employee.employeeCode }, new Date(rows.employee.dateOfJoining), actorId)],
      },
      addresses: { create: withBy(rows.addresses) },
      emergencyContacts: { create: withBy(rows.emergencyContacts) },
      identityDocuments: { create: withBy(rows.identityDocuments) },
      bankAccounts: { create: withBy(rows.bankAccounts) },
      ...(rows.statutory && { statutory: { create: { ...rows.statutory, ...by } } }),
      qualifications: { create: withBy(rows.qualifications) },
      certifications: { create: withBy(rows.certifications) },
      previousJobs: { create: withBy(rows.previousJobs) },
      familyMembers: { create: withBy(rows.familyMembers) },
      nominees: { create: withBy(rows.nominees) },
      ...(rows.medicalInfo && { medicalInfo: { create: { ...rows.medicalInfo, ...by } } }),
      salaries: {
        create: {
          effectiveFrom: rows.salary.effectiveFrom,
          annualCtc: rows.salary.annualCtc,
          performancePayAnnual: rows.salary.performancePayAnnual,
          currency: rows.salary.currency,
          salaryStructureId: rows.salary.salaryStructureId ?? null,
          ...by,
          lines: { create: withBy(rows.salary.lines) },
        },
      },
      onboarding: {
        create: {
          completedAt: rows.completedAt,
          completedById: actorId,
          ...(rows.declaration && {
            formDate: rows.declaration.formDate,
            declarationAcceptedAt: rows.declaration.acceptedAt,
            declarationAcceptedById: rows.declaration.acceptedById,
          }),
          ...(rows.medicalDeclaration && {
            medicalDeclaration: rows.medicalDeclaration.declaration,
            medicalDeclarationNote: rows.medicalDeclaration.note,
            medicalDeclaredAt: rows.medicalDeclaration.declaredAt,
            medicalDeclaredById: rows.medicalDeclaration.declaredById,
          }),
          ...(rows.preEmploymentMedical && {
            medicalResult: rows.preEmploymentMedical.result,
            medicalExamDate: rows.preEmploymentMedical.examDate,
            medicalExaminer: rows.preEmploymentMedical.examiner,
            medicalRestrictions: rows.preEmploymentMedical.restrictions,
          }),
          ...by,
        },
      },
    },
    select: { id: true, employeeCode: true },
  })
}

// --- Salary history (2026-11-20): one row per salary from its day; revisions are approved job changes ---

const salaryRowSelect = {
  id: true,
  effectiveFrom: true,
  annualCtc: true,
  performancePayAnnual: true,
  currency: true,
  reason: true,
  jobChangeRequestId: true,
  approvedAt: true,
  approvedById: true,
  note: true,
  lines: {
    select: { monthlyAmount: true, salaryComponent: { select: { id: true, name: true, kind: true } } },
    orderBy: [{ salaryComponent: { displayOrder: 'asc' } }, { salaryComponent: { name: 'asc' } }],
  },
} satisfies Prisma.EmployeeSalarySelect

// Every salary of the employee, the latest first (future ones too) - confidential: the service checked the viewer
export async function listSalaries(employeeId: number, db: DbClient = prisma) {
  const rows = await db.employeeSalary.findMany({ where: { employeeId }, orderBy: { effectiveFrom: 'desc' }, select: salaryRowSelect })
  return rows.map((row) => ({ ...row, lines: linesAsNumbers(row.lines) }))
}

// A single named replacement, within the recruiter's legal Onboarding scope; no contacts, IDs or bank data.
export function findHiringReplacement(employeeCode: string, scope: DataScope, db: DbClient = prisma) {
  return db.employee.findFirst({
    where: { employeeCode: { equals: employeeCode, mode: 'insensitive' }, AND: [scopeWhere(scope)] },
    select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, status: true,
      companyId: true, plantId: true, departmentId: true, dateOfLeaving: true,
      company: { select: { id: true, code: true, name: true } }, department: { select: { name: true } },
      designation: { select: { name: true } }, grade: { select: { name: true } },
    },
  })
}

export type SalaryInput = {
  effectiveFrom: Date
  annualCtc: number
  performancePayAnnual: number | null
  currency: string
  reason: Prisma.EmployeeSalaryCreateInput['reason']
  jobChangeRequestId: number | null
  approvedAt: Date | null
  approvedById: number | null
  note?: string | null
  // the structure the breakup was worked out by, checked by the caller (salaryStructuresService.structureUsed); null =
  // none recorded - always given, so a correction never keeps one that no longer fits (2026-12-19)
  salaryStructureId: number | null
  lines: { salaryComponentId: number; monthlyAmount: number }[]
}

// A new salary row from its day, with its breakup
export function createSalary(employeeId: number, data: SalaryInput, actorId: ActorId, db: DbClient = prisma) {
  const { lines, ...row } = data
  return db.employeeSalary.create({
    data: { ...row, employeeId, ...createdBy(actorId), lines: { create: lines.map((line) => ({ ...line, ...createdBy(actorId) })) } },
    select: { id: true },
  })
}

// Replaces a salary row's figures and breakup (a correction for the same day)
export function replaceSalary(id: number, data: Omit<SalaryInput, 'effectiveFrom'>, actorId: ActorId, db: DbClient = prisma) {
  const { lines, ...row } = data
  return db.employeeSalary.update({
    where: { id },
    data: { ...row, ...updatedBy(actorId), lines: { deleteMany: {}, create: lines.map((line) => ({ ...line, ...createdBy(actorId) })) } },
    select: { id: true },
  })
}

// --- Opening salaries at the cut-over (2026-12-08) ---

// Every employee's code and name with where they are and their dates, and the codes retired by a company transfer -
// plain columns, one query each, the whole group on purpose
// data access: matching the employee numbers of an uploaded sheet (opening salaries, opening tax figures, loans brought
// over), which writes them differently (without the leading zeros) - the calling service then keeps only the people
// inside the uploader's own access for that sheet, and says nothing about anyone else (a number of someone outside
// reads as "no such employee")
export async function listCodesForMatching(db: DbClient = prisma) {
  // (one after the other: this also runs inside the saving transaction, on its one connection)
  const employees = await db.employee.findMany({ select: { workLocation: { select: { countryCode: true } }, id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, status: true, companyId: true, plantId: true, departmentId: true, dateOfJoining: true, dateOfLeaving: true } })
  const formerCodes = await db.employeeFormerCode.findMany({ select: { employeeCode: true, employeeId: true } })
  return { employees, formerCodes }
}

// These employees' salary rows, the earliest first, with their figures and whether a pay run that is sent for approval
// or approved has copied each - the opening salaries import decides from them whom it may load and which of its own
// earlier rows it may replace
// data access: the people of an uploaded salary sheet - the service checked Salary Edit and Employee View for each first
export async function listSalariesForOpening(employeeIds: number[], db: DbClient = prisma) {
  const rows = await readInBatches(employeeIds, (some) =>
    db.employeeSalary.findMany({
      where: { employeeId: { in: some } },
      select: {
        id: true,
        employeeId: true,
        effectiveFrom: true,
        annualCtc: true,
        currency: true,
        performancePayAnnual: true,
        reason: true,
        jobChangeRequestId: true,
        approvedAt: true,
        lines: { select: { salaryComponentId: true, monthlyAmount: true } },
        _count: { select: { payrollSegments: { where: { runEmployee: { run: { status: { not: 'DRAFT' } } } } } } },
      },
    }),
  )
  return rows
    .map(({ _count, ...row }) => ({ ...row, lines: linesAsNumbers(row.lines), inSentRun: _count.payrollSegments > 0 }))
    .sort((a, b) => a.employeeId - b.employeeId || a.effectiveFrom.getTime() - b.effectiveFrom.getTime())
}

// These employees' saved salaries, the latest first per employee, for bulk salary-revision validation in job-changes.
// data access: batch check across an uploaded increment sheet - job-changes verifies Salary View and Request Salary Changes Edit per person first.
export async function listSalariesForBulkRevision(employeeIds: number[], db: DbClient = prisma) {
  const rows = await readInBatches(employeeIds, (some) =>
    db.employeeSalary.findMany({
      where: { employeeId: { in: some } },
      select: {
        id: true,
        employeeId: true,
        effectiveFrom: true,
        annualCtc: true,
        performancePayAnnual: true,
        currency: true,
        lines: { select: { salaryComponentId: true, monthlyAmount: true } },
      },
    }),
  )
  return rows
    .map((row) => ({ ...row, lines: linesAsNumbers(row.lines) }))
    .sort((a, b) => a.employeeId - b.employeeId || b.effectiveFrom.getTime() - a.effectiveFrom.getTime())
}

// Takes a salary row away with its breakup - only the opening salaries import does, for a row it loaded itself that no
// sent or approved pay run has copied (a draft's copy loses its link and is made again when the draft is refreshed)
export function deleteSalary(id: number, db: DbClient = prisma) {
  return db.employeeSalary.delete({ where: { id }, select: { id: true } })
}

// --- For a pay run (payroll stage 2, 2026-11-26) ---

// One leaver's facts for their final settlement (payroll stage 7): company, joining and leaving, confirmation, notice
export function findLeaverFacts(employeeId: number, db: DbClient = prisma) {
  return db.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, employeeCode: true, companyId: true, dateOfJoining: true, dateOfLeaving: true, confirmationDate: true, noticeMonthsProbation: true, noticeMonthsConfirmed: true },
  })
}

// People with a leaving date on or after each company's `leftFrom` (payroll stage 7: the leavers a final settlement can be
// made for - the payroll service passes the start of each company's first pay run here), latest leaving first
export function listLeavers(scope: DataScope, companies: { companyId: number; leftFrom: Date }[], db: DbClient = prisma) {
  if (!companies.length) return Promise.resolve([])
  return db.employee.findMany({
    where: { AND: [scopeWhere(scope), { OR: companies.map((c) => ({ companyId: c.companyId, dateOfLeaving: { gte: c.leftFrom } })) }] },
    orderBy: [{ dateOfLeaving: 'desc' }, { id: 'asc' }],
    take: 500,
    select: { id: true, employeeCode: true, companyId: true, dateOfLeaving: true },
  })
}

// Everyone who worked for the company on at least one day of [from, to] by the job timeline (whatever their placement
// or status today) - or only these of them (a settlement's leaver, payroll stage 7) - with what a pay run copies: their
// job-timeline rows and salaries up to `to` (the earlier ones too, to know what was in force on `from`). Filtered by the
// timeline's company, which scopeWhere cannot express.
// data access: one company's pay run - the payroll service checked Payroll access covering the whole company first
export async function listForPayrollRun(companyId: number, from: Date, to: Date, onlyEmployeeIds: number[] | null, db: DbClient = prisma) {
  const rows = await db.employee.findMany({
    where: {
      ...(onlyEmployeeIds && { id: { in: onlyEmployeeIds } }),
      dateOfJoining: { lte: to },
      OR: [{ dateOfLeaving: null }, { dateOfLeaving: { gte: from } }],
      jobRecords: { some: { companyId, effectiveFrom: { lte: to } } },
    },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      dateOfJoining: true,
      dateOfLeaving: true,
      salesClassification: true,
      jobRecords: {
        where: { effectiveFrom: { lte: to } },
        orderBy: { effectiveFrom: 'asc' },
        select: {
          effectiveFrom: true,
          companyId: true,
          employeeCode: true,
          plantId: true,
          departmentId: true,
          costCenterId: true,
          oumisPostId: true,
          // the State for professional tax and LWF (payroll stage 4)
          workLocationId: true,
          employmentType: true,
          workforceCategory: true,
        },
      },
      salaries: {
        where: { effectiveFrom: { lte: to } },
        orderBy: { effectiveFrom: 'asc' },
        select: { id: true, effectiveFrom: true, annualCtc: true, currency: true, lines: { select: { salaryComponentId: true, monthlyAmount: true } } },
      },
    },
  })
  return rows.map((row) => ({ ...row, salaries: row.salaries.map((salary) => ({ ...salary, lines: linesAsNumbers(salary.lines) })) }))
}

// What a pay run's deductions and checks need to know about its people (payroll stages 4-5): birth date (the EPS age limit), gender
// (gendered professional-tax slabs), disability (the higher ESIC ceiling), joining / leaving (ESIC coverage, the TDS
// months), the payroll facts of their statutory details, and their salaries up to `to` (ESIC coverage is decided by the
// salary at the start of each ESIC period).
// data access: the people of one pay run - the payroll service found the run with whole-company Payroll scope first
export async function listPayrollFacts(employeeIds: number[], to: Date, db: DbClient = prisma) {
  const rows = await db.employee.findMany({
    where: { id: { in: employeeIds } },
    select: {
      id: true,
      dateOfBirth: true,
      gender: true,
      isPhysicallyDisabled: true,
      dateOfJoining: true,
      dateOfLeaving: true,
      statutory: { select: { pfApplicable: true, pfOnFullWages: true, epsMember: true, uan: true, esicIpNumber: true } },
      salaries: {
        where: { effectiveFrom: { lte: to } },
        orderBy: { effectiveFrom: 'asc' },
        select: { effectiveFrom: true, lines: { select: { salaryComponentId: true, monthlyAmount: true } } },
      },
      // the run's checks (stage 5): which identity documents they have (the type only - never a number) and their salary
      // account's IFSC and holder (never the account number)
      identityDocuments: { select: { type: true } },
      bankAccounts: { where: { isSalaryAccount: true }, select: { ifsc: true, accountHolderName: true } },
    },
  })
  return rows.map(({ identityDocuments, bankAccounts, ...row }) => ({
    ...row,
    salaries: row.salaries.map((salary) => ({ ...salary, lines: linesAsNumbers(salary.lines) })),
    hasPan: identityDocuments.some((d) => d.type === 'PAN'),
    hasAadhaar: identityDocuments.some((d) => d.type === 'AADHAAR'),
    salaryAccount: bankAccounts[0] ? { complete: !!bankAccounts[0].ifsc && !!bankAccounts[0].accountHolderName } : null,
  }))
}

// Scoped active / on-notice employee metadata for the pre-payroll readiness & missing-records audit (boolean indicators only; never raw secrets).
export async function listReadinessFacts(scope: DataScope, companyIds: number[], asOf: Date, db: DbClient = prisma) {
  if (!companyIds.length) return []
  const rows = await db.employee.findMany({
    where: {
      AND: [
        scopeWhere(scope),
        { companyId: { in: companyIds }, status: { in: ['ACTIVE', 'ON_NOTICE'] }, dateOfJoining: { lte: asOf } },
      ],
    },
    orderBy: [{ companyId: 'asc' }, { employeeCode: 'asc' }],
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      status: true,
      companyId: true,
      plantId: true,
      departmentId: true,
      dateOfBirth: true,
      workLocationId: true,
      company: { select: { id: true, code: true, name: true } },
      plant: { select: { id: true, plantCode: true, name: true } },
      department: { select: { id: true, name: true } },
      workLocation: { select: { id: true, name: true, stateCode: true, countryCode: true } },
      statutory: { select: { pfApplicable: true, uan: true, esicIpNumber: true } },
      salaries: { where: { effectiveFrom: { lte: asOf } }, orderBy: { effectiveFrom: 'desc' }, take: 1, select: { currency: true } },
      identityDocuments: { where: { type: { in: ['PAN', 'AADHAAR'] } }, select: { type: true } },
      bankAccounts: { where: { isSalaryAccount: true }, select: { ifsc: true, accountHolderName: true } },
    },
  })
  return rows.map(({ identityDocuments, bankAccounts, salaries, dateOfBirth, ...row }) => ({
    ...row,
    hasDob: dateOfBirth !== null,
    hasSalary: salaries.length > 0,
    salaryCurrency: salaries[0]?.currency ?? null,
    hasPan: identityDocuments.some((d) => d.type === 'PAN'),
    hasAadhaar: identityDocuments.some((d) => d.type === 'AADHAAR'),
    bankState: !bankAccounts[0]
      ? ('MISSING' as const)
      : bankAccounts[0].ifsc && bankAccounts[0].accountHolderName
        ? ('COMPLETE' as const)
        : ('INCOMPLETE' as const),
  }))
}

// What a payslip prints about its people (payroll stage 6, approved by the user 2026-11-27): name, joining / leaving, the
// designation of the job-timeline row in force on `to`, the salary account's bank and its ENCRYPTED number, the PAN's
// encrypted number (selected only here - the user chose full numbers on the payslip), UAN, PF number and ESIC IP number.
// data access: the people of one pay run - the payroll service found the run with whole-company Payroll and Salary scope first
export function listPayslipFacts(employeeIds: number[], to: Date, db: DbClient = prisma) {
  return db.employee.findMany({
    where: { id: { in: employeeIds } },
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      dateOfJoining: true,
      dateOfLeaving: true,
      jobRecords: { where: { effectiveFrom: { lte: to } }, orderBy: { effectiveFrom: 'desc' }, take: 1, select: { designation: { select: { name: true } } } },
      statutory: { select: { uan: true, pfNumber: true, esicIpNumber: true } },
      bankAccounts: { where: { isSalaryAccount: true }, take: 1, select: { bankName: true, accountNumberEncrypted: true } },
      identityDocuments: { where: { type: 'PAN' }, select: { numberEncrypted: true } },
    },
  })
}

// Each of these employees' salary account as it is now - the bank, the ENCRYPTED number (copied as it is onto a payment,
// never decrypted here), its last 4 digits and IFSC (payroll stage 6 slice 2, approved by the user 2026-11-28)
// data access: the people of a payment batch - the payroll service checked Payroll payments over their whole company first
export function listSalaryAccounts(employeeIds: number[], db: DbClient = prisma) {
  return db.employeeBankAccount.findMany({
    where: { employeeId: { in: employeeIds }, isSalaryAccount: true },
    select: { employeeId: true, bankName: true, accountNumberEncrypted: true, accountNumberLast4: true, ifsc: true },
  })
}

// These employees' salary rows in force from before `effectiveBefore` that were added or corrected after `changedAfter`,
// the earliest first (payroll stage 7: a salary changed for a month older than the arrears look-back is listed for HR)
// data access: the people of one pay run - the payroll service found the run with whole-company Payroll scope first
export function listSalaryChanges(employeeIds: number[], effectiveBefore: Date, changedAfter: Date, db: DbClient = prisma) {
  return db.employeeSalary.findMany({
    where: { employeeId: { in: employeeIds }, effectiveFrom: { lt: effectiveBefore }, updatedAt: { gt: changedAfter } },
    orderBy: { effectiveFrom: 'asc' },
    select: { employeeId: true, effectiveFrom: true, updatedAt: true },
  })
}

// Each of these employees' PF UAN and ESIC insurance number as they are now (payroll stage 6 slice 3: who can go into a PF
// or ESIC return)
// data access: the people of an approved run - the payroll service checked Statutory deposits over their whole company first
export function listStatutoryNumbers(employeeIds: number[], db: DbClient = prisma) {
  return db.employeeStatutory.findMany({ where: { employeeId: { in: employeeIds } }, select: { employeeId: true, uan: true, esicIpNumber: true } })
}

// Each of these employees' PAN, ENCRYPTED - selected only here and for the payslip (payroll stage 7, the tax year part 4:
// the user chose the full PAN on the TDS sheets HR prepares the returns from, 2026-12-08)
// data access: the people of approved pay runs - the payroll service checked Salary View over their whole company first
// (with Statutory deposits or Payroll View over it)
export function listPans(employeeIds: number[], db: DbClient = prisma) {
  return db.employeeIdentityDocument.findMany({ where: { employeeId: { in: employeeIds }, type: 'PAN' }, select: { employeeId: true, numberEncrypted: true } })
}

// The salary that applies today (the newest one already in effect), with its monthly breakup in the components'
// order, or null - confidential: only for the employee and SALARY READ (checked in the service)
// the salary in force today - or on `on` (a confirmation letter prints the salary of its confirmation date, 2026-12-14)
export async function findCurrentSalary(employeeId: number, db: DbClient = prisma, on: Date = new Date()) {
  const row = await db.employeeSalary.findFirst({
    where: { employeeId, effectiveFrom: { lte: on } },
    orderBy: { effectiveFrom: 'desc' },
    select: {
      effectiveFrom: true,
      annualCtc: true,
      performancePayAnnual: true,
      currency: true,
      note: true,
      // the structure the breakup was worked out by, when recorded (2026-12-19)
      salaryStructure: { select: { id: true, name: true } },
      lines: {
        select: { monthlyAmount: true, salaryComponent: { select: { id: true, name: true, kind: true } } },
        orderBy: [{ salaryComponent: { displayOrder: 'asc' } }, { salaryComponent: { name: 'asc' } }],
      },
    },
  })
  return row && { ...row, lines: linesAsNumbers(row.lines) }
}

// The employee with this exact (upper-case) code, or null.
// By the employee's code - or a code they had before a company transfer (2026-11-20)
export async function findByCode(employeeCode: string, db: DbClient = prisma) {
  const byCode = await db.employee.findUnique({ where: { employeeCode }, select: employeeSelect })
  if (byCode) return byCode
  const former = await db.employeeFormerCode.findUnique({ where: { employeeCode }, select: { employee: { select: employeeSelect } } })
  return former?.employee ?? null
}

// The profile of the employee with this exact (upper-case) code, or null - with their HOD post as it is now
// By the employee's code - or a code they had before a company transfer (2026-11-20)
export async function findProfileByCode(employeeCode: string, db: DbClient = prisma) {
  const now = new Date()
  const select = { ...profileSelect, hodPost: hodPostSelect(now), chosenHod: chosenHodSelect(now) }
  const byCode = await db.employee.findUnique({ where: { employeeCode }, select })
  if (byCode) return byCode
  const former = await db.employeeFormerCode.findUnique({ where: { employeeCode }, select: { employee: { select } } })
  return former?.employee ?? null
}

// Only an explicitly chosen number, after getEmployeeFor and assertPart. Recheck the legal placement in the
// same read as the ciphertext, so a concurrent transfer cannot expose a number outside the checked placement.
export async function findSensitiveNumber(
  employee: { id: number; companyId: number; plantId: number; departmentId: number },
  kind: 'IDENTITY' | 'BANK',
  id: number,
  db: DbClient = prisma,
) {
  const where = { id, employeeId: employee.id, employee: { companyId: employee.companyId, plantId: employee.plantId, departmentId: employee.departmentId } }
  if (kind === 'IDENTITY') {
    const row = await db.employeeIdentityDocument.findFirst({ where, select: { numberEncrypted: true } })
    return row?.numberEncrypted ?? null
  }
  const row = await db.employeeBankAccount.findFirst({ where, select: { accountNumberEncrypted: true } })
  return row?.accountNumberEncrypted ?? null
}

// The id of the employee using this work e-mail (lower case), or null.
export function findIdByWorkEmail(workEmail: string, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { workEmail }, select: { id: true, employeeCode: true } })
}

export type DirectoryFilter = {
  // whose employees may be listed (data access - required, so no list can leave it out) and whose PF / ESIC numbers may
  // be filtered on
  scope: DataScope
  numbersScope: DataScope
  search?: string | undefined
  companyIds?: number[] | undefined
  plantIds?: number[] | undefined
  workLocationIds?: number[] | undefined
  departmentIds?: number[] | undefined
  costCenterIds?: number[] | undefined
  misCompanyIds?: number[] | undefined
  misPlantIds?: number[] | undefined
  misDepartmentIds?: number[] | undefined
  designationIds?: number[] | undefined
  gradeIds?: number[] | undefined
  employmentTypes?: EmploymentType[] | undefined
  workforceCategories?: WorkforceCategory[] | undefined
  joiningTypes?: JoiningType[] | undefined
  salesGroups?: (SalesClassification | 'NONE')[] | undefined
  // the employees who report to the employee with this (upper-case) code
  reportingManagerCode?: string | undefined
  // WORKING: active and on notice
  status?: EmployeeStatus | 'WORKING' | undefined
  numbersPending?: boolean | undefined
  joinedFrom?: Date | undefined
}

// PF / ESIC numbers still to record: the UAN or PF member number where PF applies, the ESIC IP number where ESIC
// applies (as the service's pendingNumbers)
const numbersPendingWhere: Prisma.EmployeeWhereInput = {
  statutory: {
    OR: [
      { pfApplicable: true, uan: null },
      { pfApplicable: true, pfNumber: null },
      { esicApplicable: true, esicIpNumber: null },
    ],
  },
}

// Shared filter matching MIS company (OUMIS company -> cost-centre company -> legal company)
// The MIS / working placement filters (2026-12-02): OUMIS company, plant and department - the OUMIS post when there is one,
// else the cost centre's, else the legal placement. ONE copy: the directory and the attendance lock's review (2026-12-18).
function misWhere(filter: { misCompanyIds?: number[] | undefined; misPlantIds?: number[] | undefined; misDepartmentIds?: number[] | undefined }): Prisma.EmployeeWhereInput[] {
  return [
    ...(filter.misCompanyIds?.length ? [misCompanyWhere(filter.misCompanyIds)] : []),
    ...(filter.misPlantIds?.length
      ? [
          {
            OR: [
              { oumisPost: { is: { plantId: { in: filter.misPlantIds } } } },
              { oumisPostId: null, costCenter: { is: { plantId: { in: filter.misPlantIds } } } },
              { oumisPostId: null, costCenterId: null, plantId: { in: filter.misPlantIds } },
            ],
          },
        ]
      : []),
    ...(filter.misDepartmentIds?.length
      ? [
          {
            OR: [
              { oumisPost: { is: { departmentId: { in: filter.misDepartmentIds } } } },
              { oumisPostId: null, departmentId: { in: filter.misDepartmentIds } },
            ],
          },
        ]
      : []),
  ]
}

function misCompanyWhere(companyIds: number[]): Prisma.EmployeeWhereInput {
  return {
    OR: [
      { oumisPost: { is: { plant: { is: { companyId: { in: companyIds } } } } } },
      { oumisPostId: null, costCenter: { is: { companyId: { in: companyIds } } } },
      { oumisPostId: null, costCenterId: null, companyId: { in: companyIds } },
    ],
  }
}

// The directory's counts (the employees in `scope`, whatever the filters): by status, joined since `monthStart`, and the
// active employees (in `numbers` too) whose PF / ESIC numbers are not all recorded
export async function summary(monthStart: Date, scopes: { scope: DataScope; numbers: DataScope }, db: DbClient = prisma) {
  const inScope = directoryScopeWhere(scopes.scope)
  const [byStatus, joinedThisMonth, numbersPending] = await Promise.all([
    db.employee.groupBy({ by: ['status'], where: inScope, _count: { _all: true } }),
    db.employee.count({ where: { AND: [inScope, { dateOfJoining: { gte: monthStart } }] } }),
    db.employee.count({ where: { AND: [inScope, scopeWhere(scopes.numbers), { status: 'ACTIVE' }, numbersPendingWhere] } }),
  ])
  const count = (status: EmployeeStatus) => byStatus.find((row) => row.status === status)?._count._all ?? 0
  return { active: count('ACTIVE'), onNotice: count('ON_NOTICE'), exited: count('EXITED'), joinedThisMonth, numbersPending }
}

// The filters as a query. `search`: every word must match the code or a part of the name ("demo hr" finds "Demo HR
// Head"). `except`: leave one filter out (for that filter's counts).
const any = <T>(values: T[] | undefined) => (values?.length ? { in: values } : undefined)
function directoryWhere(filter: DirectoryFilter, except?: DirectoryFacet): Prisma.EmployeeWhereInput {
  const words = (filter.search ?? '').split(/\s+/).filter(Boolean)
  return {
    ...(except !== 'companyId' && filter.companyIds?.length && { companyId: any(filter.companyIds) }),
    ...(except !== 'plantId' && filter.plantIds?.length && { plantId: any(filter.plantIds) }),
    ...(except !== 'workLocationId' && filter.workLocationIds?.length && { workLocationId: any(filter.workLocationIds) }),
    ...(except !== 'departmentId' && filter.departmentIds?.length && { departmentId: any(filter.departmentIds) }),
    ...(except !== 'costCenterId' && filter.costCenterIds?.length && { costCenterId: any(filter.costCenterIds) }),
    ...(except !== 'designationId' && filter.designationIds?.length && { designationId: any(filter.designationIds) }),
    ...(except !== 'gradeId' && filter.gradeIds?.length && { gradeId: any(filter.gradeIds) }),
    ...(except !== 'employmentType' && filter.employmentTypes?.length && { employmentType: any(filter.employmentTypes) }),
    ...(except !== 'workforceCategory' && filter.workforceCategories?.length && { workforceCategory: any(filter.workforceCategories) }),
    ...(filter.reportingManagerCode !== undefined && { reportingManager: { employeeCode: filter.reportingManagerCode } }),
    ...(except !== 'joiningType' && filter.joiningTypes?.length && { joiningType: any(filter.joiningTypes) }),
    ...(filter.status !== undefined && { status: filter.status === 'WORKING' ? { in: ['ACTIVE', 'ON_NOTICE'] } : filter.status }),
    ...(filter.joinedFrom !== undefined && { dateOfJoining: { gte: filter.joinedFrom } }),
    AND: [
      directoryScopeWhere(filter.scope),
      ...misWhere(filter),
      ...(except !== 'salesClassification' && filter.salesGroups?.length ? [{ OR: filter.salesGroups.map(group => ({ salesClassification: group === 'NONE' ? null : group })) }] : []),
      ...(filter.numbersPending ? [scopeWhere(filter.numbersScope), numbersPendingWhere] : []),
      ...words.map((word) => ({
        OR: [
          { employeeCode: { contains: word, mode: 'insensitive' as const } },
          { firstName: { contains: word, mode: 'insensitive' as const } },
          { middleName: { contains: word, mode: 'insensitive' as const } },
          { lastName: { contains: word, mode: 'insensitive' as const } },
        ],
      })),
    ],
  }
}

export type DirectorySort = { field: 'code' | 'name' | 'joined' | 'designation' | 'department' | 'company'; direction: 'asc' | 'desc' }
function directoryOrder({ field, direction }: DirectorySort): Prisma.EmployeeOrderByWithRelationInput[] {
  const then: Prisma.EmployeeOrderByWithRelationInput = { employeeCode: 'asc' }
  switch (field) {
    case 'name':
      return [{ firstName: direction }, { lastName: direction }, then]
    case 'joined':
      return [{ dateOfJoining: direction }, then]
    case 'designation':
      return [{ designation: { name: direction } }, then]
    case 'department':
      return [{ department: { name: direction } }, then]
    case 'company':
      return [{ company: { code: direction } }, then]
    default:
      return [{ employeeCode: direction }]
  }
}

// Up to 20 employees who have not left, whose code or name matches every word - the people pickers (code, name,
// designation and company only). `hodsOnly`: only those who head at least one post now - the picker of an employee's HOD
// data access: whole group on purpose - the people pickers (code, name, designation, company only - agreed 2026-11-18)
export function searchPeople(words: string[], hodsOnly = false, db: DbClient = prisma) {
  const now = new Date()
  return db.employee.findMany({
    where: {
      status: { not: 'EXITED' },
      ...(hodsOnly && { hodAppointments: { some: { startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] } } }),
      AND: words.map((word) => ({
        OR: [
          { employeeCode: { contains: word, mode: 'insensitive' as const } },
          // a code they had before a company transfer (2026-11-20)
          { formerCodes: { some: { employeeCode: { contains: word, mode: 'insensitive' as const } } } },
          { firstName: { contains: word, mode: 'insensitive' as const } },
          { middleName: { contains: word, mode: 'insensitive' as const } },
          { lastName: { contains: word, mode: 'insensitive' as const } },
        ],
      })),
    },
    orderBy: { employeeCode: 'asc' },
    take: 20,
    select: { employeeCode: true, firstName: true, middleName: true, lastName: true, designation: { select: { name: true } }, company: { select: { code: true } } },
  })
}

// One page of the directory in the chosen order, and how many employees match in total.
export async function list(
  filter: DirectoryFilter,
  page: { skip: number; take: number },
  sort: DirectorySort = { field: 'code', direction: 'asc' },
  db: DbClient = prisma,
) {
  const where = directoryWhere(filter)
  const [rows, total] = await Promise.all([
    db.employee.findMany({ where, orderBy: directoryOrder(sort), skip: page.skip, take: page.take, select: directorySelect }),
    db.employee.count({ where }),
  ])
  return { rows, total }
}

// How many employees each value of a filter would show, with the other filters applied (a value's count does not
// shrink when another value of the same filter is ticked). Null = not set (e.g. no department).
export type DirectoryFacet = 'companyId' | 'plantId' | 'workLocationId' | 'departmentId' | 'costCenterId' | 'designationId' | 'gradeId' | 'employmentType' | 'workforceCategory' | 'joiningType' | 'salesClassification'
const FACETS: DirectoryFacet[] = ['companyId', 'plantId', 'workLocationId', 'departmentId', 'costCenterId', 'designationId', 'gradeId', 'employmentType', 'workforceCategory', 'joiningType', 'salesClassification']
export async function facets(filter: DirectoryFilter, db: DbClient = prisma) {
  const counts = await Promise.all(
    FACETS.map(async (facet) => {
      const rows = (await db.employee.groupBy({ by: [facet], where: directoryWhere(filter, facet), _count: { _all: true } })) as unknown as (Record<
        DirectoryFacet,
        string | number | null
      > & { _count: { _all: number } })[]
      return [facet, rows.map((row) => ({ value: facet === 'salesClassification' ? row[facet] ?? 'NONE' : row[facet], count: row._count._all }))] as const
    }),
  )
  return Object.fromEntries(counts) as Record<DirectoryFacet, { value: string | number | null; count: number }[]>
}

// The pre-employment medical of an employee's joining record (null when they did not join through the system)
export function findOnboardingMedical(employeeId: number, db: DbClient = prisma) {
  return db.employeeOnboarding.findUnique({ where: { employeeId }, select: { id: true, medicalResult: true } })
}

// Records the doctor's report on the joining record (it exists - checked by the caller)
export function updateOnboardingMedical(
  employeeId: number,
  data: { medicalResult: MedicalResult; medicalExamDate: Date; medicalExaminer: string; medicalRestrictions: string | null },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.employeeOnboarding.update({
    where: { employeeId },
    data: { ...data, ...updatedBy(actorId) },
    select: { medicalResult: true, medicalExamDate: true, medicalExaminer: true, medicalRestrictions: true },
  })
}

// The joining record's office-use checklist of an employee (null when they did not join through the system)
export function findOnboardingChecklist(employeeId: number, db: DbClient = prisma) {
  return db.employeeOnboarding.findUnique({
    where: { employeeId },
    select: { joiningFormalitiesCompletedAt: true, payrollUpdatedAt: true, idCardIssuedAt: true, inductionDate: true },
  })
}

// Sets the office-use checklist (the joining record is created for an employee who has none)
export function upsertOnboardingChecklist(
  employeeId: number,
  data: {
    joiningFormalitiesCompletedAt?: Date | null
    joiningFormalitiesCompletedById?: number | null
    payrollUpdatedAt?: Date | null
    payrollUpdatedById?: number | null
    idCardIssuedAt?: Date | null
    idCardIssuedById?: number | null
    inductionDate?: Date | null
  },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.employeeOnboarding.upsert({
    where: { employeeId },
    create: { employeeId, ...data, ...createdBy(actorId) },
    update: { ...data, ...updatedBy(actorId) },
    select: { joiningFormalitiesCompletedAt: true, payrollUpdatedAt: true, idCardIssuedAt: true, inductionDate: true },
  })
}

// The employee who already holds this UAN or ESIC IP number, or null
export function findStatutoryNumberOwner(number: { uan: string } | { esicIpNumber: string }, db: DbClient = prisma) {
  return db.employeeStatutory.findFirst({ where: number, select: { employeeId: true, employee: { select: { employeeCode: true } } } })
}

// Sets the PF / ESIC numbers of an employee (their PF / ESIC row is created if they have none yet)
export function upsertStatutoryNumbers(
  employeeId: number,
  numbers: { uan?: string | null; pfNumber?: string | null; esicIpNumber?: string | null; pfOnFullWages?: boolean; epsMember?: boolean },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.employeeStatutory.upsert({
    where: { employeeId },
    create: { employeeId, ...numbers, ...createdBy(actorId) },
    update: { ...numbers, ...updatedBy(actorId) },
    select: { uan: true, pfNumber: true, esicIpNumber: true, pfOnFullWages: true, epsMember: true },
  })
}

// The employee who holds this identity number (looked up by its fingerprint), or null.
// data access: whole group on purpose - an Aadhaar / PAN / passport number must not belong to two employees in any company
export function findByIdentityHash(type: IdentityDocumentType, numberHash: string, db: DbClient = prisma) {
  return db.employee.findFirst({
    where: { identityDocuments: { some: { type, numberHash } } },
    select: { id: true, employeeCode: true, status: true },
  })
}

// Just enough to identify an employee (login, "who is logged in").
const employeeSummarySelect = {
  dateOfLeaving: true,
  id: true,
  employeeCode: true,
  firstName: true,
  middleName: true,
  lastName: true,
  status: true,
  // where they are - for data-access checks (core/auth/scope.ts)
  companyId: true,
  plantId: true,
  departmentId: true,
  // their HOD post (BACKLOG 3e)
  hodPostId: true,
} satisfies Prisma.EmployeeSelect

export function findSummaryById(id: number, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { id }, select: employeeSummarySelect })
}

// One's own facts for the tax calculator (Pay & career, 2026-12-21): what picks a salary structure, the job in force today
// as a pay run copies it (its employment type and its work location's State - professional tax / LWF), and the current
// salary's CTC
export async function findTaxCalculatorFacts(id: number, db: DbClient = prisma) {
  const on = new Date()
  const [employee, job, salary] = await Promise.all([
    db.employee.findUnique({ where: { id }, select: { joiningType: true, employmentType: true, workforceCategory: true } }),
    db.employeeJobRecord.findFirst({ where: { employeeId: id, effectiveFrom: { lte: on } }, orderBy: { effectiveFrom: 'desc' }, select: { employmentType: true, workLocation: { select: { stateCode: true } } } }),
    db.employeeSalary.findFirst({ where: { employeeId: id, effectiveFrom: { lte: on } }, orderBy: { effectiveFrom: 'desc' }, select: { annualCtc: true, currency: true, salaryStructureId: true } }),
  ])
  return employee && { ...employee, employmentType: job?.employmentType ?? employee.employmentType, workLocation: job ? job.workLocation : null, salary }
}

// Who an approval request is about: where they are, their managers, HOD post and chosen HOD (modules/approvals), or null
export function findApprovalSubject(id: number, db: DbClient = prisma) {
  return db.employee.findUnique({
    where: { id },
    select: { ...employeeSummarySelect, reportingManagerId: true, functionalManagerId: true, chosenHodId: true },
  })
}

// Where someone is placed, legally and as they work (OUMIS post, cost centre) - announcements, 2026-12-16
export function findWorkPlaces(id: number, db: DbClient = prisma) {
  return db.employee.findUnique({
    where: { id },
    select: {
      companyId: true,
      plantId: true,
      departmentId: true,
      oumisPost: { select: { plantId: true, departmentId: true, plant: { select: { companyId: true } } } },
      costCenter: { select: { companyId: true, plantId: true } },
    },
  })
}

// Name and work e-mail - to e-mail an employee (e.g. the HR person who sent an offer)
export function findMailContactById(id: number, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { id }, select: { firstName: true, middleName: true, lastName: true, workEmail: true } })
}

// Code, name, status, personal e-mail and company of an employee - for e-mails about their login, or null
export function findContactByCode(employeeCode: string, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { employeeCode }, select: { ...employeeSummarySelect, personalEmail: true, company: { select: { name: true } } } })
}

// By the employee's code - or a code they had before a company transfer (2026-11-20: it still signs them in, finds them,
// and is never given to anyone else)
export async function findSummaryByCode(employeeCode: string, db: DbClient = prisma) {
  const byCode = await db.employee.findUnique({ where: { employeeCode }, select: employeeSummarySelect })
  if (byCode) return byCode
  const former = await db.employeeFormerCode.findUnique({ where: { employeeCode }, select: { employee: { select: employeeSummarySelect } } })
  return former?.employee ?? null
}

// B3, the annual CTC statement (approved by the user 2026-12-10): whom a whole-company statement is for - active or on
// notice in the company with a salary in force on the day
// data access: one company's people for payroll's CTC statement batch - its service checked Payroll Edit and Salary View
// over the whole company when the batch was asked for (the job works on that batch)
export function listForCtcStatements(companyId: number, onDay: Date, db: DbClient = prisma) {
  return db.employee.findMany({
    where: { companyId, status: { in: ['ACTIVE', 'ON_NOTICE'] }, salaries: { some: { effectiveFrom: { lte: onDay } } } },
    orderBy: { id: 'asc' },
    select: { id: true, employeeCode: true },
  })
}

// --- A2, logins in bulk (2026-12-10) ---

export type WithoutLoginFilter = { scope: DataScope; today: Date; companyId?: number | undefined; plantId?: number | undefined; departmentId?: number | undefined; search?: string | undefined }
// (still with the company: active or on notice, not past their leaving date; no login - a condition, never a list of ids)
const withoutLoginWhere = (filter: WithoutLoginFilter): Prisma.EmployeeWhereInput => ({
  AND: [
    scopeWhere(filter.scope),
    { account: null, status: { in: ['ACTIVE', 'ON_NOTICE'] }, OR: [{ dateOfLeaving: null }, { dateOfLeaving: { gte: filter.today } }] },
    ...(filter.companyId !== undefined ? [{ companyId: filter.companyId }] : []),
    ...(filter.plantId !== undefined ? [{ plantId: filter.plantId }] : []),
    ...(filter.departmentId !== undefined ? [{ departmentId: filter.departmentId }] : []),
    ...(filter.search
      ? filter.search.split(/\s+/).filter(Boolean).map((word) => ({
          OR: [
            { employeeCode: { contains: word, mode: 'insensitive' as const } },
            { firstName: { contains: word, mode: 'insensitive' as const } },
            { middleName: { contains: word, mode: 'insensitive' as const } },
            { lastName: { contains: word, mode: 'insensitive' as const } },
          ],
        }))
      : []),
  ],
})
const hasNoAddress: Prisma.EmployeeWhereInput = { workEmail: null, personalEmail: null }

// The people without a login inside the scope (Roles & access Edit), a page of them, and how many have no e-mail address
export async function listWithoutLogin(filter: WithoutLoginFilter, page: { skip: number; take: number }, db: DbClient = prisma) {
  const where = withoutLoginWhere(filter)
  const [rows, total, withoutAddress] = await Promise.all([
    db.employee.findMany({
      where,
      orderBy: [{ employeeCode: 'asc' }],
      skip: page.skip,
      take: page.take,
      select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, workEmail: true, personalEmail: true, company: { select: { code: true } }, plant: { select: { name: true } }, department: { select: { name: true } } },
    }),
    db.employee.count({ where }),
    db.employee.count({ where: { AND: [where, hasNoAddress] } }),
  ])
  return { rows, total, withoutAddress }
}

// The codes of the people without a login inside the scope who have an e-mail address ("all matching"), at most `take`
export async function listCodesWithoutLogin(filter: WithoutLoginFilter, take: number, db: DbClient = prisma) {
  const rows = await db.employee.findMany({ where: { AND: [withoutLoginWhere(filter), { NOT: hasNoAddress }] }, orderBy: [{ employeeCode: 'asc' }], take, select: { employeeCode: true } })
  return rows.map((r) => r.employeeCode)
}

// Where these employees are, whether they can still log in and where a login's e-mail would go
// data access: the people of a bulk-login call or sheet (at most 5,000) - the accounts service checks each against the
// viewer's Roles & access Edit range before anything is said or done about them
export function listLoginContacts(by: { ids: number[] } | { codes: string[] }, db: DbClient = prisma) {
  return db.employee.findMany({
    where: 'ids' in by ? { id: { in: by.ids } } : { employeeCode: { in: by.codes } },
    select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, status: true, dateOfLeaving: true, companyId: true, plantId: true, departmentId: true, workEmail: true, personalEmail: true, company: { select: { name: true } } },
  })
}

// A code retired by a company transfer (2026-11-20)
export function createFormerCode(
  data: { employeeId: number; employeeCode: string; companyId: number; usedUntil: Date; jobChangeRequestId: number | null },
  actorId: ActorId,
  db: DbClient = prisma,
) {
  return db.employeeFormerCode.create({ data: { ...data, ...createdBy(actorId) }, select: { id: true } })
}

// The codes the employee had before, the latest first
export function listFormerCodes(employeeId: number, db: DbClient = prisma) {
  return db.employeeFormerCode.findMany({
    where: { employeeId },
    orderBy: { usedUntil: 'desc' },
    select: { employeeCode: true, usedUntil: true, company: { select: { code: true, name: true } } },
  })
}

// data access: by ids the caller already holds - names of who did something, and logins / sessions the service filters by data access
export function listSummariesByIds(ids: number[], db: DbClient = prisma) {
  return db.employee.findMany({ where: { id: { in: ids } }, select: employeeSummarySelect })
}

// Code, name and status of the employee with this (lower-case) work e-mail, or null - signing in with the e-mail
export function findSummaryByWorkEmail(workEmail: string, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { workEmail }, select: employeeSummarySelect })
}

// Employees with this mobile (its last 10 digits, however written) or this e-mail (personal or work) - a possible
// duplicate of a candidate
// data access: whole group on purpose - an offer's possible duplicates (shown as code + name outside the viewer's data access - A5)
export function findByContact(contact: { mobileDigits: string | null; email: string | null }, db: DbClient = prisma) {
  const or: Prisma.EmployeeWhereInput[] = []
  if (contact.mobileDigits) or.push({ mobile: { contains: contact.mobileDigits } })
  if (contact.email) or.push({ personalEmail: contact.email }, { workEmail: contact.email })
  if (!or.length) return Promise.resolve([])
  return db.employee.findMany({
    where: { OR: or },
    take: 5,
    select: {
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      status: true,
      mobile: true,
      personalEmail: true,
      workEmail: true,
      // where they are (data access)
      companyId: true,
      plantId: true,
      departmentId: true,
    },
  })
}

// --- for attendance (2026-11-16) ---

// The employees attendance works on: employed at some point between `from` and `to`, optionally only these ids /
// placements / matching a search; with what the day's calculation needs (work location's time zone, joining / leaving)
// `scope`: whose attendance may be listed (data access - required; the reporting tree and system steps pass SYSTEM_SCOPE
// with the ids)
export async function listAttendancePeople(
  filter: {
    scope: DataScope
    ids?: number[]
    salesGroup?: 'SALES' | 'NON_SALES' | 'NONE'
    companyIds?: number[]
    // (plants and cost centres: the Schedules list's filters - 2026-11-23)
    plantIds?: number[]
    workLocationIds?: number[]
    departmentIds?: number[]
    costCenterIds?: number[]
    // (the attendance month lock's review - 2026-12-18: the directory's filters)
    employmentTypes?: EmploymentType[]
    workforceCategories?: WorkforceCategory[]
    designationIds?: number[]
    gradeIds?: number[]
    misCompanyIds?: number[]
    misPlantIds?: number[]
    misDepartmentIds?: number[]
    search?: string
    from: Date
    to: Date
  },
  db: DbClient = prisma,
) {
  const words = (filter.search ?? '').split(/\s+/).filter(Boolean)
  // everyone the filter asks for, or only these of them
  const where = (ids: number[] | undefined) => ({
      ...(ids && { id: { in: ids } }),
      ...(filter.companyIds?.length && { companyId: { in: filter.companyIds } }),
      ...(filter.workLocationIds?.length && { workLocationId: { in: filter.workLocationIds } }),
      ...(filter.departmentIds?.length && { departmentId: { in: filter.departmentIds } }),
      ...(filter.plantIds?.length && { plantId: { in: filter.plantIds } }),
      ...(filter.costCenterIds?.length && { costCenterId: { in: filter.costCenterIds } }),
      ...(filter.employmentTypes?.length && { employmentType: { in: filter.employmentTypes } }),
      ...(filter.workforceCategories?.length && { workforceCategory: { in: filter.workforceCategories } }),
      ...(filter.designationIds?.length && { designationId: { in: filter.designationIds } }),
      ...(filter.gradeIds?.length && { gradeId: { in: filter.gradeIds } }),
      dateOfJoining: { lte: filter.to },
      OR: [{ dateOfLeaving: null }, { dateOfLeaving: { gte: filter.from } }],
      // (the scope inside AND - spread next to the OR above it would be overwritten)
      AND: [
        scopeWhere(filter.scope),
        ...misWhere(filter),
        ...(filter.salesGroup ? [{ salesClassification: filter.salesGroup === 'NONE' ? null : filter.salesGroup }] : []),
        ...words.map((word) => ({
          OR: [
            { employeeCode: { contains: word, mode: 'insensitive' as const } },
            { firstName: { contains: word, mode: 'insensitive' as const } },
            { lastName: { contains: word, mode: 'insensitive' as const } },
          ],
        })),
      ],
  })
  const read = (ids: number[] | undefined) => db.employee.findMany({
    where: where(ids),
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      status: true,
      salesClassification: true,
      companyId: true,
      // (where they are - data access)
      plantId: true,
      departmentId: true,
      workLocationId: true,
      reportingManagerId: true,
      dateOfJoining: true,
      dateOfLeaving: true,
      workEmail: true,
      personalEmail: true,
      company: { select: { code: true } },
      workLocation: { select: { name: true, timezone: true } },
      department: { select: { name: true } },
      designation: { select: { name: true } },
      plant: { select: { plantCode: true, name: true } },
      costCenter: { select: { code: true } },
    },
  })
  // the usual call - a person, a team, a batch of people: one query
  if (filter.ids && filter.ids.length <= IDS_AT_ONCE) return read(filter.ids)
  // everyone, or a very long list: their ids in the same order first, then the rows some at a time (`readInBatches` -
  // one query cannot carry more than 32,767 values, and each row's relations are read by its id)
  const asked = filter.ids && new Set(filter.ids)
  const ids = (await db.employee.findMany({ where: where(undefined), orderBy: { employeeCode: 'asc' }, select: { id: true } })).map((row) => row.id).filter((id) => !asked || asked.has(id))
  return inOrderOf(ids, await readInBatches(ids, read))
}

// --- for leave (2026-11-22) ---

// The employees leave works on: employed on `on` (or at some point from..to), optionally only these ids / placements /
// matching a search - with what the leave rules need (gender, employment type, joining / leaving). `scope`: whose leave
// may be listed (data access - required; the reporting tree, the HOD department and the credit job pass SYSTEM_SCOPE with
// the ids / for everyone)
export function listLeavePeople(
  filter: { scope: DataScope; ids?: number[]; salesGroup?: 'SALES' | 'NON_SALES' | 'NONE'; companyIds?: number[]; departmentIds?: number[]; search?: string; from: Date; to: Date },
  db: DbClient = prisma,
) {
  const words = (filter.search ?? '').split(/\s+/).filter(Boolean)
  return db.employee.findMany({
    where: {
      ...(filter.ids && { id: { in: filter.ids } }),
      ...(filter.companyIds?.length && { companyId: { in: filter.companyIds } }),
      ...(filter.departmentIds?.length && { departmentId: { in: filter.departmentIds } }),
      dateOfJoining: { lte: filter.to },
      OR: [{ dateOfLeaving: null }, { dateOfLeaving: { gte: filter.from } }],
      // (the scope inside AND - spread next to the OR above it would be overwritten)
      AND: [
        scopeWhere(filter.scope),
        ...(filter.salesGroup ? [{ salesClassification: filter.salesGroup === 'NONE' ? null : filter.salesGroup }] : []),
        ...words.map((word) => ({
          OR: [
            { employeeCode: { contains: word, mode: 'insensitive' as const } },
            { firstName: { contains: word, mode: 'insensitive' as const } },
            { lastName: { contains: word, mode: 'insensitive' as const } },
          ],
        })),
      ],
    },
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      status: true,
      salesClassification: true,
      gender: true,
      employmentType: true,
      dateOfJoining: true,
      dateOfLeaving: true,
      // (their teammates - the team coverage warning)
      reportingManagerId: true,
      // (where they are - data access)
      companyId: true,
      plantId: true,
      departmentId: true,
      company: { select: { code: true } },
      department: { select: { name: true } },
      designation: { select: { name: true } },
    },
  })
}

// The ids of the employees who report to any of these managers (one level)
// data access: the reporting tree - a relationship, not data-access rows
export async function listDirectReportIds(managerIds: number[], db: DbClient = prisma) {
  if (!managerIds.length) return []
  return (await db.employee.findMany({ where: { reportingManagerId: { in: managerIds } }, select: { id: true } })).map((r) => r.id)
}

// The employees with these (upper-case) codes: code -> id
// data access: codes to ids only - the services then check each employee's data access
export async function mapCodesToIds(codes: string[], db: DbClient = prisma) {
  if (!codes.length) return new Map<string, number>()
  const [rows, former] = await Promise.all([
    db.employee.findMany({ where: { employeeCode: { in: codes } }, select: { id: true, employeeCode: true } }),
    // a code someone had before a company transfer still matches them (e.g. punches sent with the old code - 2026-11-20)
    db.employeeFormerCode.findMany({ where: { employeeCode: { in: codes } }, select: { employeeId: true, employeeCode: true } }),
  ])
  return new Map([...former.map((f) => [f.employeeCode, f.employeeId] as const), ...rows.map((r) => [r.employeeCode, r.id] as const)])
}

// Name, status and e-mail addresses of several employees - to e-mail them (reminders)
// data access: the e-mail addresses of people the service already chose (reminder recipients)
export function listMailContactsByIds(ids: number[], db: DbClient = prisma) {
  return db.employee.findMany({
    where: { id: { in: ids } },
    select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, status: true, dateOfLeaving: true, workEmail: true, personalEmail: true },
  })
}

// --- The company directory and the org chart (2026-11-21) ---

// What everyone may see of a colleague - basic fields only: never personal contacts, IDs, salary, documents
const colleagueSelect = {
  id: true,
  employeeCode: true,
  firstName: true,
  middleName: true,
  lastName: true,
  dateOfJoining: true,
  dateOfBirth: true,
  bloodGroup: true,
  workEmail: true,
  reportingManagerId: true,
  company: { select: { id: true, code: true, name: true } },
  plant: { select: { id: true, plantCode: true, name: true } },
  department: { select: { id: true, name: true } },
  designation: { select: { name: true } },
  workLocation: { select: { name: true } },
  reportingManager: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
  _count: { select: { directReports: { where: { status: { not: 'EXITED' as const } } } } },
} satisfies Prisma.EmployeeSelect
export type ColleagueRow = Prisma.EmployeeGetPayload<{ select: typeof colleagueSelect }>

export type ColleagueFilter = {
  words: string[]
  companyIds?: number[] | undefined
  plantIds?: number[] | undefined
  departmentIds?: number[] | undefined
  // my team: who reports to this employee
  reportingManagerId?: number | undefined
  // my department: these employees (the HOD's)
  ids?: number[] | undefined
  // only these (data access): the directory's Excel export of "everyone" (the user, 2026-11-24 - an export holds only
  // the records the viewer's access covers; the page itself stays open to all)
  scope?: DataScope | undefined
}

// One page of the directory, by name
// data access: the company directory - every logged-in employee sees everyone working now in every company, basic fields
// only (the user, 2026-11-21)
export async function listDirectory(filter: ColleagueFilter, paging: { skip: number; take: number }, db: DbClient = prisma) {
  const where: Prisma.EmployeeWhereInput = {
    AND: [
      { status: { not: 'EXITED' } },
      ...filter.words.map((word) => ({
        OR: [
          { employeeCode: { contains: word, mode: 'insensitive' as const } },
          { firstName: { contains: word, mode: 'insensitive' as const } },
          { middleName: { contains: word, mode: 'insensitive' as const } },
          { lastName: { contains: word, mode: 'insensitive' as const } },
        ],
      })),
      ...(filter.companyIds?.length ? [{ companyId: { in: filter.companyIds } }] : []),
      ...(filter.plantIds?.length ? [{ plantId: { in: filter.plantIds } }] : []),
      ...(filter.departmentIds?.length ? [{ departmentId: { in: filter.departmentIds } }] : []),
      ...(filter.reportingManagerId !== undefined ? [{ reportingManagerId: filter.reportingManagerId }] : []),
      ...(filter.ids ? [{ id: { in: filter.ids } }] : []),
      ...(filter.scope ? [directoryScopeWhere(filter.scope)] : []),
    ],
  }
  const [rows, total] = await Promise.all([
    db.employee.findMany({ where, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { employeeCode: 'asc' }], ...paging, select: colleagueSelect }),
    db.employee.count({ where }),
  ])
  return { rows, total }
}

// One colleague as the directory shows them, if working now
// data access: the company directory / org chart - basic fields of anyone working now (the user, 2026-11-21)
export function findDirectoryEntry(where: { employeeCode: string } | { id: number }, db: DbClient = prisma) {
  return db.employee.findFirst({ where: { ...where, status: { not: 'EXITED' } }, select: colleagueSelect })
}

// Headcount of people working now, by place and classification (gender, age band, grade, designation and tenure too -
// the service shows gender and age band only where the viewer sees personal details).
// data access: `scope` is required (scopeWhere). `postIds` with `hod`, when set, also includes the employees whose HOD
// the caller is (hodPeopleWhere: those on these posts who were given no other HOD, and those given the caller) —
// the service passes only the caller's own current posts (the HOD relationship, section 8 rule 7). `exceptId` drops
// the HOD from that count, matching My department.
export type OrganisationCountFilter = {
  scope: DataScope
  payrollScope?: DataScope | undefined
  basis?: 'MIS' | 'LEGAL' | undefined
  companyId?: number | undefined
  postIds?: number[] | undefined
  // the caller as an HOD now (their id, and everyone who heads a post now) - with `postIds`, whose HOD they are
  hod?: { hodId: number; hodIds: number[] } | undefined
  exceptId?: number | undefined
  salesGroup?: SalesClassification | 'NONE' | undefined
}

function organisationCoverage(filter: OrganisationCountFilter): Prisma.EmployeeWhereInput {
  // Prisma can drop an empty object inside OR: an unrestricted active-role scope must stay unrestricted.
  if (filter.scope.slices === 'ALL' || filter.payrollScope?.slices === 'ALL') return {}
  const posts = filter.postIds && filter.hod ? hodPeopleWhere({ ...filter.hod, postIds: filter.postIds }) : null
  if (filter.basis === 'LEGAL') {
    const roleWhere = filter.payrollScope ? { OR: [scopeWhere(filter.scope), scopeWhere(filter.payrollScope)] } : scopeWhere(filter.scope)
    return !posts ? roleWhere : { OR: [roleWhere, posts] }
  }
  const roleWhere = filter.payrollScope ? { OR: [directoryScopeWhere(filter.scope), scopeWhere(filter.payrollScope)] } : directoryScopeWhere(filter.scope)
  return !posts ? roleWhere : { OR: [roleWhere, posts] }
}

function organisationWhere(filter: OrganisationCountFilter, extra?: Prisma.EmployeeWhereInput): Prisma.EmployeeWhereInput {
  const active: Prisma.EmployeeWhereInput = { status: { in: ['ACTIVE', 'ON_NOTICE'] } }
  const companyFilter =
    filter.companyId === undefined
      ? []
      : filter.basis === 'LEGAL'
        ? [{ companyId: filter.companyId }]
        : [misCompanyWhere([filter.companyId])]
  return {
    AND: [
      organisationCoverage(filter),
      ...(filter.salesGroup ? [{ salesClassification: filter.salesGroup === 'NONE' ? null : filter.salesGroup }] : []),
      ...(extra ? [extra] : [active]),
      ...companyFilter,
      ...(filter.exceptId !== undefined ? [{ id: { not: filter.exceptId } }] : []),
    ],
  }
}

export function countOrganisation(filter: OrganisationCountFilter, db: DbClient = prisma) {
  return db.employee.groupBy({
    by: ['companyId', 'plantId', 'departmentId', 'oumisPostId', 'costCenterId', 'status', 'employmentType', 'workforceCategory', 'joiningType', 'gender', 'gradeId', 'designationId', 'salesClassification'],
    where: organisationWhere(filter),
    _count: { _all: true },
  })
}

// Tenure distribution for working employees (counts by placement and joining date, no names/DOBs).
// data access: as countOrganisation - requires `scope` via OrganisationCountFilter.
export function countOrganisationTenure(filter: OrganisationCountFilter, db: DbClient = prisma) {
  return db.employee.groupBy({
    by: ['companyId', 'plantId', 'departmentId', 'oumisPostId', 'costCenterId', 'dateOfJoining'],
    where: organisationWhere(filter),
    _count: { _all: true },
  })
}

// Age-band distribution for working employees (called only when the active role has personal-details access).
// data access: as countOrganisation - requires `scope` via OrganisationCountFilter.
export function countOrganisationAge(filter: OrganisationCountFilter, db: DbClient = prisma) {
  return db.employee.groupBy({
    by: ['companyId', 'plantId', 'departmentId', 'oumisPostId', 'costCenterId', 'dateOfBirth'],
    where: organisationWhere(filter),
    _count: { _all: true },
  })
}

// Joining and leaving dates from `from` to `to` (both included), by place - whatever the status now, as the joiners &
// leavers report counts them (current placement).
// data access: as countOrganisation - the same required `scope`, the caller's own posts and `exceptId`.
export async function countOrganisationMovements(filter: OrganisationCountFilter & { from: Date; to: Date }, db: DbClient = prisma) {
  const by = ['companyId', 'plantId', 'departmentId', 'oumisPostId', 'costCenterId'] as const
  const [joined, left] = await Promise.all([
    db.employee.groupBy({ by: [...by, 'dateOfJoining'], where: organisationWhere(filter, { dateOfJoining: { gte: filter.from, lte: filter.to } }), _count: { _all: true } }),
    db.employee.groupBy({ by: [...by, 'dateOfLeaving'], where: organisationWhere(filter, { dateOfLeaving: { gte: filter.from, lte: filter.to } }), _count: { _all: true } }),
  ])
  return { joined, left }
}

// data access: the group org chart shares the directory's basic work fields with every logged-in employee.
// Read the whole reporting graph once: company boundaries and arbitrary page/depth limits must not split it.
export async function listOrganisationChart(db: DbClient = prisma) {
  // the ids in the chart's order first, then the rows some at a time (`readInBatches`): the whole group must come, and
  // one query cannot carry more than 32,767 values - each row's relations and report count are read by its id
  const ids = (await db.employee.findMany({ where: { status: { not: 'EXITED' } }, orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }, { employeeCode: 'asc' }], select: { id: true } })).map((row) => row.id)
  return inOrderOf(ids, await readInBatches(ids, (some) => db.employee.findMany({ where: { id: { in: some } }, select: colleagueSelect })))
}

// Internal approved probation application: explicit employee identity supplied by the review workflow.
export function findProbationDates(id:number,db:DbClient=prisma) {return db.employee.findUnique({where:{id},select:{status:true,employmentType:true,dateOfJoining:true,dateOfLeaving:true,trainingEndDate:true,probationStartDate:true,probationEndDate:true,confirmationDate:true,contractEndDate:true,noticeMonthsTraining:true}})}

// --- Employment stages (2026-12-12): the planned pay of the stages still ahead ---
const stagePaySelect = {
  stage: true,
  annualCtc: true,
  performancePayAnnual: true,
  currency: true,
  updatedAt: true,
  updatedById: true,
  lines: {
    select: { monthlyAmount: true, salaryComponent: { select: { id: true, name: true, kind: true } } },
    orderBy: [{ salaryComponent: { displayOrder: 'asc' } }, { salaryComponent: { name: 'asc' } }],
  },
} satisfies Prisma.EmployeeStagePaySelect
export async function listStagePays(employeeId: number, db: DbClient = prisma) {
  const rows = await db.employeeStagePay.findMany({ where: { employeeId }, select: stagePaySelect, orderBy: { stage: 'asc' } })
  return rows.map((row) => ({ ...row, lines: linesAsNumbers(row.lines) }))
}
// Replaces the planned pay of the stages named in `stages` (others are kept unless `replaceAll`)
export async function replaceStagePays(
  employeeId: number,
  stages: { stage: 'PROBATION' | 'CONFIRMED'; annualCtc: number; performancePayAnnual: number | null; currency: string; lines: { salaryComponentId: number; monthlyAmount: number }[] }[],
  actorId: ActorId,
  db: DbClient = prisma,
  replaceAll = false,
) {
  await db.employeeStagePay.deleteMany({ where: { employeeId, ...(!replaceAll && { stage: { in: stages.map((s) => s.stage) } }) } })
  for (const s of stages) {
    await db.employeeStagePay.create({
      data: {
        employeeId,
        stage: s.stage,
        annualCtc: s.annualCtc,
        performancePayAnnual: s.performancePayAnnual,
        currency: s.currency,
        ...createdBy(actorId),
        lines: { create: s.lines.map((l) => ({ ...l, ...createdBy(actorId) })) },
      },
      select: { id: true },
    })
  }
}
export function deleteStagePay(employeeId: number, stage: 'PROBATION' | 'CONFIRMED', db: DbClient = prisma) {
  return db.employeeStagePay.deleteMany({ where: { employeeId, stage } })
}

// data access: lifecycle writer for the already-authorised approval subject; never a browse API.
export function applyExitNotice(id: number, companyId: number, lwd: Date, actorId: ActorId, db: DbClient = prisma) {
  return db.employee.updateMany({ where: { id, companyId, status: 'ACTIVE', dateOfLeaving: null }, data: { status: 'ON_NOTICE', dateOfLeaving: lwd, ...updatedBy(actorId) } })
}

export function closeExitEmployment(id: number, lwd: Date, actorId: ActorId, db: DbClient = prisma) {
  return db.employee.updateMany({ where: { id, status: 'ON_NOTICE', dateOfLeaving: lwd }, data: { status: 'EXITED', ...updatedBy(actorId) } })
}

// Moves a salary's first day (an approved ARREARS job change - 2026-12-12)
// data access: one employee's salary, written for an approved request the job-changes service checked
export function moveSalaryStart(employeeId: number, from: Date, to: Date, actorId: ActorId, db: DbClient = prisma) {
  return db.employeeSalary.updateMany({ where: { employeeId, effectiveFrom: from }, data: { effectiveFrom: to, ...updatedBy(actorId) } })
}

// --- A training move's PF (employment stages, 2026-12-12) ---
// The PF details in force and the Form 11 facts the EPS rule needs
// data access: one employee, for a training review the probation-reviews service found within its scope
export function findPfFacts(employeeId: number, db: DbClient = prisma) {
  return db.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, dateOfBirth: true, statutory: { select: { pfApplicable: true, uan: true, epsMember: true, wasEpfMember: true, wasEpsMember: true, firstEpfEnrolledOn: true, isEpfMemberBeforeSep2014: true, firstEpfWages: true } } },
  })
}
// PF from the move: PF applicable, the EPS decision and the UAN when known (their PF row is created if they have none)
export function setPfFromMove(employeeId: number, pf: { uan: string | null; epsMember: boolean }, actorId: ActorId, db: DbClient = prisma) {
  const data = { pfApplicable: true, epsMember: pf.epsMember, ...(pf.uan && { uan: pf.uan }) }
  return db.employeeStatutory.upsert({ where: { employeeId }, create: { employeeId, ...data, ...createdBy(actorId) }, update: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}
