import { guestHousesService } from '#modules/guest-houses'
import { canteenService } from '#modules/canteen'
import * as calculationRepository from './calculation/calculation.repository.js'
import * as checksRepository from './checks/checks.repository.js'
import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { assertWholeSlice, levelOver, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma, type ActorId, type DbClient, type PayrollRunStatus } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { loansService } from '#modules/loans'
import { attendanceService } from '#modules/attendance'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { employeesService } from '#modules/employees'
import * as payrollRepository from './payroll.repository.js'
import * as calculationService from './calculation/calculation.service.js'
import * as checksService from './checks/checks.service.js'
import * as daysService from './days/days.service.js'
import * as inputsService from './inputs/inputs.service.js'
import * as comparisonService from './comparison/comparison.service.js'
import * as outsideService from './outside/outside.service.js'
import * as peopleService from './people/people.service.js'
import * as peopleRepository from './people/people.repository.js'
import * as payslipsService from './payslips/payslips.service.js'
import * as paymentsService from './payments/payments.service.js'
import * as settlementsService from './settlements/settlements.service.js'
import * as statutoryService from './statutory/statutory.service.js'
import type { CreateInput, ListInput, SendInput } from './payroll.schema.js'

const noOffCycleEarnings = 'Enter earnings for at least one person before sending this off-cycle run'
// everyone's whole salary is held back: there is nothing to approve
const everyoneHeld = "Everyone's salary in this run is held - release someone first"
const nobodyLeft = (pay: { workedOut: number; held: number; again: number; leftOut: number }) => pay.leftOut > 0 && !pay.workedOut && !pay.held && !pay.again

// EPS membership of someone joining PF on `onDate` with this monthly breakup (a trainee's move into probation, the user
// 2026-12-12): the EPS rule (statutoryService.epsMembership) with the dated Statutory settings and the components marked
// "PF wages". No viewer check: the probation-reviews service checked the review first. Null: the rule cannot say (no PF
// wage ceiling in force)
export async function epsMembershipFor(
  f: Omit<statutoryService.EpsFacts, 'pfWagesMonthly' | 'ceiling' | 'ageLimit' | 'firstCeiling'> & { lines: { salaryComponentId: number; monthlyAmount: number }[] },
  db?: DbClient,
) {
  const [{ rates }, components] = await Promise.all([statutoryService.loadSettings(db), salaryComponentsService.listSalaryComponents(true)])
  const pfWage = new Set(components.filter((c) => c.pfWage).map((c) => c.id))
  const { lines, ...facts } = f
  return statutoryService.epsMembership({
    ...facts,
    pfWagesMonthly: lines.filter((l) => pfWage.has(l.salaryComponentId)).reduce((total, l) => total + l.monthlyAmount, 0),
    ceiling: statutoryService.valueOn(rates, 'PF_WAGE_CEILING', f.onDate),
    firstCeiling: f.firstEpfEnrolledOn ? statutoryService.valueOn(rates, 'PF_WAGE_CEILING', f.firstEpfEnrolledOn) : null,
    ageLimit: statutoryService.valueOn(rates, 'EPS_AGE_LIMIT', f.onDate),
  })
}

function isOffCycle(kind: string) {
  return kind === 'BONUS' || kind === 'SUPPLEMENTARY'
}

const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const monthName = (date: Date) => new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)

