// TEST DATA ONLY - makes a DEVELOPMENT database ready for a practice pay month (the user, 2026-12-09: "fill made up data
// for the 100 employees"). Everything it writes is MADE UP - no rate, slab or number here is a real one. Never run it on
// the live database: there the rates come from the notifications (the CA checks them) and the numbers from the people.
//
//   npm run fill:test-payroll -w backend                                              a look: says what it would do
//   npm run fill:test-payroll -w backend -- --database <name> --fill                  the settings and the people
//   npm run fill:test-payroll -w backend -- --database <name> --month 2026-11 --attendance   made-up punches, then the lock
//   npm run fill:test-payroll -w backend -- --database <name> --month 2026-11 --pay          draft runs, pay worked out
//
// It goes through the same APIs the pages call (so every value passes the usual checks and is in the change history, by
// "System"), and fills only what is EMPTY - a detail somebody already typed is never replaced:
// - the settings (one list for the group): "PF wages" on Basic when no earning has it; each statutory amount's salary
//   component - the existing one by its name ("Employee PF", "Professional Tax"...), or a new one; every statutory rate and
//   limit with the tests' made-up values (ONE copy: MADE_UP in tests/helpers/payroll.ts); made-up professional-tax slabs
//   and a labour welfare fund row for the work location's State; made-up income-tax slabs of both regimes. Each is
//   marked "MADE UP for testing" where the page shows its source. No due dates, tax-year periods or claim heads.
// - the people of the India-payroll companies: the work location (on the employee and on the job timeline rows that have
//   none - a pay run reads the timeline; changed directly, as a past month cannot be given a location through a job
//   change request of today); PF answers with a made-up UAN and PF number for permanent and contract staff with a birth
//   date (this script's own pick - trainees and consultants get none); a made-up ESIC number for those whose ESI wages
//   are within the made-up ceiling; a made-up PAN; a made-up salary bank account. The numbers are derived from the
//   employee's id and start with 9s / Zs, so they are plainly not real.
// - attendance of one attendance month: an "In" and an "Out" punch on every planned working day of everyone employed
//   then, by each person's own planned shift, with a few made-up absences, late arrivals and missed punches; days that
//   already have punches are left alone. Imported through the reviewed punch import, then the month is LOCKED (a pay
//   run takes its days only from a locked month) - Payroll > Attendance month lock opens it again, with a reason.
// - pay: each India-payroll company's draft run of that month is made (or found), its people refreshed and the pay
//   worked out; it stays a DRAFT. Prints who is held and why - a consultant's TDS is typed by HR, so they are held.
//
// A look is the default and changes nothing. Writing needs `--database` naming the very database the environment
// points at, and never works in production. Prints codes and counts only - never personal data.
import { createRouterClient } from '@orpc/server'
import { fullAccess } from '#core/auth/access'
import { env } from '#core/config/env'
import { prisma, SYSTEM_ACTOR, type SalaryComponentKind, type StatutoryParameter, type StatutoryRole } from '#core/db/prisma'
import type { Context } from '#core/rpc/procedures'
import { SYSTEM_SCOPE } from '#core/auth/scope'
import { employeesService } from '#modules/employees'
import { addDays, dayKey, eachDay } from '#shared/utils/time'
import * as daysService from '../src/modules/attendance/days/days.service.js'
import { router } from '../src/router.js'
import { MADE_UP } from '../tests/helpers/payroll.js'
import { row, userWith } from '../tests/helpers/users.js'

const args = process.argv.slice(2)
const flag = (name: string) => args.includes(name)
const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const DATABASE = new URL(env.DATABASE_URL).pathname.slice(1)
const really = value('--database') !== undefined
const MONTH = value('--month')
const REFERENCE = 'MADE UP for testing - not the real figure'
// the made-up figures start with the practice year (the tax ones with its tax year)
const RATES_FROM = new Date(Date.UTC(2026, 0, 1))
const TAX_YEAR_FROM = new Date(Date.UTC(2026, 3, 1))

// "System" with every access, calling the APIs in-process: the input checks and the access checks all run
const viewer = { ...userWith({ id: SYSTEM_ACTOR, employeeCode: 'SYSTEM' }, [{ access: fullAccess(), rows: [row(null, null, null)] }], { isSuperAdmin: true }), name: 'System (test data)' }
const context: Context = { headers: {}, clientIp: null, getCurrentUser: async () => viewer, getCurrentCandidate: async () => null }
const api = createRouterClient(router, { context })

