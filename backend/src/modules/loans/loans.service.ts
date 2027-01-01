import { ORPCError } from '@orpc/server'
import { assertAccess, assertSelfService } from '#core/auth/access'
import { assertGroupWide, assertWholeSlice, levelOver, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma, type ActorId, type DbClient, type LoanMethod, type PayrollRunKind } from '#core/db/prisma'
import { reportFile, reportSheet } from '#core/excel/report'
import { readUploadedSheet } from '#core/excel/workbook'
import type { CurrentUser } from '#core/rpc/procedures'
import { approvalsService } from '#modules/approvals'
import { employeesService } from '#modules/employees'
import { companiesService, salaryComponentsService } from '#modules/organization'
import { formatDate, today } from '#shared/utils/dates'
import { fromPaise, toPaise } from '#shared/utils/money'
import { amountOf, cellText, columnsOf, columnUseProblems, dayOf, isNameHeading, isNumberHeading, monthOf as sheetMonthOf, numberOf, plainHeading, wholeOf, whomRowsMean, type SheetCell } from '#shared/utils/sheets'
import * as loansRepository from './loans.repository.js'
import type { Loan } from './loans.repository.js'
import { MAX_LOAN_SHEET_ROWS, type ApplyInput, type BringOverInput, type DisburseInput, type ListInput, type LoanSheetCheckInput, type LoanSheetReadInput, type LoanSheetUse, type ModeInput, type PauseInput, type PrepayInput, type PreviewInput, type SaveTypeInput, type TakeBackInput, type UnpauseInput, type WriteOffInput } from './loans.schema.js'

// Loans and advances (payroll stage 7, approved by the user 2026-12-02). Decided by the user:
// - Five kinds as the old HRMS had them (reducing balance, flat interest, no interest, salary advance, travel advance) -
//   as loan types HR sets up, each with its interest rate and eligibility settings (no number in code, none seeded).
// - Eligibility is enforced when a loan is asked for: the least service, the most instalments, how many of the type may be
//   open at once, the instalment at most a share of the monthly gross. A loan brought over from SAP / greytHR skips it.
// - The employee asks in Employee self-service (HR may ask for an employee in the role portal); it goes through the
//   approval service (kind LOAN) and is APPROVED on the last approval.
// - Paid out with salary (the next pay run of the employee's company adds it as a line that is never wages) or outside
//   payroll (HR records the day and the bank reference); the way can change until it is paid out. Only then it is ACTIVE.
// - Recovery: each pay month from the first recovery month on, the pay run takes the instalment (a month can be paused);
//   early payments are recorded by HR; a leaver's balance is taken from the final settlement within the half-of-wages
//   rule and never from gratuity - what is left stays owed (the loan stays ACTIVE, for HR to collect or write off).
// - The ledger (LoanRecovery) is written when a run is approved, never before; the balance is always worked out from it.
// - A cheap or free loan's taxable benefit comes from the dated benchmark rate and exemption limit on Statutory settings.
// - Writing off what is owed goes through the approval service too (kind LOAN_WRITE_OFF, its own chain); recording a
//   pay-out, an early payment or a pause is one person's, kept in the change history (the user, 2026-12-03).
// - Nobody acts on their own loan in the role portal.
// Managing loans needs Payroll over the employee's whole company (View to see, Edit to act); the types are shared by every
// company (Payroll Edit for all companies).

const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const INTEREST_METHODS = new Set<LoanMethod>(['REDUCING_BALANCE', 'FLAT'])
const monthStart = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
const addMonths = (month: Date, n: number) => new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + n, 1))

// --- The rules (pure - unit tested) ---

// The regular instalment in whole rupees (rounded up, so the last one is the smaller): an EMI on the reducing balance, the
// amount plus the whole term's flat interest spread evenly, or the amount spread evenly
export function instalmentOf(method: LoanMethod, amount: number, ratePercent: number, instalments: number) {
  const monthly = ratePercent / 1200
  if (method === 'REDUCING_BALANCE' && monthly > 0) return Math.ceil((amount * monthly) / (1 - (1 + monthly) ** -instalments) - 1e-9)
  if (method === 'FLAT') return Math.ceil((amount + amount * monthly * instalments) / instalments - 1e-9)
  return Math.ceil(amount / instalments - 1e-9)
}

type Terms = { method: LoanMethod; amount: number; interestRatePercent: number; instalment: number }

// One month's instalment of a loan with this much still owed: the interest (whole rupees - on what is owed for a reducing
// balance, on the whole amount for a flat rate) and the principal (the rest of the instalment, never more than is owed)
export function monthOf(terms: Terms, outstanding: number) {
  const rate = terms.interestRatePercent / 1200
  const interest = terms.method === 'REDUCING_BALANCE' ? Math.round(outstanding * rate) : terms.method === 'FLAT' ? Math.round(terms.amount * rate) : 0
  const principal = fromPaise(Math.min(toPaise(outstanding), Math.max(0, toPaise(terms.instalment) - toPaise(interest))))
  return { principal, interest }
}

// The schedule from a balance on: month by month until nothing is owed (at most 600 rows - an instalment below the
// interest would never end)
export function scheduleOf(terms: Terms, outstanding: number, firstMonth: Date, paused: Date[] = []) {
  const skip = new Set(paused.map((m) => m.getTime()))
  const rows: { payMonth: Date; principal: number; interest: number; balance: number }[] = []
  let owed = outstanding
  for (let i = 0; owed > 0 && rows.length < 600 && i < 1200; i++) {
    const payMonth = addMonths(firstMonth, i)
    if (skip.has(payMonth.getTime())) continue
    const { principal, interest } = monthOf(terms, owed)
    if (principal <= 0) break
    owed = fromPaise(toPaise(owed) - toPaise(principal))
    rows.push({ payMonth, principal, interest, balance: owed })
  }
  return rows
}

// A month's taxable benefit of a cheap or free loan: nothing while the person's loans together are within the exemption
// limit; else what is owed x (the benchmark rate - the loan's rate) / 12, to the paisa
export function benefitOf(outstanding: number, ratePercent: number, benchmarkPercent: number, exemptLimit: number, lentInAll: number) {
  if (lentInAll <= exemptLimit || benchmarkPercent <= ratePercent) return 0
  return Math.round((outstanding * (benchmarkPercent - ratePercent)) / 12) / 100
}

// Why someone may not have this loan, by the type's settings - empty when they may
export function refusalsOf(
  type: { minServiceMonths: number; maxInstalments: number; maxOpen: number; maxInstalmentPercentOfGross: number },
  facts: { serviceMonths: number; openOfType: number; monthlyGross: number | null },
  ask: { instalments: number; instalment: number },
) {
  const reasons: string[] = []
  if (facts.serviceMonths < type.minServiceMonths) reasons.push(`Needs ${type.minServiceMonths} months of service (has ${facts.serviceMonths})`)
  if (ask.instalments > type.maxInstalments) reasons.push(`At most ${type.maxInstalments} instalments`)
  if (facts.openOfType >= type.maxOpen) reasons.push(`Already has ${facts.openOfType} of this kind open (at most ${type.maxOpen})`)
  if (facts.monthlyGross === null) reasons.push('No salary in force to compare the instalment with')
  else if (toPaise(ask.instalment) * 100 > toPaise(facts.monthlyGross) * type.maxInstalmentPercentOfGross) reasons.push(`The instalment is above ${type.maxInstalmentPercentOfGross}% of the monthly gross`)
  return reasons
}