// --- Stage 5 (approved by the user 2026-11-27): approval through the one approval service ---
// A run is sent as a request about its whole company (kind PAY_RUN); the approval service routes it along the pay-run
// chain (roles with Payroll View and Salary View over the whole company - no fallback approver) and calls back here on
// the final decision. A request that is no longer the run's current one changes nothing (the run was sent again).
approvalsService.registerFeature('PAYROLL', {
  label: 'Pay run',
  onApproved: async (requestId, actorId, tx) => {
    const run = await payrollRepository.findByRequest(requestId, tx)
    // (the cut-over, 2026-12-09: a register comparison's sign-off is a request of this feature too - kind
    // REGISTER_COMPARISON; rejected or withdrawn it simply stays as it was)
    if (!run) await comparisonService.signOffByRequest(requestId, actorId, tx)
    if (run) {
      await peopleService.assertClassifiedRun(run.id, tx)
      await calculationService.assertTaxClassifiedRun(run.id, tx)
      // The loan ledger and the run finalise together.
      await loansService.postRun(run, actorId, tx)
    }
    await payrollRepository.finalise(requestId, actorId, tx)
  },
  onRejected: async (requestId, actorId, tx) => void (await payrollRepository.backToDraft(requestId, actorId, tx)),
  onCancelled: async (requestId, actorId, tx) => void (await payrollRepository.backToDraft(requestId, actorId, tx)),
  // (never about one employee)
  canView: () => false,
  canCancel: () => false,
  link: () => '/manage/payroll',
  company: {
    // Payroll View over the whole company sees the request; Payroll Edit over it may withdraw it
    canView: (viewer, companyId) => levelOver(viewer, 'PAYROLL', companySlice(companyId)) !== undefined,
    canCancel: (viewer, companyId) => levelOver(viewer, 'PAYROLL', companySlice(companyId)) === 'WRITE',
    // the run while this is its current request; an older request (the run was sent again since) opens the runs list
    link: async (requestId) => {
      const run = await payrollRepository.findByRequest(requestId)
      if (!run) return (await comparisonService.linkOfRequest(requestId)) ?? '/manage/payroll'
      return `/manage/payroll/${run.id}${run.kind === 'SETTLEMENT' ? '?tab=settlement' : ''}`
    },
  },
})

export async function getSetup(viewer: CurrentUser, { payMonth }: { payMonth: Date }) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const [companies, period] = await Promise.all([companiesService.listCompanies(), attendanceService.getPayrollPeriod(payMonth.getUTCFullYear(), payMonth.getUTCMonth() + 1)])
  // the same fact a run's own page shows (payroll.get) - not who locked it, nor the lock's own page (Payroll month lock)
  const lock = await attendanceService.payrollLockOf(period.from, period.to)
  return { companies: companies.filter(c => c.isIndiaPayroll && levelOver(viewer, 'PAYROLL', { companyId: c.id, plantId: null, departmentId: null })).map(c => ({ id: c.id, code: c.code, name: c.name, canCreate: levelOver(viewer, 'PAYROLL', { companyId: c.id, plantId: null, departmentId: null }) === 'WRITE' })), attendanceFrom: period.from, attendanceTo: period.to, attendanceLocked: lock.locked }
}

export async function listRuns(viewer: CurrentUser, input: ListInput) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const scope = wholeCompanyScopeOf(viewer, 'PAYROLL')
  // net pay is a salary figure: only of the companies whose salaries the viewer may see too (the user, 2026-12-31)
  const sees = (companyId: number) => peopleService.seesSalaries(viewer, companyId)
  const oneMonth = input.from !== undefined && input.from.getTime() === input.to?.getTime()
  const { runs, netOfRun, netOfMonth, ...result } = await prisma.$transaction(
    async (tx) => {
      const page = await payrollRepository.list(scope, input, tx)
      const runs = await payrollRepository.listMonthRuns(scope, input, tx)
      const netOfRun = new Map<number, number | null>()
      if (input.withNet) for (const run of page.items) if (run.computedAt && sees(run.company.id)) netOfRun.set(run.id, await payrollRepository.netOf([run.id], tx))
      // (the month's total never leaves a company out unsaid: with one the viewer may not see the salaries of, there is none)
      const netOfMonth = input.withNet && oneMonth && runs.every((r) => sees(r.companyId)) ? await payrollRepository.netOf(runs.filter((r) => r.computedAt).map((r) => r.id), tx) : null
      return { ...page, runs, netOfRun, netOfMonth }
    },
    { isolationLevel: 'RepeatableRead' },
  )
  // stage 7: a settlement run names its leaver
  const person = await employeesService.lookupPeople(result.items.flatMap((item) => (item.settlement ? [item.settlement.employeeId] : [])))
  return {
    ...result,
    items: result.items.map(({ createdById: _created, updatedById: _updated, peopleRefreshedById: _refreshed, computedById: _computed, finalisedById: _finalised, payslipsReleasedById: _released, payslipTemplate: _template, _count, settlement, ...item }) => ({
      ...item,
      people: _count.employees,
      // what it pays out - null until worked out, when not asked for, or without Salary View over the company
      netPay: netOfRun.get(item.id) ?? null,
      settlement: settlement && { employee: person(settlement.employeeId), leavingDate: settlement.leavingDate },
    })),
    months: monthCounts(runs).map((m) => ({ ...m, netPay: netOfMonth })),
  }
}

