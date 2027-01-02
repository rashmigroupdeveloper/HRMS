import { createdBy, linesAsNumbers, prisma, type ActorId, type DbClient, type EmploymentStage, type Prisma } from '#core/db/prisma'

const revisionSelect = {
  id: true,
  candidateId: true,
  approvalRequestId: true,
  reason: true,
  createdAt: true,
  createdById: true,
  pays: {
    select: {
      stage: true,
      annualCtc: true,
      performancePayAnnual: true,
      salaryStructureId: true,
      lines: { orderBy: [{ salaryComponent: { displayOrder: 'asc' } }, { salaryComponent: { name: 'asc' } }], select: { monthlyAmount: true, salaryComponent: { select: { id: true, name: true } } } },
    },
  },
  request: {
    select: {
      status: true,
      heldReason: true,
      cancelReason: true,
      closedAt: true,
      currentRound: true,
      steps: {
        orderBy: [{ roundNo: 'asc' }, { stepNo: 'asc' }],
        select: {
          id: true, roundNo: true, stepNo: true, approverType: true, roleId: true, roleName: true, approverId: true, note: true,
          status: true, decidedAt: true, decidedById: true, comment: true, isOverride: true, overrideScope: true,
        },
      },
    },
  },
} satisfies Prisma.CandidateSalaryRevisionSelect

type Row = Prisma.CandidateSalaryRevisionGetPayload<{ select: typeof revisionSelect }>
const withAmounts = (row: Row) => ({ ...row, pays: row.pays.map((p) => ({ ...p, lines: linesAsNumbers(p.lines) })) })

export async function findByRequest(approvalRequestId: number, db: DbClient = prisma) {
  const row = await db.candidateSalaryRevision.findUnique({ where: { approvalRequestId }, select: revisionSelect })
  return row && withAmounts(row)
}

// The revision of the candidate still waiting for a decision, or null
export function findWaiting(candidateId: number, db: DbClient = prisma) {
  return db.candidateSalaryRevision.findFirst({ where: { candidateId, request: { status: 'PENDING' } }, select: { id: true, approvalRequestId: true } })
}

// data access: one candidate's revisions - the service checks Onboarding View over the candidate first
export async function listForCandidate(candidateId: number, db: DbClient = prisma) {
  return (await db.candidateSalaryRevision.findMany({ where: { candidateId }, orderBy: { createdAt: 'desc' }, select: revisionSelect })).map(withAmounts)
}

export type NewPay = {
  stage: EmploymentStage
  annualCtc: number
  performancePayAnnual: number | null
  salaryStructureId: number | null
  lines: { salaryComponentId: number; monthlyAmount: number }[]
}
export function create(data: { candidateId: number; approvalRequestId: number; reason: string; pays: NewPay[] }, actorId: ActorId, db: DbClient = prisma) {
  const { pays, ...revision } = data
  return db.candidateSalaryRevision.create({
    data: {
      ...revision,
      ...createdBy(actorId),
      pays: { create: pays.map(({ lines, ...pay }) => ({ ...pay, ...createdBy(actorId), lines: { create: lines.map((line) => ({ ...line, ...createdBy(actorId) })) } })) },
    },
    select: { id: true },
  })
}
