import { assertAccess } from '#core/auth/access'
import { reportFile, reportSheet } from '#core/excel/report'
import { hasLevelAt, type Placement, scopeAllows, scopeOf, SYSTEM_SCOPE } from '#core/auth/scope'
import { type ActorId, type DbClient, prisma } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { plantsService } from '#modules/organization'
import { formatDate } from '#shared/utils/dates'
import { addDays, formatMoment, spanStatus, zonedInstant } from '#shared/utils/time'
import { ORPCError } from '@orpc/server'
import type { z } from 'zod'
import * as employeesService from '../employees.service.js'
import * as hodsRepository from './hods.repository.js'
import type { HodPeople } from './hods.repository.js'
import type { appointHodInput, assignHodInput, endHodInput, hodHistoryInput, clockSchema, exportHodsInput } from './hods.schema.js'

// HOD appointments (BACKLOG 3e, changed with the user 2026-11-19).
// - An HOD POST is a plant-department: one company + one of its plants + one department running there. It exists as soon
//   as the department is ticked at the plant (Organization page) - there is nothing else to create or keep in step.
// - An APPOINTMENT says who heads a post from a moment until a moment (the end not included; none = no end planned) -
//   one HOD per post at a time (the database refuses overlaps). Moments, not days (2026-11-19): a change takes effect at
//   once ("now"), from a later day (an upcoming appointment - nothing has to run when it comes: upcoming / current / past
//   follow from the clock), or from an earlier moment (backdating - back to the start of the appointment going on; what
//   was before is history and never changes). Days and times are India time for every plant (the user, 2026-11-19): a
//   day starts at midnight IST; a last day ends at the midnight after it. Appointing someone
//   ends the HOD then at that very moment. An upcoming appointment can be ended before it starts: it is cancelled.
// - One person heads any number of posts, in any companies - the screens list the HODs (about 15-20, the user,
//   2026-11-19) with the places each heads.
// - Every employee stores their HOD post (employees.service: hodPostOf): their working (OUMIS) post, else the
//   plant-department they are placed in.
// - A CHOSEN HOD (the user, 2026-12-23): HR may give an employee another HOD - a person, picked by name, who already heads
//   some post (an IT person working for the Production head). It counts only while that person heads at least one post;
//   otherwise, and when none is chosen, the HOD is the one of the employee's post. One rule: hodOf / hodPeopleWhere.
//   Each HOD sees only the employees whose HOD they are. A move of the employee clears the choice; it is kept by name
//   when that person later heads the employee's own department. The joining day stores the HOD named for the hire by
//   the same rules (choiceFor). Nothing outside this file and hods.repository works an HOD out from hodPostId.
// - Access (H3): HOD appointments - View sees the posts inside the viewer's data access, Edit changes only those. An
//   HOD's own "My department" needs no role - from the moment their appointment starts.
// - Leavers: the exit workflow ends a leaver's appointments at the end of their last working day (closeForExit,
//   2026-12-02); HR can end one earlier (in advance too). The gap list flags HODs who have left, or whose leaving day comes
//   before their appointment ends, places whose HOD stops with nobody appointed after, and employees whose chosen HOD
//   heads nothing any more.

type Post = Awaited<ReturnType<typeof plantsService.listAllPlantDepartments>>[number]
type Appointment = Awaited<ReturnType<typeof hodsRepository.listOpenAppointments>>[number]
type Person = Appointment['employee']
type Clock = z.infer<typeof clockSchema>

const placementOf = (post: Post): Placement => ({ companyId: post.plant.company.id, plantId: post.plant.id, departmentId: post.department.id })
// "RML · 1101 RML HQ · Maintenance"
export const postLabel = (post: Post) => `${post.plant.company.code} · ${post.plant.plantCode} ${post.plant.name} · ${post.department.name}`
const bad = (message: string) => new ORPCError('BAD_REQUEST', { message })
// An error about one of the ticked places: when several are ticked, the whole change stops - so it says which to untick
type PlaceError = (label: string, message: string) => ORPCError<'BAD_REQUEST', unknown>
const placeError =
  (several: boolean): PlaceError =>
  (label, message) =>
    bad(several ? `${message}. Untick ${label} to go on with the other places` : message)
const noPost = (id: number) => new ORPCError('NOT_FOUND', { message: `No HOD post found with id ${id}` })
const byPlace = (a: Post, b: Post) =>
  a.plant.company.code.localeCompare(b.plant.company.code) || a.plant.plantCode.localeCompare(b.plant.plantCode) || a.department.name.localeCompare(b.department.name)
const fullName = (person: Person) => employeesService.fullName(person)

// --- moments: India time for every plant (the user, 2026-11-19) ---
const ZONE = 'Asia/Kolkata'
// A start: the start of the day, or that minute of it; none = now
const startOf = (clock: Clock | undefined, now: Date) => (clock ? zonedInstant(clock.day, clock.minute ?? 0, ZONE) : now)
// An end: the end of the last day (the midnight after it), or that minute of it; none = now
const endOf = (clock: Clock | undefined, now: Date) =>
  clock ? zonedInstant(clock.minute === undefined ? addDays(clock.day, 1) : clock.day, clock.minute ?? 0, ZONE) : now
