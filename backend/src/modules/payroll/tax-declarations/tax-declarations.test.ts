import { describe, expect, it } from 'vitest'
import { checkRents, choiceOf, correctable, declarable } from './tax-declarations.service.js'

// The pure rules of the tax year, part 1 (the user, 2026-12-04): when the regime may be chosen, which tax years can be
// declared for, and the rent rows of a year. Made-up dates.

const d = (text: string) => new Date(`${text}T00:00:00Z`)
const YEAR = d('2090-04-01')
const PERIOD = { regimeChoiceFrom: d('2090-04-01'), regimeChoiceTo: d('2090-04-20'), joinerChoiceDays: 10 }

describe('choosing the regime', () => {
  it('only inside the period HR opened; no period = closed', () => {
    expect(choiceOf(null, YEAR, d('2080-01-01'), d('2090-04-05'))).toEqual({ open: false, from: null, to: null, asJoiner: false })
    expect(choiceOf(PERIOD, YEAR, d('2080-01-01'), d('2090-04-01'))).toMatchObject({ open: true, asJoiner: false })
    expect(choiceOf(PERIOD, YEAR, d('2080-01-01'), d('2090-04-20'))).toMatchObject({ open: true, to: d('2090-04-20') })
    expect(choiceOf(PERIOD, YEAR, d('2080-01-01'), d('2090-04-21'))).toEqual({ open: false, from: d('2090-04-01'), to: d('2090-04-20'), asJoiner: false })
    expect(choiceOf(PERIOD, YEAR, d('2080-01-01'), d('2090-03-31'))).toMatchObject({ open: false })
  })
  it('someone who joins in the tax year may choose for some days from the joining day, even after the period', () => {
    const joined = d('2090-09-10')
    expect(choiceOf(PERIOD, YEAR, joined, d('2090-09-10'))).toEqual({ open: true, from: joined, to: d('2090-09-20'), asJoiner: true })
    expect(choiceOf(PERIOD, YEAR, joined, d('2090-09-20'))).toMatchObject({ open: true, asJoiner: true })
    expect(choiceOf(PERIOD, YEAR, joined, d('2090-09-21'))).toMatchObject({ open: false })
    // not for someone who joined in an earlier tax year, nor with no days given
    expect(choiceOf(PERIOD, YEAR, d('2090-03-28'), d('2090-04-25'))).toMatchObject({ open: false })
    expect(choiceOf({ ...PERIOD, joinerChoiceDays: 0 }, YEAR, joined, d('2090-09-11'))).toMatchObject({ open: false })
    expect(choiceOf({ ...PERIOD, joinerChoiceDays: 0 }, YEAR, joined, d('2090-09-10'))).toMatchObject({ open: true, asJoiner: true })
  })
})

describe('what can be declared', () => {
  it('for the tax year a day is in, or the next one', () => {
    expect(declarable(d('2090-04-01'), d('2090-12-04'))).toBe(true)
    expect(declarable(d('2091-04-01'), d('2090-12-04'))).toBe(true)
    expect(declarable(d('2089-04-01'), d('2090-12-04'))).toBe(false)
    expect(declarable(d('2092-04-01'), d('2090-12-04'))).toBe(false)
    // in March the current tax year is still the one that started last April
    expect(declarable(d('2090-04-01'), d('2091-03-31'))).toBe(true)
    expect(declarable(d('2090-04-01'), d('2091-04-01'))).toBe(false)
  })
  it('HR may still correct the tax year just ended (its March pay is worked out in April) - nothing older', () => {
    expect(correctable(d('2090-04-01'), d('2091-04-05'))).toBe(true)
    expect(correctable(d('2091-04-01'), d('2091-04-05'))).toBe(true)
    expect(correctable(d('2092-04-01'), d('2091-04-05'))).toBe(true)
    expect(correctable(d('2089-04-01'), d('2091-04-05'))).toBe(false)
    expect(correctable(d('2093-04-01'), d('2091-04-05'))).toBe(false)
  })
  it('rent: whole months inside the tax year, one rent a month - and the rent of the year', () => {
    const row = (fromMonth: string, toMonth: string, monthlyRent: number) => ({ fromMonth: d(fromMonth), toMonth: d(toMonth), monthlyRent })
    expect(checkRents([], YEAR)).toBe(0)
    expect(checkRents([row('2090-04-01', '2091-03-01', 10000)], YEAR)).toBe(120000)
    // moved house in October: 6 months at 8,000, 6 at 12,000
    expect(checkRents([row('2090-10-01', '2091-03-01', 12000), row('2090-04-01', '2090-09-01', 8000)], YEAR)).toBe(120000)
    expect(() => checkRents([row('2090-04-01', '2090-09-01', 8000), row('2090-09-01', '2091-03-01', 12000)], YEAR)).toThrow('same month')
    expect(() => checkRents([row('2090-03-01', '2090-09-01', 8000)], YEAR)).toThrow('inside the tax year')
    expect(() => checkRents([row('2090-10-01', '2091-04-01', 8000)], YEAR)).toThrow('inside the tax year')
  })
})
