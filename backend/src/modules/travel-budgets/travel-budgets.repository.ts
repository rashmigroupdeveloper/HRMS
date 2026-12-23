import { scopeWhere, type DataScope } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'

const select = {
  id: true, reference: true, createdAt: true, employeeId: true, approvalRequestId: true, travelType: true, travelMonth: true,
  travelStart: true, travelEnd: true, region: true, regionOther: true, city: true,
  fromLocation: true, toLocation: true, purposeOfTravel: true, currency: true, costs: true,
  policySnapshot: true, attachment: true, reviewDraft: true, withdrawnAt: true, updatedAt: true,
  approvalRequest: { select: { status: true } },
  employee: { select: {
    employeeCode: true, firstName: true, middleName: true, lastName: true, companyId: true, plantId: true, departmentId: true,
    company: { select: { name: true } }, designation: { select: { name: true } }, department: { select: { name: true } },
  } },
} satisfies Prisma.TravelBudgetSelect

export type BudgetRow = Prisma.TravelBudgetGetPayload<{ select: typeof select }>

export function lock(employeeId: number, db: DbClient) {
  return db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('travel-budget'), ${employeeId}::int)::text`
}

// data access: only reference strings in one second's namespace for unique allocation, never employee details.
export async function nextReference(base: string, db: DbClient) {
  await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('travel-budget-reference'), hashtext(${base}))::text`
  const rows = await db.travelBudget.findMany({ where: { reference: { startsWith: base } }, select: { reference: true } })
  const used = new Set(rows.map(row => row.reference))
  if (!used.has(base)) return base
  let suffix = 1
  while (used.has(`${base}-${String(suffix).padStart(2, '0')}`)) suffix++
  return `${base}-${String(suffix).padStart(2, '0')}`
}

export function find(id: number, db: DbClient = prisma) {
  return db.travelBudget.findUnique({ where: { id }, select })
}

export function findForApproval(approvalRequestId: number, db: DbClient = prisma) {
  return db.travelBudget.findUnique({ where: { approvalRequestId }, select })
}

export function list(scope: DataScope, filter: { employeeId?: number; beforeId?: number }, db: DbClient = prisma) {
  return db.travelBudget.findMany({
    where: { AND: [{ employee: scopeWhere(scope) }, { employeeId: filter.employeeId, id: filter.beforeId ? { lt: filter.beforeId } : undefined }] },
    select,
    orderBy: { id: 'desc' },
    take: 51,
  })
}

// data access: conflicts are checked for the authenticated employee's own itinerary under that employee's lock.
export function findOverlap(employeeId: number, start: Date, end: Date, excludingId: number | undefined, db: DbClient) {
  return db.travelBudget.findFirst({
    where: {
      employeeId, id: excludingId ? { not: excludingId } : undefined, withdrawnAt: null,
      travelStart: { lte: end }, travelEnd: { gte: start },
      approvalRequest: { status: { in: ['PENDING', 'APPROVED'] } },
    },
    select: { id: true, reference: true },
  })
}

// data access: looking up one employee; the caller is the employee or checks the active role's placement access.
export function findEmployee(where: Prisma.EmployeeWhereUniqueInput, db: DbClient = prisma) {
  return db.employee.findUnique({
    where,
    select: {
      id: true, employeeCode: true, companyId: true, plantId: true, departmentId: true,
      domesticTravelLevel: true, internationalTravelLevel: true,
    },
  })
}

export function setLevels(id: number, domesticTravelLevel: string | null, internationalTravelLevel: string | null, actorId: ActorId, db: DbClient) {
  return db.employee.update({ where: { id }, data: { domesticTravelLevel, internationalTravelLevel, ...updatedBy(actorId) }, select: { employeeCode: true } })
}

export function create(data: Omit<Prisma.TravelBudgetUncheckedCreateInput, 'createdById' | 'updatedById'>, actorId: ActorId, db: DbClient) {
  return db.travelBudget.create({ data: { ...data, ...createdBy(actorId) }, select })
}

export function update(id: number, data: Prisma.TravelBudgetUncheckedUpdateInput, actorId: ActorId, db: DbClient) {
  return db.travelBudget.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select })
}

export function deleteDraft(id: number, db: DbClient) {
  return db.travelBudget.delete({ where: { id }, select: { id: true } })
}

const reviewSelect = {
  ...select,
  approvalRequest: { select: { status: true, currentRound: true, steps: { select: {
    id: true, stepNo: true, roundNo: true, status: true, approverId: true, decidedById: true,
    approverType: true, roleId: true, comment: true, decidedAt: true,
  }, orderBy: [{ roundNo: 'asc' }, { stepNo: 'asc' }] } } },
} satisfies Prisma.TravelBudgetSelect

// data access: joins only explicit active-step request ids or steps of the authenticated reviewer;
// the service checks active role and placement before including an open or expired row.
export function reviewRegister(reviewerId: number, activeRequests: number[], range: { from?: Date; until?: Date }, db: DbClient = prisma) {
  return db.travelBudget.findMany({
    where: {
      createdAt: { gte: range.from, lt: range.until },
      OR: [
        { approvalRequestId: { in: activeRequests } },
        { approvalRequest: { steps: { some: { OR: [{ decidedById: reviewerId }, { approverId: reviewerId, status: 'OPEN' }] } } } },
      ],
    },
    select: reviewSelect,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 20_001,
  })
}

// data access: company ids have been explicitly verified against the configured SEA role and its whole-company grants.
export function seaSources(ownerId: number, companyIds: number[], db: DbClient = prisma) {
  return db.travelBudget.findMany({
    where: {
      employeeId: { not: ownerId }, employee: { companyId: { in: companyIds } }, withdrawnAt: null,
      travelType: 'International', region: 'South East Asia', approvalRequest: { status: { in: ['PENDING', 'APPROVED'] } },
    },
    select: reviewSelect, orderBy: [{ travelMonth: 'desc' }, { id: 'asc' }], take: 20_001,
  })
}
