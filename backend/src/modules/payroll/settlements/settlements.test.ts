import { describe, expect, it } from 'vitest'
import { noticeRecoveryOf, serviceLength } from './settlements.service.js'

// The settlement's pure rules (payroll stage 7, approved by the user 2026-11-29)

const day = (iso: string) => new Date(`${iso}T00:00:00Z`)

describe('serviceLength', () => {
  it('counts completed years, months and days, both days included', () => {
    expect(serviceLength(day('2020-04-01'), day('2026-03-31'))).toEqual({ years: 6, months: 0, days: 0 })
    expect(serviceLength(day('2020-04-01'), day('2026-04-15'))).toEqual({ years: 6, months: 0, days: 15 })
    // a month from 31 January completes on 28 February; 1 March included makes 2 more days
    expect(serviceLength(day('2021-01-31'), day('2021-03-01'))).toEqual({ years: 0, months: 1, days: 2 })
    expect(serviceLength(day('2024-06-10'), day('2024-06-10'))).toEqual({ years: 0, months: 0, days: 1 })
  })
})

describe('noticeRecoveryOf', () => {
  it('takes the notice recovery from what is paid other than gratuity, the rest owed', () => {
    // 30,000 earned of which 10,000 gratuity, 2,000 other deductions: 18,000 can be taken
    expect(noticeRecoveryOf(25000, 30000, 10000, 2000)).toEqual({ taken: 18000, owed: 7000 })
    expect(noticeRecoveryOf(5000.5, 30000, 10000, 2000)).toEqual({ taken: 5000.5, owed: 0 })
    // only gratuity to pay: nothing taken
    expect(noticeRecoveryOf(4000, 10000, 10000, 500)).toEqual({ taken: 0, owed: 4000 })
  })
})