const tally = <T,>(items: T[], key: (item: T) => string) => {
  const counts: Record<string, number> = {}
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'
}
const say = (text: string) => console.log(text)
const pad = (n: number, width: number) => String(n).padStart(width, '0')

// ---------------------------------------------------------------------------------------------------------------------
// The settings
// ---------------------------------------------------------------------------------------------------------------------

// Each statutory amount's component: the one HR already made (by its name), or a new one with this name
const ROLE_COMPONENTS: { role: StatutoryRole; existing?: string; name: string; kind: SalaryComponentKind; enteredMonthly?: boolean }[] = [
  { role: 'PF_EMPLOYEE', existing: 'Employee PF', name: 'Employee PF', kind: 'DEDUCTION' },
  { role: 'ESIC_EMPLOYEE', name: 'Employee ESI', kind: 'DEDUCTION' },
  { role: 'PROFESSIONAL_TAX', existing: 'Professional Tax', name: 'Professional Tax', kind: 'DEDUCTION' },
  { role: 'LWF_EMPLOYEE', name: 'Labour Welfare Fund', kind: 'DEDUCTION' },
  { role: 'INCOME_TAX', name: 'Income Tax (TDS)', kind: 'DEDUCTION', enteredMonthly: true },
  { role: 'PF_EMPLOYER', existing: 'Employer Contribution to PF', name: 'Employer Contribution to PF', kind: 'EMPLOYER_CONTRIBUTION' },
  { role: 'EPS', name: 'Employer Pension (EPS)', kind: 'EMPLOYER_CONTRIBUTION' },
  { role: 'EDLI', name: 'EDLI', kind: 'EMPLOYER_CONTRIBUTION' },
  { role: 'ESIC_EMPLOYER', existing: 'Employer Contribution to ESI', name: 'Employer Contribution to ESI', kind: 'EMPLOYER_CONTRIBUTION' },
  { role: 'LWF_EMPLOYER', name: 'Employer Labour Welfare Fund', kind: 'EMPLOYER_CONTRIBUTION' },
]

