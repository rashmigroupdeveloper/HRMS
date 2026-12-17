import { type DataScope, scopeWhere } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type JoiningType, type NewRow, type Prisma } from '#core/db/prisma'

// Database access for the joining tasks and their types - the only file that queries those tables.

const taskTypeSelect = {
  id: true,
  name: true,
  // the team
  role: { select: { id: true, name: true } },
  description: true,
  // what marking it done records, and (ASSET) the asset category codes the unit may come from
  kind: true,
  assetCategoryCodes: true,
  dueDays: true,
  joiningTypes: true,
  defaultAssigneeId: true,
  isActive: true,
} satisfies Prisma.JoiningTaskTypeSelect

export function listTypes(includeInactive: boolean, db: DbClient = prisma) {
  return db.joiningTaskType.findMany({
    where: includeInactive ? {} : { isActive: true },
    orderBy: [{ dueDays: 'asc' }, { name: 'asc' }],
    select: taskTypeSelect,
  })
}

// The active types for a new employee of this joining type (a type with no joining types is for everyone)
export function listTypesFor(joiningType: JoiningType, db: DbClient = prisma) {
  return db.joiningTaskType.findMany({
    where: { isActive: true, OR: [{ joiningTypes: { isEmpty: true } }, { joiningTypes: { has: joiningType } }] },
    orderBy: [{ dueDays: 'asc' }, { name: 'asc' }],
    select: taskTypeSelect,
  })
}

export function findType(id: number, db: DbClient = prisma) {
  return db.joiningTaskType.findUnique({ where: { id }, select: taskTypeSelect })
}

export function createType(data: NewRow<Prisma.JoiningTaskTypeUncheckedCreateInput>, actorId: ActorId, db: DbClient = prisma) {
  return db.joiningTaskType.create({ data: { ...data, ...createdBy(actorId) }, select: taskTypeSelect })
}

export function updateType(id: number, data: Prisma.JoiningTaskTypeUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.joiningTaskType.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: taskTypeSelect })
}

const taskSelect = {
  id: true,
  name: true,
  team: true,
  description: true,
  kind: true,
  dueDate: true,
  assignedToId: true,
  doneAt: true,
  doneById: true,
  // ASSET, done: the custody record made (the unit is read from the asset stock)
  assetAssignmentId: true,
  // closed without doing it - the reason is the note
  notNeededAt: true,
  notNeededById: true,
  note: true,
  createdAt: true,
  // the team's role now (a reassigned task goes to one of its holders) and what an ASSET task takes now
  taskType: { select: { roleId: true, assetCategoryCodes: true } },
  // whose task it is
  employeeId: true,
  employee: {
    select: {
      employeeCode: true,
      // a WORK_EMAIL task shows the address saved
      workEmail: true,
      firstName: true,
      middleName: true,
      lastName: true,
      dateOfJoining: true,
      status: true,
      company: { select: { code: true } },
      department: { select: { name: true } },
      designation: { select: { name: true } },
      // where they are (data access)
      companyId: true,
      plantId: true,
      departmentId: true,
    },
  },
} satisfies Prisma.JoiningTaskSelect

export type TaskRow = Prisma.JoiningTaskGetPayload<{ select: typeof taskSelect }>

// A task is open until it is done or closed as not needed (2026-12-17)
const OPEN = { doneAt: null, notNeededAt: null } satisfies Prisma.JoiningTaskWhereInput
const CLOSED = { OR: [{ doneAt: { not: null } }, { notNeededAt: { not: null } }] } satisfies Prisma.JoiningTaskWhereInput

// `scope`: whose (new employees') tasks may be listed (data access - required)
export function listTasks(
  filter: { scope: DataScope; done: boolean; assignedToId?: number; team?: string; search?: string; take: number },
  db: DbClient = prisma,
) {
  const search = filter.search
    ? [
        {
          OR: [
            { employeeCode: { contains: filter.search, mode: 'insensitive' as const } },
            { firstName: { contains: filter.search, mode: 'insensitive' as const } },
            { lastName: { contains: filter.search, mode: 'insensitive' as const } },
          ],
        },
      ]
    : []
  return db.joiningTask.findMany({
    where: {
      // `done`: the closed ones - done, or not needed
      ...(filter.done ? CLOSED : OPEN),
      ...(filter.assignedToId !== undefined && { assignedToId: filter.assignedToId }),
      ...(filter.team && { team: filter.team }),
      employee: { AND: [scopeWhere(filter.scope), ...search] },
    },
    // closed: the latest first (closing a task is the last change made to it)
    orderBy: filter.done ? [{ updatedAt: 'desc' }, { id: 'desc' }] : [{ dueDate: 'asc' }, { id: 'asc' }],
    take: filter.take,
    select: taskSelect,
  })
}

// The teams that have open tasks (for the filter), with how many - of one person's tasks, or of all
export function countOpenByTeam(assignedToId: number | undefined, scope: DataScope, db: DbClient = prisma) {
  return db.joiningTask.groupBy({
    by: ['team'],
    where: { ...OPEN, ...(assignedToId !== undefined && { assignedToId }), employee: scopeWhere(scope) },
    _count: { _all: true },
    orderBy: { team: 'asc' },
  })
}

export function listByEmployee(employeeId: number, db: DbClient = prisma) {
  return db.joiningTask.findMany({ where: { employeeId }, orderBy: [{ dueDate: 'asc' }, { id: 'asc' }], select: taskSelect })
}

export function countByEmployee(employeeId: number, db: DbClient = prisma) {
  return db.joiningTask.count({ where: { employeeId } })
}

// Open tasks due on or before this day (for the morning reminder)
// data access: a background job - each person gets their own tasks; HR is e-mailed only about employees inside their data access
export function listOpenDueBy(day: Date, db: DbClient = prisma) {
  return db.joiningTask.findMany({ where: { ...OPEN, dueDate: { lte: day } }, orderBy: [{ team: 'asc' }, { dueDate: 'asc' }], select: taskSelect })
}

// One task at a time: marking it done, undoing, closing and giving it to someone else wait for each other (a second
// click cannot hand over a second unit) - held until the transaction ends. Always taken before the asset stock's locks.
export function lockTask(id: number, db: DbClient = prisma) {
  return db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('joining-task'), ${id})::text`
}

export function findTask(id: number, db: DbClient = prisma) {
  return db.joiningTask.findUnique({ where: { id }, select: taskSelect })
}

export function createTasks(rows: NewRow<Prisma.JoiningTaskUncheckedCreateInput>[], actorId: ActorId, db: DbClient = prisma) {
  return db.joiningTask.createMany({ data: rows.map((row) => ({ ...row, ...createdBy(actorId) })) })
}

export function updateTask(id: number, data: Prisma.JoiningTaskUncheckedUpdateInput, actorId: ActorId, db: DbClient = prisma) {
  return db.joiningTask.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: taskSelect })
}
