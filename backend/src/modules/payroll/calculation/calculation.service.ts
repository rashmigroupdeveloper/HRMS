import { canteenService } from '#modules/canteen'
import { overtimeService } from '#modules/overtime'
import { loansService } from '#modules/loans'
import { leaveBenefitsService } from '#modules/leave'
import { ORPCError } from '@orpc/server'
import { prisma, type ActorId, type DbClient, type PayClass, type PayHold, type PayrollRunKind, type StatutoryRole } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { salaryComponentsService, workLocationsService } from '#modules/organization'
import { fromPaise, toPaise } from '#shared/utils/money'
import * as payrollRepository from '../payroll.repository.js'
import * as arrearsRepository from '../arrears/arrears.repository.js'
import * as arrearsService from '../arrears/arrears.service.js'
import * as daysService from '../days/days.service.js'
import * as deductionsRepository from '../deductions/deductions.repository.js'
import * as deductionsService from '../deductions/deductions.service.js'
import * as peopleService from '../people/people.service.js'
import * as settlementsService from '../settlements/settlements.service.js'
import * as statutoryService from '../statutory/statutory.service.js'
import * as openingsService from '../tax-openings/tax-openings.service.js'
import * as taxDeclarationsService from '../tax-declarations/tax-declarations.service.js'
import * as calculationRepository from './calculation.repository.js'
import type { PaySource } from './calculation.repository.js'
import type { ComputeInput } from './calculation.schema.js'

// Payroll stages 3 and 4 (approved by the user 2026-11-27): what each person of a run earned in its pay period, what is
// deducted, what the company pays on top. "Work out pay" takes the days from the locked attendance (payroll/days), works
// the earnings out from them (below) and the deductions from the earnings (payroll/deductions) in one step; the results
// (PayrollRunLine) and why anyone is held (PayrollRunEmployee.heldFor) are rebuilt each time, the run records who and
// when (computedAt / ById). Stage 7: the same step pays the arrears of earlier approved months (payroll/arrears) as lines
// of their own, and lists what it cannot pay (PayrollArrearNote).

// --- The rule (pure - unit tested). Decided by the user 2026-11-27, to be checked against a greytHR salary register in
// the parallel run (BACKLOG item 31); if the register shows another divisor or rounding, it changes here only. ---
// - A day is worth the monthly amount / the days of the pay period (28 to 31 with the 26th-25th cycle), a half day half
//   of that. So someone paid for the whole period gets the monthly amount, whatever the period's length.
// - An earning marked "cut for unpaid days" (SalaryComponent.cutForUnpaidDays) is paid for the paid halves; any other
//   earning for every half the person is in the company, unpaid or not.
// - Per component, the stretches with one salary (an increment or a transfer splits the period) are added up first and
//   rounded once, to the nearest rupee (50 paise up) - so a transfer alone changes nothing.
// - An earning input (an incentive) is paid as typed, to the paisa.
// - Deduction inputs and the breakup's employer contributions are not earnings: stage 4 works out deductions, the
//   month's employer PF / ESIC and the net.
// - Pay that cannot be worked out is held - no lines - and the person is listed with why (peopleService.holdReasonsOf).

type Day = { date: Date; firstHalf: PayClass; secondHalf: PayClass }

// numerator / denominator paise to the nearest rupee, 50 paise up, in rupees (whole numbers: no floating point)
export function nearestRupee(numerator: number, denominator: number) {
  return Math.floor((2 * numerator + 100 * denominator) / (200 * denominator))
}

