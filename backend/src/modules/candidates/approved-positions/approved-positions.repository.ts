import { type DataScope, scopeWhere } from '#core/auth/scope'
import { prisma, createdBy, updatedBy, readInBatches, inOrderOf, type ActorId, type DbClient, type NewRow, type Prisma } from '#core/db/prisma'

const person = { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true } as const
const select = {
  id: true, title: true, approvalReference: true, approvedOn: true,
  companyId: true, plantId: true, departmentId: true, costCenterId: true, oumisPostId: true,
  workLocationId: true, positionId: true, gradeId: true, managerId: true, hodId: true,
  annualCtcMin: true, annualCtcMax: true, currency: true, openings: true,
  closedAt: true, createdAt: true, createdById: true, updatedAt: true,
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
const activeLogin = { status: 'ACTIVE', dateOfLeaving: null, account: { is: { disabledAt: null } } } satisfies Prisma.EmployeeWhereInput

// data access: Onboarding Edit at the vacancy or candidate permits name/code lookup of active managers or appointed HODs.
export async function people(search: string, eligibility: Prisma.EmployeeWhereInput, db: DbClient = prisma) {
  if (!/[\p{L}\p{N}].*[\p{L}\p{N}]/su.test(search)) return []
  // PostgreSQL ILIKE treats %, _ and the escape character specially, including for insensitive equality.
  const literal = search.trim().replace(/[\\%_]/g, '\\$&')
  const [exact, matches] = await Promise.all([
    db.employee.findFirst({
      where: { ...eligibility, ...activeLogin, employeeCode: { equals: literal, mode: 'insensitive' } },
      select: person, orderBy: { id: 'asc' },
    }),
    db.employee.findMany({
      where: {
        ...eligibility, ...activeLogin,
        AND: literal.split(/\s+/).map(word => {
          const part = { contains: word, mode: 'insensitive' as const }
          return { OR: [{ employeeCode: part }, { firstName: part }, { middleName: part }, { lastName: part }] }
        }),
      },
      select: person, take: 40, orderBy: [{ firstName: 'asc' }, { id: 'asc' }],
    }),
  ])
  return exact ? [exact, ...matches.filter(p => p.id !== exact.id)].slice(0, 40) : matches
}
// data access: the named manager is one active login anywhere in the group, checked by id after the vacancy placement is authorized.
export function manager(id: number, db: DbClient = prisma) {
  return db.employee.findFirst({ where: { id, ...activeLogin }, select: person })
}
function currentAppointment(at = new Date()): Prisma.HodAppointmentWhereInput {
  return { post: { isActive: true }, startsAt: { lte: at }, OR: [{ endsAt: null }, { endsAt: { gt: at } }] }
}
// data access: the named HOD is one current appointment anywhere in the group, checked by id after the vacancy placement is authorized.
export function appointedHod(id: number, db: DbClient = prisma) {
  return db.employee.findFirst({ where: { id, ...activeLogin, hodAppointments: { some: currentAppointment() } }, select: person })
}
// data access: resolves the current organizational HOD of a single authorized legal/working post, not a workforce list.
export function hod(plantId: number, departmentId: number, db: DbClient = prisma) {
  const at = new Date()
  return db.hodAppointment.findFirst({ where: { post: { plantId, departmentId, isActive: true }, startsAt: { lte: at }, OR: [{ endsAt: null }, { endsAt: { gt: at } }], employee: { status: 'ACTIVE', dateOfLeaving: null, account: { is: { disabledAt: null } } } }, select: { employee: { select: person } } }).then(r => r?.employee ?? null)
}

// data access: only detect collisions on one ATS reference, including outside scope. No record is returned to ATS until scoped.
export async function atsReference(approvalReference: string, db: DbClient) {
  const matches = await db.approvedPosition.findMany({ where: { approvalReference }, select: { id: true }, take: 2 })
  // A manual correction after a lost response must not make the original reference available again.
  const moved = await db.auditLog.findFirst({
    where: { model: 'ApprovedPosition', changes: { path: ['approvalReference', '0'], equals: approvalReference },
      ...(matches.length === 1 && { NOT: { recordId: matches[0]!.id } }) },
    select: { id: true },
  })
  return { ambiguous: !!moved || matches.length > 1, id: matches[0]?.id }
}

// data access: resolve only an active login by exact work address. Reject ambiguous case variants.
export function atsManager(email: string, db: DbClient) {
  return db.employee.findMany({
    where: { ...activeLogin, workEmail: { equals: email.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } },
    select: person, take: 2,
  })
}

export function atsPlacements(scope: DataScope, managerId: number, db: DbClient) {
  const post = { id: true, isActive: true, plant: { select: { id: true, name: true, isActive: true, companyId: true } },
    department: { select: { id: true, name: true, isActive: true } } } as const
  return db.employee.findMany({
    where: { AND: [scopeWhere(scope), { OR: [{ id: managerId }, { reportingManagerId: managerId }] }],
      status: 'ACTIVE', dateOfLeaving: null, company: { isActive: true }, plant: { isActive: true },
      department: { isActive: true }, plantDepartment: { isActive: true } },
    distinct: ['plantId', 'departmentId', 'oumisPostId', 'costCenterId'],
    select: { company: { select: { id: true, name: true } }, plantDepartment: { select: post }, oumisPost: { select: post },
      costCenter: { select: { id: true, name: true, code: true, isActive: true, companyId: true, plantId: true } } },
    orderBy: { id: 'asc' },
  })
}

// data access: only the current HODs for the working posts already authorized by atsPlacements.
export function atsHods(postIds: number[], db: DbClient) {
  return db.hodAppointment.findMany({
    where: { ...currentAppointment(), postId: { in: postIds }, employee: activeLogin },
    select: { postId: true, employee: { select: { ...person, workEmail: true } } },
  })
}

// Group-wide hiring choices contain no employee records.
export async function atsCatalog(db: DbClient) {
  const options = { where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } } as const
  return {
    workLocation: await db.workLocation.findMany(options),
    position: await db.position.findMany(options),
    grade: await db.grade.findMany(options),
    designation: await db.designation.findMany(options),
  }
}
