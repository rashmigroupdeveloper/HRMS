import { type DataScope, scopeWhere } from '#core/auth/scope'
import { createdBy, linesAsNumbers, prisma, updatedBy, type ActorId, type CandidateStatus, type DbClient, type NewRow, type Prisma } from '#core/db/prisma'

// Database access for candidates - the only file that queries the candidates table.

const candidateSelect = {
  id: true,
  approvedPositionId: true, hiringReason: true, replacementEmployeeId: true,
  approvedPosition: { select: { id: true, title: true, approvalReference: true, companyId: true, plantId: true, departmentId: true,
    positionId: true, costCenterId: true, oumisPostId: true, workLocationId: true, gradeId: true, managerId: true, hodId: true,
    annualCtcMin: true, annualCtcMax: true, currency: true, closedAt: true,
    manager: { select: { employeeCode: true } },
    // the position the letters print (HR's LOIs: "post of Designation (Position) - Department", 2026-12-14)
    position: { select: { name: true } },
  } },
  replacementEmployee: { select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, companyId: true, plantId: true, departmentId: true } },
  // person
  salutation: true,
  firstName: true,
  middleName: true,
  lastName: true,
  mobile: true,
  personalEmail: true,
  address: true,
  // offer terms
  company: { select: { id: true, code: true, name: true } },
  plant: { select: { id: true, plantCode: true, name: true } },
  workLocation: { select: { id: true, name: true, countryCode: true } },
  // the candidate's own position (2026-12-18); empty on older candidates, who print the vacancy's
  position: { select: { id: true, name: true } },
  department: { select: { id: true, name: true } },
  designation: { select: { id: true, name: true } },
  grade: { select: { id: true, name: true } },
  joiningType: true,
  employmentType: true,
  workforceCategory: true,
  annualCtc: true,
  performancePayAnnual: true,
  ctcCurrency: true,
  // the structure the breakup was worked out by (a record only - 2026-12-19)
  salaryStructureId: true,
  proposedJoiningDate: true,
  contractEndDate: true,
  offerValidUntil: true,
  probationMonths: true,
  noticeMonthsProbation: true,
  noticeMonthsConfirmed: true,
  // employment stages (2026-12-12)
  trainingMonths: true,
  noticeMonthsTraining: true,
  offerNumber: true,
  // the Letter of Intent sent before the full offer (2026-11-16)
  loiNumber: true,
  loiAcceptedAt: true,
  // progress
  status: true,
  offerSentAt: true,
  acceptedAt: true,
  closedAt: true,
  closeReason: true,
  joiningConfirmedAt: true,
  // the joining form: opens at acceptance or when HR sends its link (2026-11-20); submitted (signed online) by the
  // candidate / sent back by HR
  joiningFormOnAcceptance: true,
  joiningFormOpenedAt: true,
  // the documents this offer asks for on top of the pack's (2026-11-20)
  extraRequiredDocuments: true,
  joiningFormSubmittedAt: true,
  joiningFormReturnedAt: true,
  // the employee created on the joining day (JOINED)
  employeeId: true,
  employee: { select: { employeeCode: true } },
  // the profile photo (2026-12-19): the newest PHOTO image not deleted or rejected - as the printed joining form takes it
  documents: {
    where: { type: 'PHOTO', isDeleted: false, verificationStatus: { not: 'REJECTED' }, mimeType: { in: ['image/jpeg', 'image/png'] } },
    orderBy: { createdAt: 'desc' },
    take: 1,
    select: { verificationStatus: true },
  },
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CandidateSelect

// Who recorded the linked vacancy. The list and the candidate page name this person; create and update keep the shared select.
// One candidate: also the medical result (health data - not shown in lists) and who did each step.
const vacancyCreatorSelect = {
  ...candidateSelect.approvedPosition.select,
  createdAt: true,
  createdById: true,
} satisfies Prisma.ApprovedPositionSelect