// whole months from one day to another
const monthsBetween = (from: Date, to: Date) => (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + to.getUTCMonth() - from.getUTCMonth() - (to.getUTCDate() < from.getUTCDate() ? 1 : 0)

// --- Reading a loan ---

const OPEN = new Set(['REQUESTED', 'APPROVED', 'ACTIVE'])
const repaidOf = (loan: Loan) => fromPaise(loan.recoveries.reduce((sum, r) => sum + toPaise(r.principal), 0))
export const outstandingOf = (loan: Loan) => fromPaise(Math.max(0, toPaise(loan.amount) - toPaise(repaidOf(loan))))
const termsOf = (loan: Loan): Terms => ({ method: loan.loanType.method, amount: loan.amount, interestRatePercent: loan.interestRatePercent, instalment: loan.instalment })

async function viewOf(loans: Loan[]) {
  const person = await employeesService.lookupPeople(loans.flatMap((l) => [l.employeeId, l.createdById, l.disbursedById, ...l.recoveries.map((r) => r.createdById), ...l.pauses.map((p) => p.createdById)]))
  const status = await approvalsService.statusOf(loans.flatMap((l) => [l.approvalRequestId, l.writeOffRequestId].filter((id): id is number => id !== null)))
  return loans.map((l) => {
    const outstanding = outstandingOf(l)
    const approval = l.approvalRequestId ? status.get(l.approvalRequestId) : undefined
    const nextFrom = [l.firstRecoveryMonth, monthStart(today())].reduce((a, b) => (a > b ? a : b))
    return {
      id: l.id,
      employee: person(l.employeeId),
      company: l.employee.company,
      type: { id: l.loanType.id, name: l.loanType.name, method: l.loanType.method },
      amount: l.amount,
      interestRatePercent: l.interestRatePercent,
      instalments: l.instalments,
      instalment: l.instalment,
      firstRecoveryMonth: l.firstRecoveryMonth,
      status: l.status,
      reason: l.reason,
      disbursalMode: l.disbursalMode,
      disbursedOn: l.disbursedOn,
      disbursementReference: l.disbursementReference,
      disbursedBy: person(l.disbursedById),
      // paid out (or to be paid out) with this pay run
      disbursedInRun: l.disbursedInRun ? { id: l.disbursedInRun.run.id, payMonth: l.disbursedInRun.run.payMonth, approved: l.disbursedInRun.run.status === 'FINALISED' } : null,
      sourceReference: l.sourceReference,
      // a write-off asked for and waiting for (or given) its approval
      writeOff: l.writeOffRequestId ? { requestId: l.writeOffRequestId, reason: l.writeOffReason, status: status.get(l.writeOffRequestId)?.status ?? null } : null,
      repaid: repaidOf(l),
      interestPaid: fromPaise(l.recoveries.reduce((sum, r) => sum + toPaise(r.interest), 0)),
      outstanding,
      approval: approval ? { requestId: l.approvalRequestId!, status: approval.status, held: approval.held, step: approval.step ? { stepNo: approval.step.stepNo, of: approval.step.of, who: approval.step.who } : null } : null,
      askedOn: l.createdAt,
      askedBy: person(l.createdById),
      recoveries: l.recoveries.map((r) => ({ id: r.id, kind: r.kind, principal: r.principal, interest: r.interest, payMonth: r.runPerson?.run.payMonth ?? null, recoveredOn: r.recoveredOn, reference: r.reference, note: r.note, by: person(r.createdById), at: r.createdAt })),
      pauses: l.pauses.map((p) => ({ payMonth: p.payMonth, reason: p.reason, by: person(p.createdById) })),
      // what is still to come, from the next pay month (or the first recovery month) on
      schedule: l.status === 'ACTIVE' || l.status === 'APPROVED' || l.status === 'REQUESTED' ? scheduleOf(termsOf(l), outstanding, nextFrom, l.pauses.map((p) => p.payMonth)).slice(0, 120) : [],
    }
  })
}

// --- Loan types ---

// The types an employee may ask for (anyone logged in - the form's choices), or every type with its settings (Payroll View)
export async function listTypes(viewer: CurrentUser, { includeInactive }: { includeInactive?: boolean | undefined }) {
  if (includeInactive) assertAccess(viewer.access, 'PAYROLL', 'READ')
  const types = await loansRepository.listTypes(!!includeInactive)
  return types.map(({ recoveryComponent, ...t }) => ({ ...t, recoveryComponent: { id: recoveryComponent.id, name: recoveryComponent.name } }))
}

// The components a type can use and whether the two shared ones exist (the settings form)
export async function typeSetup(viewer: CurrentUser) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const components = await salaryComponentsService.listSalaryComponents()
  return {
    recoveryComponents: components.filter((c) => c.loanRole === 'RECOVERY').map((c) => ({ id: c.id, name: c.name })),
    hasInterestComponent: components.some((c) => c.loanRole === 'INTEREST'),
    hasDisbursalComponent: components.some((c) => c.loanRole === 'DISBURSAL'),
    canEdit: (await companiesService.listCompanies(true)).every((c) => levelOver(viewer, 'PAYROLL', companySlice(c.id)) === 'WRITE'),
  }
}

export async function saveType(viewer: CurrentUser, input: SaveTypeInput) {
  assertGroupWide(viewer, 'PAYROLL', 'The loan types')
  const components = await salaryComponentsService.listSalaryComponents()
  const recovery = components.find((c) => c.id === input.recoveryComponentId)
  if (!recovery || recovery.loanRole !== 'RECOVERY') throw new ORPCError('BAD_REQUEST', { message: 'Choose a deduction component marked "Loan recovery" (Salaries › Salary components)' })
  const charges = INTEREST_METHODS.has(input.method)
  if (!charges && input.interestRatePercent !== 0) throw new ORPCError('BAD_REQUEST', { message: 'This kind has no interest - leave the rate at 0' })
  if (charges && input.interestRatePercent > 0 && !components.some((c) => c.loanRole === 'INTEREST')) {
    throw new ORPCError('BAD_REQUEST', { message: 'Add a deduction component marked "Loan interest" first (Salaries › Salary components)' })
  }
  return loansRepository.saveType(input, viewer.employeeId)
}

// --- Asking for a loan ---

// The terms a loan of this type would have for this employee, and why they may not have it
async function worked(employeeId: number, input: { loanTypeId: number; amount: number; instalments: number }, db?: DbClient) {
  const [type, employee, salaries, loans] = await Promise.all([loansRepository.findType(input.loanTypeId, db), employeesService.findLeaverFacts(employeeId, db), employeesService.listSalaries(employeeId, db), loansRepository.listOf(employeeId, db)])
  if (!type || !type.isActive) throw new ORPCError('BAD_REQUEST', { message: 'Choose a loan type in use' })
  if (!employee) throw new ORPCError('NOT_FOUND', { message: 'No employee found' })
  const day = today()
  const salary = salaries.find((s) => s.effectiveFrom <= day)
  const monthlyGross = salary ? fromPaise(salary.lines.reduce((sum, l) => (l.salaryComponent.kind === 'EARNING' ? sum + toPaise(l.monthlyAmount) : sum), 0)) : null
  const instalment = instalmentOf(type.method, input.amount, type.interestRatePercent, input.instalments)
  const terms: Terms = { method: type.method, amount: input.amount, interestRatePercent: type.interestRatePercent, instalment }
  const refusals = [
    ...(employee.dateOfLeaving ? ['A leaving date is recorded'] : []),
    ...refusalsOf(type, { serviceMonths: monthsBetween(employee.dateOfJoining, day), openOfType: loans.filter((l) => l.loanType.id === type.id && OPEN.has(l.status)).length, monthlyGross }, { instalments: input.instalments, instalment }),
  ]
  return { type, employee, terms, instalment, refusals }
}

// May the viewer ask for / manage a loan of this employee: their own in self-service, or Payroll Edit over the whole company
async function assertMayAskFor(viewer: CurrentUser, employeeCode: string | undefined) {
  if (employeeCode === undefined || employeeCode === viewer.employeeCode) {
    assertSelfService(viewer)
    return viewer.employeeId
  }
  const employeeId = (await employeesService.findSummaryByCode(employeeCode))?.id
  const employee = employeeId ? await employeesService.findLeaverFacts(employeeId) : null
  if (!employeeId || !employee || !levelOver(viewer, 'PAYROLL', companySlice(employee.companyId))) throw new ORPCError('NOT_FOUND', { message: 'No employee found' })
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  assertWholeSlice(viewer, 'PAYROLL', companySlice(employee.companyId), 'Asking for a loan for an employee')
  return employeeId
}

export async function preview(viewer: CurrentUser, input: PreviewInput) {
  const employeeId = await assertMayAskFor(viewer, input.employeeCode)
  const { type, terms, instalment, refusals } = await worked(employeeId, input)
  const schedule = scheduleOf(terms, input.amount, monthStart(today()))
  return {
    type: { id: type.id, name: type.name, method: type.method, interestRatePercent: type.interestRatePercent },
    instalment,
    totalInterest: fromPaise(schedule.reduce((sum, r) => sum + toPaise(r.interest), 0)),
    months: schedule.length,
    lastInstalment: schedule.length ? fromPaise(toPaise(schedule.at(-1)!.principal) + toPaise(schedule.at(-1)!.interest)) : 0,
    eligible: refusals.length === 0,
    refusals,
  }
}

const summaryOf = (typeName: string, amount: number, instalments: number) => `${typeName} · ₹${amount.toLocaleString('en-IN')} · ${instalments} instalment${instalments === 1 ? '' : 's'}`

