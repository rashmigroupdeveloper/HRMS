import { type DataScope, directoryScopeWhere, scopeWhere } from '#core/auth/scope'
import { createdBy, prisma, updatedBy, type ActorId, type DbClient, type Prisma } from '#core/db/prisma'

// Database access for HOD appointments (BACKLOG 3e - an HOD post is a plant-department, changed with the user 2026-11-19)
// and the employees' HOD post. The posts themselves (plant-departments) come from the organization module.
// An appointment runs from `startsAt` until `endsAt` (not included; empty = no end) - see organization.prisma.

const personSelect = {
  id: true,
  employeeCode: true,
  firstName: true,
  middleName: true,
  lastName: true,
  status: true,
  dateOfLeaving: true,
  plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true } } } },
  oumisPost: { select: { plant: { select: { id: true, plantCode: true, name: true, company: { select: { id: true, code: true } } } } } },
} satisfies Prisma.EmployeeSelect

const appointmentSelect = {
  id: true,
  postId: true,
  startsAt: true,
  endsAt: true,
  createdById: true,
  employee: { select: personSelect },
} satisfies Prisma.HodAppointmentSelect

// not over at `now`: no end, or an end after it
const notOver = (now: Date) => ({ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }) satisfies Prisma.HodAppointmentWhereInput
// going on at `now`: begun, and not over
const goingOn = (now: Date) => ({ AND: [{ startsAt: { lte: now } }, notOver(now)] }) satisfies Prisma.HodAppointmentWhereInput

// The appointments not over at `now` - the ones going on and the upcoming ones - earliest first
// data access: HOD posts are places, not people's records - the service keeps the ones inside the viewer's data access
export function listOpenAppointments(now: Date, db: DbClient = prisma) {
  return db.hodAppointment.findMany({ where: notOver(now), orderBy: [{ startsAt: 'asc' }, { id: 'asc' }], select: appointmentSelect })
}

// A post's appointments, the latest first - its history
// data access: one post's history - the service checked that the post is inside the viewer's data access
export function listAppointmentsOfPost(postId: number, db: DbClient = prisma) {
  return db.hodAppointment.findMany({ where: { postId }, orderBy: [{ startsAt: 'desc' }, { id: 'desc' }], select: appointmentSelect })
}

// Every appointment of these posts, by post and earliest first - to change them
// data access: posts the service checked first
export function listAppointmentsOfPosts(postIds: number[], db: DbClient = prisma) {
  if (!postIds.length) return Promise.resolve([])
  return db.hodAppointment.findMany({ where: { postId: { in: postIds } }, orderBy: [{ postId: 'asc' }, { startsAt: 'asc' }], select: appointmentSelect })
}

// An employee's appointments, the latest first - the posts they head, will head or headed
export function listAppointmentsOfEmployee(employeeId: number, db: DbClient = prisma) {
  return db.hodAppointment.findMany({ where: { employeeId }, orderBy: [{ startsAt: 'desc' }, { id: 'desc' }], select: appointmentSelect })
}

// Who heads the post at `now` (an employee id), or null - an approval step named to the HOD (modules/approvals)
export async function findHolderAt(postId: number, now: Date, db: DbClient = prisma) {
  const row = await db.hodAppointment.findFirst({ where: { AND: [{ postId }, goingOn(now)] }, select: { employeeId: true } })
  return row?.employeeId ?? null
}

// The posts the employee heads at `now`
export async function listPostIdsHeldAt(employeeId: number, now: Date, db: DbClient = prisma) {
  const rows = await db.hodAppointment.findMany({ where: { AND: [{ employeeId }, goingOn(now)] }, select: { postId: true } })
  return rows.map((row) => row.postId)
}

// How many posts the employee heads at `now`
export function countHeldAt(employeeId: number, now: Date, db: DbClient = prisma) {
  return db.hodAppointment.count({ where: { AND: [{ employeeId }, goingOn(now)] } })
}

