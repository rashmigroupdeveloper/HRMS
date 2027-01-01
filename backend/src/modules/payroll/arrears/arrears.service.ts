import { ORPCError } from '@orpc/server'
import { assertWholeSlice, levelOver } from '#core/auth/scope'
import { prisma, type DbClient, type PayClass, type PayHold, type PayrollRunKind, type SalaryComponentKind, type StatutoryRole } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { attendanceService } from '#modules/attendance'
import { employeesService } from '#modules/employees'
import { loansService } from '#modules/loans'
import { fromPaise, toPaise } from '#shared/utils/money'
import * as calculationRepository from '../calculation/calculation.repository.js'
import type { LineRow, PaySource } from '../calculation/calculation.repository.js'
import * as daysService from '../days/days.service.js'
import * as deductionsService from '../deductions/deductions.service.js'
import type { ComponentInfo } from '../deductions/deductions.service.js'
import * as heldRepository from '../held/held.repository.js'
import * as outsideRepository from '../outside/outside.repository.js'
import * as peopleService from '../people/people.service.js'
import * as settlementsRepository from '../settlements/settlements.repository.js'
import * as statutoryService from '../statutory/statutory.service.js'
import type { Settings } from '../statutory/statutory.service.js'
import * as arrearsRepository from './arrears.repository.js'
import type { NoteRow } from './arrears.repository.js'
import type { RecoverInput } from './arrears.schema.js'

// Payroll stage 7, arrears (approved by the user 2026-11-28). When a month already approved changes later - a salary
// revision approved with an earlier date, attendance or leave corrected after the lock, a joining or leaving date
// corrected - "Work out pay" of the next draft run pays the difference, line by line, marked with its month; the approved
// month itself never changes. How (the user's decisions of 2026-11-28):
// - Each approved month of the same company within the look-back (PayrollSetting.arrearsMonths, default 6) is worked out
//   twice with TODAY's settings: from its own saved copy (salary copy, days, inputs) and from today's records (salary
//   history, attendance, joining / leaving). The arrear earnings other runs already have for the month count as its own
//   earnings, and each side's deductions are worked out on its earnings - so the arrear is the difference less what is
//   already paid, its PF / ESIC follows only the new difference in wages, and only a changed salary, days or dates raise
//   arrears: a settings edit (a rate, "PF applicable", most component ticks) never does, as both sides use the same
//   settings; the person's work location and employment type are the month's own. (Not covered: a component's "paid in
//   full" tick changed after arrears were paid for a month with unpaid days - BACKLOG item 31.)
// - Only people whose salary copy or dates differ, or with arrears already paid for the month - or everyone, when the
//   month's attendance was locked again after it was approved - are worked out again (comparing first keeps "Work out pay"
//   fast).
// - PF, ESIC (by the coverage the month had), professional tax and LWF are worked out by that month's rules on both
//   sides; income tax is never carried back - this month's TDS counts the arrears as one-off income.
// - A month that comes out lower overall is an overpayment: listed (OVERPAID), never deducted by itself - HR may recover it
//   as instalments through the approval service (the user, 2026-12-09 - `recover`); what is being recovered of a month is
//   not listed again, only the rest. People not in this run
//   (left, moved) are listed (NOT_IN_THIS_RUN); so are a month whose attendance is open again (MONTH_OPEN - its arrears
//   wait, the run can still be sent), a month approved before the line classifications (MONTH_UNVERIFIED) and a person the
//   month cannot be worked out again for (NOT_WORKED_OUT).
// - No time limit (the user, 2026-12-12 - "sometimes people get arrears after 1 or 2 years"): a salary change starting
//   before the look-back, made since the company's last approved run was worked out (so each change is taken once - by the
//   run after it), has every approved month from its start on worked out again FOR THAT PERSON ALONE, however old, and the
//   difference paid like any arrear - only months approved in this HRMS can be: a change starting before the company's first
//   approved run is listed (OLDER, no month - a month paid before the HRMS), and so is an older month that cannot be worked
//   out again now (OLDER with the month: unverified, or its attendance open - taken once, so HR handles it by hand).
// - A salary HR held back whole (the user, 2026-12-31): the month was approved without the person, so it had nothing - all
//   of it is paid here once they are released, however old: the days and salary from today's records, the inputs typed for
//   them in that month (its deductions too, but no income tax). Nothing for a month a run of its own pays (payroll/held,
//   whatever its status), and nothing at all for someone still held in the run being worked out. A held month that comes
//   to nothing is written as a line of 0, so it is known to be settled.