// Asks for a loan: eligibility enforced, the rate taken from the type, then to the approval service. To be paid out with
// salary unless HR changes that.
export async function apply(viewer: CurrentUser, input: ApplyInput) {
  const employeeId = await assertMayAskFor(viewer, input.employeeCode)
  if (input.firstRecoveryMonth < monthStart(today())) throw new ORPCError('BAD_REQUEST', { message: 'The first recovery month cannot be in the past' })
  const result = await prisma.$transaction(async (tx) => {
    const { type, instalment, refusals } = await worked(employeeId, input, tx)
    if (refusals.length) throw new ORPCError('BAD_REQUEST', { message: `Not eligible: ${refusals.join('; ')}` })
    const request = await approvalsService.raiseRequest({ feature: 'LOANS', kinds: ['LOAN'], employeeId, requestedById: viewer.employeeId, summary: summaryOf(type.name, input.amount, input.instalments) }, tx)
    const loan = await loansRepository.create(
      { employeeId, loanTypeId: type.id, amount: input.amount, interestRatePercent: type.interestRatePercent, instalments: input.instalments, instalment, firstRecoveryMonth: input.firstRecoveryMonth, status: 'REQUESTED', reason: input.reason, disbursalMode: 'WITH_SALARY', approvalRequestId: request.id },
      viewer.employeeId,
      tx,
    )
    return { id: loan.id, request }
  })
  await approvalsService.finishAndNotify(result.request.id, result.request.outcome)
  return get(viewer, { id: result.id })
}

// The final decision of a request of this feature: the one that asked for the loan, or the one asking to write it off (the
// user, 2026-12-03: a write-off goes through the approval service, on its own chain). Approved, a write-off gives up what is
// owed at that moment and closes the loan - refused while a pay run waiting for approval takes its instalment; rejected or
// withdrawn, the loan carries on as it was.
const move = (status: 'APPROVED' | 'REJECTED' | 'CANCELLED') => async (requestId: number, actorId: ActorId, tx: DbClient) => {
  const found = await loansRepository.findByRequest(requestId, tx)
  if (!found) return
  if (found.writeOffRequestId !== requestId) {
    // a recovery of an overpaid month (2026-12-09) runs from its last approval - nothing is paid out
    const running = status === 'APPROVED' && found.overpaidRun
    const month = found.overpaidRun && new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(found.overpaidRun.payMonth)
    await loansRepository.updateIf(found.id, ['REQUESTED'], running ? { status: 'ACTIVE', disbursedOn: today(), disbursementReference: `Overpaid ${month}`.slice(0, 100), disbursedById: actorId } : { status }, actorId, tx)
    return
  }
  if (status !== 'APPROVED') {
    await loansRepository.updateIf(found.id, ['ACTIVE'], { writeOffRequestId: null, writeOffReason: null }, actorId, tx)
    return
  }
  await loansRepository.lock(found.id, tx)
  const loan = (await loansRepository.find(found.id, tx))!
  // (repaid in full meanwhile: nothing left to write off)
  if (loan.status !== 'ACTIVE') return
  await assertNotInSentRun(loan.id, tx)
  const owed = outstandingOf(loan)
  if (owed > 0) await loansRepository.addRecovery({ loanId: loan.id, kind: 'WRITE_OFF', principal: owed, recoveredOn: today(), note: loan.writeOffReason }, actorId, tx)
  await loansRepository.updateIf(loan.id, ['ACTIVE'], { status: 'WRITTEN_OFF' }, actorId, tx)
}
approvalsService.registerFeature('LOANS', {
  label: 'Loan or advance',
  onApproved: move('APPROVED'),
  onRejected: move('REJECTED'),
  onCancelled: move('CANCELLED'),
  // Payroll over the borrower's whole company, like the rest of the module - never a plant-level row
  canView: (viewer, placement) => levelOver(viewer, 'PAYROLL', companySlice(placement.companyId)) !== undefined,
  canCancel: (viewer, placement) => levelOver(viewer, 'PAYROLL', companySlice(placement.companyId)) === 'WRITE',
  link: () => '/ess/loans',
})

// --- Reading ---

// One's own loans, with the ledger and what is still to come (both portals)
export async function listMine(viewer: CurrentUser) {
  return viewOf(await loansRepository.listOf(viewer.employeeId))
}

export async function list(viewer: CurrentUser, input: ListInput) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const { items, total, counts } = await loansRepository.list(wholeCompanyScopeOf(viewer, 'PAYROLL'), input)
  const companies = (await companiesService.listCompanies()).filter((c) => levelOver(viewer, 'PAYROLL', companySlice(c.id))).map((c) => ({ id: c.id, code: c.code, name: c.name, canEdit: levelOver(viewer, 'PAYROLL', companySlice(c.id)) === 'WRITE' }))
  return { items: await viewOf(items), total, counts, companies }
}

// The loan as the viewer may see it: their own, one in a company they see with whole-company Payroll, or one whose
// approval they take part in (the loan asked for, or its write-off - a reporting manager or HOD of the starting chains has
// no Payroll access, and a loan brought over has no request of its own) - else NOT_FOUND
async function loanFor(viewer: CurrentUser, id: number, db?: DbClient) {
  const loan = await loansRepository.find(id, db)
  const inApproval = async (requestId: number | null) => requestId !== null && (await approvalsService.canSeeRequest(viewer, requestId))
  const sees = loan && (loan.employeeId === viewer.employeeId || levelOver(viewer, 'PAYROLL', companySlice(loan.employee.companyId)) !== undefined || (await inApproval(loan.approvalRequestId)) || (await inApproval(loan.writeOffRequestId)))
  if (!loan || !sees) throw new ORPCError('NOT_FOUND', { message: 'No loan found' })
  return loan
}

// The loan of an approval request, for the people who decide it (the Approvals page) - seen as `get`
export async function getForApproval(viewer: CurrentUser, { approvalRequestId }: { approvalRequestId: number }) {
  const loan = await loansRepository.findByRequest(approvalRequestId)
  if (!loan) throw new ORPCError('NOT_FOUND', { message: 'No loan found' })
  return get(viewer, { id: loan.id })
}

export async function get(viewer: CurrentUser, { id }: { id: number }) {
  const loan = await loanFor(viewer, id)
  const [view] = await viewOf([loan])
  return { ...view!, own: loan.employeeId === viewer.employeeId, canManage: loan.employeeId !== viewer.employeeId && levelOver(viewer, 'PAYROLL', companySlice(loan.employee.companyId)) === 'WRITE' }
}

// --- Managing a loan (Payroll Edit over the employee's whole company; never one's own) ---

// The loan locked for a change by the viewer: found, Payroll Edit over the borrower's whole company, never their own
async function loanToManage(viewer: CurrentUser, id: number, what: string, tx: DbClient) {
  await loansRepository.lock(id, tx)
  const loan = await loanFor(viewer, id, tx)
  if (!levelOver(viewer, 'PAYROLL', companySlice(loan.employee.companyId))) throw new ORPCError('NOT_FOUND', { message: 'No loan found' })
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  assertWholeSlice(viewer, 'PAYROLL', companySlice(loan.employee.companyId), what)
  if (loan.employeeId === viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'Nobody manages their own loan - ask a colleague with Payroll access' })
  return loan
}
async function manage<T>(viewer: CurrentUser, id: number, what: string, work: (loan: Loan, tx: DbClient) => Promise<T>) {
  await prisma.$transaction(async (tx) => work(await loanToManage(viewer, id, what, tx), tx))
  return get(viewer, { id })
}
const gone = () => new ORPCError('CONFLICT', { message: 'This loan changed a moment ago - reload it' })
// A pay run waiting for approval already took this loan's instalment: its ledger row comes with that approval - a payment,
// a pause of its month or a write-off now would clash with it
async function assertNotInSentRun(loanId: number, tx: DbClient) {
  if (await loansRepository.hasSentRunLine(loanId, tx)) throw new ORPCError('CONFLICT', { message: 'A pay run waiting for approval takes this loan\'s instalment - decide or withdraw that run first' })
}

// How an approved loan is paid out - until it is (a pay run that already holds it lets go of it)
export function setMode(viewer: CurrentUser, input: ModeInput) {
  return manage(viewer, input.id, 'Changing how a loan is paid out', async (loan, tx) => {
    if (loan.status !== 'APPROVED') throw new ORPCError('CONFLICT', { message: 'Only an approved loan not paid out yet can change how it is paid out' })
    if (loan.disbursedInRun && loan.disbursedInRun.run.status !== 'DRAFT') throw new ORPCError('CONFLICT', { message: 'A pay run that pays it out is waiting for approval - withdraw that run first' })
    if (!(await loansRepository.updateIf(loan.id, ['APPROVED'], { disbursalMode: input.disbursalMode, disbursedInRunEmployeeId: null }, viewer.employeeId, tx))) throw gone()
  })
}

