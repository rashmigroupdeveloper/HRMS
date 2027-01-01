import { ORPCError } from '@orpc/server'
import { assertAccess } from '#core/auth/access'
import { levelOver } from '#core/auth/scope'
import { prisma, type AccessArea, type DbClient, type Prisma } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService } from '#modules/employees'
import { companiesService } from '#modules/organization'
import * as depositsService from '../deposits/deposits.service.js'
import * as heldRepository from '../held/held.repository.js'
import * as paymentsService from '../payments/payments.service.js'
import * as peopleService from '../people/people.service.js'
import * as monthCloseRepository from './month-close.repository.js'
import type { CloseInput, MonthInput, ReopenInput } from './month-close.schema.js'

// Closing a company's pay month (approved by the user 2026-12-09). The month is the company's regular run and its
// other runs of that pay month (settlements, bonus, supplementary, held salaries) together. Its books are shown to the rupee: net pay = paid + in a batch + held + still
// owed (salary payments), and for each statutory scheme deducted against deposited (statutory deposits). It may be closed
// only when every run of the month is approved, nothing is in a batch or still owed, nobody was paid an amount other than
// their net, and every scheme is deposited - pay held on purpose, a whole salary held back (the user, 2026-12-31) and people
// left out of a return are allowed, each listed with its reason. Closed by one person with Payroll, Payroll payments and Statutory deposits - each at Edit over the whole
// company (no approval chain - the user); reading needs the three at View. A record only (the user): the figures at the
// close are kept, held pay can still be released and paid and a late deposit recorded. Reopened with the reason; the
// row stays, a later close adds a new one.

const AREAS: AccessArea[] = ['PAYROLL', 'PAYROLL_PAYMENTS', 'STATUTORY_DEPOSITS']
const AREA_NAME: Record<string, string> = { PAYROLL: 'Payroll', PAYROLL_PAYMENTS: 'Payroll payments', STATUTORY_DEPOSITS: 'Statutory deposits' }
const STATE_NAME: Record<string, string> = { DEPOSITED: 'deposited', PEOPLE_LEFT_OUT: 'deposited, people left out', MORE_THAN_DUE: 'more deposited than due - to check', FILED_NOT_PAID: 'filed, not paid', SHORT: 'short', NOT_DEPOSITED: 'not deposited' }
const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const companySlice = (companyId: number) => ({ companyId, plantId: null, departmentId: null })

// The company's month as the viewer may see it: the three areas over the whole company (one missing: NOT_FOUND - never
// reveal the company's months), and whether they may close it (Edit on all three)
function access(viewer: CurrentUser, companyId: number) {
  for (const area of AREAS) assertAccess(viewer.access, area, 'READ')
  const levels = AREAS.map((area) => levelOver(viewer, area, companySlice(companyId)))
  if (levels.some((l) => l === undefined)) throw new ORPCError('NOT_FOUND', { message: 'Not found' })
  return { canChange: levels.every((l) => l === 'WRITE') }
}
function assertMayChange(viewer: CurrentUser, companyId: number, what: string) {
  if (!access(viewer, companyId).canChange) throw new ORPCError('FORBIDDEN', { message: `${what} needs ${AREAS.map((a) => AREA_NAME[a]).join(', ')} - each at Edit for the whole company` })
}

// Whose whole salary HR held back in the month's approved run and no approved run has paid since: it is in no figure of the
// month, so they are named
async function heldSalariesOf(regular: { id: number } | undefined, db?: DbClient) {
  if (!regular) return []
  const open = (await peopleService.heldMonthsOf(await heldRepository.listOf({ runId: regular.id }, db), db)).filter(peopleService.stillToPay)
  const person = await employeesService.lookupPeople(open.map((m) => m.employeeId))
  return open.map((m) => ({ employeeCode: m.employeeCode, name: person(m.employeeId)?.name ?? '', reason: m.manualHoldReason! }))
}