async function fillSettings(stateCode: string) {
  say('\nThe settings')
  const components = await prisma.salaryComponent.findMany({ select: { id: true, name: true, kind: true, pfWage: true, statutoryRole: true, enteredMonthly: true, displayOrder: true }, orderBy: { id: 'asc' } })
  // PF wages: PF works out as 0 while no earning is marked
  if (!components.some((c) => c.kind === 'EARNING' && c.pfWage)) {
    const basic = components.find((c) => c.kind === 'EARNING' && c.name.toLowerCase() === 'basic')
    say(basic ? `  - "PF wages" marked on ${basic.name} (no earning had it)` : '  ! no earning is marked "PF wages" and there is no "Basic" to mark - PF will work out as 0')
    if (basic && really) await api.organization.salaryComponents.update({ id: basic.id, pfWage: true })
  }
  let order = Math.max(0, ...components.map((c) => c.displayOrder))
  for (const plan of ROLE_COMPONENTS) {
    if (components.some((c) => c.statutoryRole === plan.role)) continue
    const found = plan.existing ? components.find((c) => c.name.toLowerCase() === plan.existing!.toLowerCase() && c.kind === plan.kind && !c.statutoryRole && c.enteredMonthly === (plan.enteredMonthly ?? false)) : undefined
    if (found) {
      say(`  - ${plan.role}: on the existing component "${found.name}"`)
      if (really) await api.organization.salaryComponents.update({ id: found.id, statutoryRole: plan.role })
    } else {
      say(`  - ${plan.role}: a new component "${plan.name}"`)
      if (really) await api.organization.salaryComponents.create({ name: plan.name, kind: plan.kind, displayOrder: Math.min(999, ++order), enteredMonthly: plan.enteredMonthly ?? false, statutoryRole: plan.role })
    }
  }

  // the rates and limits no row exists for
  const have = new Set((await prisma.statutoryRate.findMany({ select: { parameter: true } })).map((r) => r.parameter))
  const missing = (Object.entries(MADE_UP) as [StatutoryParameter, number][]).filter(([parameter]) => !have.has(parameter))
  say(`  - rates and limits: ${missing.length} made-up ones to enter (${have.size} parameters already have a row)`)
  if (really) for (const [parameter, amount] of missing) await api.payroll.statutory.saveRate({ parameter, effectiveFrom: parameter.startsWith('TAX_') ? TAX_YEAR_FROM : RATES_FROM, value: amount, reference: REFERENCE })

  if (!(await prisma.professionalTaxSlab.count({ where: { stateCode } }))) {
    say(`  - professional tax of ${stateCode}: three made-up slabs`)
    const slab = (wagesFrom: number, wagesTo: number | null, amount: number) => ({ gender: null, wagesFrom, wagesTo, amount, specialMonth: null, specialAmount: null })
    if (really) await api.payroll.statutory.savePtSlabs({ stateCode, effectiveFrom: RATES_FROM, slabs: [slab(0, 20000, 0), slab(20001, 50000, 100), slab(50001, null, 200)], reference: REFERENCE })
  }
  if (!(await prisma.labourWelfareRate.count({ where: { stateCode } }))) {
    say(`  - labour welfare fund of ${stateCode}: a made-up row (May and November)`)
    if (really) await api.payroll.statutory.saveLwf({ stateCode, effectiveFrom: RATES_FROM, employeeAmount: 5, employerAmount: 10, months: [5, 11], reference: REFERENCE })
  }
  const slabs = { NEW: [[0, 500000, 0], [500000, 1500000, 10], [1500000, null, 20]], OLD: [[0, 300000, 0], [300000, 1000000, 10], [1000000, null, 25]] } as const
  for (const regime of ['NEW', 'OLD'] as const) {
    if (await prisma.incomeTaxSlab.count({ where: { regime, taxYearFrom: TAX_YEAR_FROM } })) continue
    say(`  - income-tax slabs of the ${regime.toLowerCase()} regime from ${dayKey(TAX_YEAR_FROM)}: made up`)
    if (really) await api.payroll.statutory.saveTaxSlabs({ regime, taxYearFrom: TAX_YEAR_FROM, ageFrom: 0, slabs: slabs[regime].map(([incomeFrom, incomeTo, ratePercent]) => ({ incomeFrom, incomeTo, ratePercent })), reference: REFERENCE })
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The people
// ---------------------------------------------------------------------------------------------------------------------

// Plainly made-up numbers that still pass the format checks, one per employee id
const madeUp = {
  uan: (id: number) => `9999${pad(id, 8)}`,
  esic: (id: number) => `99${pad(id, 8)}`,
  pfNumber: (id: number) => `TEST/PF/${pad(id, 7)}`,
  // a person's PAN: three letters, P, a letter, four digits, a letter
  pan: (id: number) => `ZZZP${String.fromCharCode(65 + (Math.floor(id / 10000) % 26))}${pad(id % 10000, 4)}Z`,
  account: (id: number) => `9990${pad(id, 8)}`,
}

async function fillPeople(location: { id: number; name: string }) {
  say('\nThe people of the India-payroll companies')
  const people = await prisma.employee.findMany({
    where: { status: { in: ['ACTIVE', 'ON_NOTICE'] }, company: { isIndiaPayroll: true } },
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true, employeeCode: true, firstName: true, lastName: true, employmentType: true, dateOfBirth: true, workLocationId: true,
      statutory: { select: { id: true } },
      identityDocuments: { select: { type: true, nameOnDocument: true, issuingCountry: true, validFrom: true, validUntil: true } },
      bankAccounts: { select: { id: true } },
      salaries: { orderBy: { effectiveFrom: 'desc' }, take: 1, select: { lines: { select: { monthlyAmount: true, salaryComponent: { select: { kind: true, esiWage: true } } } } } },
    },
  })
  const ceiling = MADE_UP.ESIC_WAGE_CEILING
  const done = { location: 0, statutory: 0, pf: 0, esic: 0, pan: 0, bank: 0 }
  for (const person of people) {
    const { id, employeeCode } = person
    if (person.workLocationId === null) {
      done.location++
      if (really) {
        await prisma.$transaction(async (tx) => {
          await tx.employee.update({ where: { id }, data: { workLocationId: location.id, updatedById: SYSTEM_ACTOR } })
          await tx.employeeJobRecord.updateMany({ where: { employeeId: id, workLocationId: null }, data: { workLocationId: location.id, updatedById: SYSTEM_ACTOR } })
        })
      }
    }
    if (!person.statutory && person.employmentType !== 'CONSULTANT') {
      const pf = (person.employmentType === 'PERMANENT' || person.employmentType === 'CONTRACT') && person.dateOfBirth !== null
      const esiWages = (person.salaries[0]?.lines ?? []).reduce((sum, l) => (l.salaryComponent.kind === 'EARNING' && l.salaryComponent.esiWage ? sum + Number(l.monthlyAmount) : sum), 0)
      const esic = person.employmentType !== 'APPRENTICE' && esiWages > 0 && esiWages <= ceiling
      done.statutory++
      if (pf) done.pf++
      if (esic) done.esic++
      if (really) {
        // (the relative is the form's own default - a new record cannot be saved with it left out)
        await api.employees.form.save({ employeeCode, statutory: { pfApplicable: pf, ...(pf && { uan: madeUp.uan(id) }), epfRelative: 'FATHER', esicApplicable: esic, ...(esic && { esicIpNumber: madeUp.esic(id) }) } })
        if (pf) await api.employees.updateStatutoryNumbers({ employeeCode, pfNumber: madeUp.pfNumber(id) })
      }
    }
    if (!person.identityDocuments.some((d) => d.type === 'PAN')) {
      done.pan++
      // the documents already there are kept as they are: sent back with their details and without their numbers (the
      // form replaces the whole list, and a document sent without a number keeps the saved one)
      const kept = person.identityDocuments.map((d) => ({ type: d.type, nameOnDocument: d.nameOnDocument ?? undefined, issuingCountry: d.issuingCountry ?? undefined, validFrom: d.validFrom ?? undefined, validUntil: d.validUntil ?? undefined }))
      if (really) await api.employees.form.save({ employeeCode, identityDocuments: [...kept, { type: 'PAN' as const, number: madeUp.pan(id) }] })
    }
    if (!person.bankAccounts.length) {
      done.bank++
      if (really) {
        const holder = [person.firstName, person.lastName].filter(Boolean).join(' ')
        await api.employees.form.save({ employeeCode, bankAccount: { bankName: 'Made-up Test Bank', branch: 'Test branch', accountHolderName: holder, accountNumber: madeUp.account(id), ifsc: 'TEST0000001', accountType: 'SAVINGS' } })
      }
    }
  }
  say(`  ${people.length} people (${tally(people, (p) => p.employmentType)})`)
  say(`  - work location "${location.name}": ${done.location}`)
  say(`  - PF / ESIC answers: ${done.statutory} (PF with a made-up UAN and PF number: ${done.pf}; a made-up ESIC number: ${done.esic})`)
  say(`  - a made-up PAN: ${done.pan}; a made-up salary bank account: ${done.bank}`)
}

// ---------------------------------------------------------------------------------------------------------------------
// Attendance of one month
// ---------------------------------------------------------------------------------------------------------------------

const monthOf = (text: string) => {
  const match = /^(\d{4})-(\d{2})$/.exec(text)
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) throw new Error('--month is a year and month, e.g. 2026-11')
  return { year: Number(match[1]), month: Number(match[2]) }
}