// Paid out outside payroll: the day and the bank reference - from then on it is running
export function disburse(viewer: CurrentUser, input: DisburseInput) {
  return manage(viewer, input.id, 'Recording a loan paid out', async (loan, tx) => {
    if (loan.status !== 'APPROVED' || loan.disbursalMode !== 'OUTSIDE_PAYROLL') throw new ORPCError('CONFLICT', { message: 'Only an approved loan set to "outside payroll" is recorded as paid out here' })
    if (input.disbursedOn > today()) throw new ORPCError('BAD_REQUEST', { message: 'The day it was paid out cannot be in the future' })
    if (!(await loansRepository.updateIf(loan.id, ['APPROVED'], { status: 'ACTIVE', disbursedOn: input.disbursedOn, disbursementReference: input.reference, disbursedById: viewer.employeeId }, viewer.employeeId, tx))) throw gone()
  })
}

// An approved loan that will not be paid out after all
export function cancel(viewer: CurrentUser, { id }: { id: number }) {
  return manage(viewer, id, 'Cancelling a loan', async (loan, tx) => {
    if (loan.status !== 'APPROVED') throw new ORPCError('CONFLICT', { message: 'Only an approved loan not paid out yet can be cancelled (one waiting for approval is withdrawn on Approvals)' })
    if (loan.disbursedInRun && loan.disbursedInRun.run.status !== 'DRAFT') throw new ORPCError('CONFLICT', { message: 'A pay run that pays it out is waiting for approval - withdraw that run first' })
    if (!(await loansRepository.updateIf(loan.id, ['APPROVED'], { status: 'CANCELLED', disbursedInRunEmployeeId: null }, viewer.employeeId, tx))) throw gone()
  })
}

export function pause(viewer: CurrentUser, input: PauseInput) {
  return manage(viewer, input.id, 'Pausing a loan instalment', async (loan, tx) => {
    if (loan.status !== 'ACTIVE' && loan.status !== 'APPROVED') throw new ORPCError('CONFLICT', { message: 'Only a running or approved loan has instalments to pause' })
    if (input.payMonth < monthStart(today())) throw new ORPCError('BAD_REQUEST', { message: 'A past month cannot be paused' })
    if (loan.pauses.some((p) => p.payMonth.getTime() === input.payMonth.getTime())) throw new ORPCError('CONFLICT', { message: 'That month is paused already' })
    await assertNotInSentRun(loan.id, tx)
    await loansRepository.addPause(loan.id, input.payMonth, input.reason, viewer.employeeId, tx)
  })
}
export function unpause(viewer: CurrentUser, input: UnpauseInput) {
  return manage(viewer, input.id, 'Taking back a paused instalment', async (loan, tx) => {
    if (!(await loansRepository.removePause(loan.id, input.payMonth, tx)).count) throw new ORPCError('NOT_FOUND', { message: 'That month is not paused' })
  })
}

// Money paid back early by the employee: principal, at most what is owed; closing the loan when nothing is left
export function prepay(viewer: CurrentUser, input: PrepayInput) {
  return manage(viewer, input.id, 'Recording a loan payment', async (loan, tx) => {
    if (loan.status !== 'ACTIVE') throw new ORPCError('CONFLICT', { message: 'Only a running loan takes a payment' })
    await assertNotInSentRun(loan.id, tx)
    const owed = outstandingOf(loan)
    if (toPaise(input.amount) > toPaise(owed)) throw new ORPCError('BAD_REQUEST', { message: `At most what is owed: ₹${owed.toLocaleString('en-IN')}` })
    if (input.recoveredOn > today()) throw new ORPCError('BAD_REQUEST', { message: 'The day it was paid cannot be in the future' })
    await loansRepository.addRecovery({ loanId: loan.id, kind: 'PREPAYMENT', principal: input.amount, recoveredOn: input.recoveredOn, reference: input.reference, note: input.note ?? null }, viewer.employeeId, tx)
    if (toPaise(input.amount) === toPaise(owed) && !(await loansRepository.updateIf(loan.id, ['ACTIVE'], { status: 'CLOSED' }, viewer.employeeId, tx))) throw gone()
  })
}

// Asks to give up what is still owed, with the reason: a request to the approval service (kind LOAN_WRITE_OFF - the user,
// 2026-12-03); the loan keeps running until its last approval writes off what is owed then (the handler above). One at a time.
export async function writeOff(viewer: CurrentUser, input: WriteOffInput) {
  const request = await prisma.$transaction(async (tx) => {
    const loan = await loanToManage(viewer, input.id, 'Writing off a loan', tx)
    if (loan.status !== 'ACTIVE') throw new ORPCError('CONFLICT', { message: 'Only a running loan can be written off' })
    if (loan.writeOffRequestId) throw new ORPCError('CONFLICT', { message: 'A write-off of this loan is waiting for approval already' })
    const owed = outstandingOf(loan)
    if (owed <= 0) throw new ORPCError('CONFLICT', { message: 'Nothing is owed on this loan' })
    const raised = await approvalsService.raiseRequest(
      { feature: 'LOANS', kinds: ['LOAN_WRITE_OFF'], employeeId: loan.employeeId, requestedById: viewer.employeeId, summary: `Write off ${loan.loanType.name} · ₹${owed.toLocaleString('en-IN')} still owed` },
      tx,
    )
    if (!(await loansRepository.updateIf(loan.id, ['ACTIVE'], { writeOffRequestId: raised.id, writeOffReason: input.note }, viewer.employeeId, tx))) throw gone()
    return raised
  })
  await approvalsService.finishAndNotify(request.id, request.outcome)
  return get(viewer, { id: input.id })
}

// A loan already running in SAP / greytHR, brought over as it stands (the cut-over): running at once, with what was repaid
// there as its opening row. No approval and no eligibility check - it was given long ago.
// (ONE copy of each rule: the single entry throws on it, a sheet's row is left out or to correct with it)
// Whose loan may be brought over: the borrower's company inside whole-company Payroll scope (outside: as if nobody), at
// Edit, and never one's own
function mayBringOver(viewer: CurrentUser, employee: { id: number; companyId: number }): 'NOT_FOUND' | 'VIEW_ONLY' | 'OWN' | null {
  const level = levelOver(viewer, 'PAYROLL', companySlice(employee.companyId))
  if (!level) return 'NOT_FOUND'
  if (level !== 'WRITE') return 'VIEW_ONLY'
  return employee.id === viewer.employeeId ? 'OWN' : null
}
type BroughtOverTerms = { amount: number; instalments: number; instalment: number; interestRatePercent: number; alreadyRepaid: number; repaidUpTo: Date; firstRecoveryMonth: Date }
const bad = (message: string) => new ORPCError('BAD_REQUEST', { message })
// What is wrong with a loan's figures as the old system has them, or null (the limits are the single entry's own)
function broughtOverRefusal(type: { method: LoanMethod }, terms: BroughtOverTerms, now: Date): string | null {
  if (!(terms.amount > 0) || terms.amount > 100_000_000) return 'The amount lent must be more than 0 (and at most 10,00,00,000)'
  if (!Number.isInteger(terms.instalments) || terms.instalments < 1 || terms.instalments > 360) return 'The number of instalments is from 1 to 360'
  if (!Number.isInteger(terms.instalment) || terms.instalment < 1 || terms.instalment > 100_000_000) return 'The instalment is a whole number of rupees, more than 0'
  if (terms.interestRatePercent < 0 || terms.interestRatePercent > 100) return 'The interest rate is from 0 to 100 percent a year'
  if (!INTEREST_METHODS.has(type.method) && terms.interestRatePercent !== 0) return 'This kind has no interest - leave the rate at 0'
  if (toPaise(terms.alreadyRepaid) >= toPaise(terms.amount)) return 'Nothing is owed any more - a repaid loan is not brought over'
  if (terms.repaidUpTo > now) return 'The day it was repaid up to cannot be in the future'
  return null
}
// A running loan with what was repaid elsewhere as its opening row
async function createBroughtOver(employeeId: number, input: BroughtOverTerms & { loanTypeId: number; sourceReference: string; reason: string }, actorId: ActorId, tx: DbClient) {
  const loan = await loansRepository.create(
    { employeeId, loanTypeId: input.loanTypeId, amount: input.amount, interestRatePercent: input.interestRatePercent, instalments: input.instalments, instalment: input.instalment, firstRecoveryMonth: input.firstRecoveryMonth, status: 'ACTIVE', reason: input.reason, disbursalMode: 'OUTSIDE_PAYROLL', disbursedOn: input.repaidUpTo, disbursementReference: input.sourceReference, disbursedById: actorId, sourceReference: input.sourceReference },
    actorId,
    tx,
  )
  if (input.alreadyRepaid > 0) await loansRepository.addRecovery({ loanId: loan.id, kind: 'OPENING', principal: input.alreadyRepaid, recoveredOn: input.repaidUpTo, reference: input.sourceReference }, actorId, tx)
  return loan.id
}