type Day = { date: Date; firstHalf: PayClass; secondHalf: PayClass }
type Pay = { heldFor: PayHold[]; lines: { salaryComponentId: number; amount: number }[] }
// "Work out pay"'s earnings rule, passed in (it lives in payroll/calculation, which calls this)
export type Engine = { workOutPay: (person: PaySource, days: Day[], periodDays: number) => Pay }
export type Component = { id: number; kind: SalaryComponentKind; cutForUnpaidDays: boolean }
// what "Work out pay" has loaded already: the components, the statutory settings, the work locations' States
export type Shared = {
  components: Map<number, Component>
  componentInfo: Map<number, ComponentInfo>
  roleComponent: Map<StatutoryRole, number>
  settings: Settings
  stateOf: Map<number, string | null>
}
export type ArrearLine = LineRow & { arrearsOfRunId: number; arrearsWas: number; arrearsNow: number }
// the arrears paid with this month, per person of the run (rupees): taxable earnings, earnings, employee's deductions
export type PersonArrears = { taxable: number; deducted: number; rentAllowance: number; rentSalary: number }

const addMonths = (month: Date, n: number) => new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + n, 1))

// --- The rule (pure - unit tested) ---

// One person's arrears of one month: per component, what the month had and what it comes to now (only the ones that
// differ), and how much the earnings moved - below zero is an overpayment (listed, never deducted)
export function differenceOf(was: Map<number, number>, now: Map<number, number>, kindOf: (componentId: number) => SalaryComponentKind | undefined) {
  const lines: { salaryComponentId: number; was: number; now: number; amount: number }[] = []
  let earnings = 0
  for (const id of new Set([...was.keys(), ...now.keys()])) {
    const w = toPaise(was.get(id) ?? 0)
    const n = toPaise(now.get(id) ?? 0)
    if (w === n) continue
    lines.push({ salaryComponentId: id, was: fromPaise(w), now: fromPaise(n), amount: fromPaise(n - w) })
    if (kindOf(id) === 'EARNING') earnings += n - w
  }
  return { lines, earnings: fromPaise(earnings), overpaid: earnings < 0 }
}

// What decides a month's pay in a salary copy: the stretches' dates, the salary and its lines (the job's other details -
// plant, department - only split it)
export function salaryKey(segments: { fromDate: Date; toDate: Date; annualCtc: number | null; currency: string | null; lines: { salaryComponentId: number; monthlyAmount: number }[] }[]) {
  return JSON.stringify(
    segments.map((s) => [s.fromDate.getTime(), s.toDate.getTime(), s.annualCtc, s.currency, [...s.lines].sort((a, b) => a.salaryComponentId - b.salaryComponentId).map((l) => [l.salaryComponentId, toPaise(l.monthlyAmount)])]),
  )
}

// amounts by component, paise added up
function byComponent(...lists: { salaryComponentId: number; amount: number }[][]) {
  const paise = new Map<number, number>()
  for (const list of lists) for (const l of list) paise.set(l.salaryComponentId, (paise.get(l.salaryComponentId) ?? 0) + toPaise(l.amount))
  return new Map([...paise].map(([id, p]) => [id, fromPaise(p)]))
}

// --- Working the arrears out, for "Work out pay" ---

type Month = { run: Awaited<ReturnType<typeof arrearsRepository.listFinalRuns>>[number]; from: Date; to: Date }
type Job = {
  month: Month
  employeeId: number
  old: PaySource | undefined
  oldDays: Day[]
  next: PaySource | undefined
  nextDays: Day[]
  // held out of the month (its inputs are in `next`)
  held: boolean
  // the month's own: ESIC coverage, work location and employment type (never raising arrears by themselves)
  esicCovered: boolean | undefined
  workLocationId: number | null
  employmentType: PaySource['segments'][number]['employmentType']
}

