import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { assertWholeSlice, levelOver, wholeCompanyScopeOf } from '#core/auth/scope'
import { prisma, type ActorId, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import * as payrollRepository from '../payroll.repository.js'
import * as calculationRepository from '../calculation/calculation.repository.js'
import * as checksRepository from '../checks/checks.repository.js'
import * as inputsRepository from '../inputs/inputs.repository.js'
import * as monthCloseRepository from '../month-close/month-close.repository.js'
import * as peopleRepository from '../people/people.repository.js'
import * as peopleService from '../people/people.service.js'
import * as heldRepository from './held.repository.js'
import type { HeldCreateInput, HeldListInput, HeldRemoveInput, HeldTakeOutInput } from './held.schema.js'

// Salaries HR held back whole (the user, 2026-12-31): the month was approved without these people (payroll.people.hold).
// Each held month is paid once, one of two ways - HR picks:
// - now, in a small run of the same month with only the people picked (kind HELD): the same days, calculation, deductions,
//   checks and approval as the monthly run, its own payslip, payment and deposits - their own months held before it are paid
//   with it as arrears. Their hold ends: the next months pay them as usual;
// - or later: released in a later month's draft, that run pays it as arrears (payroll/arrears).
// The approved monthly run never changes. A run of held salaries made by mistake is removed while it is a draft, and its
// people are held again. Payroll Edit over the whole company; nobody pays their own.

const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })
const monthName = (date: Date) => new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(date)

// --- Reading, from the API ---

// Whoever approved monthly runs were approved without and is not paid for that month by an approved run yet, oldest month
// first - with the run being prepared for them, or the next month's draft they are in (held there still, or released).
// Names, months and reasons; never an amount.
export async function listHeld(viewer: CurrentUser, { companyId }: HeldListInput) {
  assertAccess(viewer.access, 'PAYROLL', 'READ')
  const months = await peopleService.heldMonthsOf(await heldRepository.list(wholeCompanyScopeOf(viewer, 'PAYROLL'), { companyId }))
  const open = months.filter(peopleService.stillToPay)
  const [person, drafts] = await Promise.all([
    employeesService.lookupPeople(open.flatMap((m) => [m.employeeId, m.manualHeldById])),
    heldRepository.listInDrafts([...new Set(open.map((m) => m.employeeId))]),
  ])
  return {
    items: open.map((m) => {
      const next = drafts.find((d) => d.employeeId === m.employeeId && d.run.companyId === m.run.companyId && d.run.payMonth > m.run.payMonth)
      return {
        runId: m.run.id,
        personId: m.id,
        company: m.run.company,
        payMonth: m.run.payMonth,
        employeeCode: m.employeeCode,
        name: person(m.employeeId)?.name ?? '',
        reason: m.manualHoldReason!,
        by: person(m.manualHeldById),
        at: m.manualHeldAt,
        // WAITING: nobody pays it yet; APART / LATER / SETTLED: `paidBy` will, once it is approved
        state: m.state,
        paidBy: m.paidBy,
        nextDraft: next ? { runId: next.run.id, personId: next.id, payMonth: next.run.payMonth, held: next.manualHoldReason !== null } : null,
        own: m.employeeId === viewer.employeeId,
        canChange: m.employeeId !== viewer.employeeId && levelOver(viewer, 'PAYROLL', companySlice(m.run.companyId)) === 'WRITE',
      }
    }),
  }
}

// --- Paying them now ---

const TX = { timeout: 120_000 }