export async function bringOver(viewer: CurrentUser, input: BringOverInput) {
  const employeeId = (await employeesService.findSummaryByCode(input.employeeCode))?.id
  const employee = employeeId ? await employeesService.findLeaverFacts(employeeId) : null
  const refusal = employeeId && employee ? mayBringOver(viewer, { id: employeeId, companyId: employee.companyId }) : 'NOT_FOUND'
  if (!employeeId || refusal === 'NOT_FOUND') throw new ORPCError('NOT_FOUND', { message: 'No employee found' })
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  assertWholeSlice(viewer, 'PAYROLL', companySlice(employee!.companyId), 'Bringing over a loan')
  if (refusal === 'OWN') throw new ORPCError('FORBIDDEN', { message: 'Nobody brings over their own loan - ask a colleague with Payroll access' })
  const type = await loansRepository.findType(input.loanTypeId)
  if (!type) throw bad('Choose a loan type')
  const wrong = broughtOverRefusal(type, input, today())
  if (wrong) throw bad(wrong)
  const id = await prisma.$transaction(async (tx) => {
    // (a loan taken back - cancelled - does not count: its reference may be brought over again)
    if ((await loansRepository.listReferences([employeeId], tx)).some((l) => l.sourceReference === input.sourceReference)) throw new ORPCError('CONFLICT', { message: 'A loan with this reference is brought over already' })
    return createBroughtOver(employeeId, { ...input, loanTypeId: type.id }, viewer.employeeId, tx)
  })
  return get(viewer, { id })
}

// --- For a pay run (modules/payroll calls these; it found the run with whole-company Payroll scope first) ---

export type RunLoanLine = { loanId: number; salaryComponentId: number; amount: number; base: number | null }
export type RunLoans = {
  // paid out with this run: earning lines that are never wages
  disbursals: RunLoanLine[]
  // the month's instalments (a regular run), or what the settlement may take of the balances (a settlement) - principal on
  // each type's component (base: the month's taxable benefit) and the interest on the shared component
  recoveries: RunLoanLine[]
  // the taxable benefit of the month in all (rupees)
  benefit: number
  // why this person's pay cannot be worked out (a loan needs a component or a rate that is missing)
  problem: string | null
}

// What a draft run does about its people's loans. A regular run (and a run of held salaries - 2026-12-31) pays out the approved loans set to "with salary" (kept
// for this run - never two runs) and takes each running loan's instalment from its first recovery month on, unless the
// month is paused or the loan was already recovered for this pay month. A settlement pays nothing out and returns the whole
// balance of each running loan - the caller takes what the settlement can bear.
export async function forRun(
  run: { id: number; kind: PayrollRunKind; payMonth: Date },
  members: { id: number; employeeId: number }[],
  rates: { benchmarkPercent: number | null; exemptLimit: number | null },
  actorId: ActorId,
  tx: DbClient,
) {
  const result = new Map<number, RunLoans>()
  const loans = await loansRepository.listForRun(members.map((m) => m.employeeId), tx)
  const memberOf = new Map(members.map((m) => [m.employeeId, m.id]))
  const keep: number[] = []
  if (loans.length) {
    const components = await salaryComponentsService.listSalaryComponents(true)
    const disbursal = components.find((c) => c.loanRole === 'DISBURSAL' && c.isActive)?.id ?? null
    const interestComponent = components.find((c) => c.loanRole === 'INTEREST' && c.isActive)?.id ?? null
    const lentTo = new Map<number, number>()
    for (const l of loans) if (l.status === 'ACTIVE') lentTo.set(l.employeeId, (lentTo.get(l.employeeId) ?? 0) + toPaise(l.amount))
    for (const loan of loans) {
      const personId = memberOf.get(loan.employeeId)!
      const mine = result.get(personId) ?? { disbursals: [], recoveries: [], benefit: 0, problem: null }
      result.set(personId, mine)
      if (loan.status === 'APPROVED') {
        if ((run.kind !== 'REGULAR' && run.kind !== 'HELD') || loan.disbursalMode !== 'WITH_SALARY') continue
        if (disbursal === null) mine.problem = 'A loan is to be paid out with salary, but no component is marked "Loan paid out" (Salaries › Salary components)'
        else if (await loansRepository.reserve(loan.id, personId, actorId, tx)) {
          keep.push(loan.id)
          mine.disbursals.push({ loanId: loan.id, salaryComponentId: disbursal, amount: loan.amount, base: null })
        }
        continue
      }
      const owed = outstandingOf(loan)
      if (owed <= 0 || loan.firstRecoveryMonth > run.payMonth) continue
      if (loan.recoveries.some((r) => r.runPerson?.run.payMonth.getTime() === run.payMonth.getTime())) continue
      const settling = run.kind === 'SETTLEMENT'
      if (!settling && loan.pauses.some((p) => p.payMonth.getTime() === run.payMonth.getTime())) continue
      const month = settling ? { principal: owed, interest: 0 } : monthOf(termsOf(loan), owed)
      let benefit = 0
      if (loan.loanType.taxableBenefit && !settling) {
        if (rates.benchmarkPercent === null || rates.exemptLimit === null) mine.problem = `No loan benchmark rate or exemption limit in force for ${formatDate(run.payMonth)} (Payroll › Statutory settings)`
        else benefit = benefitOf(owed, loan.interestRatePercent, rates.benchmarkPercent, rates.exemptLimit, fromPaise(lentTo.get(loan.employeeId) ?? 0))
      }
      if (month.interest > 0 && interestComponent === null) mine.problem = 'A loan charges interest, but no component is marked "Loan interest" (Salaries › Salary components)'
      if (month.principal > 0 || benefit > 0) mine.recoveries.push({ loanId: loan.id, salaryComponentId: loan.loanType.recoveryComponentId, amount: month.principal, base: benefit > 0 ? benefit : null })
      if (month.interest > 0 && interestComponent !== null) mine.recoveries.push({ loanId: loan.id, salaryComponentId: interestComponent, amount: month.interest, base: null })
      mine.benefit = fromPaise(toPaise(mine.benefit) + toPaise(benefit))
    }
  }
  // loans this run kept before and no longer pays out (the person left the run, the way changed) go back
  await loansRepository.releaseOthers(run.id, keep, actorId, tx)
  return result
}

// A run is approved: its loan lines become the ledger - a loan paid out with it is running from now on; each instalment
// (or what a settlement took) is a recovery row; a loan with nothing owed any more is closed.
export async function postRun(run: { id: number; kind: PayrollRunKind }, actorId: ActorId, tx: DbClient) {
  const lines = await loansRepository.listRunLoanLines(run.id, tx)
  const byLoan = new Map<number, { personId: number; paidOut: boolean; principal: number; interest: number; benefit: number }>()
  for (const line of lines) {
    const entry = byLoan.get(line.loanId) ?? { personId: line.personId, paidOut: false, principal: 0, interest: 0, benefit: 0 }
    if (line.role === 'DISBURSAL') entry.paidOut = true
    else if (line.role === 'INTEREST') entry.interest = fromPaise(toPaise(entry.interest) + toPaise(line.amount))
    else {
      entry.principal = fromPaise(toPaise(entry.principal) + toPaise(line.amount))
      entry.benefit = fromPaise(toPaise(entry.benefit) + toPaise(line.base ?? 0))
    }
    byLoan.set(line.loanId, entry)
  }
  for (const [loanId, entry] of byLoan) {
    await loansRepository.lock(loanId, tx)
    if (entry.paidOut && !(await loansRepository.updateIf(loanId, ['APPROVED'], { status: 'ACTIVE' }, actorId, tx))) {
      throw new ORPCError('CONFLICT', { message: 'A loan this run pays out changed since the pay was worked out - withdraw the run and work it out again' })
    }
    if (entry.principal > 0 || entry.interest > 0 || entry.benefit > 0) {
      const loan = await loansRepository.find(loanId, tx)
      if (!loan || loan.status !== 'ACTIVE' || toPaise(entry.principal) > toPaise(outstandingOf(loan))) {
        throw new ORPCError('CONFLICT', { message: 'A loan this run recovers changed since the pay was worked out - withdraw the run and work it out again' })
      }
      await loansRepository.addRecovery({ loanId, kind: run.kind === 'SETTLEMENT' ? 'SETTLEMENT' : 'INSTALMENT', principal: entry.principal, interest: entry.interest, taxableBenefit: entry.benefit, payrollRunEmployeeId: entry.personId }, actorId, tx)
      if (toPaise(entry.principal) === toPaise(outstandingOf(loan))) await loansRepository.updateIf(loanId, ['ACTIVE'], { status: 'CLOSED' }, actorId, tx)
    }
  }
}

