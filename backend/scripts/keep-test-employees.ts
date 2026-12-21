// TEST DATA ONLY - shrinks a DEVELOPMENT database to a small set of test employees (the user, 2026-12-08: "delete all
// the employees and keep only 100, with a proper reporting tree, a salary for each by the rule of offer creation, and
// different employee types - so that we can test everything later"). Never run it on the live database.
//
//   npm run keep:test-employees -w backend                                        a rehearsal: everything is rolled back
//   npm run keep:test-employees -w backend -- --database <name> --delete          really deletes, then gives the salaries
//   npm run keep:test-employees -w backend -- --database <name> --salaries        only gives salaries to those without one
//   ... --keep <n>   how many employees stay (default 100)
//
// Who stays - nobody is changed, only chosen (a manager or an employment type rewritten here would disagree with the
// person's job timeline):
// - everyone somebody signs in as or works on: SUPERADMIN, the Master Control owner, every role holder, and everyone
//   with a record of their own beyond the bulk ones (a candidate, an HOD appointment, a pay run, an approval, a salary,
//   documents, leave...) - found from the database's own links to `employees`, so a new table is covered by itself;
// - every manager above them up to the top, and every manager their job timeline or job change requests name;
// - then, up to the number asked: the scarce kinds first (the contract staff, consultants, trainees, overseas staff -
//   each with the managers above them), and the rest level by level under the people already chosen - most of them in
//   the biggest India-payroll company, the others spread over the next ones, white and blue collar alike.
// Everyone else is deleted with everything that hangs on them (their login, attendance days, job timeline...), through
// the audited client - never raw SQL - the deepest level of the reporting tree first. Stored files are never deleted.
//
// Salaries (only for those who have none): by the rule an offer follows - the salary structure matching the person's
// joining type, employment type and category works the breakup out from an annual CTC (the same calculator), saved from
// the day of joining as an offer's salary is, and checked by the rule every breakup must pass. The CTCs are made up, by
// level and category, on both sides of the structures' own thresholds. Someone no structure matches (a consultant,
// overseas staff - on an offer HR types that breakup by hand) gets the whole amount as one line on the structures'
// balance component: this script's own pick.
//
// A rehearsal is the default and changes nothing. `--delete` works only with `--database` naming the very database the
// environment points at, never in production. Prints codes and counts only - never personal data.
import { env } from '#core/config/env'
import { prisma, SYSTEM_ACTOR } from '#core/db/prisma'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService, salaryStructuresService } from '#modules/organization'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(name)
const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const KEEP = Number(value('--keep') ?? 100)
const DATABASE = new URL(env.DATABASE_URL).pathname.slice(1)
const really = flag('--delete') || flag('--salaries')
// the people who stay whatever the count (by code)
const ALWAYS = ['SUPERADMIN', 'RML033903']
// the tables whose rows everyone has - they do not make someone worth keeping
const BULK = new Set(['employees', 'employee_job_records', 'attendance_days', 'user_accounts'])
// how many of each scarce kind to look for, and how many direct reports a manager gets before others are preferred
const WANTED = { CONTRACT: 3, CONSULTANT: 8, TRAINEE: 12, OVERSEAS: 4 }
const SPAN = 6
const MAIN_SHARE = 0.6

class Rollback extends Error {}
// compares two lists of numbers place by place
const inOrder = (a: number[], b: number[]) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!
  return 0
}
const tally = <T,>(items: T[], key: (item: T) => string) => {
  const counts: Record<string, number> = {}
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ')
}

type Person = Awaited<ReturnType<typeof people>>[number]
function people() {
  return prisma.employee.findMany({
    orderBy: { id: 'asc' },
    select: { id: true, employeeCode: true, reportingManagerId: true, functionalManagerId: true, companyId: true, employmentType: true, joiningType: true, workforceCategory: true, dateOfJoining: true },
  })
}

// --- Who stays ---

