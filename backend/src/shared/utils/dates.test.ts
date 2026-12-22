import { describe, expect, it } from 'vitest'
import { periodEnd, periodLength } from './dates.js'

const d = (s: string) => new Date(`${s}T00:00:00Z`)

// A contract's length for its letter (the user, 2026-12-22): joining to contract end, both days included
describe('period length', () => {
  it('counts whole calendar months, then the days left', () => {
    expect(periodLength(d('2026-12-01'), d('2027-11-30'))).toEqual({ months: 12, days: 0 })
    expect(periodLength(d('2027-01-01'), d('2027-11-30'))).toEqual({ months: 11, days: 0 })
    expect(periodLength(d('2027-01-15'), d('2027-12-14'))).toEqual({ months: 11, days: 0 })
    expect(periodLength(d('2026-12-01'), d('2027-12-15'))).toEqual({ months: 12, days: 15 })
    expect(periodLength(d('2027-03-01'), d('2027-03-20'))).toEqual({ months: 0, days: 20 })
    expect(periodLength(d('2027-03-01'), d('2027-03-01'))).toEqual({ months: 0, days: 1 })
  })
  it('agrees with periodEnd, also at a month end', () => {
    expect(periodLength(d('2027-01-31'), periodEnd(d('2027-01-31'), 1))).toEqual({ months: 1, days: 0 })
    expect(periodLength(d('2027-08-31'), periodEnd(d('2027-08-31'), 6))).toEqual({ months: 6, days: 0 })
  })
  it('has none when the end is before the start', () => {
    expect(periodLength(d('2027-03-02'), d('2027-03-01'))).toBeNull()
  })
})
