import { type DataScope, scopeWhere } from '#core/auth/scope'
import { prisma, createdBy, updatedBy, readInBatches, inOrderOf, type ActorId, type DbClient, type NewRow, type Prisma } from '#core/db/prisma'

const person = { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true } as const
const select = {
  id: true, title: true, approvalReference: true, approvedOn: true,
  companyId: true, plantId: true, departmentId: true, costCenterId: true, oumisPostId: true,
  workLocationId: true, positionId: true, gradeId: true, managerId: true, hodId: true,
  designationIds: true, annualCtcMin: true, annualCtcMax: true, currency: true, openings: true,
  closedAt: true, createdAt: true, updatedAt: true,
  company: { select: { id: true, code: true, name: true } }, plant: { select: { id: true, plantCode: true, name: true } },
  department: { select: { id: true, name: true } }, costCenter: { select: { id: true, code: true, name: true } },
  workLocation: { select: { id: true, name: true } }, position: { select: { id: true, name: true } }, grade: { select: { id: true, name: true } },
  manager: { select: person }, hod: { select: person },
  candidates: { select: { id: true, status: true, loiNumber: true } },
} satisfies Prisma.ApprovedPositionSelect

export async function list(scope: DataScope, includeClosed: boolean, db: DbClient = prisma) {
  const where = { AND: [scopeWhere(scope), ...(!includeClosed ? [{ closedAt: null }] : [])] } satisfies Prisma.ApprovedPositionWhereInput
  // Group-wide registers take IDs first so relation loading never binds the whole group in one IN list.
  const ids = (await db.approvedPosition.findMany({where,select:{id:true},orderBy:[{createdAt:'desc'},{id:'desc'}]})).map(p=>p.id)
  if (!ids.length) return []
  return inOrderOf(ids, await readInBatches(ids, some => db.approvedPosition.findMany({where:{AND:[where,{id:{in:some}}]},select})))
}
export function find(id: number, db: DbClient = prisma) { return db.approvedPosition.findUnique({ where: { id }, select }) }
export function create(data: NewRow<Prisma.ApprovedPositionUncheckedCreateInput>, actorId: ActorId, db: DbClient = prisma) {
  return db.approvedPosition.create({ data: { ...data, ...createdBy(actorId) }, select })
}
export function update(id: number, data: Prisma.ApprovedPositionUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.approvedPosition.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select })
}
// data access: scoped creation/edit service checks the legal post before offering active manager identities at that site.
export function people(companyId: number, plantId: number, search: string, db: DbClient = prisma) {
  return db.employee.findMany({ where: { companyId, plantId, status: 'ACTIVE', dateOfLeaving: null, account: { is: { disabledAt: null } }, ...(search ? { OR: [{ employeeCode: { contains: search, mode: 'insensitive' } }, { AND: search.trim().split(/\s+/).map(word => ({ OR: [{ firstName: { contains: word, mode: 'insensitive' as const } }, { middleName: { contains: word, mode: 'insensitive' as const } }, { lastName: { contains: word, mode: 'insensitive' as const } }] })) }] } : {}) }, select: person, take: 40, orderBy: { firstName: 'asc' } })
}
// data access: one named reporting manager is validated within the authorized approved position's legal site.
export function manager(id: number, companyId: number, plantId: number, db: DbClient = prisma) {
  return db.employee.findFirst({ where: { id, companyId, plantId, status: 'ACTIVE', dateOfLeaving: null, account: { is: { disabledAt: null } } }, select: person })
}
// data access: resolves the current organizational HOD of a single authorized legal/working post, not a workforce list.
export function hod(plantId: number, departmentId: number, db: DbClient = prisma) {
  return db.hodAppointment.findFirst({ where: { post: { plantId, departmentId, isActive: true }, startsAt: { lte: new Date() }, OR: [{ endsAt: null }, { endsAt: { gt: new Date() } }], employee: { status: 'ACTIVE', dateOfLeaving: null, account: { is: { disabledAt: null } } } }, select: { employee: { select: person } } }).then(r => r?.employee ?? null)
}
