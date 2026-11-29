import { describe, expect, it } from 'vitest'
import { differenceOf, salaryKey } from './arrears.service.js'

// Payroll stage 7, arrears: the difference of one month and what decides whether a month is worked out again - pure rules,
// made-up figures

const BASIC = 1
const HRA = 2
const PF = 3
const kindOf = (id: number): 'DEDUCTION' | 'EARNING' => (id === PF ? 'DEDUCTION' : 'EARNING')

describe('differenceOf', () => {
  it('only the components that differ; the earnings moved up - arrears', () => {
    const d = differenceOf(new Map([[BASIC, 15000], [HRA, 6000], [PF, 1800]]), new Map([[BASIC, 18000], [HRA, 6000], [PF, 1800]]), kindOf)
    expect(d).toEqual({ lines: [{ salaryComponentId: BASIC, was: 15000, now: 18000, amount: 3000 }], earnings: 3000, overpaid: false })
  })

  it('a component down while the month is up overall stays a line of its own; to the paisa', () => {
    const d = differenceOf(new Map([[BASIC, 15000], [HRA, 6000.5]]), new Map([[BASIC, 17000], [HRA, 5000.25]]), kindOf)
    expect(d.lines).toEqual([
      { salaryComponentId: BASIC, was: 15000, now: 17000, amount: 2000 },
      { salaryComponentId: HRA, was: 6000.5, now: 5000.25, amount: -1000.25 },
    ])
    expect(d).toMatchObject({ earnings: 999.75, overpaid: false })
  })

  it('lower overall is an overpayment; a component only on one side counts from nothing', () => {
    expect(differenceOf(new Map([[BASIC, 15000]]), new Map([[BASIC, 12000]]), kindOf)).toMatchObject({ earnings: -3000, overpaid: true })
    expect(differenceOf(new Map(), new Map([[BASIC, 500], [PF, 60]]), kindOf).lines).toEqual([
      { salaryComponentId: BASIC, was: 0, now: 500, amount: 500 },
      { salaryComponentId: PF, was: 0, now: 60, amount: 60 },
    ])
    expect(differenceOf(new Map([[BASIC, 100]]), new Map([[BASIC, 100]]), kindOf)).toEqual({ lines: [], earnings: 0, overpaid: false })
  })
})

describe('salaryKey', () => {
  const d = (iso: string) => new Date(`${iso}T00:00:00Z`)
  const segment = (amount: number, toDate = '2030-03-25') => ({ fromDate: d('2030-02-26'), toDate: d(toDate), annualCtc: 360000, currency: 'INR', lines: [{ salaryComponentId: HRA, monthlyAmount: 6000 }, { salaryComponentId: BASIC, monthlyAmount: amount }] })

  it('the same salary and dates match whatever the order of the lines; a changed amount or date does not', () => {
    const same = { ...segment(15000), lines: [...segment(15000).lines].reverse() }
    expect(salaryKey([segment(15000)])).toBe(salaryKey([same]))
    expect(salaryKey([segment(15000)])).not.toBe(salaryKey([segment(15000.5)]))
    expect(salaryKey([segment(15000)])).not.toBe(salaryKey([segment(15000, '2030-03-20')]))
  })
})