// --- Loans brought over from a sheet, and taking one back (the cut-over, the user 2026-12-09) ---
// The old system's list of running loans - one row per loan - brought over in one go instead of one at a time. Read as
// it is: HR says what each column is (nothing of its layout in code). Each row follows `bringOver`'s own rules (ONE copy:
// `mayBringOver` for whose loan, `broughtOverRefusal` for the figures) and makes the same records: a running loan with
// what was repaid elsewhere as its opening row. The loan's reference in the old system must be a column - it is what
// tells a loan already brought over from a new one (a reference is never made up here). The loan type, the day it was
// repaid up to and the first month an instalment is taken here are each a column, or typed once for the whole sheet;
// without a rate column the loan type's own rate today is taken. All the rows that can be loaded are saved in one
// transaction, or nothing while any row is to correct.
// Decided by the user: a loan brought over by mistake may be taken back - by Payroll Edit over the whole company, never
// one's own, with the reason - as long as nothing has been recovered on it in this system. Nothing is deleted: the loan
// stays as a cancelled record with its opening row (chosen while building: the reason is written at the end of the
// loan's own reason, there being no column for it), and its reference may then be brought over again.

export const LOAN_SHEET_OUTCOME = { READY: 'Will be brought over', SAME: 'Already brought over', SKIPPED: 'Left out', PROBLEM: 'To correct' } as const
type LoanSheetOutcome = keyof typeof LOAN_SHEET_OUTCOME
const LOAN_USE_NAME: Record<LoanSheetUse, string> = {
  EMPLOYEE_CODE: 'employee number',
  EMPLOYEE_NAME: 'employee name',
  REFERENCE: "loan's reference in the old system",
  LOAN_TYPE: 'loan type',
  AMOUNT: 'amount lent',
  INSTALMENTS: 'number of instalments',
  INSTALMENT: 'monthly instalment',
  INTEREST_RATE: 'interest rate (percent a year)',
  ALREADY_REPAID: 'principal already repaid',
  REPAID_UP_TO: 'day it was repaid up to',
  FIRST_RECOVERY_MONTH: 'first month an instalment is taken here',
  IGNORE: 'not used',
}
const NO_SUCH_EMPLOYEE = 'No employee with this number (or outside your Payroll access)'

// What a column probably is, from its heading and what is in it - for HR to confirm or change
export function suggestLoanSheetUse(heading: string, column: { filled: number; numeric: number }): LoanSheetUse | null {
  const plain = plainHeading(heading)
  if (isNumberHeading(heading)) return 'EMPLOYEE_CODE'
  if (isNameHeading(heading) && column.filled > 0 && column.numeric === 0) return 'EMPLOYEE_NAME'
  if (/^loan (no|number|id|ref|reference)$/.test(plain) || plain === 'reference') return 'REFERENCE'
  if (/^(loan )?type$/.test(plain)) return 'LOAN_TYPE'
  if (column.filled === 0) return 'IGNORE'
  return null
}

// The sheet's columns with what each probably is, and the loan types to choose from - nobody is looked up
export async function sheetRead(viewer: CurrentUser, input: LoanSheetReadInput) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  const grid = await readUploadedSheet(input.file, input.sheet)
  const types = await loansRepository.listTypes(false)
  return {
    sheets: grid.sheets,
    sheet: grid.sheet,
    headingRow: grid.headingRow,
    rows: grid.rows.length,
    columns: columnsOf(grid).map((column) => ({ ...column, suggested: suggestLoanSheetUse(column.heading, column) })),
    loanTypes: types.map((t) => ({ id: t.id, name: t.name, method: t.method, interestRatePercent: t.interestRatePercent })),
    maxRows: MAX_LOAN_SHEET_ROWS,
  }
}

type LoanSheetPlan = {
  rowNumber: number
  typed: string
  // the borrower - only someone the uploader may bring a loan over for (never shown otherwise)
  employeeId: number | null
  byNumber: boolean
  reference: string
  outcome: LoanSheetOutcome
  notes: string[]
  loan: (BroughtOverTerms & { loanTypeId: number }) | null
}

