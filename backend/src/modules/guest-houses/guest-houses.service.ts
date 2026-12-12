import { hasLevelAt, scopeOf } from '#core/auth/scope'
import { prisma, type ActorId, type DbClient } from '#core/db/prisma'
import type { CurrentUser } from '#core/rpc/procedures'
import { employeesService, jobHistoryService } from '#modules/employees'
import { salaryComponentsService } from '#modules/organization'
import { today } from '#shared/utils/dates'
import { fromPaise, toPaise } from '#shared/utils/money'
import { ORPCError } from '@orpc/server'
import * as guestHousesRepository from './guest-houses.repository.js'
import type { ListInput, SaveInput } from './guest-houses.schema.js'

export const DEDUCTION_CODE = 'GUEST_HOUSE_DEDUCTION'
const missing = () => new ORPCError('NOT_FOUND', { message: 'No guest-house charge or employee found in your scope' })
const conflict = (message: string) => new ORPCError('CONFLICT', { message })
const checkNotOwn = (viewer: CurrentUser, employeeId: number) => {
  if (viewer.employeeId === employeeId) throw new ORPCError('FORBIDDEN', { message: 'Ask another authorised operator to handle your own guest-house charge' })
}

export async function list(viewer: CurrentUser, input: ListInput) {
  const { items, total } = await guestHousesRepository.list(scopeOf(viewer, 'GUEST_HOUSE'), input)
  const person = await employeesService.lookupPeople(items.map((charge) => charge.releasedById))
  return {
    total,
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

export async function save(viewer: CurrentUser, input: SaveInput) {
  const { existing, employeeCode, ...booking } = input
  if (booking.checkOut > today()) throw new ORPCError('BAD_REQUEST', { message: 'Record the charge after the guest checks out' })
  return prisma.$transaction(async (tx) => {
    await guestHousesRepository.lockSources(tx)
    if (existing && (await chargeToChange(viewer, existing.id, existing.expectedUpdatedAt, tx)).releasedAt) {
      throw conflict('Withdraw the release before editing this charge')
    }
    const employee = await employeesService.findSummaryByCode(employeeCode, tx)
    const placement = employee && (await jobHistoryService.canteenPlacements([employee.id], booking.checkOut, tx))[0]
    if (!employee || !placement || !hasLevelAt(viewer, 'GUEST_HOUSE', placement, 'READ')) throw missing()
    if (!hasLevelAt(viewer, 'GUEST_HOUSE', placement, 'WRITE')) throw new ORPCError('FORBIDDEN')
    checkNotOwn(viewer, employee.id)
    const duplicate = await guestHousesRepository.findBooking(employee.id, booking.bookingReference, tx)
    if (duplicate && duplicate.id !== existing?.id) throw conflict('A guest-house charge already exists for this employee and booking reference')
    const { companyId, plantId, departmentId } = placement
    const data = { ...booking, companyId, plantId, departmentId, employeeId: employee.id }
    return existing
      ? guestHousesRepository.update(existing.id, data, viewer.employeeId, tx)
      : guestHousesRepository.create(data, viewer.employeeId, tx)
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