// What one person earned: the earning lines, or why their pay is held. `itemsOnly`: a settlement in the month after the
// leaving month has no salary days (stage 7) - only its inputs are paid, which is not a hold.
export function workOutPay(person: PaySource, days: Day[], periodDays: number, itemsOnly = false): { heldFor: PayHold[]; lines: { salaryComponentId: number; amount: number }[] } {
  const unclear = days.reduce((n, d) => n + (d.firstHalf === 'UNCLEAR' ? 1 : 0) + (d.secondHalf === 'UNCLEAR' ? 1 : 0), 0) / 2
  const heldFor = peopleService.holdReasonsOf(person.segments, unclear).filter((h) => !(itemsOnly && h === 'NOT_IN_PERIOD'))
  if (heldFor.length) return { heldFor, lines: [] }
  // per component: the sum over the stretches of monthly paise x halves paid for (a whole period = 2 x periodDays)
  const numerator = new Map<number, number>()
  for (const segment of person.segments) {
    const inSegment = days.filter((d) => d.date >= segment.fromDate && d.date <= segment.toDate)
    const paidHalves = inSegment.reduce((n, d) => n + (d.firstHalf === 'PAID' ? 1 : 0) + (d.secondHalf === 'PAID' ? 1 : 0), 0)
    const allHalves = 2 * peopleService.daysIn(segment.fromDate, segment.toDate)
    for (const line of segment.lines) {
      if (line.kind !== 'EARNING') continue
      const halves = line.cutForUnpaidDays ? paidHalves : allHalves
      numerator.set(line.salaryComponentId, (numerator.get(line.salaryComponentId) ?? 0) + toPaise(line.monthlyAmount) * halves)
    }
  }
  const paise = new Map([...numerator].map(([id, n]) => [id, nearestRupee(n, 2 * periodDays) * 100]))
  for (const input of person.inputs) {
    if (input.kind === 'EARNING') paise.set(input.salaryComponentId, (paise.get(input.salaryComponentId) ?? 0) + toPaise(input.amount))
  }
  return { heldFor, lines: [...paise].map(([salaryComponentId, p]) => ({ salaryComponentId, amount: p / 100 })) }
}

// --- Working out the pay, from the API ---

// Why stage 3 holds someone, for HR
const HOLD_NOTES: Partial<Record<PayHold, string>> = {
  NOT_IN_PERIOD: 'No days in this pay period (kept for their inputs)',
  NO_SALARY: 'Days with no salary in force - add one through a job change, then refresh the run',
  OTHER_CURRENCY: 'A salary in another currency than INR - an India run does not pay it',
  DAYS_MISSING: 'Days missing in attendance - open the attendance month, lock it again, then work out pay',
}
// a settlement takes the leaver's days before the month is locked (stage 7)
const SETTLEMENT_HOLD_NOTES: Partial<Record<PayHold, string>> = {
  ...HOLD_NOTES,
  NOT_IN_PERIOD: 'Not in this company on the leaving date any more - remove the settlement',
  DAYS_MISSING: 'Days missing in attendance up to the leaving date - fill them in (or correct them), then work out pay',
}

// Takes the run's days from the locked attendance and works out everyone's pay, replacing what the run held. Only
// while the run is a draft, only from a locked attendance period, only by someone with Payroll Edit over the whole
// company. The answer has counts only - the amounts are read with the salary rule (payroll.people.list / get).
export async function compute(viewer: CurrentUser, { runId, expectedComputedAt }: ComputeInput) {
  await settlementsService.syncOpenAttendanceBeforeRun(viewer, runId)
  return prisma.$transaction(
    async (tx) => {
      await canteenService.lockSources(tx)
      const run = await peopleService.draftRunFor(viewer, runId, 'Working out a payroll run', tx)
      if ((run.computedAt?.getTime() ?? null) !== (expectedComputedAt?.getTime() ?? null)) {
        throw new ORPCError('CONFLICT', { message: 'Someone worked out this run in the meantime - reload it to see the latest pay' })
      }
      return workOutRun(run, viewer.employeeId, tx)
    },
    { timeout: 120_000 },
  )
}