// "2026-11-20" / "2026-11-20 15:05" (IST) - for messages
const when = (at: Date) => formatMoment(at, ZONE)
// When a leaver stops working: the end of their leaving day (none: no leaving day known)
const leavesAt = (person: Person) => (person.dateOfLeaving ? zonedInstant(addDays(person.dateOfLeaving, 1), 0, ZONE) : null)

// A post as the screens get it
const toPost = (post: Post) => ({
  id: post.id,
  isActive: post.isActive,
  label: postLabel(post),
  company: post.plant.company,
  plant: { id: post.plant.id, plantCode: post.plant.plantCode, name: post.plant.name },
  department: { id: post.department.id, code: post.department.code, name: post.department.name },
})
// who heads a post now, and who will next
const headOf = (a: Appointment) => ({ employeeCode: a.employee.employeeCode, name: fullName(a.employee), since: a.startsAt, until: a.endsAt })
const nextOf = (a: Appointment) => ({ employeeCode: a.employee.employeeCode, name: fullName(a.employee), from: a.startsAt })

const groupByPost = (rows: Appointment[]) => {
  const byPost = new Map<number, Appointment[]>()
  for (const row of rows) byPost.set(row.postId, [...(byPost.get(row.postId) ?? []), row])
  return byPost
}
// The appointments going on at `now` by post, and the upcoming ones (earliest first) - from listOpenAppointments
function splitOpen(open: Appointment[], now: Date) {
  const current = new Map<number, Appointment>()
  const upcoming = new Map<number, Appointment[]>()
  for (const a of open) {
    if (a.startsAt <= now) current.set(a.postId, a)
    else upcoming.set(a.postId, [...(upcoming.get(a.postId) ?? []), a])
  }
  return { current, upcoming }
}

// Whose HOD each counted group of employees has - the rule of hodOf, on counts: `following` (by post) have their own
// department's HOD, or nobody when the post has none; `chosen` (by HOD) were given that person, who heads a post now -
// "from other departments", so not when that person heads the employee's own post (a choice is kept by name when the
// chosen HOD later becomes the department's head - the user, 2026-12-23 - and such an employee counts on the post);
// `onPost` is everyone placed on the post
type Counted = Awaited<ReturnType<typeof hodsRepository.countEmployeesByPost>>
function tally(rows: Counted, current: Map<number, Appointment>) {
  const hodIds = hodIdsOf(current)
  const following = new Map<number, number>()
  const chosen = new Map<number, number>()
  const onPost = new Map<number, number>()
  const add = (map: Map<number, number>, key: number, n: number) => map.set(key, (map.get(key) ?? 0) + n)
  for (const row of rows) {
    const postId = row.hodPostId ?? 0
    add(onPost, postId, row._count._all)
    if (row.chosenHodId !== null && hodIds.has(row.chosenHodId) && current.get(postId)?.employee.id !== row.chosenHodId) add(chosen, row.chosenHodId, row._count._all)
    else add(following, postId, row._count._all)
  }
  return { following, chosen, onPost }
}
// everyone who heads a post now, from the appointments going on
const hodIdsOf = (current: Map<number, Appointment>) => new Set([...current.values()].map((a) => a.employee.id))

// The employee as an HOD now - the posts they head and everyone who heads one - or null when they head nothing
async function peopleOf(hodId: number, now: Date): Promise<HodPeople | null> {
  const [postIds, hodIds] = await Promise.all([hodsRepository.listPostIdsHeldAt(hodId, now), hodsRepository.listCurrentHodIds(now)])
  return postIds.length ? { hodId, postIds, hodIds } : null
}

// Every post by id, and which ones the viewer may see / change (data access - H3)
async function loadPosts(viewer: CurrentUser) {
  const posts = await plantsService.listAllPlantDepartments()
  const scope = scopeOf(viewer, 'HOD_APPOINTMENTS', 'READ')
  return {
    byId: new Map(posts.map((post) => [post.id, post])),
    scope,
    sees: (post: Post) => scopeAllows(scope, placementOf(post)),
    changes: (post: Post) => hasLevelAt(viewer, 'HOD_APPOINTMENTS', placementOf(post), 'WRITE'),
  }
}

// --- the HODs and the places ---

