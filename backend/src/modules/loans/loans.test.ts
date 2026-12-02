import { describe, expect, it } from 'vitest'
import { benefitOf, instalmentOf, monthOf, refusalsOf, scheduleOf } from './loans.service.js'

// The loan rules (payroll stage 7, approved by the user 2026-12-02) - made-up amounts and rates

const month = (key: string) => new Date(`${key}-01T00:00:00Z`)

describe('instalments', () => {
  it('spreads a loan without interest evenly, the last instalment the smaller', () => {
    expect(instalmentOf('NO_INTEREST', 10000, 0, 3)).toBe(3334)
    const rows = scheduleOf({ method: 'NO_INTEREST', amount: 10000, interestRatePercent: 0, instalment: 3334 }, 10000, month('2030-01'))
    expect(rows.map((r) => [r.principal, r.interest, r.balance])).toEqual([[3334, 0, 6666], [3334, 0, 3332], [3332, 0, 0]])
  })
  it('a flat rate charges the whole amount for the whole term, the same interest every month', () => {
    // 12,000 at 10% for 12 months: 1,200 interest in all - 100 a month
    expect(instalmentOf('FLAT', 12000, 10, 12)).toBe(1100)
    const rows = scheduleOf({ method: 'FLAT', amount: 12000, interestRatePercent: 10, instalment: 1100 }, 12000, month('2030-01'))
    expect(rows).toHaveLength(12)
    expect(rows.every((r) => r.interest === 100 && r.principal === 1000)).toBe(true)
  })
  it('a reducing balance charges interest on what is still owed, and repays exactly the amount', () => {
    const instalment = instalmentOf('REDUCING_BALANCE', 100000, 12, 12)
    expect(instalment).toBe(8885)
    const rows = scheduleOf({ method: 'REDUCING_BALANCE', amount: 100000, interestRatePercent: 12, instalment }, 100000, month('2030-01'))
    expect(rows[0]).toMatchObject({ interest: 1000, principal: 7885 })
    expect(rows.reduce((sum, r) => sum + r.principal, 0)).toBe(100000)
    expect(rows.at(-1)!.balance).toBe(0)
    expect(rows[1]!.interest).toBeLessThan(rows[0]!.interest)
  })
  it('a paused month is skipped - the loan ends a month later', () => {
    const rows = scheduleOf({ method: 'SALARY_ADVANCE', amount: 6000, interestRatePercent: 0, instalment: 3000 }, 6000, month('2030-01'), [month('2030-02')])
    expect(rows.map((r) => r.payMonth)).toEqual([month('2030-01'), month('2030-03')])
  })
  it('one month takes never more than is owed', () => {
    expect(monthOf({ method: 'NO_INTEREST', amount: 10000, interestRatePercent: 0, instalment: 3334 }, 500)).toEqual({ principal: 500, interest: 0 })
  })
})

describe('eligibility and the taxable benefit', () => {
  const type = { minServiceMonths: 6, maxInstalments: 12, maxOpen: 1, maxInstalmentPercentOfGross: 30 }
  it('refuses by the type\'s settings, each with its reason', () => {
    expect(refusalsOf(type, { serviceMonths: 12, openOfType: 0, monthlyGross: 20000 }, { instalments: 10, instalment: 6000 })).toEqual([])
    expect(refusalsOf(type, { serviceMonths: 3, openOfType: 1, monthlyGross: 20000 }, { instalments: 24, instalment: 6001 })).toHaveLength(4)
    expect(refusalsOf(type, { serviceMonths: 12, openOfType: 0, monthlyGross: null }, { instalments: 10, instalment: 100 })).toHaveLength(1)
  })
  it('a cheap loan is a taxable benefit above the exemption limit: what is owed x the rate gap / 12', () => {
    expect(benefitOf(60000, 0, 12, 20000, 60000)).toBe(600)
    expect(benefitOf(60000, 6, 12, 20000, 60000)).toBe(300)
    // within the limit, or not cheaper than the benchmark: none
    expect(benefitOf(15000, 0, 12, 20000, 20000)).toBe(0)
    expect(benefitOf(60000, 12, 12, 20000, 60000)).toBe(0)
  })
})