// The months that have a run, oldest first: how many companies' regular runs stand where, with how many people, and how
// many other runs (settlements, bonus, supplementary, held salaries) there are and are not final yet
function monthCounts(runs: Awaited<ReturnType<typeof payrollRepository.listMonthRuns>>) {
  const none = () => ({ runs: 0, people: 0 })
  const months = new Map<number, { payMonth: Date; regular: Record<PayrollRunStatus, { runs: number; people: number }>; other: { runs: number; open: number } }>()
  for (const run of runs) {
    const key = run.payMonth.getTime()
    const month = months.get(key) ?? { payMonth: run.payMonth, regular: { DRAFT: none(), IN_APPROVAL: none(), FINALISED: none() }, other: { runs: 0, open: 0 } }
    months.set(key, month)
    if (run.kind === 'REGULAR') {
      month.regular[run.status].runs++
      month.regular[run.status].people += run._count.employees
    } else {
      month.other.runs++
      if (run.status !== 'FINALISED') month.other.open++
    }
  }
  return [...months.values()]
}

export async function getRun(viewer: CurrentUser, { id }: { id: number }) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const run = await payrollRepository.find(id, wholeCompanyScopeOf(viewer, 'PAYROLL'))
  if (!run) throw new ORPCError('NOT_FOUND', { message: 'No payroll run found' })
  const showSalary = peopleService.seesSalaries(viewer, run.company.id)
  const draft = run.status === 'DRAFT'
  const classificationsVerified = await peopleService.classificationsVerified(run.id)
  const [counts, inputs, lock, pay, approval, openWarnings, payslips, payments, paidOutside, stillIn, heldPeople] = await Promise.all([
    peopleRepository.countPeople(run.id),
    inputsService.countInputs(run.id),
    daysService.lockStateOf(run),
    // stage 3: unpaid days, people to look at, pay held or to work out again, the earned gross - null until worked out
    classificationsVerified ? peopleService.runCountsOf({ id: run.id, kind: run.kind, computedAt: run.computedAt }, showSalary) : null,
    // stage 5: where its approval request stands
    run.approvalRequestId ? approvalsService.statusOf([run.approvalRequestId]).then((m) => m.get(run.approvalRequestId!) ?? null) : null,
    // stage 5: warnings not acknowledged yet - worked out while it is a draft only
    draft && run.computedAt && classificationsVerified ? checksService.openWarningsCount({ id: run.id, kind: run.kind, companyId: run.company.id, payMonth: run.payMonth, attendanceFrom: run.attendanceFrom, attendanceTo: run.attendanceTo }) : 0,
    // stage 6: where its payslips stand (a final run)
    payslipsService.statusOf(viewer, run),
    // stage 6 slice 2: where its payments stand (a final run, for a viewer with Payroll payments over the company)
    classificationsVerified ? paymentsService.runSummaryOf(viewer, run) : null,
    // who is not in it because they are paid outside HRMS (2026-12-31) - and anyone put outside who is still in the draft
    outsideService.leftOutOf({ id: run.id, kind: run.kind, companyId: run.company.id, payMonth: run.payMonth, attendanceFrom: run.attendanceFrom, attendanceTo: run.attendanceTo }),
    draft ? outsideService.countStillIn(run) : 0,
    // whose whole salary or payment HR holds back in it (2026-12-31)
    peopleService.heldPeopleOf(viewer, { id: run.id, kind: run.kind, status: run.status, companyId: run.company.id }),
  ])
  // stage 7: a settlement's leaver, and whether their leaving date changed since it was made
  const leaver = run.settlement ? await employeesService.findLeaverFacts(run.settlement.employeeId) : null
  const leavingDateChanged = !!run.settlement && leaver?.dateOfLeaving?.getTime() !== run.settlement.leavingDate.getTime()
  const person = await employeesService.lookupPeople([run.createdById, run.updatedById, run.peopleRefreshedById, run.computedById, run.inputsClosedById, run.finalisedById, run.payslipsReleasedById, approval?.requestedById, run.settlement?.employeeId])
  const { createdById, updatedById, peopleRefreshedById, computedById, finalisedById, payslipsReleasedById, payslipsReleasedAt: _releasedAt, payslipTemplate: _template, settlement, ...safe } = run
  const period = peopleService.payPeriodOf(run)
  const canChange = draft && levelOver(viewer, 'PAYROLL', companySlice(run.company.id)) === 'WRITE'
  // what stops it from being sent (stage 5): in words, for the page. A settlement takes the leaver's days before the month
  // is locked and waits for clearance instead (stage 7, the user 2026-11-29).
  const blockers = draft
    ? [
        stillIn ? `${stillIn} ${stillIn === 1 ? 'person is' : 'people are'} paid outside HRMS now - refresh the run from the employee records` : '',
        !run.computedAt ? 'Work out the pay first' : '',
        !run.inputsClosedAt ? 'Close the inputs (Inputs)' : '',
        !classificationsVerified ? 'Recalculate to capture the payroll classifications' : '',
        (run.kind === 'REGULAR' || run.kind === 'HELD') && !lock.attendanceLocked ? 'The attendance month is not locked' : '',
        settlement && !settlement.clearedAt ? 'Record the clearance first (Settlement)' : '',
        leavingDateChanged ? 'The leaving date changed - remove this settlement and make it again' : '',
        // (whoever HR holds back is not in the way: the run goes on without them)
        pay && pay.held ? `The pay of ${pay.held} ${pay.held === 1 ? 'person' : 'people'} cannot be worked out - fix it, or hold their salary to go on without them` : '',
        pay && nobodyLeft(pay) ? everyoneHeld : '',
        pay && pay.again ? `${pay.again} to work out again` : '',
        isOffCycle(run.kind) && pay?.workedOut === 0 && !pay.held && !pay.again ? noOffCycleEarnings : '',
        openWarnings ? `${openWarnings} ${openWarnings === 1 ? 'warning is' : 'warnings are'} not acknowledged` : '',
      ].filter(Boolean)
    : []
  return {
    ...safe,
    // stage 7: a settlement run's leaver and leaving date (null for a regular run)
    settlement: settlement && { employee: person(settlement.employeeId), leavingDate: settlement.leavingDate, leavingDateChanged, cleared: settlement.clearedAt !== null },
    classificationsVerified,
    classificationNotice: classificationsVerified ? null : peopleService.UNVERIFIED_CLASSIFICATIONS,
    payFrom: period.from,
    payTo: period.to,
    createdBy: person(createdById),
    updatedBy: person(updatedById),
    peopleRefreshedBy: person(peopleRefreshedById),
    computedBy: person(computedById),
    // who closed the month's inputs (2026-12-09)
    inputsClosedBy: person(run.inputsClosedById),
    attendanceLocked: lock.attendanceLocked,
    // (a sent or finalised run keeps what it took: attendance reopened later does not make it outdated)
    daysOutdated: draft && lock.daysOutdated,
    peopleWithUnpaidDays: pay?.unpaidDays ?? null,
    peopleToCheck: pay?.toCheck ?? null,
    // whose pay could not be worked out, and whom HR left out of the run (their whole salary held back)
    peopleHeld: pay?.held ?? null,
    peopleLeftOut: pay?.leftOut ?? null,
    heldPeople,
    peopleToWorkOutAgain: pay?.again ?? null,
    earnedGross: pay?.earnedGross ?? null,
    // stage 4: the deductions, the net pay and what the company pays on top (salary figures), and how many worked-out
    // people have no PF
    deductions: pay?.deductions ?? null,
    netPay: pay?.netPay ?? null,
    employerContributions: pay?.employerContributions ?? null,
    peopleWithoutPf: pay?.withoutPf ?? null,
    people: counts.people,
    peopleWithoutSalary: counts.withoutSalary,
    paidOutside,
    inputs,
    canChange,
    salaryHidden: !showSalary,
    // stage 5: the approval - its request, who sent it and when, where it stands; who finalised it; what stops sending
    approval: approval
      ? { requestId: run.approvalRequestId!, status: approval.status, held: approval.held, sentAt: approval.raisedAt, sentBy: person(approval.requestedById), step: approval.step ? { stepNo: approval.step.stepNo, of: approval.step.of, who: approval.step.who, late: approval.step.late } : null }
      : null,
    finalisedBy: person(finalisedById),
    openWarnings,
    blockers,
    canSend: canChange && blockers.length === 0,
    // stage 6: the payslips of a final run - released when, by whom, with which template; how many are made; the
    // templates to release them with (for someone who may) - null until the run is final
    payslips: payslips ? { ...payslips, releasedBy: person(payslipsReleasedById) } : null,
    // stage 6 slice 2: how many of its people are paid, in a batch, held, returned, to pay - counts only, null until final
    // or without Payroll payments View over the company
    payments,
  }
}