// The HODs (people) with the posts each heads now or will head (upcoming) - only posts inside the viewer's data access (a
// person is listed when one of theirs is) - how many employees (inside it) follow each post's HOD, and how many were
// given this person as their HOD from other departments (`chosenBy`)
export async function listHods(viewer: CurrentUser) {
  const now = new Date()
  const [{ byId, scope, sees, changes }, open] = await Promise.all([loadPosts(viewer), hodsRepository.listOpenAppointments(now)])
  const { following: counts, chosen } = tally(await hodsRepository.countEmployeesByPost(scope), splitOpen(open, now).current)
  type Place = ReturnType<typeof toPost> & {
    appointmentId: number
    status: ReturnType<typeof spanStatus>
    startsAt: Date
    endsAt: Date | null
    employees: number
    canChange: boolean
  }
  const people = new Map<number, { employee: Person; places: Place[] }>()
  for (const a of open) {
    const post = byId.get(a.postId)
    if (!post || !sees(post)) continue
    const entry = people.get(a.employee.id) ?? { employee: a.employee, places: [] }
    entry.places.push({
      ...toPost(post),
      appointmentId: a.id,
      status: spanStatus(a, now),
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      employees: counts.get(post.id) ?? 0,
      canChange: changes(post),
    })
    people.set(a.employee.id, entry)
  }
  return [...people.values()]
    .map(({ employee, places }) => ({
      employeeCode: employee.employeeCode,
      name: fullName(employee),
      hasLeft: employee.status === 'EXITED',
      // their leaving day, when known and still to come or just past (an exited one: hasLeft)
      leavingOn: employee.status === 'EXITED' ? null : employee.dateOfLeaving,
      currentPlant: employee.oumisPost?.plant ?? employee.plant,
      // employees of other departments who were given this person as their HOD (counted only while they head a post)
      chosenBy: chosen.get(employee.id) ?? 0,
      places: places.sort((a, b) => a.label.localeCompare(b.label) || a.startsAt.getTime() - b.startsAt.getTime()),
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

// Every post inside the viewer's data access - active ones, and retired ones someone still heads, will head or has - with
// who heads it now, who will next, and how many employees follow its HOD (those given another HOD are not counted - the
// user, 2026-12-23): the place picker and "By place"
export async function listPlaces(viewer: CurrentUser) {
  const now = new Date()
  const [{ byId, scope, sees, changes }, open] = await Promise.all([loadPosts(viewer), hodsRepository.listOpenAppointments(now)])
  const { current, upcoming } = splitOpen(open, now)
  const { following: counts, onPost } = tally(await hodsRepository.countEmployeesByPost(scope), current)
  return [...byId.values()]
    .filter((post) => sees(post) && (post.isActive || current.has(post.id) || upcoming.has(post.id) || (onPost.get(post.id) ?? 0) > 0))
    .sort(byPlace)
    .map((post) => {
      const hod = current.get(post.id)
      const next = upcoming.get(post.id)?.[0]
      return { ...toPost(post), hod: hod ? headOf(hod) : null, next: next ? nextOf(next) : null, employees: counts.get(post.id) ?? 0, canChange: changes(post) }
    })
}

// --- appointing and ending ---

// The posts of `ids`, each inside the viewer's View data access ("not found" otherwise) and Edit data access
function postsToChange(ids: number[], posts: Awaited<ReturnType<typeof loadPosts>>) {
  return ids.map((id) => {
    const post = posts.byId.get(id)
    if (!post || !posts.sees(post)) throw noPost(id)
    if (!posts.changes(post)) throw new ORPCError('FORBIDDEN', { message: `You can only change HODs inside your data access - not of ${postLabel(post)}` })
    return post
  })
}

// The employee's appointment of a post that is not over at `now` - going on, or the upcoming one
const openOf = (rows: Appointment[], person: { id: number }, now: Date) => rows.find((a) => a.employee.id === person.id && (a.endsAt === null || a.endsAt > now))

// Ends an appointment at `at` (null: no end - takes back a planned end); `rows`: every appointment of its post. One that has
// not begun and would end before it begins is cancelled (removed - it never took effect). It cannot end before it began,
// nor after the next HOD of the post starts.
async function stopAppointment(
  appointment: Appointment,
  at: Date | null,
  rows: Appointment[],
  post: Post,
  now: Date,
  actorId: ActorId,
  tx: DbClient,
  fail: PlaceError,
): Promise<'ended' | 'cancelled' | 'unchanged'> {
  const label = postLabel(post)
  const next = rows.find((a) => a.startsAt > appointment.startsAt)
  if (at === null) {
    if (appointment.endsAt === null) return 'unchanged'
    if (next) throw fail(label, `${fullName(next.employee)} takes over ${label} at ${when(next.startsAt)} - cancel that first`)
    await hodsRepository.updateAppointment(appointment.id, { endsAt: null }, actorId, tx)
    return 'ended'
  }
  if (at <= appointment.startsAt) {
    if (appointment.startsAt > now) {
      await hodsRepository.deleteAppointments([appointment.id], tx)
      return 'cancelled'
    }
    throw fail(label, `${fullName(appointment.employee)} became HOD of ${label} at ${when(appointment.startsAt)} - the end cannot be before that`)
  }
  if (next && at > next.startsAt) {
    throw fail(label, `${fullName(next.employee)} takes over ${label} at ${when(next.startsAt)} - ${fullName(appointment.employee)} cannot stay later than that`)
  }
  if (appointment.endsAt?.getTime() === at.getTime()) return 'unchanged'
  await hodsRepository.updateAppointment(appointment.id, { endsAt: at }, actorId, tx)
  return 'ended'
}

// Appoints the employee to the posts from `from` (none = now), in one transaction. **A post that has an HOD is left
// alone (the user, 2026-12-23 - before, whoever headed it was replaced at that moment):** a post someone else heads
// then, or is appointed to from later, keeps that person and is answered in `skipped` - the others are still appointed;
// HR ends the HOD there first, then appoints. Only a hand-over replaces: with `handOverFrom`, a post that person heads
// then ends for them at that moment (`replaced`). The posts they head then already stay as they are; their own
// upcoming appointment of a post starts earlier instead; `endPostIds` (posts they stop heading) end at that moment.
// `chosen`: of the HODs whose appointment this ends, those some employees were given as their HOD, with how many - they
// keep that HOD while the person heads any other post (the user, 2026-12-23), so HR is told to look at them
export async function appointHod(input: z.infer<typeof appointHodInput>, viewer: CurrentUser) {
  const now = new Date()
  const adding = [...new Set(input.postIds)]
  const ending = [...new Set(input.endPostIds ?? [])]
  if (adding.some((id) => ending.includes(id))) throw bad('A place cannot be added and taken away at once')
  const person = await hodsRepository.findEmployeeByCode(input.employeeCode)
  if (!person) throw bad(`No employee found with code ${input.employeeCode}`)
  if (adding.length && person.status === 'EXITED') throw bad(`${input.employeeCode} has left - pick a current employee`)
  const name = fullName(person)
  const posts = await loadPosts(viewer)
  postsToChange([...adding, ...ending], posts)
  // an HOD may head the place their own manager works in (the user, 2026-11-22 - the 2026-11-20 rule blocked the place of
  // whoever tops the reporting tree, e.g. SUPERADMIN's, for everyone)
  const fail = placeError(adding.length + ending.length > 1)
  return prisma.$transaction(async (tx) => {
    // someone changing these posts at the same moment finishes first - then the rules below see what they did
    await hodsRepository.lockPosts([...adding, ...ending], tx)
    const rowsOf = groupByPost(await hodsRepository.listAppointmentsOfPosts([...adding, ...ending], tx))
    // whether they head, or are appointed to, anything - read before this call changes a row: taking one place away and
    // giving another in the same save ("Change places") must not look like someone who headed nothing
    const wasAnHod = (await hodsRepository.listAppointmentsOfEmployee(person.id, tx)).some((a) => a.endsAt === null || a.endsAt > now)
    const toCreate: { postId: number; employeeId: number; startsAt: Date }[] = []
    const replaced: { post: string; employeeCode: string; name: string }[] = []
    // the posts left with the HOD they have: who heads each then - or is appointed to it from a later moment (`from`)
    const skipped: { postId: number; post: string; employeeCode: string; name: string; from: Date | null }[] = []
    const stopped = new Map<number, Person>()
    const counts = { appointed: 0, unchanged: 0, ended: 0, cancelled: 0 }
    for (const id of adding) {
      const post = posts.byId.get(id)!
      const label = postLabel(post)
      const rows = rowsOf.get(id) ?? []
      const from = startOf(input.from, now)
      const leaves = leavesAt(person)
      if (leaves && from >= leaves) throw bad(`${name} leaves on ${formatDate(person.dateOfLeaving!)} - they cannot head ${label} from ${when(from)}`)
      // who heads it at that moment, and the next appointment after it
      const then = rows.find((a) => a.startsAt <= from && (a.endsAt === null || a.endsAt > from))
      const next = rows.find((a) => a.startsAt > from)
      // theirs then already (an appointment not over yet - a past one of theirs is history)
      if (then?.employee.id === person.id && (then.endsAt === null || then.endsAt > now)) {
        counts.unchanged++
        continue
      }
      // a retired place gets no new HOD - one heading it stays, and can still be ended (2026-11-23, the review)
      if (!post.isActive || !post.plant.isActive || !post.department.isActive) throw fail(label, `${label} is retired - it gets no new HOD`)
      // a post that has an HOD keeps them (the user, 2026-12-23): someone else heading it then, or appointed to it from
      // later, is never pushed out by an appointment - only the hand-over of that very person's posts replaces. Only an
      // appointment not over yet counts: a backdated start inside one that is history is refused below, as before
      const live = (a: Appointment | undefined) => (a && (a.endsAt === null || a.endsAt > now) ? a : undefined)
      const handedOver = !!then && !!input.handOverFrom && then.employee.employeeCode === input.handOverFrom
      const later = input.handOverFrom ? undefined : live(next)
      const taken = live(then) && !handedOver ? live(then) : later && later.employee.id !== person.id ? later : undefined
      if (taken) {
        // `from`: when they start, for one who has not started yet
        skipped.push({ postId: id, post: label, employeeCode: taken.employee.employeeCode, name: fullName(taken.employee), from: taken.startsAt > now ? taken.startsAt : null })
        continue
      }
      // backdating reaches back to the start of the appointment going on now (or the end of the last one) - no further
      const latest = rows.filter((a) => a.startsAt <= now).at(-1)
      if (latest) {
        const over = latest.endsAt !== null && latest.endsAt <= now
        if (over && from < latest.endsAt!) throw fail(label, `${label} had an HOD until ${when(latest.endsAt!)} - a new HOD can only start from then`)
        if (!over && from <= latest.startsAt) {
          throw fail(label, `${fullName(latest.employee)} heads ${label} since ${when(latest.startsAt)} - a new HOD can only start after that`)
        }
      }
      if (next && next.employee.id !== person.id) {
        throw fail(label, `${fullName(next.employee)} is appointed to ${label} from ${when(next.startsAt)} - cancel that first (End), then appoint`)
      }
      if (then) {
        // someone else's upcoming appointment from that very moment cannot be cut to nothing
        if (then.startsAt.getTime() === from.getTime()) throw fail(label, `${fullName(then.employee)} is appointed to ${label} from ${when(from)} - cancel that first (End), then appoint`)
        await hodsRepository.updateAppointment(then.id, { endsAt: from }, viewer.employeeId, tx)
        replaced.push({ post: label, employeeCode: then.employee.employeeCode, name: fullName(then.employee) })
        stopped.set(then.employee.id, then.employee)
      }
      // their own upcoming appointment starts earlier - else a new one
      if (next) await hodsRepository.updateAppointment(next.id, { startsAt: from }, viewer.employeeId, tx)
      else toCreate.push({ postId: id, employeeId: person.id, startsAt: from })
      counts.appointed++
    }
    for (const id of ending) {
      const post = posts.byId.get(id)!
      const rows = rowsOf.get(id) ?? []
      const appointment = openOf(rows, person, now)
      if (!appointment) throw fail(postLabel(post), `${name} is not the HOD of ${postLabel(post)} now, nor appointed to it`)
      counts[await stopAppointment(appointment, startOf(input.from, now), rows, post, now, viewer.employeeId, tx, fail)]++
      stopped.set(person.id, person)
    }
    if (toCreate.length) {
      // someone who heads nothing and is appointed to nothing becomes an HOD again: the employees who were given them
      // before do not come back by themselves - they went to their own department's HOD when this person stopped
      if (!wasAnHod) await hodsRepository.clearChoicesOf(person.id, viewer.employeeId, tx)
      await hodsRepository.createAppointments(toCreate, viewer.employeeId, tx)
    }
    return { ...counts, replaced, skipped, chosen: await chosenOf(stopped, tx) }
  })
}

// Of these HODs, the ones some employees were given as their HOD, with how many
async function chosenOf(people: Map<number, Person>, db: DbClient) {
  const counts = await hodsRepository.countChosenBy([...people.keys()], db)
  return [...people.values()]
    .filter((person) => (counts.get(person.id) ?? 0) > 0)
    .map((person) => ({ employeeCode: person.employeeCode, name: fullName(person), employees: counts.get(person.id) ?? 0 }))
}

// Ends the employee's appointments on these posts - the one going on, or an upcoming one (cancelled when it would end
// before it starts): `lastDay` (none = now; null = no end - takes back a planned end)
export async function endHod(input: z.infer<typeof endHodInput>, viewer: CurrentUser) {
  const now = new Date()
  const person = await hodsRepository.findEmployeeByCode(input.employeeCode)
  if (!person) throw bad(`No employee found with code ${input.employeeCode}`)
  const name = fullName(person)
  const ids = [...new Set(input.postIds)]
  const chosen = postsToChange(ids, await loadPosts(viewer))
  const fail = placeError(chosen.length > 1)
  return prisma.$transaction(async (tx) => {
    // someone changing these posts at the same moment finishes first (as in appointHod)
    await hodsRepository.lockPosts(ids, tx)
    const rowsOf = groupByPost(await hodsRepository.listAppointmentsOfPosts(ids, tx))
    const counts = { ended: 0, cancelled: 0, unchanged: 0 }
    for (const post of chosen) {
      const rows = rowsOf.get(post.id) ?? []
      const appointment = openOf(rows, person, now)
      if (!appointment) throw fail(postLabel(post), `${name} is not the HOD of ${postLabel(post)} now, nor appointed to it`)
      const at = input.lastDay === null ? null : endOf(input.lastDay, now)
      counts[await stopAppointment(appointment, at, rows, post, now, viewer.employeeId, tx, fail)]++
    }
    return { ...counts, chosen: await chosenOf(new Map([[person.id, person]]), tx) }
  })
}

// --- an employee's own HOD (the user, 2026-12-23) ---

// Who the employee's HOD is now (an employee id), or null - an approval step named to the HOD (modules/approvals):
// the HOD HR chose for them, while that person heads at least one post; else whoever heads the employee's own post
export async function hodOf(subject: { hodPostId: number | null; chosenHodId: number | null }, db?: DbClient) {
  const now = new Date()
  if (subject.chosenHodId !== null && (await hodsRepository.countHeldAt(subject.chosenHodId, now, db)) > 0) return subject.chosenHodId
  return subject.hodPostId === null ? null : hodsRepository.findHolderAt(subject.hodPostId, now, db)
}

// What to store as the chosen HOD of an employee on this post when HR names this person (Change HOD rules; the joining day
// uses it for the HOD named in hiring - the user, 2026-12-23): the person, when they head at least one post now and do not
// head the employee's own post; else nothing - someone who heads nothing cannot be an HOD, and the head of the employee's
// own department is followed through the post
export async function choiceFor(hodPostId: number | null, hodId: number, db?: DbClient) {
  const now = new Date()
  if ((await hodsRepository.countHeldAt(hodId, now, db)) === 0) return null
  const own = hodPostId === null ? null : await hodsRepository.findHolderAt(hodPostId, now, db)
  return own === hodId ? null : hodId
}

// Gives these employees an HOD - a person who heads a post now, picked by name (HR knows who the HOD is, not the company ->
// plant -> department structure) - or, with no `hodCode`, their own department's HOD again. Every employee must be inside
// the viewer's Employee · Directory & job Edit data access ("not found" outside View), never the viewer themselves; all of
// them or none. The head of an employee's own department is stored as "none chosen", so a new head takes them over.
export async function assignHod(input: z.infer<typeof assignHodInput>, viewer: CurrentUser) {
  const now = new Date()
  const codes = [...new Set(input.employeeCodes)]
  const hod = input.hodCode === null ? null : await hodsRepository.findEmployeeByCode(input.hodCode)
  if (input.hodCode !== null) {
    if (!hod) throw bad(`No employee found with code ${input.hodCode}`)
    if ((await hodsRepository.countHeldAt(hod.id, now)) === 0) {
      throw bad(`${fullName(hod)} is not an HOD now - appoint them on Organization > Department heads first`)
    }
  }
  const found = new Map((await hodsRepository.listForAssign(codes)).map((row) => [row.employeeCode, row]))
  const targets = codes.map((code) => {
    const row = found.get(code)
    if (!row) throw new ORPCError('NOT_FOUND', { message: `No employee found with code ${code}` })
    employeesService.assertCanChange(viewer, row)
    if (row.id === viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'You cannot change your own HOD' })
    if (row.status === 'EXITED') throw bad(`${code} has left`)
    if (hod && row.id === hod.id) throw bad(`${fullName(hod)} cannot be their own HOD`)
    return row
  })
  return prisma.$transaction(async (tx) => {
    const { current } = splitOpen(await hodsRepository.listOpenAppointments(now, tx), now)
    const toSet: number[] = []
    const toClear: number[] = []
    for (const row of targets) {
      const ownHodId = row.hodPostId === null ? null : (current.get(row.hodPostId)?.employee.id ?? null)
      const next = hod && hod.id !== ownHodId ? hod.id : null
      if (next === row.chosenHodId) continue
      if (next === null) toClear.push(row.id)
      else toSet.push(row.id)
    }
    if (hod && toSet.length) await hodsRepository.setChosenHod(toSet, hod.id, viewer.employeeId, tx)
    if (toClear.length) await hodsRepository.setChosenHod(toClear, null, viewer.employeeId, tx)
    return { updated: toSet.length + toClear.length, unchanged: targets.length - toSet.length - toClear.length }
  })
}

// Who headed a post from when to when - or the posts an employee headed - the latest first, upcoming ones too, only posts
// inside the viewer's data access ("who was the HOD on 15-05")
export async function hodHistory(input: z.infer<typeof hodHistoryInput>, viewer: CurrentUser) {
  const now = new Date()
  const { byId, sees } = await loadPosts(viewer)
  let rows: Appointment[]
  if ('postId' in input) {
    const post = byId.get(input.postId)
    if (!post || !sees(post)) throw noPost(input.postId)
    rows = await hodsRepository.listAppointmentsOfPost(post.id)
  } else {
    const person = await hodsRepository.findEmployeeByCode(input.employeeCode)
    // (an unknown code: the same empty list as someone who headed nothing the viewer may see - it gives nothing away)
    if (!person) return []
    rows = (await hodsRepository.listAppointmentsOfEmployee(person.id)).filter((a) => {
      const post = byId.get(a.postId)
      return !!post && sees(post)
    })
  }
  const person = await employeesService.lookupPeople(rows.map((row) => row.createdById))
  return rows.map((row) => ({
    id: row.id,
    post: toPost(byId.get(row.postId)!),
    employeeCode: row.employee.employeeCode,
    name: fullName(row.employee),
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    status: spanStatus(row, now),
    appointedBy: person(row.createdById),
  }))
}

// --- the gap list ---

// What needs HR, inside the viewer's data access:
// - vacant: posts with employees but no HOD now (their approvals go to HR) - and who is appointed next, if anyone;
// - ending: posts with employees whose HOD stops at a set moment with nobody appointed from then;
// - leavers: HODs (now or upcoming) who have left, or whose leaving day comes before their appointment ends;
// - lapsed: employees who were given an HOD that heads nothing any more - they are back with their own department's HOD
//   (the user, 2026-12-23) until someone with Employees Edit chooses again or sets "Department's HOD".
// (Every employee has a department, so an HOD post - 2026-11-19.) Employees given another HOD who is one now are not
// counted on their own post: its vacancy is not theirs.
export async function listGaps(viewer: CurrentUser) {
  const now = new Date()
  const [{ byId, scope, sees, changes }, open] = await Promise.all([loadPosts(viewer), hodsRepository.listOpenAppointments(now)])
  const { current, upcoming } = splitOpen(open, now)
  const hodIds = hodIdsOf(current)
  const [counted, lapsedRows] = await Promise.all([hodsRepository.countEmployeesByPost(scope), hodsRepository.listLapsedChoices(scope, [...hodIds])])
  const { following: counts } = tally(counted, current)
  const employeesOf = (post: Post) => counts.get(post.id) ?? 0
  const headedAt = (postId: number, at: Date) => (upcoming.get(postId) ?? []).some((a) => a.startsAt <= at && (a.endsAt === null || a.endsAt > at))
  type LeaverPost = ReturnType<typeof toPost> & { status: ReturnType<typeof spanStatus>; startsAt: Date; endsAt: Date | null; canChange: boolean }
  const leavers = new Map<number, { employeeCode: string; name: string; hasLeft: boolean; dateOfLeaving: Date | null; posts: LeaverPost[] }>()
  for (const a of open) {
    const post = byId.get(a.postId)
    if (!post || !sees(post)) continue
    const leaves = leavesAt(a.employee)
    const flagged = a.employee.status === 'EXITED' || (leaves !== null && (a.endsAt === null || a.endsAt > leaves))
    if (!flagged) continue
    const entry = leavers.get(a.employee.id) ?? {
      employeeCode: a.employee.employeeCode,
      name: fullName(a.employee),
      hasLeft: a.employee.status === 'EXITED',
      dateOfLeaving: a.employee.dateOfLeaving,
      posts: [],
    }
    entry.posts.push({ ...toPost(post), status: spanStatus(a, now), startsAt: a.startsAt, endsAt: a.endsAt, canChange: changes(post) })
    leavers.set(a.employee.id, entry)
  }
  return {
    vacant: [...byId.values()]
      .filter((post) => sees(post) && !current.has(post.id) && employeesOf(post) > 0)
      .sort(byPlace)
      .map((post) => {
        const next = upcoming.get(post.id)?.[0]
        return { ...toPost(post), employees: employeesOf(post), canChange: changes(post), next: next ? nextOf(next) : null }
      }),
    ending: [...current.values()]
      .flatMap((a) => {
        const post = byId.get(a.postId)
        if (!post || !sees(post) || a.endsAt === null || employeesOf(post) === 0 || headedAt(post.id, a.endsAt)) return []
        return [{ ...toPost(post), hod: { employeeCode: a.employee.employeeCode, name: fullName(a.employee) }, endsAt: a.endsAt, employees: employeesOf(post), canChange: changes(post) }]
      })
      .sort((a, b) => a.endsAt.getTime() - b.endsAt.getTime()),
    leavers: [...leavers.values()].sort((a, b) => a.name.localeCompare(b.name)),
    lapsed: lapsedRows.map((row) => {
      const post = row.hodPostId === null ? undefined : byId.get(row.hodPostId)
      const own = row.hodPostId === null ? undefined : current.get(row.hodPostId)
      return {
        employeeCode: row.employeeCode,
        name: employeesService.fullName(row),
        place: post ? postLabel(post) : null,
        chosenHod: row.chosenHod && { employeeCode: row.chosenHod.employeeCode, name: employeesService.fullName(row.chosenHod) },
        // who their HOD is meanwhile - nobody when their own department has none
        hodNow: own ? { employeeCode: own.employee.employeeCode, name: fullName(own.employee) } : null,
      }
    }),
  }
}

// --- the HOD's own view (no role needed) ---

// "My department" (H2): the employees whose HOD the viewer is now - those of the posts they head who were given no other
// HOD, and those of other departments who were given the viewer (`chosen` - the user, 2026-12-23) - their directory & job
// details, read-only. An upcoming appointment gives nothing until it starts (2026-11-19).
export async function myDepartment(viewer: CurrentUser) {
  const now = new Date()
  const [held, posts, hodIds] = await Promise.all([
    hodsRepository.listAppointmentsOfEmployee(viewer.employeeId),
    plantsService.listAllPlantDepartments(),
    hodsRepository.listCurrentHodIds(now),
  ])
  const current = held.filter((a) => spanStatus(a, now) === 'CURRENT')
  const byId = new Map(posts.map((post) => [post.id, post]))
  const mine = new Set(current.map((a) => a.postId))
  // the HOD relationship (whose HOD the viewer is), not data-access rows - CLAUDE.md section 8, rule 7
  const rows = current.length ? await hodsRepository.listOnPosts({ scope: SYSTEM_SCOPE, people: { hodId: viewer.employeeId, postIds: [...mine], hodIds } }) : []
  const fromElsewhere = (row: (typeof rows)[number]) => row.hodPostId === null || !mine.has(row.hodPostId)
  return {
    // employees of other departments who were given the viewer as their HOD
    others: rows.filter(fromElsewhere).length,
    posts: current
      .flatMap((a) => {
        const post = byId.get(a.postId)
        return post ? [{ ...toPost(post), since: a.startsAt, until: a.endsAt, employees: rows.filter((row) => row.hodPostId === a.postId).length }] : []
      })
      .sort((a, b) => a.label.localeCompare(b.label)),
    employees: rows.map((row) => ({
      employeeCode: row.employeeCode,
      name: employeesService.fullName(row),
      status: row.status,
      postId: row.hodPostId,
      chosen: fromElsewhere(row),
      employmentType: row.employmentType,
      dateOfJoining: row.dateOfJoining,
      workEmail: row.workEmail,
      legalCompany: row.company.code,
      company: row.oumisPost ? row.oumisPost.plant.company.code : row.company.code,
      plant: row.oumisPost ? { plantCode: row.oumisPost.plant.plantCode, name: row.oumisPost.plant.name } : row.plant,
      workLocation: row.workLocation?.name ?? null,
      department: row.oumisPost?.department.name ?? row.department.name,
      costCenter: row.costCenter ? { code: row.costCenter.code, name: row.costCenter.name, company: row.costCenter.company.code } : null,
      designation: row.designation?.name ?? null,
      reportingManager: row.reportingManager && { employeeCode: row.reportingManager.employeeCode, name: employeesService.fullName(row.reportingManager) },
    })),
  }
}

// How many posts the employee heads now - the menu shows "My department" to an HOD (accounts.me)
export function countHeldPosts(employeeId: number) {
  return hodsRepository.countHeldAt(employeeId, new Date())
}

// The employee as an HOD now - the posts they head (the organisation board's department cards) and everyone who heads
// one, which together say whose HOD they are (hodPeopleWhere) - or null when they head nothing
export function hodPeopleOf(employeeId: number) {
  return peopleOf(employeeId, new Date())
}

// The ids of the employees whose HOD the employee is now, whatever their status - attendance's "My department" view
export async function listDepartmentIds(employeeId: number): Promise<number[]> {
  const people = await peopleOf(employeeId, new Date())
  // the HOD relationship, not data-access rows - CLAUDE.md section 8, rule 7
  return people ? hodsRepository.listIdsOnPosts({ scope: SYSTEM_SCOPE, people }) : []
}

// Every post (retired too) as its label - the change history names the posts in employees' and appointments' changes
export async function listPostLabels() {
  const posts = await plantsService.listAllPlantDepartments()
  return new Map(posts.map((post) => [post.id, postLabel(post)]))
}

export async function exportHods(viewer: CurrentUser, input: z.infer<typeof exportHodsInput>) {
  const words = (input.search ?? '').toLowerCase().split(/\s+/).filter(Boolean)
  const preparedBy = `${viewer.name} (${viewer.employeeCode})`
  if (input.view === 'department') {
    const data = await myDepartment(viewer)
    const rows = data.employees.filter((e) => (input.onlyChosen ? e.chosen : !input.postId || e.postId === input.postId) && words.every((w) => `${e.employeeCode} ${e.name}`.toLowerCase().includes(w)))
    return reportFile([reportSheet('My department', rows, [
      { header: 'Employee code', value: r => r.employeeCode, text: true }, { header: 'Employee', value: r => r.name, width: 30 },
      { header: 'Designation', value: r => r.designation, width: 28 }, { header: 'Working company', value: r => r.company },
      { header: 'Legal company', value: r => r.legalCompany },
      { header: 'Plant', value: r => `${r.plant.plantCode} · ${r.plant.name}`, width: 28 }, { header: 'Department', value: r => r.department, width: 28 },
      { header: 'Cost centre', value: r => r.costCenter && `${r.costCenter.company} · ${r.costCenter.code} · ${r.costCenter.name}`, width: 28 },
      { header: 'Joined', value: r => r.dateOfJoining, date: true }, { header: 'Reporting manager', value: r => r.reportingManager?.name, width: 28 },
      { header: 'Work email', value: r => r.workEmail, width: 34 }, { header: 'Status', value: r => r.status },
      { header: 'From another department', value: r => (r.chosen ? 'Yes' : 'No') },
    ])], { title: 'My department', preparedBy, coverage: 'Only employees whose HOD you are now - those of the departments you head and those of other departments who were given you as their HOD - with the selected department and search filters.' }, 'my-department')
  }
  assertAccess(viewer.access, 'HOD_APPOINTMENTS', 'READ')
  const rows = (await listPlaces(viewer)).filter((r) => (!input.onlyGaps || (r.employees > 0 && !r.hod)) && words.every((w) => `${r.label} ${r.hod?.name ?? ''} ${r.hod?.employeeCode ?? ''} ${r.next?.name ?? ''}`.toLowerCase().includes(w)))
  return reportFile([reportSheet('Department heads', rows, [
    { header: 'Company', value: r => r.company.code, text: true }, { header: 'Plant', value: r => `${r.plant.plantCode} · ${r.plant.name}`, width: 30 },
    { header: 'Department', value: r => r.department.name, width: 30 }, { header: 'Employees', value: r => r.employees },
    { header: 'Current HOD code', value: r => r.hod?.employeeCode, text: true }, { header: 'Current HOD', value: r => r.hod?.name, width: 30 },
    { header: 'Since', value: r => r.hod?.since, dateTime: true }, { header: 'Until', value: r => r.hod?.until, dateTime: true },
    { header: 'Next HOD', value: r => r.next?.name, width: 30 }, { header: 'Next starts', value: r => r.next?.from, dateTime: true },
  ])], { title: 'Department head coverage', preparedBy, coverage: 'Places within your active role HOD appointments View scope, with current search and gap filters.' }, 'department-heads')
}

// Internal lifecycle boundary: preserve past appointments; cancel future posts with automatic audit history.
export async function closeForExit(employeeId: number, lwd: Date, actorId: ActorId, tx: DbClient) {
  const until = zonedInstant(addDays(lwd, 1), 0, ZONE)
  const initial = await hodsRepository.listAppointmentsOfEmployee(employeeId, tx)
  await hodsRepository.lockPosts(initial.map(a => a.postId), tx)
  for (const a of await hodsRepository.listAppointmentsOfEmployee(employeeId, tx)) {
    if (a.startsAt >= until) await hodsRepository.deleteAppointments([a.id], tx)
    else if (!a.endsAt || a.endsAt > until) await hodsRepository.updateAppointment(a.id, { endsAt: until }, actorId, tx)
  }
}
