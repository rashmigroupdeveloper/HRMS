import { describe, expect, it } from 'vitest'
import { dueOn } from '../statutory/statutory.service.js'
import { quarterOf, schemeOf, standingOf } from './deposits.service.js'

// Payroll stage 6 slice 3: where a scheme's month stands, and when it is due - pure rules, made-up figures

const d = (iso: string) => new Date(`${iso}T00:00:00Z`)
const none = { count: 0, amount: 0 }

describe('standingOf', () => {
  const base = { due: 1000.5, deposited: 0, filedUnpaid: 0, leftOut: none, dueOn: d('2030-04-15'), lastPaidOn: null }

  it('nothing yet, filed but not paid, short - overdue after the due date', () => {
    expect(standingOf(base, d('2030-04-10'))).toMatchObject({ state: 'NOT_DEPOSITED', daysOverdue: 0, difference: 1000.5 })
    expect(standingOf({ ...base, filedUnpaid: 1000.5 }, d('2030-04-18'))).toMatchObject({ state: 'FILED_NOT_PAID', daysOverdue: 3 })
    expect(standingOf({ ...base, deposited: 600 }, d('2030-04-18'))).toMatchObject({ state: 'SHORT', difference: 400.5 })
  })

  it('compared to the paisa; late when paid after the due date', () => {
    expect(standingOf({ ...base, deposited: 1000.5, lastPaidOn: d('2030-04-14') }, d('2030-05-01'))).toMatchObject({ state: 'DEPOSITED', daysOverdue: 0, daysLate: 0 })
    expect(standingOf({ ...base, deposited: 1000.5, lastPaidOn: d('2030-04-20') }, d('2030-05-01'))).toMatchObject({ state: 'DEPOSITED', daysLate: 5 })
    expect(standingOf({ ...base, deposited: 1000.51 }, d('2030-05-01'))).toMatchObject({ state: 'MORE_THAN_DUE', daysOverdue: 0 })
  })

  it('people left out are not expected yet, but the month is still owed', () => {
    const leftOut = { count: 1, amount: 200.5 }
    expect(standingOf({ ...base, deposited: 800, leftOut }, d('2030-04-20'))).toMatchObject({ state: 'PEOPLE_LEFT_OUT', difference: 0, daysOverdue: 5 })
    // no due date set: never overdue
    expect(standingOf({ ...base, dueOn: null }, d('2031-01-01'))).toMatchObject({ state: 'NOT_DEPOSITED', daysOverdue: 0 })
  })
})

describe('income tax (stage 7, the tax year part 3)', () => {
  it("a consultant's tax goes to the fees challan, everyone else's to the salary challan; the other amounts to their scheme", () => {
    expect(schemeOf('INCOME_TAX', false)).toBe('INCOME_TAX')
    expect(schemeOf('INCOME_TAX', true)).toBe('INCOME_TAX_FEES')
    expect([schemeOf('PF_EMPLOYEE', false), schemeOf('EPS', true), schemeOf('ESIC_EMPLOYER', false), schemeOf('PROFESSIONAL_TAX', false), schemeOf('LWF_EMPLOYEE', true)]).toEqual(['PF', 'PF', 'ESIC', 'PROFESSIONAL_TAX', 'LWF'])
  })
  it('a pay month with a due day of its own: March later than the other months', () => {
    const rows = [{ scheme: 'INCOME_TAX' as const, stateCode: null, effectiveFrom: d('2030-01-01'), day: 7, specialMonth: 3, specialDay: 30 }]
    expect(dueOn(rows, 'INCOME_TAX', null, d('2030-02-01'))).toEqual(d('2030-03-07'))
    expect(dueOn(rows, 'INCOME_TAX', null, d('2030-03-01'))).toEqual(d('2030-04-30'))
    expect(dueOn(rows, 'INCOME_TAX', null, d('2030-04-01'))).toEqual(d('2030-05-07'))
    // the consultants' challan has its own row - none here
    expect(dueOn(rows, 'INCOME_TAX_FEES', null, d('2030-03-01'))).toBeNull()
    // a special day past the next month's end means its last day (January's on the "31st" of February)
    expect(dueOn([{ ...rows[0]!, specialMonth: 1, specialDay: 31 }], 'INCOME_TAX', null, d('2030-01-01'))).toEqual(d('2030-02-28'))
  })
})

describe('quarterOf', () => {
  it('the pay months of a quarter of a tax year: April-June first, January-March of the next calendar year last', () => {
    expect(quarterOf(d('2030-04-01'), 1)).toEqual([d('2030-04-01'), d('2030-07-01')])
    expect(quarterOf(d('2030-04-01'), 3)).toEqual([d('2030-10-01'), d('2031-01-01')])
    expect(quarterOf(d('2030-04-01'), 4)).toEqual([d('2031-01-01'), d('2031-04-01')])
  })
})

describe('dueOn', () => {
  const by = { createdAt: d('2030-01-01'), createdById: 0 }
  const rows = [
    { ...by, scheme: 'PF' as const, stateCode: null, effectiveFrom: d('2030-01-01'), day: 15 },
    { ...by, scheme: 'PF' as const, stateCode: null, effectiveFrom: d('2030-06-01'), day: 10 },
    { ...by, scheme: 'PROFESSIONAL_TAX' as const, stateCode: 'ZA', effectiveFrom: d('2030-01-01'), day: 31 },
  ]

  it('the day of the month after the pay month, from the row in force on the pay month', () => {
    expect(dueOn(rows, 'PF', null, d('2030-03-01'))).toEqual(d('2030-04-15'))
    expect(dueOn(rows, 'PF', null, d('2030-06-01'))).toEqual(d('2030-07-10'))
    // December's pay: January of the next year
    expect(dueOn(rows, 'PF', null, d('2030-12-01'))).toEqual(d('2031-01-10'))
  })

  it("a day past the month's end is its last day; per State; none = null", () => {
    expect(dueOn(rows, 'PROFESSIONAL_TAX', 'ZA', d('2030-01-01'))).toEqual(d('2030-02-28'))
    expect(dueOn(rows, 'PROFESSIONAL_TAX', 'ZB', d('2030-01-01'))).toBeNull()
    expect(dueOn(rows, 'ESIC', null, d('2030-01-01'))).toBeNull()
    expect(dueOn(rows, 'PF', null, d('2029-12-01'))).toBeNull()
  })
})
