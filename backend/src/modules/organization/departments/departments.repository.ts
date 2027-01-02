import { prisma, type DbClient, type Prisma, createdBy, updatedBy, type ActorId, type NewRow } from '#core/db/prisma'

const departmentSelect = { id: true, code: true, name: true, isActive: true } satisfies Prisma.DepartmentSelect

// `plantId`: only the departments that run at that plant (not retired there)
export function list(filter: { includeInactive: boolean; plantId?: number | undefined }, db: DbClient = prisma) {
  return db.department.findMany({
    where: {
      ...(!filter.includeInactive && { isActive: true }),
      // (a department retired at the plant no longer runs there)
      ...(filter.plantId !== undefined && { plants: { some: { plantId: filter.plantId, isActive: true } } }),
    },
    orderBy: { name: 'asc' },
    select: departmentSelect,
  })
}

export function create(data: NewRow<Prisma.DepartmentCreateInput>, actorId: ActorId, db: DbClient = prisma) {
  return db.department.create({ data: { ...data, ...createdBy(actorId) }, select: departmentSelect })
}

export function update(id: number, data: Prisma.DepartmentUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.department.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: departmentSelect })
}

export function findById(id: number, db: DbClient = prisma) {
  return db.department.findUnique({ where: { id }, select: departmentSelect })
}

// How many records of each kind name the department - itself, or as the department of a plant (a working post, an HOD
// post). Being ticked at a plant alone is not a use: nobody was ever placed there.
// data access: a master is deleted only when nobody in any company uses it; only the kinds in use are told, never whose
export async function countUses(id: number, db: DbClient = prisma) {
  const post = { departmentId: id }
  const [own, hodAppointments, hodEmployees, oumisEmployees, oumisJobRecords, oumisJobChanges, oumisPayroll, oumisVacancies, approvalTargets, reviewPlacements] = await Promise.all([
    db.department.findUniqueOrThrow({
      where: { id },
      select: {
        _count: {
          select: {
            employees: true, candidates: true, approvedPositions: true, roleScopes: true, announcementAudiences: true, jobRecords: true,
            jobChanges: true, payrollSegments: true, canteenPolicies: true, canteenBookings: true, guestHouseCharges: true,
          },
        },
      },
    }),
    db.hodAppointment.count({ where: { post } }),
    db.employee.count({ where: { hodPost: post } }),
    db.employee.count({ where: { oumisPost: post } }),
    db.employeeJobRecord.count({ where: { oumisPost: post } }),
    db.jobChangeRequest.count({ where: { oumisPost: post } }),
    db.payrollRunSalarySegment.count({ where: { oumisPost: post } }),
    db.approvedPosition.count({ where: { oumisPost: post } }),
    // these two keep the id without a foreign key, so the database would not stop the delete
    db.approvalRequest.count({ where: { targetDepartmentId: id } }),
    db.probationReview.count({ where: { proposalDepartmentId: id } }),
  ])
  return { ...own._count, hodAppointments, hodEmployees, oumisEmployees, oumisJobRecords, oumisJobChanges, oumisPayroll, oumisVacancies, approvalTargets, reviewPlacements }
}

// Deletes a department nobody uses, with its ticks at plants. Anything still naming it is refused by the database.
export async function remove(id: number, db: DbClient) {
  await db.plantDepartment.deleteMany({ where: { departmentId: id } })
  return db.department.delete({ where: { id }, select: { id: true } })
}
