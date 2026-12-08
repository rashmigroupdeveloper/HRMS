import { describe, expect, it } from 'vitest'
import { differencesOf, suggestUse, type Figure } from './comparison.service.js'

// The register comparison: the pure rules - made-up figures and headings

const money = (key: string, register: number | null, run: number | null): Figure => ({ key, label: key, unit: 'MONEY', register, run })
const days = (key: string, register: number | null, run: number | null): Figure => ({ key, label: key, unit: 'DAYS', register, run })

describe('differencesOf', () => {
  it('money differs beyond the tolerance only - to the paisa when there is none; the difference is the run less the register', () => {
    const figures = [money('Basic', 3_000_000, 3_000_000), money('HRA', 2_000_000, 2_000_100), money('Net', 4_640_000, 4_630_000)]
    expect(differencesOf(figures, 0).map((d) => [d.key, d.difference])).toEqual([['HRA', 100], ['Net', -10_000]])
    expect(differencesOf(figures, 100).map((d) => d.key)).toEqual(['Net'])
    expect(differencesOf(figures, 10_000)).toEqual([])
  })
  it('days differ at all, whatever the tolerance', () => {
    expect(differencesOf([days('Paid days', 26, 25.5), days('Unpaid days', 0, 0)], 1_000_000).map((d) => [d.key, d.difference])).toEqual([['Paid days', -0.5]])
  })
  it('a figure the register does not give is not compared; one the run has not worked out is a difference of its own', () => {
    expect(differencesOf([money('Bonus', null, 50_000), days('Paid days', null, 30)], 0)).toEqual([])
    expect(differencesOf([money('Net', 4_000_000, null)], 1_000_000_000)).toEqual([{ key: 'Net', label: 'Net', unit: 'MONEY', register: 4_000_000, run: null, difference: null }])
  })
})

describe('suggestUse', () => {
  const components = [{ id: 1, name: 'Basic' }, { id: 2, name: 'Employee PF' }]
  const numbers = { filled: 10, numeric: 10 }
  const text = { filled: 10, numeric: 0 }
  it('the number and the name by their headings; a component only by exactly its name', () => {
    expect(suggestUse('EMPLOYEENO', text, components)).toEqual({ use: 'EMPLOYEE_CODE' })
    expect(suggestUse('Employee Code', numbers, components)).toEqual({ use: 'EMPLOYEE_CODE' })
    expect(suggestUse('NAME', text, components)).toEqual({ use: 'EMPLOYEE_NAME' })
    expect(suggestUse('BASIC', numbers, components)).toEqual({ use: 'COMPONENT', salaryComponentId: 1 })
    // "PF" is not the name of the component: HR says which one it is
    expect(suggestUse('PF', numbers, components)).toBeNull()
  })
  it('the days and the totals by the plain words registers use; text and empty columns are not used', () => {
    expect(suggestUse('PAID DAYS', numbers, components)).toEqual({ use: 'PAID_DAYS' })
    expect(suggestUse('LOP', numbers, components)).toEqual({ use: 'UNPAID_DAYS' })
    expect(suggestUse('GROSS', numbers, components)).toEqual({ use: 'GROSS' })
    expect(suggestUse('TOTAL DEDUCTIONS', numbers, components)).toEqual({ use: 'TOTAL_DEDUCTIONS' })
    expect(suggestUse('NET PAY', numbers, components)).toEqual({ use: 'NET_PAY' })
    expect(suggestUse('DEPARTMENT', text, components)).toEqual({ use: 'IGNORE' })
    expect(suggestUse('Remarks', { filled: 0, numeric: 0 }, components)).toEqual({ use: 'IGNORE' })
    expect(suggestUse('S. No.', numbers, components)).toBeNull()
  })
})