const candidateDetailSelect = {
  ...candidateSelect,
  approvedPosition: { select: vacancyCreatorSelect },
  // background at the interview (2026-12-28) - not shown in lists
  dateOfBirth: true,
  totalExperienceYears: true,
  lastCompany: true,
  existingAnnualCtc: true,
  finalInterviewer: true,
  recruiterName: true,
  createdById: true,
  updatedById: true,
  offerSentById: true,
  acceptedById: true,
  loiAcceptedById: true,
  closedById: true,
  joiningConfirmedById: true,
  joiningFormOpenedById: true,
  // the candidate's online signature of the joining form, and HR's reason for sending it back
  joiningFormSubmittedById: true,
  joiningFormSignedName: true,
  joiningFormDeclaration: true,
  joiningFormSignIp: true,
  joiningFormSignUserAgent: true,
  joiningFormReturnedById: true,
  joiningFormReturnReason: true,
  // HR's fitness declaration (2026-12-14), then the doctor's report
  medicalDeclaration: true,
  medicalDeclarationNote: true,
  medicalDeclaredAt: true,
  medicalDeclaredById: true,
  medicalResult: true,
  medicalExamDate: true,
  medicalExaminer: true,
  medicalRestrictions: true,
  // the salary breakup, in the order of the salary components
  salaryLines: {
    select: { monthlyAmount: true, salaryComponent: { select: { id: true, name: true, kind: true } } },
    orderBy: [{ salaryComponent: { displayOrder: 'asc' } }, { salaryComponent: { name: 'asc' } }],
  },
  // the planned pay of the later stages (2026-12-12), probation before confirmed
  stagePays: {
    select: {
      stage: true,
      annualCtc: true,
      performancePayAnnual: true,
      lines: {
        select: { monthlyAmount: true, salaryComponent: { select: { id: true, name: true, kind: true } } },
        orderBy: [{ salaryComponent: { displayOrder: 'asc' } }, { salaryComponent: { name: 'asc' } }],
      },
    },
    orderBy: { stage: 'asc' },
  },
} satisfies Prisma.CandidateSelect


// `scope`: whose candidates may be listed (data access - required, so no list can leave it out)
export function list(
  filter: { scope: DataScope; status?: CandidateStatus | undefined; companyId?: number | undefined },
  db: DbClient = prisma,
) {
  return db.candidate.findMany({
    where: {
      AND: [scopeWhere(filter.scope)],
      ...(filter.status !== undefined && { status: filter.status }),
      ...(filter.companyId !== undefined && { companyId: filter.companyId }),
    },
    orderBy: { createdAt: 'desc' },
    select: {
      ...candidateSelect,
      createdById: true,
      approvedPosition: { select: vacancyCreatorSelect },
      recruitmentApprovals: { take: 1, orderBy: { revision: 'desc' }, select: {
        managerId: true, hodId: true, hrHeadId: true, ceoId: true,
        request: { select: { status: true, heldReason: true, currentRound: true, steps: {
          orderBy: { stepNo: 'asc' }, select: { roundNo: true, stepNo: true, status: true, approverId: true, decidedById: true },
        } } },
      } },
    },
  })
}

// The salary breakup's amounts as numbers (2 decimals - 2026-11-24)
type DetailRecord = Prisma.CandidateGetPayload<{ select: typeof candidateDetailSelect }>
const withAmounts = (row: DetailRecord) => ({
  ...row,
  totalExperienceYears: row.totalExperienceYears === null ? null : Number(row.totalExperienceYears),
  salaryLines: linesAsNumbers(row.salaryLines),
  stagePays: row.stagePays.map((s) => ({ ...s, lines: linesAsNumbers(s.lines) })),
})
const maybeWithAmounts = (row: DetailRecord | null) => (row ? withAmounts(row) : null)

// The candidate with this id, or null.
export async function findById(id: number, db: DbClient = prisma) {
  return maybeWithAmounts(await db.candidate.findUnique({ where: { id }, select: candidateDetailSelect }))
}

export async function create(data: NewRow<Prisma.CandidateUncheckedCreateInput>, actorId: ActorId, db: DbClient = prisma) {
  return withAmounts(await db.candidate.create({ data: { ...data, ...createdBy(actorId) }, select: candidateDetailSelect }))
}

export async function update(id: number, data: Prisma.CandidateUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return withAmounts(await db.candidate.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: candidateDetailSelect }))
}