// The arrears a draft run pays (its lines - by the person's id in this run), what it lists instead, and each person's
// arrears totals for this month's TDS and the half-of-wages check. Inside the caller's transaction; the caller found the
// run with whole-company Payroll scope and may change it.
// `leftOut`: the employees HR holds back whole in this run - nothing is paid or listed for them.
// Stage 7, settlements (approved by the user 2026-11-29): a person is in one run of a pay month - a leaver settled in a
// month is in their settlement run, not the regular one. So an earlier settlement run is compared for its own leaver only,
// a regular month without the leavers settled in it; and a settlement being worked out pays (and lists) only its leaver's.
// A run of held salaries (2026-12-31) is the same: its own people only, both ways.
export async function workOutArrears(run: { id: number; kind: PayrollRunKind; company: { id: number }; payMonth: Date }, current: { id: number; employeeId: number }[], leftOut: Set<number>, shared: Shared, engine: Engine, tx: DbClient) {
  const lines: ArrearLine[] = []
  const notes: NoteRow[] = []
  const perPerson = new Map<number, PersonArrears>()
  const { arrearsMonths } = await statutoryService.runSettings(tx)
  const companyId = run.company.id
  const all = await arrearsRepository.listFinalRuns(companyId, run.payMonth, tx)
  const windowStart = addMonths(run.payMonth, -arrearsMonths)
  const months: Month[] = all.filter((r) => r.payMonth >= windowStart).map((r) => ({ run: r, ...peopleService.payPeriodOf(r) }))
  const personOf = new Map(current.map((p) => [p.employeeId, p.id]))
  const monthOf = new Map(all.map((r) => [r.id, r.payMonth]))
  const heldOut = await heldRepository.listOf({ companyId, beforeMonth: run.payMonth }, tx)

  // salary changes starting before the look-back, made since the company's last approved run was last worked out (that run
  // took the ones before) - so each is taken by the run after it, not by every later run (2026-12-12: no time limit). Each
  // person once, by the earliest change: every approved month from its start on is worked out again for them alone (`extra`,
  // by run); a change starting before the company's first approved run also lists the months paid before the HRMS (OLDER)
  const older = all.filter((r) => r.payMonth < windowStart)
  const extra = new Map<number, Set<number>>()
  // (a run of its own - a settlement, held salaries - takes only its people's changes, so the regular runs decide; whoever
  // was held out of the last ones: since the last regular run that had them)
  const latestOf = (runs: typeof all) => runs.reduce<(typeof all)[number] | null>((l, r) => (r.finalisedAt && (!l || r.finalisedAt > l.finalisedAt!) ? r : l), null)
  const takenAt = (r: (typeof all)[number] | null) => r && (r.computedAt ?? r.finalisedAt)
  const regular = all.filter((r) => r.kind === 'REGULAR')
  const since = takenAt(latestOf(regular) ?? latestOf(all))
  if (since && current.length) {
    const bySince = new Map<number, number[]>()
    for (const { employeeId } of current) {
      const missed = new Set(heldOut.filter((h) => h.employeeId === employeeId).map((h) => h.run.id))
      const own = missed.size ? takenAt(latestOf(regular.filter((r) => !missed.has(r.id)))) ?? new Date(0) : since
      bySince.set(own.getTime(), [...(bySince.get(own.getTime()) ?? []), employeeId])
    }
    const cutoff = months[0]?.from ?? peopleService.payPeriodOf(older.at(-1)!).to
    const firstFrom = peopleService.payPeriodOf(all[0]!).from
    const listed = new Set<number>()
    const changes = []
    for (const [time, employeeIds] of bySince) changes.push(...(await employeesService.listSalaryChanges(employeeIds, cutoff, new Date(time), tx)))
    for (const change of changes) {
      if (listed.has(change.employeeId)) continue
      const beforeHrms = change.effectiveFrom < firstFrom
      const affected = older.filter((r) => peopleService.payPeriodOf(r).to >= change.effectiveFrom)
      // (a month between approved runs that has none of its own: nothing was paid for it here)
      if (!beforeHrms && !affected.length) continue
      listed.add(change.employeeId)
      if (beforeHrms) notes.push({ employeeId: change.employeeId, forRunId: null, reason: 'OLDER', amount: null })
      for (const r of affected) {
        const people = extra.get(r.id) ?? new Set<number>()
        people.add(change.employeeId)
        extra.set(r.id, people)
      }
    }
  }
  // (a month someone was held out of is owed to them whatever its age, until something pays it)
  const olderIds = new Set(older.map((r) => r.id))
  for (const h of heldOut) if (olderIds.has(h.run.id) && personOf.has(h.employeeId)) extra.set(h.run.id, (extra.get(h.run.id) ?? new Set<number>()).add(h.employeeId))
  const olderMonths: Month[] = older.filter((r) => extra.has(r.id)).map((r) => ({ run: r, ...peopleService.payPeriodOf(r) }))
  if (!months.length && !olderMonths.length) return { lines, notes, perPerson, monthOf }

  // today's records over the look-back, read once - and over the older months of the people worked out again there alone
  const sources = months.length ? await employeesService.listForPayrollRun(companyId, months[0]!.from, months.at(-1)!.to, null, tx) : []
  const extraPeople = [...new Set([...extra.values()].flatMap((s) => [...s]))]
  const olderSources = olderMonths.length ? await employeesService.listForPayrollRun(companyId, olderMonths[0]!.from, olderMonths.at(-1)!.to, extraPeople, tx) : []
  const toDo = [...olderMonths, ...months]
  // the arrear earnings other runs already have for these months, by person and month
  const paid = new Map<string, { salaryComponentId: number; amount: number }[]>()
  for (const p of await arrearsRepository.listPaidEarnings(toDo.map((m) => m.run.id), run.id, tx)) {
    const key = `${p.employeeId}:${p.forRunId}`
    const list = paid.get(key)
    if (list) list.push(p)
    else paid.set(key, [p])
  }
  const asPaySource = (employeeId: number, segments: ReturnType<typeof peopleService.buildPeople>[number]['segments'], inputs: PaySource['inputs']): PaySource => ({
    id: 0,
    employeeId,
    manualHoldReason: null,
    segments: segments.map((s) => ({
      fromDate: s.fromDate,
      toDate: s.toDate,
      annualCtc: s.annualCtc,
      currency: s.currency,
      workLocationId: s.workLocationId,
      employmentType: s.employmentType,
      lines: s.lines.flatMap((l) => {
        const c = shared.components.get(l.salaryComponentId)
        return c ? [{ salaryComponentId: l.salaryComponentId, monthlyAmount: l.monthlyAmount, kind: c.kind, cutForUnpaidDays: c.cutForUnpaidDays }] : []
      }),
    })),
    inputs,
  })

  // who to work out again, month by month (a note about a whole month names the leaver when a settlement is worked out)
  const ownOnly = run.kind === 'SETTLEMENT' || run.kind === 'HELD'
  const monthNoteFor = run.kind === 'SETTLEMENT' ? (current[0]?.employeeId ?? null) : null
  const settledIn = await settlementsRepository.listSettledIn(companyId, [...new Set(toDo.filter((m) => m.run.kind === 'REGULAR').map((m) => m.run.payMonth.getTime()))].map((t) => new Date(t)), tx)
  const apartIn = await heldRepository.listApartIn(companyId, [...new Set(toDo.map((m) => m.run.payMonth.getTime()))].map((t) => new Date(t)), tx)
  // whoever was paid outside HRMS in a month has nothing of it owed here, also once HRMS pays them again (2026-12-31)
  const outsideIn = await outsideRepository.outsideIn([...new Set(toDo.map((m) => m.run.payMonth.getTime()))].map((t) => new Date(t)), tx)
  const jobs: Job[] = []
  for (const month of toDo) {
    const id = month.run.id
    // a settlement, or held salaries paid in a run of their own: compared for its own people
    const ownMonth = month.run.kind !== 'REGULAR'
    // a month older than the look-back: only the people whose salary changed in it (2026-12-12) - taken once, so a month
    // that cannot be worked out again now lists them for HR (OLDER) instead of waiting
    const only = extra.get(id)
    const olderNotes = () => {
      for (const e of only!) if (!ownOnly || personOf.has(e)) notes.push({ employeeId: e, forRunId: id, reason: 'OLDER', amount: null })
    }
    if (!(await peopleService.classificationsVerified(id, tx))) {
      if (only) olderNotes()
      else notes.push({ employeeId: monthNoteFor, forRunId: id, reason: 'MONTH_UNVERIFIED', amount: null })
      continue
    }
    const lock = await attendanceService.payrollLockOf(month.from, month.to, tx)
    if (!lock.locked && only) {
      olderNotes()
      continue
    }
    if (!lock.locked) {
      // (an earlier settlement took its leaver's days before the lock - compared once the month is locked; nothing to say to
      // anyone else meanwhile)
      if (!ownMonth) notes.push({ employeeId: monthNoteFor, forRunId: id, reason: 'MONTH_OPEN', amount: null })
      continue
    }
    // locked again after the month was approved (or locked after a settlement took the days): anyone's days may differ
    const relocked = lock.lockedAt !== null && month.run.computedAt !== null && lock.lockedAt > month.run.computedAt
    const oldOf = new Map((await calculationRepository.listHistoricalPaySources(id, tx)).map((s) => [s.employeeId, s]))
    // whoever was held out of the month had nothing of it: only what was typed for them is kept from its copy - and nobody a
    // run of its own pays the month to (whatever its status: it is not paid twice)
    const apart = ownMonth ? new Set<number>() : apartIn.get(month.run.payMonth.getTime())!
    const heldInputs = new Map<number, PaySource['inputs']>()
    for (const [e, source] of oldOf) {
      if (source.manualHoldReason === null) continue
      oldOf.delete(e)
      if (!apart.has(e)) heldInputs.set(e, source.inputs)
    }
    // today's records of the month's people: a settlement run's leaver alone (or a held-salaries run's people); a regular month
    // without the leavers settled in it
    const settled = ownMonth ? null : (settledIn.get(month.run.payMonth.getTime()) ?? new Set<number>())
    const nextOf = new Map(
      peopleService
        .buildPeople(companyId, month.from, month.to, only ? olderSources : sources)
        .filter((p) => (settled ? !settled.has(p.employeeId) && !apart.has(p.employeeId) && (oldOf.has(p.employeeId) || !outsideIn.get(month.run.payMonth.getTime())!.has(p.employeeId)) : oldOf.has(p.employeeId)))
        .map((p) => [p.employeeId, p]),
    )
    // (and anyone with arrears already paid for the month: a raise taken back entirely makes the copy match again, yet what
    // was paid is now overpaid)
    const candidates = [...new Set([...oldOf.keys(), ...nextOf.keys()])].filter((e) => {
      const old = oldOf.get(e)
      const next = nextOf.get(e)
      // a settlement being worked out: its leaver's arrears only (held salaries: its people's)
      if (ownOnly && !personOf.has(e)) return false
      // held back whole in this run too: nothing now
      if (leftOut.has(e)) return false
      // an older month: its changed people only
      if (only && !only.has(e)) return false
      // a settlement without salary days (the month after the leaving month): no salary to compare
      if (old && !old.segments.length && !next) return false
      return relocked || !old || !next || paid.has(`${e}:${id}`) || salaryKey(old.segments) !== salaryKey(next.segments)
    })
    if (!candidates.length) continue
    // (the month's saved days and ESIC coverage of only the people worked out again - a month nobody changed reads none)
    const [oldDays, esic] = await Promise.all([arrearsRepository.listRunDays(id, candidates, tx), arrearsRepository.listEsicCovered(id, candidates, tx)])
    const spans = candidates.flatMap((e) => (nextOf.has(e) ? [{ id: e, employeeId: e, segments: nextOf.get(e)!.segments }] : []))
    const nextDays = new Map<number, Day[]>()
    if (spans.length) {
      for (const day of daysService.buildDays(spans, await attendanceService.listPayrollDays(spans.map((s) => s.employeeId), month.from, month.to))) {
        const list = nextDays.get(day.payrollRunEmployeeId)
        if (list) list.push(day)
        else nextDays.set(day.payrollRunEmployeeId, [day])
      }
    }
    for (const e of candidates) {
      const old = oldOf.get(e)
      const next = nextOf.get(e)
      const last = (old ?? next)!.segments.at(-1)!
      jobs.push({
        month,
        employeeId: e,
        old,
        oldDays: oldDays.get(e) ?? [],
        next: next ? asPaySource(e, next.segments, old?.inputs ?? heldInputs.get(e) ?? []) : undefined,
        held: heldInputs.has(e),
        nextDays: nextDays.get(e) ?? [],
        esicCovered: old ? esic.has(e) : undefined,
        workLocationId: last.workLocationId,
        employmentType: last.employmentType,
      })
    }
  }
  if (!jobs.length) return { lines, notes, perPerson, monthOf }

  const facts = new Map((await employeesService.listPayrollFacts([...new Set(jobs.map((j) => j.employeeId))], toDo.at(-1)!.to, tx)).map((f) => [f.id, f]))
  const none: Pay = { heldFor: [], lines: [] }
  for (const job of jobs) {
    const { month } = job
    const fact = facts.get(job.employeeId)
    const periodDays = peopleService.daysIn(month.from, month.to)
    const oldPay = job.old ? engine.workOutPay(job.old, job.oldDays, periodDays) : none
    const nextPay = job.next ? engine.workOutPay(job.next, job.nextDays, periodDays) : none
    const notWorkedOut = () => notes.push({ employeeId: job.employeeId, forRunId: month.run.id, reason: 'NOT_WORKED_OUT', amount: null })
    if (!fact || oldPay.heldFor.length || nextPay.heldFor.length) {
      notWorkedOut()
      continue
    }
    const stateCode = job.workLocationId === null ? undefined : (shared.stateOf.get(job.workLocationId) ?? null)
    const ctx: deductionsService.Context = { from: month.from, to: month.to, payMonth: month.run.payMonth, settings: shared.settings, components: shared.componentInfo, roleComponent: shared.roleComponent, arrears: true }
    // (deductions typed for a month never change it - except the ones of a month nothing was taken for yet)
    const typed = job.held ? job.next!.inputs.filter((i) => i.kind === 'DEDUCTION' && shared.componentInfo.get(i.salaryComponentId)?.statutoryRole !== 'INCOME_TAX') : []
    const personWith = (earnings: Pay['lines']): deductionsService.Person => ({
      earnings,
      deductionInputs: typed,
      employmentType: job.employmentType,
      stateCode,
      monthlyTaxable: 0,
      // (an earlier month worked out again takes no income tax - nothing of the tax year is needed)
      monthlyRentAllowance: 0,
      monthlyRentSalary: 0,
      tax: deductionsService.NO_DECLARATION,
      dateOfBirth: fact.dateOfBirth,
      gender: fact.gender,
      isPhysicallyDisabled: fact.isPhysicallyDisabled,
      dateOfJoining: fact.dateOfJoining,
      dateOfLeaving: fact.dateOfLeaving,
      statutory: fact.statutory,
      salaries: fact.salaries,
      opening: null,
      earlier: new Map(),
      ...(job.esicCovered !== undefined && { esicCovered: job.esicCovered }),
    })
    // what the month has had: its own earnings worked out again plus the arrear earnings already paid for it - and the
    // deductions worked out on both together, by today's settings like the other side (the deductions those arrears carried
    // went by the settings of their day: counted as they were, a rate edited since would raise arrears - never, the user
    // 2026-11-28; and the PF / ESI wages they added would be counted again)
    const paidEarnings = paid.get(`${job.employeeId}:${month.run.id}`) ?? []
    const hadEarnings = [...byComponent(oldPay.lines, paidEarnings)].map(([salaryComponentId, amount]) => ({ salaryComponentId, amount }))
    const nothing = { heldFor: [], notes: [], lines: [], taxSheet: null }
    const oldDeductions = job.old || paidEarnings.length ? deductionsService.workOutDeductions(personWith(hadEarnings), ctx) : nothing
    const nextDeductions = job.next ? deductionsService.workOutDeductions(personWith(nextPay.lines), ctx) : nothing
    if (oldDeductions.heldFor.length || nextDeductions.heldFor.length) {
      notWorkedOut()
      continue
    }
    const was = byComponent(hadEarnings, oldDeductions.lines)
    const now = byComponent(nextPay.lines, nextDeductions.lines)
    const kindOf = (componentId: number) => shared.componentInfo.get(componentId)?.kind
    const difference = differenceOf(was, now, kindOf)
    // a held month that comes to nothing: a line of 0 says it is settled
    if (job.held && !paidEarnings.length && nextPay.lines.length && !difference.lines.some((l) => kindOf(l.salaryComponentId) === 'EARNING')) {
      difference.lines.unshift({ salaryComponentId: nextPay.lines[0]!.salaryComponentId, was: 0, now: 0, amount: 0 })
    }
    if (!difference.lines.length) continue
    if (difference.overpaid) {
      notes.push({ employeeId: job.employeeId, forRunId: month.run.id, reason: 'OVERPAID', amount: -difference.earnings })
      continue
    }
    const personId = personOf.get(job.employeeId)
    if (personId === undefined) {
      if (difference.earnings > 0) notes.push({ employeeId: job.employeeId, forRunId: month.run.id, reason: 'NOT_IN_THIS_RUN', amount: difference.earnings })
      continue
    }
    // what the statutory amounts were worked out on, as a difference too (PF / ESI wages of the arrears - for the returns)
    const baseOf = (list: deductionsService.Line[], componentId: number) => list.find((l) => l.salaryComponentId === componentId)?.base ?? null
    const totals = perPerson.get(personId) ?? { taxable: 0, deducted: 0, rentAllowance: 0, rentSalary: 0 }
    for (const l of difference.lines) {
      const info = shared.componentInfo.get(l.salaryComponentId)
      if (!info || info.statutoryRole === 'INCOME_TAX') continue
      const oldBase = baseOf(oldDeductions.lines, l.salaryComponentId)
      const nextBase = baseOf(nextDeductions.lines, l.salaryComponentId)
      lines.push({
        payrollRunEmployeeId: personId,
        salaryComponentId: l.salaryComponentId,
        amount: l.amount,
        base: oldBase === null && nextBase === null ? null : fromPaise(toPaise(nextBase ?? 0) - toPaise(oldBase ?? 0)),
        kind: info.kind,
        statutoryRole: info.statutoryRole,
        taxable: info.taxable,
        taxRole: info.taxRole,
        stateCode: stateCode ?? null,
        arrearsOfRunId: month.run.id,
        arrearsWas: l.was,
        arrearsNow: l.now,
      })
      if (info.kind === 'EARNING') {
        if (info.taxable) totals.taxable = fromPaise(toPaise(totals.taxable) + toPaise(l.amount))
        if (info.taxRole === 'HOUSE_RENT_ALLOWANCE') totals.rentAllowance = fromPaise(toPaise(totals.rentAllowance) + toPaise(l.amount))
        if (info.taxRole === 'HOUSE_RENT_SALARY') totals.rentSalary = fromPaise(toPaise(totals.rentSalary) + toPaise(l.amount))
      } else if (info.kind === 'DEDUCTION') totals.deducted = fromPaise(toPaise(totals.deducted) + toPaise(l.amount))
    }
    perPerson.set(personId, totals)
  }
  return { lines, notes: await lessRecovering(notes, tx), perPerson, monthOf }
}