async function loanSheetWork(viewer: CurrentUser, input: Omit<LoanSheetCheckInput, 'save'>, db: DbClient) {
  assertAccess(viewer.access, 'PAYROLL', 'WRITE')
  const grid = await readUploadedSheet(input.file, input.sheet)
  if (!grid.rows.length) throw bad('The sheet has no rows below its headings')
  if (grid.rows.length > MAX_LOAN_SHEET_ROWS) throw bad(`Load at most ${MAX_LOAN_SHEET_ROWS} rows per file - this sheet has ${grid.rows.length}`)
  const none = { grid, plans: [] as LoanSheetPlan[], rateFromType: false }
  const fileProblems = columnUseProblems(grid, input.columns, { once: ['EMPLOYEE_CODE', 'REFERENCE', 'AMOUNT', 'INSTALMENTS', 'INSTALMENT', 'ALREADY_REPAID'], atMostOnce: ['EMPLOYEE_NAME', 'LOAN_TYPE', 'INTEREST_RATE', 'REPAID_UP_TO', 'FIRST_RECOVERY_MONTH'], names: LOAN_USE_NAME })
  const at = (use: LoanSheetUse) => input.columns.find((c) => c.use === use)?.index
  const [typeAt, rateAt, uptoAt, firstAt] = [at('LOAN_TYPE'), at('INTEREST_RATE'), at('REPAID_UP_TO'), at('FIRST_RECOVERY_MONTH')]
  // each of these three is a column, or typed once for the whole sheet
  if (typeAt === undefined && !input.loanTypeId) fileProblems.push('Choose the loan type of the sheet, or a column that names it')
  if (uptoAt === undefined && !input.repaidUpTo) fileProblems.push('Give the day the loans were repaid up to, or a column with it')
  if (firstAt === undefined && !input.firstRecoveryMonth) fileProblems.push('Give the first month an instalment is taken here, or a column with it')
  const types = await loansRepository.listTypes(false, db)
  const sheetType = input.loanTypeId ? types.find((t) => t.id === input.loanTypeId) : undefined
  if (typeAt === undefined && input.loanTypeId && !sheetType) fileProblems.push('The loan type chosen is not in use any more')
  if (fileProblems.length) return { ...none, fileProblems }
  const [codeAt, nameAt, refAt, amountAt, countAt, instalmentAt, repaidAt] = [at('EMPLOYEE_CODE')!, at('EMPLOYEE_NAME'), at('REFERENCE')!, at('AMOUNT')!, at('INSTALMENTS')!, at('INSTALMENT')!, at('ALREADY_REPAID')!]

  // whom each row means
  const { employees, formerCodes } = await employeesService.listCodesForSheets(db)
  const byId = new Map(employees.map((e) => [e.id, e]))
  const rows = grid.rows.map((row) => ({ typed: cellText(row.cells[codeAt]), name: nameAt === undefined ? null : cellText(row.cells[nameAt]) }))
  const { matches, needNames } = whomRowsMean(rows, employees, formerCodes.flatMap((f) => (byId.has(f.employeeId) ? [{ employeeCode: f.employeeCode, person: byId.get(f.employeeId)! }] : [])), (e) => employeesService.fullName(e), (e) => mayBringOver(viewer, e) !== 'NOT_FOUND')
  if (needNames) return { ...none, fileProblems: [`${needNames} employee ${needNames === 1 ? 'number is' : 'numbers are'} found only with the leading zeros apart - choose the "Employee name" column, so that each is confirmed by the name`] }

  const plans: LoanSheetPlan[] = grid.rows.map((row, index) => {
    const plan: LoanSheetPlan = { rowNumber: row.rowNumber, typed: rows[index]!.typed, employeeId: null, byNumber: false, reference: cellText(row.cells[refAt]), outcome: 'SKIPPED', notes: [], loan: null }
    const match = matches[index]!
    if (!match.person) {
      if (match.why === 'NO_NUMBER') return { ...plan, notes: ['No employee number in this row'] }
      if (match.why === 'NOBODY') return { ...plan, notes: [NO_SUCH_EMPLOYEE] }
      if (match.why === 'SEVERAL') return { ...plan, outcome: 'PROBLEM', notes: ['More than one employee has this number with its zeros apart - write the full employee code'] }
      return { ...plan, outcome: 'PROBLEM', notes: [`Found as ${match.as} only with the zeros apart, and the name in the sheet is not the name on record - write the full employee code if this is the same person`] }
    }
    const refusal = mayBringOver(viewer, match.person)
    if (refusal === 'NOT_FOUND') return { ...plan, notes: [NO_SUCH_EMPLOYEE] }
    if (refusal === 'VIEW_ONLY') return { ...plan, notes: ['Needs Payroll Edit for their whole company'] }
    if (refusal === 'OWN') return { ...plan, notes: ['Your own loan - a colleague with Payroll access brings it over'] }
    return { ...plan, employeeId: match.person.id, byNumber: match.byNumber, outcome: 'READY' }
  })

  // the loans these people already have under a reference (a cancelled one does not count - it may be brought over again)
  const borrowers = [...new Set(plans.flatMap((p) => (p.employeeId ? [p.employeeId] : [])))]
  const have = new Set((await loansRepository.listReferences(borrowers, db)).map((l) => `${l.employeeId}|${l.sourceReference}`))
  const inSheet = new Map<string, number[]>()
  for (const plan of plans) if (plan.employeeId && plan.reference) inSheet.set(`${plan.employeeId}|${plan.reference}`, [...(inSheet.get(`${plan.employeeId}|${plan.reference}`) ?? []), plan.rowNumber])
  const typeByName = new Map(types.map((t) => [plainHeading(t.name), t]))
  const todayIs = today()

  for (const [index, plan] of plans.entries()) {
    if (!plan.employeeId) continue
    const cells = grid.rows[index]!.cells
    const toCorrect = (note: string) => Object.assign(plan, { outcome: 'PROBLEM' as const }).notes.push(note)
    if (!plan.reference) {
      toCorrect("No reference of the loan in this row - it is what tells a loan already brought over from a new one")
      continue
    }
    if (plan.reference.length > 100) toCorrect('The reference is longer than 100 characters')
    const twice = inSheet.get(`${plan.employeeId}|${plan.reference}`)!
    if (twice.length > 1) {
      toCorrect(`The same loan of the same employee is in rows ${twice.join(' and ')}`)
      continue
    }
    if (have.has(`${plan.employeeId}|${plan.reference}`)) {
      Object.assign(plan, { outcome: 'SAME' as const, notes: ['A loan with this reference is brought over already'] })
      continue
    }
    // the row's own figures
    const money = (cell: SheetCell, what: string) => {
      const amount = amountOf(cell)
      return 'problem' in amount ? void toCorrect(`${what} ${amount.problem}`) : amount.paise
    }
    const [amountPaise, instalmentPaise, repaidPaise] = [money(cells[amountAt] ?? null, 'The amount lent'), money(cells[instalmentAt] ?? null, 'The instalment'), money(cells[repaidAt] ?? null, 'What is already repaid')]
    const count = wholeOf(cells[countAt] ?? null)
    if ('problem' in count) toCorrect(`The number of instalments: ${count.problem}`)
    const typeName = typeAt === undefined ? '' : cellText(cells[typeAt])
    const type = typeAt === undefined ? sheetType : typeByName.get(plainHeading(typeName))
    if (!type) toCorrect(typeName ? `No loan type is called "${typeName.slice(0, 40)}" (Payroll > Loans > Loan types)` : 'No loan type in this row')
    // (without a rate column the type's own rate; a blank cell OF a rate column is never taken as it: for a type with
    // interest it is to correct - a rate left out by mistake would slip through - and for one without, it reads as 0)
    const rate = rateAt === undefined ? { number: type?.interestRatePercent ?? 0 } : numberOf(cells[rateAt] ?? null)
    if ('problem' in rate) toCorrect(`The interest rate: ${rate.problem}`)
    else if (rate.number === null && type && INTEREST_METHODS.has(type.method)) toCorrect('No interest rate in this row - this loan type charges interest')
    const upto = uptoAt === undefined ? { day: input.repaidUpTo ?? null } : dayOf(cells[uptoAt] ?? null)
    if ('problem' in upto) toCorrect(`The day it was repaid up to: ${upto.problem}`)
    const first = firstAt === undefined ? { month: input.firstRecoveryMonth ?? null } : sheetMonthOf(cells[firstAt] ?? null)
    if ('problem' in first) toCorrect(`The first month an instalment is taken: ${first.problem}`)
    if (plan.notes.length || amountPaise === undefined || instalmentPaise === undefined || repaidPaise === undefined || 'problem' in count || 'problem' in rate || 'problem' in upto || 'problem' in first || !type) continue
    if (!upto.day) toCorrect('No day it was repaid up to in this row')
    if (!first.month) toCorrect('No first month an instalment is taken in this row')
    if (count.whole === null) toCorrect('No number of instalments in this row')
    if (instalmentPaise % 100) toCorrect('The instalment is in whole rupees')
    if (plan.notes.length) continue
    const terms: BroughtOverTerms = { amount: fromPaise(amountPaise), instalments: count.whole!, instalment: instalmentPaise / 100, interestRatePercent: rate.number ?? 0, alreadyRepaid: fromPaise(repaidPaise), repaidUpTo: upto.day!, firstRecoveryMonth: first.month! }
    const wrong = broughtOverRefusal(type, terms, todayIs)
    if (wrong) toCorrect(wrong)
    else plan.loan = { ...terms, loanTypeId: type.id }
  }
  return { grid, fileProblems, plans, rateFromType: rateAt === undefined }
}
type LoanSheetDone = Awaited<ReturnType<typeof loanSheetWork>>
const LOAN_SHEET_SHOWN = 2000

async function loanSheetPresent(done: LoanSheetDone, saved: number | null, db?: DbClient) {
  const count = (outcome: LoanSheetOutcome) => done.plans.filter((p) => p.outcome === outcome).length
  const listed = done.plans.filter((p) => p.outcome !== 'READY')
  const order: LoanSheetOutcome[] = ['PROBLEM', 'SKIPPED', 'SAME']
  const shown = [...listed].sort((a, b) => order.indexOf(a.outcome) - order.indexOf(b.outcome) || a.rowNumber - b.rowNumber).slice(0, LOAN_SHEET_SHOWN)
  const person = await employeesService.lookupPeople(shown.map((p) => p.employeeId), db)
  const loading = done.plans.filter((p) => p.outcome === 'READY')
  const sum = (pick: (loan: NonNullable<LoanSheetPlan['loan']>) => number) => fromPaise(loading.reduce((total, p) => total + toPaise(pick(p.loan!)), 0))
  return {
    sheet: done.grid.sheet,
    rows: done.grid.rows.length,
    fileProblems: done.fileProblems,
    counts: { ready: count('READY'), same: count('SAME'), skipped: count('SKIPPED'), problems: count('PROBLEM') },
    matchedByNumber: done.plans.filter((p) => p.employeeId && p.byNumber).length,
    // no rate column: each loan takes its loan type's own rate of today
    rateFromType: done.rateFromType,
    // what the loans to bring over add up to - to check against the sheet's own totals
    totals: { amount: sum((l) => l.amount), alreadyRepaid: sum((l) => l.alreadyRepaid), owed: sum((l) => l.amount - l.alreadyRepaid) },
    items: shown.map((p) => ({ rowNumber: p.rowNumber, typed: p.typed, reference: p.employeeId ? p.reference : '', employee: p.employeeId ? person(p.employeeId) : null, outcome: p.outcome, notes: p.notes })),
    itemsLeftOut: listed.length - shown.length,
    // how many loans were brought over - null: none was (a check, or something is still to correct)
    saved,
  }
}