// Changes the candidate only while they are still in `status` (the one read before) - false when someone changed it a
// moment before (2026-11-23, the review: a candidate's accept and HR's withdraw at the same moment - the last write won)
export async function updateIfStatus(
  id: number,
  status: CandidateStatus | readonly CandidateStatus[],
  data: Prisma.CandidateUncheckedUpdateManyInput,
  actorId: ActorId,
  db: DbClient = prisma,
) {
  const result = await db.candidate.updateMany({
    where: { id, status: typeof status === 'string' ? status : { in: [...status] } },
    data: { ...data, ...updatedBy(actorId) },
  })
  return result.count === 1
}

// Replaces the offer's salary breakup with `lines`
export async function replaceSalaryLines(
  candidateId: number,
  lines: { salaryComponentId: number; monthlyAmount: number }[],
  actorId: ActorId,
  db: DbClient = prisma,
) {
  await db.candidateSalaryLine.deleteMany({ where: { candidateId } })
  if (lines.length) {
    await db.candidateSalaryLine.createMany({ data: lines.map((line) => ({ ...line, candidateId, ...createdBy(actorId) })) })
  }
}

// Replaces the offer's planned stage pay (2026-12-12) with `stages`
export async function replaceStagePays(
  candidateId: number,
  stages: { stage: 'PROBATION' | 'CONFIRMED'; annualCtc: number; performancePayAnnual?: number | null | undefined; salaryLines?: { salaryComponentId: number; monthlyAmount: number }[] | undefined }[],
  actorId: ActorId,
  db: DbClient = prisma,
) {
  await db.candidateStagePay.deleteMany({ where: { candidateId } })
  for (const s of stages) {
    await db.candidateStagePay.create({
      data: {
        candidateId,
        stage: s.stage,
        annualCtc: s.annualCtc,
        performancePayAnnual: s.performancePayAnnual ?? null,
        ...createdBy(actorId),
        lines: { create: (s.salaryLines ?? []).map((l) => ({ ...l, ...createdBy(actorId) })) },
      },
      select: { id: true },
    })
  }
}

// Offers sent whose "valid until" date has passed without an answer (the worker marks them expired)
// data access: a background job (offers past their date become EXPIRED) - every company, no logged-in person
export function listUnansweredExpired(today: Date, db: DbClient = prisma) {
  return db.candidate.findMany({ where: { status: 'OFFERED', offerValidUntil: { lt: today } }, select: { id: true } })
}

// Accepted candidates joining between these days whose joining is not confirmed yet
// data access: a background job - each HR person is e-mailed only about the candidates inside their data access (accountsService.mailRecipientsFor)
export function listUnconfirmedJoining(from: Date, to: Date, db: DbClient = prisma) {
  return db.candidate.findMany({
    where: { status: 'ACCEPTED', joiningConfirmedAt: null, proposedJoiningDate: { gte: from, lte: to } },
    orderBy: { proposedJoiningDate: 'asc' },
    // (where they are: each reminder goes only to HR whose data access covers them)
    select: {
      id: true,
      firstName: true,
      middleName: true,
      lastName: true,
      proposedJoiningDate: true,
      company: { select: { id: true, code: true } },
      plant: { select: { id: true } },
      department: { select: { id: true } },
    },
  })
}

// Every joining-form session of the candidate (candidates.portal) - ended when HR sends a new link (2026-11-23). Here, not in
// portal.repository: the offer letters (which send the link) cannot depend on the portal, which depends on them.
export function deletePortalSessions(candidateId: number, db: DbClient = prisma) {
  return db.candidateSession.deleteMany({ where: { candidateId } })
}

// Exact external receipt lookup, inside the integration account's legal placement scope.
export function findAtsReceipt(selectionId: string, scope: DataScope, db: DbClient = prisma) {
  return db.candidate.findFirst({
    where: { AND: [scopeWhere(scope), { atsSelectionId: selectionId }] },
    select: { id: true, atsIntakeHash: true, approvedPositionId: true, status: true, employeeId: true, joiningFormOpenedAt: true,
      recruitmentApprovals: { take: 1, orderBy: { revision: 'desc' }, select: { request: { select: { status: true } } } },
      offerLetters: { take: 1, orderBy: { id: 'desc' }, select: { kind: true } },
    },
  })
}