async function fillAttendance({ year, month }: { year: number; month: number }) {
  const { from, to } = daysService.cycleRange(year, month, (await prisma.attendanceSetting.findFirst({ select: { cycleStartDay: true } }))?.cycleStartDay ?? 1)
  say(`\nAttendance of ${year}-${pad(month, 2)}: ${dayKey(from)} to ${dayKey(to)}`)
  if (await prisma.attendanceMonthLock.count({ where: { year, month, unlockedAt: null } })) return say('  the month is locked already - nothing to do')
  if (to >= new Date(new Date().toISOString().slice(0, 10))) throw new Error('That attendance month is not over yet')
  const people = (await employeesService.listAttendancePeople({ scope: SYSTEM_SCOPE, from, to })).sort((a, b) => a.employeeCode.localeCompare(b.employeeCode))
  const plans = await daysService.loadPlans(people, from, to)
  // the days that already have punches are left alone (by the India day - the made-up times are far from midnight)
  const punched = new Set((await prisma.punch.findMany({ where: { employeeId: { in: people.map((p) => p.id) }, punchedAt: { gte: addDays(from, -1), lte: addDays(to, 2) } }, select: { employeeId: true, punchedAt: true } })).map((p) => `${p.employeeId}:${dayKey(new Date(p.punchedAt.getTime() + 330 * 60_000))}`))
  const stamp = (day: Date, minute: number) => {
    const date = addDays(day, Math.floor(minute / 1440))
    const m = ((minute % 1440) + 1440) % 1440
    return `${pad(date.getUTCDate(), 2)}/${pad(date.getUTCMonth() + 1, 2)}/${date.getUTCFullYear()},${pad(Math.floor(m / 60), 2)}:${pad(m % 60, 2)}`
  }
  const rows = ['Employee ID,Date,Time,Attendance Type,Device Name']
  const made = { present: 0, absent: 0, late: 0, missedOut: 0, kept: 0 }
  people.forEach((person, i) => {
    let w = -1
    for (const day of eachDay(from, to)) {
      if (day < person.dateOfJoining || (person.dateOfLeaving && day > person.dateOfLeaving)) continue
      const plan = plans.get(person.id)!.get(dayKey(day))!
      if (plan.kind !== 'WORK') continue
      w++
      if (punched.has(`${person.id}:${dayKey(day)}`) || punched.has(`${person.id}:${dayKey(addDays(day, 1))}`) && plan.shift.endMinute <= plan.shift.startMinute) { made.kept++; continue }
      // a few made-up absences: one day for one in six, two more for one in fifteen
      if ((i % 6 === 3 && w === 4) || (i % 15 === 7 && (w === 9 || w === 10))) { made.absent++; continue }
      const start = plan.shift.startMinute
      const end = plan.shift.endMinute > start ? plan.shift.endMinute : plan.shift.endMinute + 1440
      const split = plan.shift.halfSplitMinute === null ? Math.round((start + end) / 2) : plan.shift.halfSplitMinute > start ? plan.shift.halfSplitMinute : plan.shift.halfSplitMinute + 1440
      // a half-day weekday is worked in its first half; a half-day holiday leaves the other half
      const [first, last] = plan.halfDay || plan.holidayHalf === 'SECOND' ? [start, split] : plan.holidayHalf === 'FIRST' ? [split, end] : [start, end]
      const late = i % 10 === 5 && (w === 2 || w === 12)
      const missedOut = i % 20 === 11 && w === 6
      rows.push(`${person.employeeCode},${stamp(day, late ? first + 25 : first - 3 - ((i + w) % 10))},in,MADE-UP TEST DEVICE`)
      if (!missedOut) rows.push(`${person.employeeCode},${stamp(day, last + 2 + ((i * 3 + w) % 14))},out,MADE-UP TEST DEVICE`)
      if (late) made.late++
      else if (missedOut) made.missedOut++
      else made.present++
    }
  })
  say(`  ${people.length} people employed in it; made-up days: ${made.present} present, ${made.late} late in, ${made.missedOut} without an Out punch, ${made.absent} absent (no punches); ${made.kept} days already had punches`)
  if (rows.length === 1) return say('  no punches to make')
  const file = new File([rows.join('\n')], `made-up-punches-${year}-${pad(month, 2)}.csv`, { type: 'text/csv' })
  const preview = await api.attendance.punches.preview({ file })
  say(`  the import's own review: ${preview.rowCount} rows, ${preview.ready} ready, ${preview.duplicates} repeats, ${preview.conflicts} conflicts, ${preview.unmatchedCodes} unknown codes, ${preview.employees} people`)
  const { daily } = preview
  say(`  its days: ${daily.all} in all, ${daily.needsReview} to review`)
  if (preview.issueCount) throw new Error(`The import's review has ${preview.issueCount} rows that would not be imported - nothing was saved`)
  if (!really) return say('  (a look - nothing imported, the month not locked)')
  const result = await api.attendance.punches.upload({ file, reviewToken: preview.reviewToken })
  say(`  imported: ${result.added} punches, days worked out again: ${result.recalculated ? 'yes' : 'NO - use "Recalculate" on Attendance setup > Punches'}`)
  await api.attendance.locks.lock({ year, month })
  const statuses = await prisma.attendanceDay.groupBy({ by: ['status'], where: { date: { gte: from, lte: to } }, _count: true })
  say(`  the month is locked. Its days: ${statuses.map((s) => `${s.status} ${s._count}`).join(', ')}`)
}