// A company transfer gives the employee a new code (job changes): their payslips move to its folder with their other files
export function movePayslipsToCode(employeeId: number, employeeCode: string, actorId: ActorId, tx: DbClient) {
  return payslipsService.moveToCode(employeeId, employeeCode, actorId, tx)
}

// "Send for approval" (stage 5): in one transaction, while the run is a draft - by someone with Payroll Edit over the whole
// company - its pay is worked out once more from the records as they are now; then nobody's pay may be missing or to work
// out again and every warning must be acknowledged (the user, 2026-11-27) - whoever HR holds back never stops it (the user,
// 2026-12-31: it goes on without them, they are paid later); then it goes to the approval service as a request
// about the whole company, and nothing in it changes until it is decided. The sender never approves it.
export async function sendRun(viewer: CurrentUser, { runId }: SendInput) {
  await settlementsService.syncOpenAttendanceBeforeRun(viewer, runId)
  const sent = await prisma.$transaction(
    async (tx) => {
      await canteenService.lockSources(tx)
      await guestHousesService.lockSources(tx)
      const run = await peopleService.draftRunFor(viewer, runId, 'Sending a payroll run for approval', tx)
      // (the user, 2026-12-09: nothing typed changes once the run is sent - its inputs are closed first)
      if (!run.inputsClosedAt) throw new ORPCError('CONFLICT', { message: 'Close the inputs first (Inputs) - the run is sent with its inputs closed' })
      if (await outsideService.countStillIn(run, tx)) throw new ORPCError('CONFLICT', { message: 'Someone in this run is paid outside HRMS now - refresh the run from the employee records first' })
      // stage 7: a settlement goes only once its clearance is recorded (the user, 2026-11-29); its leaving date unchanged is
      // checked when the pay is worked out just below
      if (run.settlement) await settlementsService.enforceExitClearance(run.settlement.employeeId, run.settlement.leavingDate, run.id, viewer.employeeId, tx)
      const settlement = run.kind === 'SETTLEMENT' ? await settlementsService.forWorkOut(run, tx) : null
      if (settlement && !settlement.cleared) throw new ORPCError('CONFLICT', { message: 'Record the leaver\'s clearance first (Settlement) - a settlement is sent only once it is cleared' })
      await calculationService.workOutRun(run, viewer.employeeId, tx)
      const pay = await peopleService.runCountsOf({ id: run.id, kind: run.kind, computedAt: new Date() }, false, tx)
      if (pay && (pay.held || pay.again)) {
        throw new ORPCError('CONFLICT', { message: `${pay.held + pay.again} ${pay.held + pay.again === 1 ? 'person' : 'people'} with pay not worked out - fix them first (Show: Pay not worked out), or hold their salary to go on without them` })
      }
      if (pay && nobodyLeft(pay)) throw new ORPCError('CONFLICT', { message: everyoneHeld })
      const paidPeople = pay?.workedOut ?? 0
      if (isOffCycle(run.kind) && paidPeople === 0) throw new ORPCError('CONFLICT', { message: noOffCycleEarnings })
      const open = await checksService.openWarningsCount({ id: run.id, kind: run.kind, companyId: run.company.id, payMonth: run.payMonth, attendanceFrom: run.attendanceFrom, attendanceTo: run.attendanceTo }, tx)
      if (open) throw new ORPCError('CONFLICT', { message: `${open} ${open === 1 ? 'warning is' : 'warnings are'} not acknowledged yet (Checks) - the pay was worked out again just now` })
      const leftOut = pay?.leftOut ?? 0
      const people = isOffCycle(run.kind) ? paidPeople : (await peopleRepository.countPeople(run.id, tx)).people - leftOut
      const leaver = settlement ? (await employeesService.lookupPeople([settlement.employeeId]))(settlement.employeeId) : null
      const summary = leaver
        ? `Final settlement · ${leaver.name} (${leaver.employeeCode}) · ${run.company.code} · ${monthName(run.payMonth)}`
        : `${run.kind === 'BONUS' ? 'Bonus run' : run.kind === 'SUPPLEMENTARY' ? 'Supplementary run' : run.kind === 'HELD' ? 'Held salaries' : 'Pay run'} ${monthName(run.payMonth)} · ${run.company.code} · ${people} ${people === 1 ? 'person' : 'people'}${leftOut ? ` · ${leftOut} held back` : ''}`
      // (a settlement is approved like a pay run - the pay-run chain, the sender never approves; catalogue L16)
      const { id, outcome } = await approvalsService.raiseRequest({ feature: 'PAYROLL', kinds: ['PAY_RUN'], companyId: run.company.id, requestedById: viewer.employeeId, summary }, tx)
      if (!(await payrollRepository.markSent(run.id, id, viewer.employeeId, tx))) throw new ORPCError('CONFLICT', { message: 'This run was sent a moment ago - reload it' })
      return { id, outcome }
    },
    { timeout: 120_000 },
  )
  await approvalsService.finishAndNotify(sent.id, sent.outcome)
  return getRun(viewer, { id: runId })
}

