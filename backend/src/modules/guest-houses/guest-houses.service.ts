import { hasLevelAt, scopeOf } from '#core/auth/scope'
import { prisma, type ActorId, type DbClient } from '#core/db/prisma'
import { readUploadedSheet } from '#core/excel/workbook'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService, jobHistoryService } from '#modules/employees'
import { salaryComponentsService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { fromPaise, toPaise } from '#shared/utils/money'
import { amountOf, cellText, columnsOf, columnUseProblems, dayOf, isNumberHeading, plainHeading } from '#shared/utils/sheets'
import { ORPCError } from '@orpc/server'
import * as guestHousesRepository from './guest-houses.repository.js'
import { IMPORT_FIELDS, MAX_IMPORT_ROWS, saveInput, type CheckImportInput, type ImportUse, type ListInput, type ReadImportInput, type ReleaseManyInput, type SaveInput } from './guest-houses.schema.js'

export const DEDUCTION_CODE = 'GUEST_HOUSE_DEDUCTION'
const missing = () => new ORPCError('NOT_FOUND', { message: 'No guest-house charge or employee found in your scope' })
const conflict = (message: string) => new ORPCError('CONFLICT', { message })
const checkNotOwn = (viewer: CurrentUser, employeeId: number) => {
  if (viewer.employeeId === employeeId) throw new ORPCError('FORBIDDEN', { message: 'Ask another authorised operator to handle your own guest-house charge' })
}

export async function list(viewer: CurrentUser, input: ListInput) {
  const { items, total, totalAmount } = await guestHousesRepository.list(scopeOf(viewer, 'GUEST_HOUSE'), input)
  const person = await employeesService.lookupPeople(items.map((charge) => charge.releasedById))
  return {
    total, totalAmount,
    items: items.map((charge) => ({
      id: charge.id, employeeCode: charge.employee.employeeCode, name: employeesService.fullName(charge.employee),
      company: charge.company.code, plant: charge.plant.name, department: charge.department.name,
      bookingReference: charge.bookingReference, checkIn: charge.checkIn, checkOut: charge.checkOut,
      amount: charge.amount.toNumber(), releasedAt: charge.releasedAt, releasedBy: person(charge.releasedById),
      updatedAt: charge.updatedAt, payroll: charge.payrollRunEmployee?.run ?? null,
      canChange: charge.employeeId !== viewer.employeeId && hasLevelAt(viewer, 'GUEST_HOUSE', charge, 'WRITE'),
    })),
  }
}

async function chargeToChange(viewer: CurrentUser, id: number, expectedUpdatedAt: Date, db: DbClient) {
  const charge = await guestHousesRepository.find(id, scopeOf(viewer, 'GUEST_HOUSE'), db)
  if (!charge) throw missing()
  if (!hasLevelAt(viewer, 'GUEST_HOUSE', charge, 'WRITE')) throw new ORPCError('FORBIDDEN')
  checkNotOwn(viewer, charge.employeeId)
  if (charge.updatedAt.getTime() !== expectedUpdatedAt.getTime()) throw conflict('This charge changed. Reload it before continuing.')
  if (charge.payrollRunEmployeeId !== null) throw conflict('Payroll has reserved this charge. Contact Payroll before changing it.')
  return charge
}

async function resolveBooking(viewer: CurrentUser, { existing: _existing, employeeCode, ...booking }: SaveInput, db: DbClient) {
  if (booking.checkOut > today()) throw new ORPCError('BAD_REQUEST', { message: 'Record the charge after the guest checks out' })
  const employee = await employeesService.findSummaryByCode(employeeCode, db)
  const placement = employee && (await jobHistoryService.canteenPlacements([employee.id], booking.checkOut, db))[0]
  if (!employee || !placement || !hasLevelAt(viewer, 'GUEST_HOUSE', placement, 'READ')) throw missing()
  if (!hasLevelAt(viewer, 'GUEST_HOUSE', placement, 'WRITE')) throw new ORPCError('FORBIDDEN', { message: 'Guest house Edit is required at the checkout placement' })
  checkNotOwn(viewer, employee.id)
  const { companyId, plantId, departmentId } = placement
  return { ...booking, companyId, plantId, departmentId, employeeId: employee.id }
}

export async function save(viewer: CurrentUser, input: SaveInput) {
  const { existing } = input
  return prisma.$transaction(async (tx) => {
    await guestHousesRepository.lockSources(tx)
    if (existing && (await chargeToChange(viewer, existing.id, existing.expectedUpdatedAt, tx)).releasedAt) {
      throw conflict('Withdraw the release before editing this charge')
    }
    const data = await resolveBooking(viewer, input, tx)
    const duplicate = await guestHousesRepository.findBooking(data.employeeId, data.bookingReference, tx)
    if (duplicate && duplicate.id !== existing?.id) throw conflict('A guest-house charge already exists for this employee and booking reference')
    return existing
      ? guestHousesRepository.update(existing.id, data, viewer.employeeId, tx)
      : guestHousesRepository.create(data, viewer.employeeId, tx)
  })
}

const importNames: Record<ImportUse, string> = {
  EMPLOYEE_CODE: 'employee code', BOOKING_REFERENCE: 'booking reference', CHECK_IN: 'check-in date',
  CHECK_OUT: 'checkout date', AMOUNT: 'approved employee-payable amount', IGNORE: 'unused column',
}

function suggestUse(heading: string): ImportUse | null {
  if (isNumberHeading(heading)) return 'EMPLOYEE_CODE'
  const label = plainHeading(heading)
  if (/^(booking|stay|reservation) (ref(erence)?|no|number|id)$/.test(label)) return 'BOOKING_REFERENCE'
  if (/^(check ?in|arrival)( date)?$/.test(label)) return 'CHECK_IN'
  if (/^(check ?out|departure)( date)?$/.test(label)) return 'CHECK_OUT'
  if (/^(approved )?(employee payable( amount)?|employee deduction( amount)?|employee recovery( amount)?)$/.test(label)) return 'AMOUNT'
  return null
}

async function importGrid({ file, sheet }: ReadImportInput) {
  const grid = await readUploadedSheet(file, sheet)
  if (!grid.rows.length) throw new ORPCError('BAD_REQUEST', { message: 'The selected sheet has no booking rows' })
  if (grid.rows.length > MAX_IMPORT_ROWS || grid.headings.length > 500 || grid.rows.some(({ cells }) => cells.length > 500)) {
    throw new ORPCError('BAD_REQUEST', { message: `Use at most ${MAX_IMPORT_ROWS} rows and 500 columns per import` })
  }
  return grid
}

export async function readImport(input: ReadImportInput) {
  const grid = await importGrid(input)
  return {
    sheets: grid.sheets, sheet: grid.sheet, headingRow: grid.headingRow, rows: grid.rows.length,
    columns: columnsOf(grid).filter(({ filled }) => filled > 0).map((column) => ({ ...column, suggested: suggestUse(column.heading) })),
  }
}

type ImportRow = { rowNumber: number; employeeCode: string; bookingReference: string; outcome: 'READY' | 'DUPLICATE' | 'ERROR'; note: string; amount: number | null }
type Booking = guestHousesRepository.ChargeData
const sameBooking = (a: Booking, b: Pick<Booking, 'checkIn' | 'checkOut' | 'amount'>) =>
  a.checkIn.getTime() === b.checkIn.getTime() && a.checkOut.getTime() === b.checkOut.getTime() && toPaise(a.amount) === toPaise(b.amount)

export async function checkImport(viewer: CurrentUser, input: CheckImportInput) {
  const grid = await importGrid(input)
  const fileProblems = columnUseProblems(grid, input.columns, { once: [...IMPORT_FIELDS], atMostOnce: [], names: importNames })
  if (fileProblems.length) return { items: [] as ImportRow[], fileProblems, saved: null, totalAmount: 0, ready: 0 }
  const columns = new Map(input.columns.map(({ index, use }) => [use, index]))

  const plan = async (db: DbClient) => {
    const items: ImportRow[] = []
    const drafts = new Map<string, Booking>()
    for (const { rowNumber, cells } of grid.rows) {
      const cell = (use: ImportUse) => cells[columns.get(use)!] ?? null
      const employeeCode = cellText(cell('EMPLOYEE_CODE')).slice(0, 40)
      const bookingReference = cellText(cell('BOOKING_REFERENCE')).slice(0, 100)
      const row = (outcome: ImportRow['outcome'], note: string, amount: number | null = null) =>
        items.push({ rowNumber, employeeCode, bookingReference, outcome, note, amount })
      const from = dayOf(cell('CHECK_IN'))
      const through = dayOf(cell('CHECK_OUT'))
      const amount = amountOf(cell('AMOUNT'))
      if ('problem' in from || 'problem' in through || 'problem' in amount) {
        row('ERROR', 'problem' in from ? `Check-in ${from.problem}` : 'problem' in through ? `Checkout ${through.problem}` : `Amount ${'problem' in amount ? amount.problem : ''}`)
        continue
      }
      const parsed = saveInput.safeParse({
        employeeCode: cellText(cell('EMPLOYEE_CODE')), bookingReference: cellText(cell('BOOKING_REFERENCE')),
        checkIn: from.day, checkOut: through.day, amount: fromPaise(amount.paise),
      })
      if (!parsed.success) {
        row('ERROR', parsed.error.issues.map(({ path, message }) => `${path.join('.')}: ${message}`).join(' · '))
        continue
      }
      try {
        const booking = await resolveBooking(viewer, parsed.data, db)
        const key = JSON.stringify([booking.employeeId, booking.bookingReference])
        const earlier = drafts.get(key)
        const stored = earlier ? null : await guestHousesRepository.findBooking(booking.employeeId, booking.bookingReference, db)
        if (stored && !hasLevelAt(viewer, 'GUEST_HOUSE', stored, 'READ')) {
          row('ERROR', 'Booking reference unavailable for this employee')
        } else if (earlier || stored) {
          const previous = earlier ?? { ...stored!, amount: stored!.amount.toNumber() }
          if (sameBooking(booking, previous)) row('DUPLICATE', earlier ? 'Repeated in this workbook' : 'Already recorded')
          else row('ERROR', 'This booking reference has different dates or amount')
        } else {
          drafts.set(key, booking)
          row('READY', 'Ready to save as draft', booking.amount)
        }
      } catch (error) {
        if (!(error instanceof ORPCError)) throw error
        row('ERROR', error.message)
      }
    }
    const ready = drafts.size
    const totalAmount = fromPaise([...drafts.values()].reduce((total, booking) => total + toPaise(booking.amount), 0))
    const saved = input.save && ready && !items.some(({ outcome }) => outcome === 'ERROR')
      ? (await guestHousesRepository.createDrafts([...drafts.values()], viewer.employeeId, db)).count : null
    return { items, fileProblems, saved, totalAmount, ready }
  }

  if (!input.save) return plan(prisma)
  return prisma.$transaction(async (tx) => {
    await guestHousesRepository.lockSources(tx)
    return plan(tx)
  }, { timeout: 30_000 })
}

export function releaseMany(viewer: CurrentUser, { charges }: ReleaseManyInput) {
  return prisma.$transaction(async (tx) => {
    await guestHousesRepository.lockSources(tx)
    for (const { id, expectedUpdatedAt } of charges) {
      const charge = await chargeToChange(viewer, id, expectedUpdatedAt, tx)
      if (charge.releasedAt) throw conflict('Only drafts can be released in a batch')
      if (!charge.company.isIndiaPayroll) throw conflict('Guest-house deductions require an India payroll company')
    }
    const component = await deductionComponent()
    for (const { id } of charges) await guestHousesRepository.setReleased(id, component.id, viewer.employeeId, tx)
    return { released: charges.length }
  })
}

export async function setReleased(viewer: CurrentUser, { id, expectedUpdatedAt, release }: { id: number; expectedUpdatedAt: Date; release: boolean }) {
  return prisma.$transaction(async (tx) => {
    await guestHousesRepository.lockSources(tx)
    const charge = await chargeToChange(viewer, id, expectedUpdatedAt, tx)
    if (Boolean(charge.releasedAt) === release) return { id }
    if (release && !charge.company.isIndiaPayroll) throw conflict('Guest-house deductions require an India payroll company')
    const component = release ? await deductionComponent() : null
    return guestHousesRepository.setReleased(id, component?.id ?? null, viewer.employeeId, tx)
  })
}

export async function discard(viewer: CurrentUser, { id, expectedUpdatedAt }: { id: number; expectedUpdatedAt: Date }) {
  return prisma.$transaction(async (tx) => {
    await guestHousesRepository.lockSources(tx)
    const charge = await chargeToChange(viewer, id, expectedUpdatedAt, tx)
    if (charge.releasedAt) throw conflict('Withdraw the release before removing this charge')
    return guestHousesRepository.remove(id, tx)
  })
}

type Component = NonNullable<Awaited<ReturnType<typeof guestHousesRepository.listPayables>>[number]['salaryComponent']>
const validComponent = (component: Component) =>
  component.isActive && component.kind === 'DEDUCTION' && component.enteredMonthly && !component.statutoryRole && !component.loanRole && !component.settlementRole

async function deductionComponent() {
  const component = (await salaryComponentsService.listSalaryComponents()).find((item) => item.code === DEDUCTION_CODE)
  if (!component || !validComponent(component)) {
    throw conflict('Set up an active monthly deduction component with code GUEST_HOUSE_DEDUCTION before releasing or calculating guest-house charges')
  }
  return component
}

export const lockSources = guestHousesRepository.lockSources
export const componentsForPerson = guestHousesRepository.componentsForPerson

export const listReleasedComponents = guestHousesRepository.listReleasedComponents

// Called under the guest-house source lock and the whole-company regular run's lock.
export async function takeDeductions(companyId: number, members: { id: number; employeeId: number }[], until: Date, actorId: ActorId, db: DbClient) {
  if (!members.length) return []
  const charges = await guestHousesRepository.listPayables(companyId, members.map((member) => member.employeeId), members.map((member) => member.id), until, db)
  if (!charges.length) return []
  const memberByEmployee = new Map(members.map((member) => [member.employeeId, member.id]))
  const totals = new Map<string, { personId: number; salaryComponentId: number; paise: number; unreserved: number[] }>()
  for (const charge of charges) {
    const component = charge.salaryComponent
    if (!component || !validComponent(component)) throw conflict('Restore the active monthly deduction component linked to the released guest-house charge')
    const personId = memberByEmployee.get(charge.employeeId)!
    const key = `${personId}:${component.id}`
    const group = totals.get(key) ?? { personId, salaryComponentId: component.id, paise: 0, unreserved: [] }
    group.paise += toPaise(charge.amount.toNumber())
    if (charge.payrollRunEmployeeId === null) group.unreserved.push(charge.id)
    totals.set(key, group)
  }
  const results = []
  for (const { personId, salaryComponentId, paise, unreserved } of totals.values()) {
    if (unreserved.length && (await guestHousesRepository.reserve(unreserved, personId, actorId, db)).count !== unreserved.length) {
      throw conflict('Guest-house charges changed during payroll. Work out pay again.')
    }
    results.push({ personId, salaryComponentId, amount: fromPaise(paise) })
  }
  return results
}

// A person whose whole salary is held back leaves the draft run (the user, 2026-12-31): what the run had taken for them is free
// again, for the run that pays them later. Under the same source lock as takeDeductions.
export const releaseFor = guestHousesRepository.release

// Of these people, who has a released charge payroll has not deducted (paid outside HRMS, 2026-12-31) - the payroll service
// chose them
export async function notDeductedFor(employeeIds: number[]) {
  return new Set((await guestHousesRepository.notDeducted(employeeIds)).map((r) => r.employeeId))
}