// The overpaid months less what is already being recovered of them (requested, running or done - 2026-12-09): only the
// rest is listed, and a month fully being recovered is not listed at all
async function lessRecovering<T extends { employeeId: number | null; forRunId: number | null; reason: string; amount: number | null }>(notes: T[], db?: DbClient): Promise<T[]> {
  const overpaid = notes.filter((n) => n.reason === 'OVERPAID' && n.employeeId !== null && n.forRunId !== null)
  if (!overpaid.length) return notes
  const recovering = new Map<string, number>()
  for (const r of await loansService.recoveriesOfOverpaid([...new Set(overpaid.map((n) => n.employeeId!))], db)) recovering.set(`${r.employeeId}:${r.overpaidRunId}`, (recovering.get(`${r.employeeId}:${r.overpaidRunId}`) ?? 0) + toPaise(r.amount))
  return notes.flatMap((n) => {
    if (n.reason !== 'OVERPAID' || n.amount === null) return [n]
    const left = toPaise(n.amount) - (recovering.get(`${n.employeeId}:${n.forRunId}`) ?? 0)
    return left > 0 ? [{ ...n, amount: fromPaise(left) }] : []
  })
}

// --- Reading, from the API ---

// A run's arrears: each person's arrear lines by earlier month (what it had, what it comes to, the difference - the amounts
// only with Salary View over the whole company, as every salary figure of a run), and what the run lists instead
export async function listArrears(viewer: CurrentUser, { runId }: { runId: number }) {
  const run = await peopleService.runFor(viewer, runId)
  const sees = peopleService.seesSalaries(viewer, run.company.id)
  const [lines, rawNotes, settings] = await Promise.all([arrearsRepository.listArrearLines(run.id), arrearsRepository.listNotes(run.id), statutoryService.runSettings()])
  // (a recovery started since the pay was worked out counts at once)
  const notes = await lessRecovering(rawNotes.map((n) => ({ ...n, forRunId: n.forRun?.id ?? null })))
  const person = await employeesService.lookupPeople([...lines.map((l) => l.runEmployee.employeeId), ...notes.map((n) => n.employeeId)])
  const people = new Map<number, { personId: number; employeeCode: string; name: string; net: number; months: Map<number, { forRunId: number; payMonth: Date; lines: { component: { id: number; name: string }; kind: SalaryComponentKind | null; was: number | null; now: number | null; amount: number | null }[] }> }>()
  for (const l of lines) {
    const p = people.get(l.runEmployee.id) ?? { personId: l.runEmployee.id, employeeCode: l.runEmployee.employeeCode, name: person(l.runEmployee.employeeId)?.name ?? '', net: 0, months: new Map() }
    const month = p.months.get(l.arrearsOf!.id) ?? { forRunId: l.arrearsOf!.id, payMonth: l.arrearsOf!.payMonth, lines: [] }
    month.lines.push({ component: l.salaryComponent, kind: l.kind, was: sees ? l.arrearsWas : null, now: sees ? l.arrearsNow : null, amount: sees ? l.amount : null })
    p.months.set(month.forRunId, month)
    // net to the employee: earnings less their deductions (employer contributions are on top)
    if (l.kind === 'EARNING') p.net = fromPaise(toPaise(p.net) + toPaise(l.amount))
    else if (l.kind === 'DEDUCTION') p.net = fromPaise(toPaise(p.net) - toPaise(l.amount))
    people.set(l.runEmployee.id, p)
  }
  return {
    people: [...people.values()].map(({ months, net, ...p }) => ({ ...p, net: sees ? net : null, months: [...months.values()] })),
    notes: notes.map((n) => ({ employee: person(n.employeeId), forRunId: n.forRunId, forMonth: n.forRun?.payMonth ?? null, reason: n.reason, amount: sees ? n.amount : null })),
    // may start a recovery of an overpaid month: Payroll Edit and Salary View over the whole company (2026-12-09)
    canRecover: sees && levelOver(viewer, 'PAYROLL', { companyId: run.company.id, plantId: null, departmentId: null }) === 'WRITE',
    arrearsMonths: settings.arrearsMonths,
    seesAmounts: sees,
  }
}