// Holds these posts until the transaction ends, so two changes of one post's HOD at the same moment run one after the
// other and the second sees the first (a lock of its own - no table row is locked; in id order, so two calls never wait
// on each other). The database also refuses two appointments of a post that overlap (hod_appointments_no_overlap).
export async function lockPosts(postIds: number[], db: DbClient) {
  for (const id of [...new Set(postIds)].sort((a, b) => a - b)) {
    await db.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('hod-post'), ${id}::int)::text AS locked`
  }
}

export function createAppointments(rows: { postId: number; employeeId: number; startsAt: Date }[], actorId: ActorId, db: DbClient = prisma) {
  return db.hodAppointment.createMany({ data: rows.map((row) => ({ ...row, ...createdBy(actorId) })) })
}

// Sets when an appointment ends (null: no end) - or, for one that has not begun, when it starts
export function updateAppointment(id: number, data: { startsAt?: Date; endsAt?: Date | null }, actorId: ActorId, db: DbClient = prisma) {
  return db.hodAppointment.update({ where: { id }, data: { ...data, ...updatedBy(actorId) }, select: { id: true } })
}

// Removes appointments that have not begun (cancelled - they never took effect; the change history keeps them)
export function deleteAppointments(ids: number[], db: DbClient = prisma) {
  return db.hodAppointment.deleteMany({ where: { id: { in: ids } } })
}

// --- the employees ---

// The employee with this (upper-case) code - whether they left - or null
export function findEmployeeByCode(employeeCode: string, db: DbClient = prisma) {
  return db.employee.findUnique({ where: { employeeCode }, select: personSelect })
}

// Everyone who heads at least one post at `now` (their employee ids). A chosen HOD (employees.chosen_hod_id, the user
// 2026-12-23) counts only while that person is one of these
// data access: HOD posts are places, not people's records - a handful of ids, used to work out whose HOD someone is
export async function listCurrentHodIds(now: Date, db: DbClient = prisma) {
  const rows = await db.hodAppointment.findMany({ where: goingOn(now), distinct: ['employeeId'], select: { employeeId: true } })
  return rows.map((row) => row.employeeId)
}

// An HOD as the lists need them: `hodId` heads `postIds` now; `hodIds` is everyone who heads a post now
export type HodPeople = { hodId: number; postIds: number[]; hodIds: number[] }

// The employees whose HOD `hodId` is (the same rule as hods.service hodOf, as a filter): those who were given them as
// their HOD, and those on the posts they head whose own choice is empty or is not an HOD now. Only for someone who heads
// a post now - the caller checks that (a chosen HOD who heads nothing counts for nobody).
export function hodPeopleWhere(people: HodPeople): Prisma.EmployeeWhereInput {
  const choseThem: Prisma.EmployeeWhereInput = { chosenHodId: people.hodId }
  if (!people.postIds.length) return choseThem
  return { OR: [choseThem, { hodPostId: { in: people.postIds }, OR: [{ chosenHodId: null }, { chosenHodId: { notIn: people.hodIds } }] }] }
}

// How many employees who have not left have each post and each chosen HOD - of those visible in directory/MIS `scope`
// (including cross-company OUMIS workers). The service works out whose HOD each group has (hods.service: tally)
export function countEmployeesByPost(scope: DataScope, db: DbClient = prisma) {
  return db.employee.groupBy({
    by: ['hodPostId', 'chosenHodId'],
    where: { AND: [directoryScopeWhere(scope), { hodPostId: { not: null }, status: { not: 'EXITED' } }] },
    _count: { _all: true },
  })
}

// The employees (not left, visible in directory/MIS `scope`) who were given an HOD that heads nothing now - they are back
// with their own department's HOD; the gap list shows them so HR can choose again. `hodIds`: everyone who heads a post now
export function listLapsedChoices(scope: DataScope, hodIds: number[], db: DbClient = prisma) {
  return db.employee.findMany({
    where: { AND: [directoryScopeWhere(scope), { chosenHodId: { not: null, notIn: hodIds }, status: { not: 'EXITED' } }] },
    orderBy: { employeeCode: 'asc' },
    select: {
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      hodPostId: true,
      chosenHod: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
    },
  })
}

// How many employees who have not left were given each of these people as their HOD
// data access: a count only, across the group - shown to whoever ends an HOD's appointment, so the people who chose that
// HOD are not forgotten; no record is returned
export async function countChosenBy(hodIds: number[], db: DbClient = prisma) {
  if (!hodIds.length) return new Map<number, number>()
  const rows = await db.employee.groupBy({ by: ['chosenHodId'], where: { chosenHodId: { in: hodIds }, status: { not: 'EXITED' } }, _count: { _all: true } })
  return new Map(rows.map((row) => [row.chosenHodId ?? 0, row._count._all]))
}

// Nobody has this person as their chosen HOD any more - when they become an HOD again after heading nothing, so the
// choices made before do not come back by themselves
// data access: every employee who chose them, across the group, whatever the appointer's data access - it only removes
// a choice that had stopped counting (those employees were already back with their own department's HOD)
export function clearChoicesOf(hodId: number, actorId: ActorId, db: DbClient = prisma) {
  return db.employee.updateMany({ where: { chosenHodId: hodId }, data: { chosenHodId: null, ...updatedBy(actorId) } })
}

// The employees with these (upper-case) codes as choosing an HOD for them needs: where they are, their post and choice
// data access: the service checks each one against the viewer's Employees Edit data access before anything is changed
export function listForAssign(employeeCodes: string[], db: DbClient = prisma) {
  return db.employee.findMany({
    where: { employeeCode: { in: employeeCodes } },
    select: { id: true, employeeCode: true, firstName: true, middleName: true, lastName: true, status: true, companyId: true, plantId: true, departmentId: true, hodPostId: true, chosenHodId: true },
  })
}

// Gives these employees a chosen HOD (null: none - their own department's HOD)
export function setChosenHod(employeeIds: number[], chosenHodId: number | null, actorId: ActorId, db: DbClient = prisma) {
  return db.employee.updateMany({ where: { id: { in: employeeIds } }, data: { chosenHodId, ...updatedBy(actorId) } })
}

// The employees who have not left whose HOD this is, but the HOD themselves - an HOD's "My department" (directory & job).
// `scope`: SYSTEM_SCOPE from the service - the HOD relationship (hodPeopleWhere), not data-access rows
export function listOnPosts(filter: { scope: DataScope; people: HodPeople }, db: DbClient = prisma) {
  return db.employee.findMany({
    where: { AND: [scopeWhere(filter.scope), hodPeopleWhere(filter.people), { status: { not: 'EXITED' }, id: { not: filter.people.hodId } }] },
    orderBy: { employeeCode: 'asc' },
    select: {
      employeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      status: true,
      hodPostId: true,
      employmentType: true,
      dateOfJoining: true,
      workEmail: true,
      company: { select: { code: true } },
      plant: { select: { plantCode: true, name: true } },
      workLocation: { select: { name: true } },
      department: { select: { name: true } },
      costCenter: { select: { code: true, name: true, company: { select: { code: true } } } },
      oumisPost: { select: { plant: { select: { plantCode: true, name: true, company: { select: { code: true } } } }, department: { select: { name: true } } } },
      designation: { select: { name: true } },
      reportingManager: { select: { employeeCode: true, firstName: true, middleName: true, lastName: true } },
    },
  })
}

// The ids of the employees whose HOD this is, whatever their status, but the HOD themselves - attendance's "My
// department" (it keeps only the days they were employed). `scope`: SYSTEM_SCOPE from the service - the HOD relationship
export async function listIdsOnPosts(filter: { scope: DataScope; people: HodPeople }, db: DbClient = prisma) {
  const rows = await db.employee.findMany({
    where: { AND: [scopeWhere(filter.scope), hodPeopleWhere(filter.people), { id: { not: filter.people.hodId } }] },
    select: { id: true },
  })
  return rows.map((row) => row.id)
}