async function choose(all: Person[]) {
  const byId = new Map(all.map((e) => [e.id, e]))
  const keep = new Set<number>()
  // someone stays with every manager above them
  const add = (id: number | null | undefined) => {
    for (let at = id == null ? undefined : byId.get(id), guard = 0; at && !keep.has(at.id) && guard < 100; at = at.reportingManagerId === null ? undefined : byId.get(at.reportingManagerId), guard++) keep.add(at.id)
  }
  const missing = (id: number) => {
    let n = 0
    for (let at = byId.get(id), guard = 0; at && !keep.has(at.id) && guard < 100; at = at.reportingManagerId === null ? undefined : byId.get(at.reportingManagerId), guard++) n++
    return n
  }

  for (const e of all) if (ALWAYS.includes(e.employeeCode) || e.reportingManagerId === null) add(e.id)
  for (const role of await prisma.userAccountRole.findMany({ select: { account: { select: { employeeId: true } } } })) add(role.account.employeeId)
  // everyone a record of their own points at: every link to `employees` outside the bulk tables
  const links = await prisma.$queryRawUnsafe<{ t: string; c: string }[]>(
    `select cl.relname t, att.attname c from pg_constraint con join pg_class cl on cl.oid = con.conrelid join pg_class ref on ref.oid = con.confrelid
     join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1] where con.contype = 'f' and ref.relname = 'employees' order by 1, 2`,
  )
  for (const link of links.filter((l) => !BULK.has(l.t))) {
    for (const row of await prisma.$queryRawUnsafe<{ id: number }[]>(`select distinct "${link.c}" id from "${link.t}" where "${link.c}" is not null`)) add(row.id)
  }
  const mustKeep = keep.size
  // ... and every manager their own records name (the functional manager, the job timeline), until nothing is added
  for (let before = -1; before !== keep.size; ) {
    before = keep.size
    for (const id of [...keep]) add(byId.get(id)?.functionalManagerId)
    for (const record of await prisma.employeeJobRecord.findMany({ where: { employeeId: { in: [...keep] } }, select: { reportingManagerId: true, functionalManagerId: true } })) {
      add(record.reportingManagerId)
      add(record.functionalManagerId)
    }
  }
  if (keep.size > KEEP) throw new Error(`${keep.size} employees must stay (logins, records of their own, the managers above them) - more than --keep ${KEEP}`)

  // the scarce kinds: whoever costs the fewest managers to bring along
  const kindOf = (e: Person) => (e.joiningType === 'OVERSEAS' ? 'OVERSEAS' : e.employmentType)
  for (const [kind, wanted] of Object.entries(WANTED)) {
    for (;;) {
      if ([...keep].filter((id) => kindOf(byId.get(id)!) === kind).length >= wanted) break
      const next = all.filter((e) => !keep.has(e.id) && kindOf(e) === kind).map((e) => ({ e, cost: missing(e.id) })).sort((a, b) => a.cost - b.cost || a.e.id - b.e.id)[0]
      if (!next || keep.size + next.cost > KEEP) break
      add(next.e.id)
    }
  }

  // the rest: level by level under the people chosen - the main company first, then the others, white and blue alike
  const companies = await companiesService.listCompanies(true)
  const india = new Set(companies.filter((c) => c.isIndiaPayroll).map((c) => c.id))
  const size = new Map<number, number>()
  for (const e of all) size.set(e.companyId, (size.get(e.companyId) ?? 0) + 1)
  const main = [...size.entries()].filter(([id]) => india.has(id)).sort((a, b) => b[1] - a[1])[0]?.[0]
  const depthOf = (id: number) => {
    let depth = 0
    for (let at = byId.get(id); at && at.reportingManagerId !== null && depth < 100; at = byId.get(at.reportingManagerId)) depth++
    return depth
  }
  while (keep.size < KEEP) {
    const kept = [...keep].map((id) => byId.get(id)!)
    const reports = new Map<number, number>()
    for (const e of kept) if (e.reportingManagerId !== null) reports.set(e.reportingManagerId, (reports.get(e.reportingManagerId) ?? 0) + 1)
    const inMain = kept.filter((e) => e.companyId === main).length
    const perCompany = new Map<number, number>()
    for (const e of kept) perCompany.set(e.companyId, (perCompany.get(e.companyId) ?? 0) + 1)
    const white = kept.filter((e) => e.workforceCategory === 'WHITE_COLLAR').length
    const candidates = all.filter((e) => !keep.has(e.id) && e.reportingManagerId !== null && keep.has(e.reportingManagerId))
    if (!candidates.length) break
    const score = (e: Person) => [
      // a manager with room first
      (reports.get(e.reportingManagerId!) ?? 0) >= SPAN ? 1 : 0,
      // the main company until it has its share, then the India-payroll company with the fewest chosen, then the rest
      inMain < KEEP * MAIN_SHARE ? (e.companyId === main ? 0 : 1) : e.companyId === main ? 2 : india.has(e.companyId) ? 0 : 1,
      inMain < KEEP * MAIN_SHARE ? 0 : (perCompany.get(e.companyId) ?? 0),
      // the category there is less of
      (e.workforceCategory === 'WHITE_COLLAR') === (white * 2 <= kept.length) ? 0 : 1,
      reports.get(e.reportingManagerId!) ?? 0,
      depthOf(e.id),
      e.id,
    ]
    const next = candidates.map((e) => ({ e, s: score(e) })).sort((a, b) => inOrder(a.s, b.s))[0]!
    keep.add(next.e.id)
  }

  const kept = all.filter((e) => keep.has(e.id))
  const codeOf = new Map(companies.map((c) => [c.id, c.code]))
  console.log(`Who stays: ${kept.length} of ${all.length} (${mustKeep} because of a login or records of their own, with the managers above them)`)
  console.log(`  by company:        ${tally(kept, (e) => codeOf.get(e.companyId) ?? '?')}`)
  console.log(`  by employment:     ${tally(kept, (e) => e.employmentType)}`)
  console.log(`  by joining type:   ${tally(kept, (e) => e.joiningType)}`)
  console.log(`  by category:       ${tally(kept, (e) => e.workforceCategory)}`)
  console.log(`  by level of the reporting tree (0 = the top): ${tally(kept, (e) => String(depthOf(e.id)).padStart(2, '0'))}`)
  const spans = new Map<number, number>()
  for (const e of kept) if (e.reportingManagerId !== null) spans.set(e.reportingManagerId, (spans.get(e.reportingManagerId) ?? 0) + 1)
  console.log(`  managers among them: ${spans.size}; the most direct reports one has: ${Math.max(0, ...spans.values())}`)
  // a proper tree: everyone's manager stays too, and exactly the people at the top have none
  const loose = kept.filter((e) => e.reportingManagerId !== null && !keep.has(e.reportingManagerId))
  if (loose.length) throw new Error(`${loose.length} chosen employees would lose their manager - nothing was changed`)
  return { keep, kept, depthOf }
}