// Recovers a month listed as overpaid on this run, as instalments (the user, 2026-12-09): the run in whole-company Payroll
// scope with Edit and Salary View (the amount is a salary figure); the month listed as overpaid for the person, by at
// least the amount; then the loans module asks for it through the approval service (kind OVERPAYMENT_RECOVERY)
export async function recover(viewer: CurrentUser, input: RecoverInput) {
  const started = await prisma.$transaction(async (tx) => {
    const run = await peopleService.runFor(viewer, input.runId, tx)
    assertWholeSlice(viewer, 'PAYROLL', { companyId: run.company.id, plantId: null, departmentId: null }, 'Recovering an overpaid month')
    if (!peopleService.seesSalaries(viewer, run.company.id)) throw new ORPCError('FORBIDDEN', { message: 'An overpaid amount is a salary figure - it needs Salary View covering the whole company as well as Payroll' })
    const employee = await employeesService.findSummaryByCode(input.employeeCode, tx)
    const listed = employee && (await lessRecovering((await arrearsRepository.listNotes(run.id, tx)).map((n) => ({ ...n, forRunId: n.forRun?.id ?? null })), tx)).find((n) => n.reason === 'OVERPAID' && n.employeeId === employee.id && n.forRunId === input.forRunId)
    if (!employee || !listed) throw new ORPCError('NOT_FOUND', { message: 'This month is not listed as overpaid for this employee on this run (work out pay again to see the latest)' })
    if (toPaise(input.amount) > toPaise(listed.amount ?? 0)) throw new ORPCError('BAD_REQUEST', { message: `At most the overpaid amount still to recover: ${listed.amount}` })
    const { employeeCode: _code, runId: _run, forRunId, ...terms } = input
    return loansService.startRecovery(viewer, { ...terms, employeeId: employee.id, overpaidRunId: forRunId, overpaidMonth: listed.forRun!.payMonth }, tx)
  })
  await approvalsService.finishAndNotify(started.request.id, started.request.outcome)
  return { loanId: started.loanId }
}