// Checks every row of the sheet against the chosen columns; with `save` also brings the loans over - all the rows that
// can be loaded, in one transaction, or nothing while the columns or any row are still to correct
export async function sheetCheck(viewer: CurrentUser, { save, ...input }: LoanSheetCheckInput) {
  if (!save) return loanSheetPresent(await loanSheetWork(viewer, input, prisma), null)
  return prisma.$transaction(
    async (tx) => {
      const done = await loanSheetWork(viewer, input, tx)
      const loading = done.plans.filter((p) => p.outcome === 'READY')
      if (done.fileProblems.length || done.plans.some((p) => p.outcome === 'PROBLEM') || !loading.length) return loanSheetPresent(done, null, tx)
      for (const plan of loading) await createBroughtOver(plan.employeeId!, { ...plan.loan!, sourceReference: plan.reference, reason: input.reason }, viewer.employeeId, tx)
      return loanSheetPresent(done, loading.length, tx)
    },
    { timeout: 120_000, maxWait: 10_000 },
  )
}

// Every row of the sheet with what loading it would do, as Excel - no amounts on it; a row about someone outside the
// uploader's access shows only the number as typed
export async function sheetReport(viewer: CurrentUser, input: Omit<LoanSheetCheckInput, 'save'>) {
  const done = await loanSheetWork(viewer, input, prisma)
  if (done.fileProblems.length) throw bad(`Say what the columns are first: ${done.fileProblems.join('; ')}`)
  const person = await employeesService.lookupPeople(done.plans.map((p) => p.employeeId))
  return reportFile(
    [
      reportSheet('Rows', done.plans, [
        { header: 'Row in the sheet', width: 10, value: (p) => p.rowNumber },
        { header: 'Employee number in the sheet', text: true, width: 18, value: (p) => p.typed },
        { header: 'Employee code', text: true, width: 14, value: (p) => (p.employeeId ? (person(p.employeeId)?.employeeCode ?? '') : '') },
        { header: 'Name', width: 28, value: (p) => (p.employeeId ? (person(p.employeeId)?.name ?? '') : '') },
        { header: 'Loan reference', text: true, width: 20, value: (p) => (p.employeeId ? p.reference : '') },
        { header: 'Number found', width: 22, value: (p) => (!p.employeeId ? '' : p.byNumber ? 'With the zeros apart' : 'As written') },
        { header: 'What happens', width: 26, value: (p) => LOAN_SHEET_OUTCOME[p.outcome] },
        { header: 'Why', width: 80, value: (p) => p.notes.join('\n') },
      ]),
    ],
    {
      title: 'Loans brought over - check of the sheet',
      preparedBy: `${viewer.name} (${viewer.employeeCode})`,
      coverage: 'Every row of the uploaded sheet with what loading it would do. No amounts are shown. A number that is not found, or belongs to someone outside your Payroll access, reads the same.',
      filters: [{ label: 'Sheet', value: done.grid.sheet }],
    },
    'loans-brought-over-check',
  )
}

// Takes back a loan brought over by mistake (the user, 2026-12-09): while nothing has been recovered on it in this
// system - only its opening row, no instalment, early payment or settlement, and no pay run waiting for approval that
// takes its instalment. It is cancelled, never deleted; a draft run that already took its instalment drops it the next
// time its pay is worked out (sending a run works it out once more).
export function takeBack(viewer: CurrentUser, input: TakeBackInput) {
  return manage(viewer, input.id, 'Taking back a loan brought over', async (loan, tx) => {
    if (!loan.sourceReference) throw new ORPCError('CONFLICT', { message: 'Only a loan brought over from the old system is taken back - this one was asked for here' })
    if (loan.status !== 'ACTIVE') throw new ORPCError('CONFLICT', { message: 'Only a running loan is taken back' })
    if (loan.recoveries.some((r) => r.kind !== 'OPENING')) throw new ORPCError('CONFLICT', { message: 'Something was already recovered on this loan here - it can only be written off now' })
    if (loan.writeOffRequestId) throw new ORPCError('CONFLICT', { message: 'A write-off of this loan is waiting for approval' })
    await assertNotInSentRun(loan.id, tx)
    const reason = `${loan.reason} · Taken back on ${formatDate(today())}: ${input.reason}`.slice(0, 1000)
    if (!(await loansRepository.updateIf(loan.id, ['ACTIVE'], { status: 'CANCELLED', reason }, viewer.employeeId, tx))) throw gone()
  })
}

// --- Recovering an overpaid month (the user, 2026-12-09) ---
// An approved month that turns out overpaid (a salary lowered back-dated...) is recovered as instalments: a loan of a
// no-interest type (with no taxable benefit - it is not a loan given) with nothing paid out, asked for by someone with
// Payroll Edit over the employee's whole company (never their own) through the approval service (kind
// OVERPAYMENT_RECOVERY, its own chain on Approval rules - without one the "Admin" fallback, as every employee request) and
// running from its last approval. Payroll checks the month
// is listed as overpaid and by how much before calling this. PF, ESIC and tax of the overpaid month are not corrected
// (the CA to confirm). The instalments are taken like any loan's - they give way to the half-of-wages rule.

export type RecoveryInput = { employeeId: number; overpaidRunId: number; overpaidMonth: Date; loanTypeId: number; amount: number; instalment: number; firstRecoveryMonth: Date; reason: string }

export async function startRecovery(viewer: CurrentUser, input: RecoveryInput, tx: DbClient) {
  const employee = await employeesService.findLeaverFacts(input.employeeId, tx)
  const refusal = employee ? mayBringOver(viewer, { id: input.employeeId, companyId: employee.companyId }) : 'NOT_FOUND'
  if (refusal === 'NOT_FOUND') throw new ORPCError('NOT_FOUND', { message: 'No employee found' })
  if (refusal === 'VIEW_ONLY') throw new ORPCError('FORBIDDEN', { message: "Recovering an overpaid month needs Payroll Edit for the employee's whole company" })
  if (refusal === 'OWN') throw new ORPCError('FORBIDDEN', { message: 'Nobody starts a recovery from their own pay - ask a colleague with Payroll access' })
  const type = await loansRepository.findType(input.loanTypeId, tx)
  if (!type || !type.isActive) throw bad('Choose a loan type in use')
  if (INTEREST_METHODS.has(type.method) || type.taxableBenefit) throw bad('Choose a loan type without interest and without a taxable benefit - a recovery is not a loan given')
  if (!Number.isInteger(input.instalment) || input.instalment < 1) throw bad('The instalment is a whole number of rupees, more than 0')
  if (toPaise(input.instalment) > toPaise(input.amount)) throw bad('The instalment cannot be more than the amount recovered')
  if (input.firstRecoveryMonth < monthStart(today())) throw bad('The first recovery month cannot be in the past')
  const month = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(input.overpaidMonth)
  const request = await approvalsService.raiseRequest(
    { feature: 'LOANS', kinds: ['OVERPAYMENT_RECOVERY'], employeeId: input.employeeId, requestedById: viewer.employeeId, summary: `Recover the overpaid ${month} · ₹${input.amount.toLocaleString('en-IN')} · ₹${input.instalment.toLocaleString('en-IN')} a month` },
    tx,
  )
  // (one open recovery per person and month - a second one is refused by the partial unique index, mapped to CONFLICT)
  const loan = await loansRepository.create(
    {
      employeeId: input.employeeId,
      loanTypeId: type.id,
      amount: input.amount,
      interestRatePercent: 0,
      instalments: Math.ceil(toPaise(input.amount) / toPaise(input.instalment)),
      instalment: input.instalment,
      firstRecoveryMonth: input.firstRecoveryMonth,
      status: 'REQUESTED',
      reason: `Overpaid ${month}: ${input.reason}`.slice(0, 1000),
      disbursalMode: 'OUTSIDE_PAYROLL',
      approvalRequestId: request.id,
      overpaidRunId: input.overpaidRunId,
    },
    viewer.employeeId,
    tx,
  )
  return { loanId: loan.id, request }
}

// What is being recovered of each overpaid month of these people (requested, running or done - never a rejected or
// withdrawn one): payroll lists only the rest (arrears)
export function recoveriesOfOverpaid(employeeIds: number[], db?: DbClient) {
  return loansRepository.listOverpaidRecoveries(employeeIds, db)
}

// Of these people, who has a loan still to repay and who has an approved one still to be paid out with salary - for people
// whose payroll is done outside HRMS (2026-12-31): HR recovers or pays it there. No amounts; the payroll service chose the
// people within its own scope.
export async function openForEmployees(employeeIds: number[]) {
  const loans = await loansRepository.listForRun(employeeIds)
  return {
    running: new Set(loans.filter((l) => l.status === 'ACTIVE' && outstandingOf(l) > 0).map((l) => l.employeeId)),
    toPayOut: new Set(loans.filter((l) => l.status === 'APPROVED' && l.disbursalMode === 'WITH_SALARY').map((l) => l.employeeId)),
  }
}