// --- Deleting everyone else ---

async function remove(all: Person[], keep: Set<number>, depthOf: (id: number) => number, commit: boolean) {
  const leavers = all.filter((e) => !keep.has(e.id))
  const ids = leavers.map((e) => e.id)
  // nothing of a person who stays may point at someone who goes
  const named = await prisma.employeeJobRecord.count({ where: { employeeId: { in: [...keep] }, OR: [{ reportingManagerId: { in: ids } }, { functionalManagerId: { in: ids } }] } })
  if (named) throw new Error(`${named} job timeline rows of people who stay name a manager who would go - nothing was changed`)
  const files = await prisma.employeeDocument.count({ where: { employeeId: { in: ids } } })
  console.log(`Who goes: ${leavers.length} employees - with their logins, attendance days and job timeline (${files} of their stored documents; files are never deleted)`)
  const started = Date.now()
  const auditBefore = await prisma.auditLog.count()
  try {
    await prisma.$transaction(
      async (tx) => {
        await tx.employee.updateMany({ where: { id: { in: ids }, functionalManagerId: { not: null } }, data: { functionalManagerId: null, updatedById: SYSTEM_ACTOR } })
        // the deepest level first: nobody is deleted while someone still reports to them
        const levels = new Map<number, number[]>()
        for (const e of leavers) levels.set(depthOf(e.id), [...(levels.get(depthOf(e.id)) ?? []), e.id])
        let gone = 0
        for (const depth of [...levels.keys()].sort((a, b) => b - a)) {
          const level = levels.get(depth)!
          for (let i = 0; i < level.length; i += 500) gone += (await tx.employee.deleteMany({ where: { id: { in: level.slice(i, i + 500) } } })).count
        }
        const left = await tx.employee.count()
        const loose = await tx.employee.count({ where: { reportingManagerId: { not: null }, reportingManager: { is: null } } })
        console.log(`  deleted ${gone}; ${left} employees left; ${await tx.userAccount.count()} logins left; ${await tx.attendanceDay.count()} attendance days left; ${(await tx.auditLog.count()) - auditBefore} change-history rows written; ${Math.round((Date.now() - started) / 1000)} s`)
        if (left !== keep.size || loose) throw new Error(`After deleting, ${left} employees are left (expected ${keep.size}) and ${loose} have no manager row - rolled back`)
        if (!commit) throw new Rollback()
      },
      { timeout: 900_000, maxWait: 20_000 },
    )
    console.log('  DELETED - the change is saved.')
  } catch (error) {
    if (!(error instanceof Rollback)) throw error
    console.log('  REHEARSAL - everything was rolled back, nothing is changed.')
  }
}

// --- A salary for everyone without one, by the rule an offer follows ---