// ---------------------------------------------------------------------------------------------------------------------
// The pay
// ---------------------------------------------------------------------------------------------------------------------

async function workOutPay({ year, month }: { year: number; month: number }) {
  const payMonth = new Date(Date.UTC(year, month - 1, 1))
  say(`\nThe pay of ${year}-${pad(month, 2)}`)
  const companies = await prisma.company.findMany({ where: { isIndiaPayroll: true, employees: { some: { status: { in: ['ACTIVE', 'ON_NOTICE'] } } } }, orderBy: { id: 'asc' }, select: { id: true, code: true } })
  const setup = really ? await api.payroll.setup({ payMonth }) : null
  for (const company of companies) {
    const found = await prisma.payrollRun.findFirst({ where: { companyId: company.id, payMonth, kind: 'REGULAR' }, select: { id: true, status: true } })
    if (!really) { say(`  ${company.code}: ${found ? `run #${found.id} (${found.status})` : 'a new draft run'} - people refreshed, pay worked out`); continue }
    const run = found ?? { id: (await api.payroll.create({ companyId: company.id, payMonth, expectedAttendanceFrom: setup!.attendanceFrom, expectedAttendanceTo: setup!.attendanceTo })).id, status: 'DRAFT' as const }
    if (run.status !== 'DRAFT') { say(`  ${company.code}: run #${run.id} is ${run.status} - left alone`); continue }
    const stamps = () => prisma.payrollRun.findUniqueOrThrow({ where: { id: run.id }, select: { peopleRefreshedAt: true, computedAt: true } })
    await api.payroll.people.refresh({ runId: run.id, expectedRefreshedAt: (await stamps()).peopleRefreshedAt })
    await api.payroll.calculation.compute({ runId: run.id, expectedComputedAt: (await stamps()).computedAt })
    const members = await prisma.payrollRunEmployee.findMany({ where: { payrollRunId: run.id }, select: { id: true, heldFor: true } })
    const held = members.filter((m) => m.heldFor.length)
    const lines = await prisma.payrollRunLine.groupBy({ by: ['statutoryRole'], where: { payrollRunEmployeeId: { in: members.map((m) => m.id) }, statutoryRole: { not: null }, amount: { gt: 0 } }, _count: true })
    say(`  ${company.code}: run #${run.id} - ${members.length} people, ${held.length} held (${tally(held.flatMap((m) => m.heldFor), (h) => h)})`)
    say(`      statutory lines above zero: ${lines.map((l) => `${l.statutoryRole} ${l._count}`).join(', ') || 'none'}`)
  }
}

// ---------------------------------------------------------------------------------------------------------------------

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Never in production - this writes made-up test data')
  if (really && value('--database') !== DATABASE) throw new Error(`--database must name the database the environment points at ("${DATABASE}")`)
  if (really && !flag('--fill') && !flag('--attendance') && !flag('--pay')) throw new Error('Say what to write: --fill, --attendance and / or --pay')
  if ((flag('--attendance') || flag('--pay')) && !MONTH) throw new Error('--attendance and --pay need --month, e.g. --month 2026-11')
  say(`Database "${DATABASE}" - ${really ? 'WRITING made-up test data' : 'a look only, nothing is changed'}`)
  const location = await prisma.workLocation.findFirst({ where: { isActive: true, stateCode: { not: null }, countryCode: 'IN' }, orderBy: { id: 'asc' }, select: { id: true, name: true, stateCode: true } })
  if (!location) throw new Error('No active work location in India with a State - add one on Organization > Work locations first')
  if (!really || flag('--fill')) {
    await fillSettings(location.stateCode!)
    await fillPeople(location)
  }
  if (MONTH && (!really || flag('--attendance'))) await fillAttendance(monthOf(MONTH))
  if (MONTH && (!really || flag('--pay'))) await workOutPay(monthOf(MONTH))
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
  .finally(() => prisma.$disconnect())