export async function createRun(viewer: CurrentUser, { runId, personIds }: HeldCreateInput) {
  return prisma.$transaction(async (tx) => {
    const run = await peopleService.runFor(viewer, runId, tx)
    assertAccess(viewer.access, 'PAYROLL', 'WRITE')
    assertWholeSlice(viewer, 'PAYROLL', companySlice(run.company.id), 'Paying held salaries')
    if (run.kind !== 'REGULAR' || run.status !== 'FINALISED') throw new ORPCError('CONFLICT', { message: 'Held salaries are paid on their own once the monthly run is approved' })
    // one at a time for the month: the same person is never picked twice, and the month is not closed meanwhile
    await monthCloseRepository.holdMonth(run.company.id, run.payMonth, tx)
    if ((await monthCloseRepository.listCloses(run.company.id, run.payMonth, tx)).some((c) => !c.reopenedAt)) {
      throw new ORPCError('CONFLICT', { message: `${monthName(run.payMonth)} is closed. Reopen it first, or release the salary in the next month's run - it pays both months` })
    }
    const months = new Map((await peopleService.heldMonthsOf(await heldRepository.listOf({ runId: run.id }, tx), tx)).map((m) => [m.id, m]))
    const person = await employeesService.lookupPeople([...months.values()].map((m) => m.employeeId))
    const picked = personIds.map((id) => {
      const month = months.get(id)
      if (!month) throw new ORPCError('NOT_FOUND', { message: 'Someone chosen is not held in this run' })
      if (month.employeeId === viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'Nobody pays their own held salary - ask a colleague with Payroll access' })
      if (month.state !== 'WAITING' && !(month.state === 'LATER' && month.paidBy!.status === 'DRAFT')) {
        const why = { APART: 'is already in a run of held salaries', LATER: 'is already paid for it by another run', SETTLED: 'has a final settlement in that month', OUTSIDE: 'was paid outside HRMS in that month', WAITING: '' }[month.state]
        throw new ORPCError('CONFLICT', { message: `${person(month.employeeId)?.name ?? month.employeeCode} ${why}` })
      }
      return month
    })
    const period = peopleService.payPeriodOf(run)
    const created = await payrollRepository.create({ companyId: run.company.id, kind: 'HELD', payMonth: run.payMonth, attendanceFrom: period.from, attendanceTo: period.to }, viewer.employeeId, tx)
    const slice = { id: created.id, kind: created.kind, companyId: run.company.id, payMonth: run.payMonth, attendanceFrom: period.from, attendanceTo: period.to }
    await peopleService.rebuildCopy(slice, viewer.employeeId, tx, picked.map((m) => m.employeeId))
    const memberOf = new Map((await peopleRepository.listMembers(created.id, tx)).map((m) => [m.employeeId, m.id]))
    for (const month of picked) {
      const personId = memberOf.get(month.employeeId)
      if (personId === undefined) throw new ORPCError('CONFLICT', { message: `By the employee records ${person(month.employeeId)?.name ?? month.employeeCode} was not in ${run.company.code} in ${monthName(run.payMonth)} any more - correct the records first` })
      // what was typed for them in the month comes with them
      for (const i of (await inputsRepository.list(run.id, { personId: month.id }, tx)).reverse()) {
        await inputsRepository.create({ personId, salaryComponentId: i.salaryComponent.id, amount: i.amount, note: i.note ?? '' }, viewer.employeeId, tx)
      }
      // the hold ends: the later drafts pay them again (and one that was going to pay this month is worked out again)
      await peopleService.releaseLater({ companyId: run.company.id, payMonth: run.payMonth }, [{ employeeId: month.employeeId, salaryHeldAt: month.manualHeldAt! }], viewer.employeeId, tx)
      if (month.paidBy) await workOutAgain(month.paidBy.id, month.employeeId, viewer.employeeId, tx)
    }
    return { id: created.id }
  }, TX)
}

// A draft run was going to pay the month as arrears: what it worked out for the person is removed
async function workOutAgain(runId: number, employeeId: number, actorId: ActorId, tx: DbClient) {
  await payrollRepository.lockRun(runId, tx)
  const member = (await peopleRepository.listMembers(runId, tx)).find((m) => m.employeeId === employeeId)
  if (!member) return
  await calculationRepository.clearPersonLines(member.id, actorId, tx)
  await checksRepository.deleteAcksOf([member.id], tx)
}

// A draft run of held salaries the viewer may change
async function heldDraftFor(viewer: CurrentUser, runId: number, what: string, tx: DbClient) {
  const run = await peopleService.draftRunFor(viewer, runId, what, tx)
  if (run.kind !== 'HELD') throw new ORPCError('BAD_REQUEST', { message: 'This is not a run of held salaries' })
  return { run, members: await peopleRepository.listMembers(run.id, tx) }
}