export async function createRun(viewer: CurrentUser, input: CreateInput) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  // Check scope before looking up the company, so outside-range IDs reveal nothing.
  if (!levelOver(viewer, 'PAYROLL', { companyId: input.companyId, plantId: null, departmentId: null })) throw new ORPCError('NOT_FOUND', { message: 'No payroll company found' })
  assertWholeSlice(viewer, 'PAYROLL', { companyId: input.companyId, plantId: null, departmentId: null }, 'Creating payroll')
  const kind = input.kind ?? 'REGULAR'
  const run = await prisma.$transaction(async tx => {
    const company = await companiesService.getCompany(input.companyId, tx)
    if (!company.isActive || !company.isIndiaPayroll) throw new ORPCError('BAD_REQUEST', { message: 'Choose an active company enabled for India payroll' })
    const period = await attendanceService.getPayrollPeriod(input.payMonth.getUTCFullYear(), input.payMonth.getUTCMonth() + 1, tx)
    if (period.from.getTime() !== input.expectedAttendanceFrom.getTime() || period.to.getTime() !== input.expectedAttendanceTo.getTime()) throw new ORPCError('CONFLICT', { message: 'The attendance cycle changed. Close and reopen New payroll run to review its dates.' })
    if (kind === 'REGULAR' && await payrollRepository.findMonth(input.companyId, input.payMonth, tx)) throw new ORPCError('CONFLICT', { message: 'A regular payroll run already exists for this company and month. Open it from Payroll runs.' })
    const created = await payrollRepository.create({ companyId: input.companyId, kind, payMonth: input.payMonth, attendanceFrom: period.from, attendanceTo: period.to }, viewer.employeeId, tx)
    // stage 2: the people and their salary copy, in the same transaction (stage 7: leavers settled in the month left out)
    await peopleService.rebuildCopy({ id: created.id, kind: created.kind, companyId: input.companyId, payMonth: input.payMonth, attendanceFrom: created.attendanceFrom, attendanceTo: created.attendanceTo }, viewer.employeeId, tx)
    return created
  }, { timeout: 120_000 })
  return { id: run.id }
}

export const registerExitLifecycle = settlementsService.registerExitLifecycle
// who moved into probation with the move's PF details not recorded - a pay-run warning (probation-reviews, 2026-12-13)
export const registerMovePfPending = checksService.registerMovePfPending
export const exitSettlementStatus = settlementsService.exitStatus

// A released charge can change only while its reserved run is still a draft. Clear stale pay and warning acknowledgements.
// B1, the wage rule: the employees module asks it for the opening salaries sheet (it never imports payroll)
employeesService.registerWageCheck((breakups) => statutoryService.checkWagesMany(breakups))

canteenService.registerPayrollHook(async (memberId, viewer, tx) => {
  const member = await calculationRepository.canteenMember(memberId, tx)
  if (!member) throw new ORPCError('CONFLICT', { message: 'The payroll reservation changed. Reload the canteen register.' })
  await peopleService.draftRunFor(viewer, member.payrollRunId, 'Voiding a payroll-linked canteen charge', tx)
  await calculationRepository.clearPersonLines(memberId, viewer.employeeId, tx)
  await checksRepository.deleteAcksOf([memberId], tx)
})
