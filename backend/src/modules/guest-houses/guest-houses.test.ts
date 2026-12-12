import { Prisma, SYSTEM_ACTOR, type DbClient } from '#core/db/prisma'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as repository from './guest-houses.repository.js'
import { takeDeductions } from './guest-houses.service.js'
import { saveInput } from './guest-houses.schema.js'

const date = (value: string) => new Date(`${value}T00:00:00Z`)
const booking = { employeeCode: ' test010 ', bookingReference: ' bill-123 ', checkIn: date('2026-02-01'), checkOut: date('2026-02-02'), amount: 2500.25 }

describe('guest-house charge intake', () => {
  it('normalises booking codes and preserves the approved amount to the paisa', () => {
    expect(saveInput.parse(booking)).toMatchObject({ employeeCode: 'TEST010', bookingReference: 'BILL-123', amount: 2500.25 })
  })

  it('refuses inconsistent stay dates and sub-paisa or nonpositive deductions', () => {
    expect(saveInput.safeParse({ ...booking, checkOut: date('2026-01-31') }).success).toBe(false)
    expect(saveInput.safeParse({ ...booking, amount: 1.005 }).success).toBe(false)
    expect(saveInput.safeParse({ ...booking, amount: 0 }).success).toBe(false)
  })
})


describe('guest-house payroll reservation', () => {
  afterEach(() => vi.restoreAllMocks())
  const db = {} as DbClient
  const component = { id: 7, code: 'GUEST_HOUSE_DEDUCTION', kind: 'DEDUCTION' as const, isActive: true, enteredMonthly: true, statutoryRole: null, loanRole: null, settlementRole: null }
  const member = { id: 10, employeeId: 1 }
  const charge = { id: 11, employeeId: member.employeeId, amount: new Prisma.Decimal('2500.25'), payrollRunEmployeeId: null, salaryComponent: component }

  it('aggregates new and previously reserved charges and only reserves new rows', async () => {
    const lastDay = date('2026-02-28')
    const read = vi.spyOn(repository, 'listPayables').mockResolvedValue([
      charge,
      { ...charge, id: 12, amount: new Prisma.Decimal('200.10'), payrollRunEmployeeId: member.id },
    ])
    const reserve = vi.spyOn(repository, 'reserve').mockResolvedValue({ count: 1 })

    await expect(takeDeductions(3, [member], lastDay, SYSTEM_ACTOR, db)).resolves.toEqual([
      { personId: member.id, salaryComponentId: component.id, amount: 2700.35 },
    ])
    expect(read).toHaveBeenCalledWith(3, [member.employeeId], [member.id], lastDay, db)
    expect(reserve).toHaveBeenCalledExactlyOnceWith([charge.id], member.id, SYSTEM_ACTOR, db)
  })

  it('refuses a reservation that changed before it could be written', async () => {
    vi.spyOn(repository, 'listPayables').mockResolvedValue([charge])
    vi.spyOn(repository, 'reserve').mockResolvedValue({ count: 0 })
    await expect(takeDeductions(3, [member], date('2026-02-28'), SYSTEM_ACTOR, db)).rejects.toMatchObject({ code: 'CONFLICT' })
  })
})