// Works out a draft run's pay inside the caller's transaction - "Work out pay", and "Send for approval" just before it
// sends (payroll stage 5: what is approved is worked out from the records as they are then). The caller has checked the
// run is a draft the viewer may change.
export async function workOutRun(run: { id: number; kind: PayrollRunKind; company: { id: number }; payMonth: Date; attendanceFrom: Date; attendanceTo: Date }, actorId: ActorId, tx: DbClient) {
  // stage 7: a settlement - refused when the leaving date changed since it was made
  const settlement = run.kind === 'SETTLEMENT' ? await settlementsService.forWorkOut(run, tx) : null
  const holdNotes = settlement ? SETTLEMENT_HOLD_NOTES : HOLD_NOTES
  const rows = await daysService.takeDays(run, actorId, tx)
  const { from, to } = peopleService.payPeriodOf(run)
  const periodDays = peopleService.daysIn(from, to)
  const daysOf = new Map<number, Day[]>()
  for (const row of rows) {
    const list = daysOf.get(row.payrollRunEmployeeId)
    if (list) list.push(row)
    else daysOf.set(row.payrollRunEmployeeId, [row])
  }
  const people = await calculationRepository.listPaySources(run.id, tx)
  const ids = people.map((p) => p.employeeId)
  const taxYearFrom = deductionsService.taxYearOf(run.payMonth)
  // what the deductions need (stage 4): the statutory settings, the components' flags and roles, the people's facts,
  // the States of the work locations, the opening tax figures and the earlier months of the tax year
  const options = await statutoryService.runSettings(tx)
  const [settings, components, facts, locations, openings, earlierLines, declarations] = await Promise.all([
    statutoryService.loadSettings(tx),
    salaryComponentsService.listSalaryComponents(true),
    employeesService.listPayrollFacts(ids, to, tx),
    workLocationsService.listWorkLocations({ includeInactive: true }),
    openingsService.openingsFor(ids, taxYearFrom, tx),
    // earlier months of the tax year: finalised runs only, unless the payroll setting counts drafts too (stage 5)
    deductionsRepository.listEarlierTaxLines(ids, taxYearFrom, run.payMonth, { exceptRunId: run.id, finalisedOnly: !options.tdsCountsDraftRuns }, tx),
    // stage 7, the tax year: the regime each person chose for the tax year and what they declared
    taxDeclarationsService.declarationsFor(ids, taxYearFrom, tx),
  ])
  const componentInfo = new Map(components.map((c) => [c.id, c]))
  const roleComponent = new Map<StatutoryRole, number>(components.filter((c) => c.statutoryRole).map((c) => [c.statutoryRole!, c.id]))
  const factsOf = new Map(facts.map((f) => [f.id, f]))
  const stateOf = new Map(locations.map((l) => [l.id, l.stateCode]))
  const openingOf = new Map(openings.map((o) => [o.employeeId, o]))
  const { earlierOf, unverified } = deductionsService.earlierMonthsOf(earlierLines)
  if (unverified) throw new ORPCError('CONFLICT', { message: peopleService.UNVERIFIED_CLASSIFICATIONS })
  const context: deductionsService.Context = { from, to, payMonth: run.payMonth, settings, components: componentInfo, roleComponent }
  // stage 7: the arrears of earlier approved months - worked out first, as this month's TDS and limit count them
  const arrears = await arrearsService.workOutArrears(
    run,
    people.map((p) => ({ id: p.id, employeeId: p.employeeId })),
    { components: new Map(components.map((c) => [c.id, c])), componentInfo, roleComponent, settings, stateOf },
    { workOutPay },
    tx,
  )

  // stage 7, loans and advances: what this run pays out and takes back, person by person
  const loansOf = await loansService.forRun(
    run,
    people.map((p) => ({ id: p.id, employeeId: p.employeeId })),
    { benchmarkPercent: statutoryService.valueOn(settings.rates, 'LOAN_BENCHMARK_RATE', to), exemptLimit: statutoryService.valueOn(settings.rates, 'LOAN_BENEFIT_EXEMPT_LIMIT', to) },
    actorId,
    tx,
  )
  const canteenSources = await canteenService.takeDeductions(run.company.id, people, to, actorId, tx)
  const benefitSources = [...await overtimeService.takePayables(run.company.id, people, to, actorId, tx), ...await leaveBenefitsService.takePayables(run.company.id, people, to, actorId, tx)]
  const lines: calculationRepository.LineRow[] = []
  const held: { id: number; heldFor: PayHold[]; heldNote: string | null }[] = []
  for (const person of people) {
    const pay = workOutPay(person, daysOf.get(person.id) ?? [], periodDays, settlement !== null)
    // (a settlement without salary days: the leaver's placement on the leaving date)
    const last = person.segments.at(-1) ?? settlement?.placement
    if (!last && !pay.heldFor.length) pay.heldFor.push('NOT_IN_PERIOD')
    if (pay.heldFor.length || !last) {
      held.push({ id: person.id, heldFor: pay.heldFor, heldNote: pay.heldFor.map((h) => holdNotes[h]).join('; ') })
      continue
    }
    for (const source of benefitSources.filter(s => s.personId === person.id)) {
      const component = componentInfo.get(source.salaryComponentId)
      if (!component || component.kind !== 'EARNING' || !component.enteredMonthly || component.statutoryRole) throw new ORPCError('CONFLICT', { message: 'An approved overtime or encashment earning component is no longer a variable earning. Restore it before computing payroll.' })
      if (source.currency !== last.currency) throw new ORPCError('CONFLICT', { message: 'An approved benefit currency differs from the salary currency. Resolve it before computing payroll.' })
      if (person.inputs.some(i => i.salaryComponentId === source.salaryComponentId)) throw new ORPCError('CONFLICT', { message: 'A manual input uses the same component as an approved overtime or encashment source. Remove the duplicate input before computing payroll.' })
      const existing = pay.lines.find(l => l.salaryComponentId === source.salaryComponentId)
      if (existing) existing.amount = fromPaise(toPaise(existing.amount) + toPaise(source.amount))
      else pay.lines.push({ salaryComponentId: source.salaryComponentId, amount: source.amount })
    }
    const canteenInputs: { salaryComponentId: number; amount: number }[] = []
    for (const source of canteenSources.filter(s => s.personId === person.id)) {
      const component = componentInfo.get(source.salaryComponentId)
      if (!component || !component.isActive || component.kind !== 'DEDUCTION' || !component.enteredMonthly || component.statutoryRole || component.loanRole || component.settlementRole) throw new ORPCError('CONFLICT', { message: 'Restore the released canteen charge’s active monthly deduction component before computing payroll' })
      if (source.currency !== last.currency) throw new ORPCError('CONFLICT', { message: 'Canteen charge and salary currencies differ' })
      if (person.inputs.some(i => i.salaryComponentId === source.salaryComponentId)) throw new ORPCError('CONFLICT', { message: 'Remove the manual input on the canteen component to avoid charging twice' })
      const existing = canteenInputs.find(i => i.salaryComponentId === source.salaryComponentId)
      if (existing) existing.amount = fromPaise(toPaise(existing.amount) + toPaise(source.amount))
      else canteenInputs.push({ salaryComponentId: source.salaryComponentId, amount: source.amount })
    }
    const fact = factsOf.get(person.employeeId)!
    const stateCode = last.workLocationId === null ? null : (stateOf.get(last.workLocationId) ?? null)
    // Every output line captures the classifications used in this same calculation, even held earnings.
    const snapshot = (salaryComponentId: number) => {
      const component = componentInfo.get(salaryComponentId)
      if (!component) throw new ORPCError('CONFLICT', { message: 'A salary component changed while pay was being worked out - try again' })
      return { kind: component.kind, statutoryRole: component.statutoryRole, stateCode }
    }
    // stage 7, loans: a regular run takes of the month's instalments what fits under half of the wages after the other
    // deductions - the rest stays owed on the loan (the user, 2026-12-09; a cheap loan's benefit is income for the TDS); a
    // settlement takes what it can bear of the balances after the other deductions (below)
    const loans = loansOf.get(person.id)
    if (loans?.problem) {
      for (const line of pay.lines) lines.push({ payrollRunEmployeeId: person.id, ...line, base: null, ...snapshot(line.salaryComponentId) })
      held.push({ id: person.id, heldFor: ['NO_RATE'], heldNote: loans.problem })
      continue
    }
    // (the interest of a loan before its principal: what does not fit stays owed as principal)
    const instalments = settlement ? [] : [...(loans?.recoveries ?? [])].sort((x, y) => Number(componentInfo.get(y.salaryComponentId)?.loanRole === 'INTEREST') - Number(componentInfo.get(x.salaryComponentId)?.loanRole === 'INTEREST'))
    // a settlement's notice recovery is set against the settlement after everything else (below), never typed as an
    // ordinary deduction there
    const noticeRecovery = settlement?.noticeRecoveryComponentId ?? null
    const deductions = deductionsService.workOutDeductions(
      {
        earnings: pay.lines,
        deductionInputs: [...person.inputs.filter((i) => i.kind === 'DEDUCTION' && !(settlement && i.salaryComponentId === noticeRecovery)), ...canteenInputs],
        employmentType: last.employmentType,
        stateCode: last.workLocationId === null ? undefined : (stateOf.get(last.workLocationId) ?? null),
        monthlyTaxable: last.lines.reduce((sum, l) => (componentInfo.get(l.salaryComponentId)?.kind === 'EARNING' && componentInfo.get(l.salaryComponentId)?.taxable ? sum + l.monthlyAmount : sum), 0),
        monthlyRentAllowance: last.lines.reduce((sum, l) => (componentInfo.get(l.salaryComponentId)?.taxRole === 'HOUSE_RENT_ALLOWANCE' ? sum + l.monthlyAmount : sum), 0),
        monthlyRentSalary: last.lines.reduce((sum, l) => (componentInfo.get(l.salaryComponentId)?.taxRole === 'HOUSE_RENT_SALARY' ? sum + l.monthlyAmount : sum), 0),
        dateOfBirth: fact.dateOfBirth,
        gender: fact.gender,
        isPhysicallyDisabled: fact.isPhysicallyDisabled,
        dateOfJoining: fact.dateOfJoining,
        dateOfLeaving: fact.dateOfLeaving,
        statutory: fact.statutory,
        tax: declarations.get(person.employeeId) ?? deductionsService.NO_DECLARATION,
        salaries: fact.salaries,
        opening: openingOf.get(person.employeeId) ?? null,
        earlier: earlierOf.get(person.employeeId) ?? new Map(),
        ...(arrears.perPerson.has(person.id) && { arrears: arrears.perPerson.get(person.id)! }),
        ...(loans && !settlement && { loans: { taxableBenefit: loans.benefit } }),
      },
      // (a settlement in the month after the leaving month: no day in this pay period)
      settlement && !person.segments.length ? { ...context, noDaysInPeriod: true } : context,
    )
    // the earnings are kept even when the deductions hold the person (the user, 2026-11-27: show what they earned)
    for (const line of pay.lines) lines.push({ payrollRunEmployeeId: person.id, ...line, base: null, ...snapshot(line.salaryComponentId) })
    if (deductions.heldFor.length) {
      held.push({ id: person.id, heldFor: deductions.heldFor, heldNote: deductions.notes.join('; ') })
      continue
    }
    for (const line of deductions.lines) lines.push({ payrollRunEmployeeId: person.id, ...line, ...snapshot(line.salaryComponentId) })
    // stage 7, loans: the pay-outs (never wages - added after the deductions were worked out), the month's instalments, and
    // in a settlement the balances up to half of what it pays other than gratuity, less the other deductions (the user,
    // 2026-12-02: never from gratuity, within the half-of-wages rule - the rest stays owed on the loan)
    let loanTaken = 0
    if (loans) {
      const paiseOf = (list: { salaryComponentId: number; amount: number }[], keep: (id: number) => boolean) => list.reduce((n, l) => (keep(l.salaryComponentId) ? n + toPaise(l.amount) : n), 0)
      for (const line of loans.disbursals) lines.push({ payrollRunEmployeeId: person.id, ...line, ...snapshot(line.salaryComponentId) })
      // half of the wages less the other deductions (ONE copy for both kinds of run): a regular run's wages are all it
      // earns with its arrears, a settlement's all it pays other than gratuity (never from gratuity - the user, 2026-12-02)
      const extra = arrears.perPerson.get(person.id)
      const wages = paiseOf(pay.lines, (id) => !settlement || id !== settlement.gratuityComponentId) + toPaise(extra?.earned ?? 0)
      let room = Math.max(0, Math.floor(wages / 2) - paiseOf(deductions.lines, (id) => componentInfo.get(id)?.kind === 'DEDUCTION') - toPaise(extra?.deducted ?? 0))
      for (const line of settlement ? loans.recoveries : instalments) {
        const taken = Math.min(toPaise(line.amount), room)
        room -= taken
        loanTaken += taken
        if (taken > 0 || line.base) lines.push({ payrollRunEmployeeId: person.id, ...line, amount: fromPaise(taken), ...snapshot(line.salaryComponentId) })
      }
    }
    // stage 7 (the user, 2026-11-29): a settlement takes the notice recovery HR typed from what it pays other than gratuity
    // (its earnings and arrears, less gratuity and every other deduction); the rest is shown as owed by the former employee
    const typed = settlement && noticeRecovery !== null ? person.inputs.filter((i) => i.salaryComponentId === noticeRecovery).reduce((sum, i) => sum + toPaise(i.amount), 0) : 0
    if (typed > 0) {
      const sum = (list: { salaryComponentId: number; amount: number }[], keep: (id: number) => boolean) => fromPaise(list.reduce((n, l) => (keep(l.salaryComponentId) ? n + toPaise(l.amount) : n), 0))
      const extra = arrears.perPerson.get(person.id)
      const earned = fromPaise(toPaise(sum(pay.lines, () => true)) + toPaise(extra?.earned ?? 0))
      const gratuity = sum(pay.lines, (id) => id === settlement!.gratuityComponentId)
      const deducted = fromPaise(toPaise(sum(deductions.lines, (id) => componentInfo.get(id)?.kind === 'DEDUCTION')) + toPaise(extra?.deducted ?? 0) + loanTaken)
      const { taken } = settlementsService.noticeRecoveryOf(fromPaise(typed), earned, gratuity, deducted)
      if (taken > 0) lines.push({ payrollRunEmployeeId: person.id, salaryComponentId: noticeRecovery!, amount: taken, base: null, ...snapshot(noticeRecovery!) })
    }
  }
  // the arrears of everyone whose pay is worked out (a held person's come once they are not held)
  const heldIds = new Set(held.map((h) => h.id))
  lines.push(...arrears.lines.filter((l) => !heldIds.has(l.payrollRunEmployeeId)))
  await calculationRepository.replaceLines(run.id, lines, actorId, tx)
  await arrearsRepository.replaceNotes(run.id, arrears.notes, actorId, tx)
  await calculationRepository.writeHolds(run.id, held, actorId, tx)
  await payrollRepository.markComputed(run.id, actorId, tx)
  const has = (payClass: PayClass) => new Set(rows.filter((r) => r.firstHalf === payClass || r.secondHalf === payClass).map((r) => r.payrollRunEmployeeId)).size
  return {
    people: people.length,
    days: rows.length,
    peopleWithUnpaidDays: has('UNPAID'),
    peopleWithUnclearDays: has('UNCLEAR'),
    peopleHeld: held.length,
    // stage 7: how many people get arrears, and how many notes list what is not paid
    peopleWithArrears: new Set(arrears.lines.filter((l) => !heldIds.has(l.payrollRunEmployeeId)).map((l) => l.payrollRunEmployeeId)).size,
    arrearNotes: arrears.notes.length,
  }
}