// These people are held again: in the drafts of the months after the held one, as they were before "Pay now"
async function holdAgain(run: { company: { id: number }; payMonth: Date }, employeeIds: number[], actorId: ActorId, tx: DbClient) {
  const regular = await payrollRepository.findMonth(run.company.id, run.payMonth, tx)
  if (!regular) return
  for (const h of await heldRepository.listOf({ runId: regular.id }, tx)) {
    if (!employeeIds.includes(h.employeeId)) continue
    await peopleService.holdSalaryLater({ companyId: run.company.id, payMonth: run.payMonth }, h.employeeId, { reason: h.manualHoldReason!, heldById: h.manualHeldById!, heldAt: h.manualHeldAt! }, actorId, tx)
  }
}

// Takes one person out of the draft: they are held again. The others' pay is worked out again.
export async function takeOut(viewer: CurrentUser, { runId, personId }: HeldTakeOutInput) {
  return prisma.$transaction(async (tx) => {
    const { run, members } = await heldDraftFor(viewer, runId, 'Taking someone out of a run of held salaries', tx)
    const member = members.find((m) => m.id === personId)
    if (!member) throw new ORPCError('NOT_FOUND', { message: 'This person is not in the payroll run' })
    if (member.employeeId === viewer.employeeId) throw new ORPCError('FORBIDDEN', { message: 'Nobody changes their own held salary - ask a colleague with Payroll access' })
    if (members.length === 1) throw new ORPCError('CONFLICT', { message: 'They are the only one in this run - remove the run instead' })
    await inputsRepository.deleteOfPerson(member.id, tx)
    const slice = { id: run.id, kind: run.kind, companyId: run.company.id, payMonth: run.payMonth, attendanceFrom: run.attendanceFrom, attendanceTo: run.attendanceTo }
    await peopleService.rebuildCopy(slice, viewer.employeeId, tx, members.filter((m) => m.id !== personId).map((m) => m.employeeId))
    await holdAgain(run, [member.employeeId], viewer.employeeId, tx)
    return { removed: true }
  }, TX)
}

// Removes the draft with its inputs, acknowledgements and holds (each kept in the change history): its people are held again
export async function removeRun(viewer: CurrentUser, { runId }: HeldRemoveInput) {
  return prisma.$transaction(async (tx) => {
    const { run, members } = await heldDraftFor(viewer, runId, 'Removing a run of held salaries', tx)
    const ids = members.map((m) => m.id)
    await inputsRepository.deleteOfRun(run.id, tx)
    await checksRepository.deleteAcksOf(ids, tx)
    await peopleRepository.deletePaymentHoldsOf(ids, tx)
    if (!(await payrollRepository.deleteDraft(run.id, tx)).count) throw new ORPCError('CONFLICT', { message: 'This run was sent a moment ago - reload it' })
    await holdAgain(run, members.map((m) => m.employeeId), viewer.employeeId, tx)
    return { removed: true }
  }, TX)
}

// --- For "Work out pay" and "Send for approval" ---

// Refuses a run of held salaries when an approved run - or one waiting for approval - has paid one of its people the month as
// arrears since it was made (the arrears leave out whoever is in a run like this, so this is only two people at once)
export async function assertStillToPay(run: { id: number; company: { id: number }; payMonth: Date }, tx: DbClient) {
  const [members, regular] = await Promise.all([peopleRepository.listMembers(run.id, tx), payrollRepository.findMonth(run.company.id, run.payMonth, tx)])
  if (!regular) return
  const { later } = await heldRepository.listPayers(members.map((m) => m.employeeId), [regular.id], tx)
  const paid = later.find((p) => p.run.status !== 'DRAFT')
  if (!paid) return
  const person = await employeesService.lookupPeople([paid.employeeId])
  throw new ORPCError('CONFLICT', { message: `${person(paid.employeeId)?.name ?? 'Someone here'} is already paid for ${monthName(run.payMonth)} by the ${monthName(paid.run.payMonth)} run - take them out of this run` })
}