// The books of the month and what stops closing it
async function booksOf(companyId: number, payMonth: Date, db?: DbClient) {
  const runs = await monthCloseRepository.listRuns(companyId, payMonth, db)
  const final = runs.filter((r) => r.status === 'FINALISED')
  const notFinal = runs.filter((r) => r.status !== 'FINALISED')
  const [payments, deposits, heldSalaries] = await Promise.all([
    final.length ? paymentsService.monthBooks(final.map((r) => r.id), db) : null,
    final.length ? depositsService.monthBooks(companyId, payMonth) : null,
    heldSalariesOf(final.find((r) => r.kind === 'REGULAR'), db),
  ])
  const blockers = [
    !runs.length ? 'There is no pay run of this month' : '',
    ...notFinal.map((r) => `The ${r.kind === 'SETTLEMENT' ? 'settlement' : r.kind === 'BONUS' ? 'bonus' : r.kind === 'SUPPLEMENTARY' ? 'supplementary' : r.kind === 'HELD' ? 'held-salaries' : 'regular'} run #${r.id} is ${r.status === 'DRAFT' ? 'still a draft' : 'waiting for approval'}`),
    payments && !payments.matches ? 'The salary payments do not add up to the net pay' : '',
    payments && payments.mismatches.length ? `${payments.mismatches.length} ${payments.mismatches.length === 1 ? 'person was' : 'people were'} paid an amount other than their net pay` : '',
    payments && payments.count.inBatch ? `${payments.count.inBatch} ${payments.count.inBatch === 1 ? 'payment is' : 'payments are'} in a batch, not marked paid yet` : '',
    payments && payments.count.owed ? `${payments.count.owed} ${payments.count.owed === 1 ? 'person is' : 'people are'} still owed their pay` : '',
    deposits?.unverified ? 'A run of the month is from before the line classifications - the deposits cannot be added up yet' : '',
    ...(deposits?.lines ?? []).filter((l) => l.state !== 'DEPOSITED' && l.state !== 'PEOPLE_LEFT_OUT').map((l) => `${depositsService.SCHEME_NAME[l.scheme]}${l.stateCode ? ` (${l.stateCode})` : ''}: ${STATE_NAME[l.state] ?? l.state}`),
  ].filter(Boolean)
  return { runs: runs.map((r) => ({ id: r.id, kind: r.kind, status: r.status })), payments, heldSalaries, deposits: deposits ?? { unverified: false, lines: [] }, blockers }
}

// The company's month: its runs, its books, what stops closing it, and its closes (the newest first)
export async function getMonth(viewer: CurrentUser, { companyId, payMonth }: MonthInput) {
  const { canChange } = access(viewer, companyId)
  const company = await companiesService.getCompany(companyId)
  const [books, closes] = await Promise.all([booksOf(companyId, payMonth), monthCloseRepository.listCloses(companyId, payMonth)])
  const person = await employeesService.lookupPeople(closes.flatMap((c) => [c.closedById, c.reopenedById]))
  const open = closes.find((c) => !c.reopenedAt) ?? null
  return {
    company: { id: company.id, code: company.code, name: company.name },
    payMonth,
    ...books,
    closed: open !== null,
    canClose: canChange && !open && books.blockers.length === 0,
    canReopen: canChange && open !== null,
    closes: closes.map((c) => ({ id: c.id, closedAt: c.closedAt, closedBy: person(c.closedById), note: c.note, figures: c.figures, reopenedAt: c.reopenedAt, reopenedBy: c.reopenedAt ? person(c.reopenedById) : null, reopenReason: c.reopenReason })),
  }
}

// Closes the month once its books match - the figures of this moment are kept with the close
export async function close(viewer: CurrentUser, { companyId, payMonth, note }: CloseInput) {
  assertMayChange(viewer, companyId, 'Closing a pay month')
  await prisma.$transaction(
    async (tx) => {
      await monthCloseRepository.holdMonth(companyId, payMonth, tx)
      if ((await monthCloseRepository.listCloses(companyId, payMonth, tx)).some((c) => !c.reopenedAt)) throw new ORPCError('CONFLICT', { message: `${MONTH.format(payMonth)} is closed already` })
      const books = await booksOf(companyId, payMonth, tx)
      if (books.blockers.length) throw new ORPCError('CONFLICT', { message: `The books of ${MONTH.format(payMonth)} do not match yet: ${books.blockers.join('; ')}` })
      const figures = { runs: books.runs, payments: books.payments, heldSalaries: books.heldSalaries, deposits: books.deposits.lines } as unknown as Prisma.InputJsonValue
      await monthCloseRepository.create({ companyId, payMonth, closedAt: new Date(), closedById: viewer.employeeId, note: note || null, figures }, viewer.employeeId, tx)
    },
    { timeout: 60_000 },
  )
  return getMonth(viewer, { companyId, payMonth })
}

// Reopens the month with the reason (the close stays as a record)
export async function reopen(viewer: CurrentUser, { companyId, payMonth, reason }: ReopenInput) {
  assertMayChange(viewer, companyId, 'Reopening a pay month')
  await prisma.$transaction(async (tx) => {
    await monthCloseRepository.holdMonth(companyId, payMonth, tx)
    if (!(await monthCloseRepository.reopen(companyId, payMonth, { reopenedAt: new Date(), reopenedById: viewer.employeeId, reopenReason: reason }, viewer.employeeId, tx))) {
      throw new ORPCError('CONFLICT', { message: `${MONTH.format(payMonth)} is not closed` })
    }
  })
  return getMonth(viewer, { companyId, payMonth })
}