// A made-up annual fixed CTC by level and kind - on both sides of the structures' thresholds (the ESIC line's gross, the
// bonus line's least Basic)
function ctcOf(e: Person, depth: number) {
  const pick = (amounts: number[]) => amounts[e.id % amounts.length]!
  if (e.employmentType === 'TRAINEE' || e.employmentType === 'APPRENTICE') return pick([300_000, 240_000, 180_000])
  if (e.employmentType === 'CONSULTANT') return pick([1_200_000, 900_000, 600_000])
  if (e.workforceCategory === 'BLUE_COLLAR') return depth <= 3 ? pick([540_000, 480_000]) : pick([300_000, 240_000, 216_000, 180_000])
  return [6_000_000, 3_600_000, 2_400_000, 1_500_000, 960_000][depth] ?? pick([720_000, 600_000, 480_000, 360_000])
}

// `only`: a rehearsal before anyone is deleted - the people who would stay
async function giveSalaries(commit: boolean, only?: Set<number>) {
  const all = await people()
  const byId = new Map(all.map((e) => [e.id, e]))
  const depthOf = (id: number) => {
    let depth = 0
    for (let at = byId.get(id); at && at.reportingManagerId !== null && depth < 100; at = byId.get(at.reportingManagerId)) depth++
    return depth
  }
  const have = new Set((await prisma.employeeSalary.findMany({ select: { employeeId: true } })).map((s) => s.employeeId))
  const without = all.filter((e) => !have.has(e.id) && (!only || only.has(e.id)))
  const structures = await salaryStructuresService.listSalaryStructures()
  const balance = structures.flatMap((s) => s.lines).find((line) => line.method === 'BALANCE' && line.salaryComponent.kind === 'EARNING' && structures.some((s) => s.joiningType === 'REGULAR' && s.lines.includes(line)))
  const plans: { e: Person; annualCtc: number; structure: string; lines: { salaryComponentId: number; monthlyAmount: number }[] }[] = []
  for (const e of without) {
    const annualCtc = ctcOf(e, depthOf(e.id))
    const worked = await salaryStructuresService.calculateBreakup({ annualCtc, joiningType: e.joiningType, employmentType: e.employmentType, workforceCategory: e.workforceCategory })
    // no structure matches: typed by hand on an offer - here the whole amount as one line
    const lines = worked.structure ? worked.lines : balance ? [{ salaryComponentId: balance.salaryComponentId, monthlyAmount: worked.monthlyCtc }] : []
    if (!lines.length) throw new Error(`No salary structure matches ${e.employeeCode} and no balance component is set up to type their salary on`)
    await salaryComponentsService.checkBreakup(lines, annualCtc)
    plans.push({ e, annualCtc, structure: worked.structure?.name ?? 'none - one typed line', lines })
  }
  console.log(`Salaries: ${all.filter((e) => have.has(e.id) && (!only || only.has(e.id))).length} of them have one already; ${plans.length} get one from their day of joining`)
  console.log(`  by structure: ${tally(plans, (p) => p.structure)}`)
  console.log(`  annual fixed CTC, made up: ${tally(plans, (p) => String(p.annualCtc).padStart(8, '0'))}`)
  if (!commit) return console.log('  REHEARSAL - no salary was saved.')
  for (const plan of plans) {
    await prisma.$transaction((tx) =>
      employeesService.saveSalary(plan.e.id, { salaryStructureId: null, effectiveFrom: plan.e.dateOfJoining, annualCtc: plan.annualCtc, performancePayAnnual: null, currency: 'INR', reason: 'JOINING', jobChangeRequestId: null, approvedAt: null, approvedById: null, lines: plan.lines }, false, SYSTEM_ACTOR, tx),
    )
  }
  console.log(`  SAVED ${plans.length} salaries.`)
}

async function main() {
  if (!Number.isInteger(KEEP) || KEEP < 1) throw new Error('--keep takes a whole number of employees')
  console.log(`Database: ${DATABASE}${really ? '' : '   (a rehearsal - add --database <name> --delete to really delete)'}`)
  if (really) {
    if (env.NODE_ENV === 'production') throw new Error('Never in production')
    if (value('--database') !== DATABASE) throw new Error(`To change anything, name the database the environment points at: --database ${DATABASE}`)
  }
  if (flag('--salaries') && !flag('--delete')) return giveSalaries(true)
  const all = await people()
  const { keep, depthOf } = await choose(all)
  if (all.length > keep.size) await remove(all, keep, depthOf, flag('--delete'))
  else console.log('Nobody to delete - no more employees than asked to stay.')
  if (flag('--delete')) await giveSalaries(true)
  else await giveSalaries(false, keep)
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
