import { describe, expect, it } from 'vitest'
import { amountOf, codeKey, plainHeading, sameName, suggestUse } from './opening-salaries.service.js'

// Opening salaries at the cut-over: the pure rules - made-up codes, headings and amounts

describe('codeKey', () => {
  it('the same letters and the same number give the same key, the leading zeros and punctuation apart', () => {
    expect(codeKey('ZZQ012345')).toBe('ZZQ:12345')
    expect(codeKey('zzq12345')).toBe('ZZQ:12345')
    expect(codeKey(' ZZQ-0012345 ')).toBe('ZZQ:12345')
    expect(codeKey('ZZQC012345')).toBe('ZZQC:12345')
    expect(codeKey('ZZQ000')).toBe('ZZQ:0')
  })
  it('a code that is not letters then a number has no key - it is matched only as written', () => {
    expect(codeKey('12345')).toBeNull()
    expect(codeKey('ZZ7K2Q01')).toBeNull()
    expect(codeKey('ZZQ')).toBeNull()
    expect(codeKey('')).toBeNull()
  })
})

describe('sameName', () => {
  it('the same words in any case, a middle name or initials left out, or the first and last words on record', () => {
    expect(sameName('ROHIT SEN', 'Rohit Sen')).toBe(true)
    expect(sameName('Rohit Sen', 'Rohit Kumar Sen')).toBe(true)
    expect(sameName('R. K. Sen', 'Rohit Kumar Sen')).toBe(true)
    expect(sameName('Rohit Kr Sen', 'Rohit Kumar Sen')).toBe(true)
  })
  it('another name, one shared word among several, or no name at all does not confirm', () => {
    expect(sameName('Priya Das', 'Rohit Sen')).toBe(false)
    expect(sameName('Rohit Das', 'Rohit Kumar Sen')).toBe(false)
    expect(sameName('', 'Rohit Sen')).toBe(false)
    expect(sameName('R K', 'Rohit Sen')).toBe(false)
  })
})

describe('plainHeading', () => {
  it("drops a sheet's '- Monthly' / '- Annually' ending, the case and the punctuation", () => {
    expect(plainHeading('MEDICAL ALLOWANCE - Monthly')).toBe('medical allowance')
    expect(plainHeading('Annual Fixed Gross - Annually')).toBe('annual fixed gross')
    expect(plainHeading('Employee No - ID')).toBe('employee no')
    expect(plainHeading('  H.R.A  ')).toBe('h r a')
  })
})

describe('amountOf', () => {
  it('an empty cell is nothing; a number or a typed amount is taken to the paisa', () => {
    expect(amountOf(null)).toEqual({ paise: 0 })
    expect(amountOf('-')).toEqual({ paise: 0 })
    expect(amountOf(48666.67)).toEqual({ paise: 4866667 })
    expect(amountOf('12,500.50')).toEqual({ paise: 1250050 })
    expect(amountOf('₹ 30,000')).toEqual({ paise: 3000000 })
  })
  it('never rounds: more than 2 decimals, text, a date or an amount below zero is a problem', () => {
    expect(amountOf(48666.666667)).toMatchObject({ problem: expect.stringContaining('2 decimals') })
    expect(amountOf('abc')).toMatchObject({ problem: expect.stringContaining('not an amount') })
    expect(amountOf(-10)).toMatchObject({ problem: expect.stringContaining('below zero') })
    expect(amountOf(new Date(0))).toMatchObject({ problem: expect.stringContaining('date') })
  })
})

describe('suggestUse', () => {
  const components = [{ id: 1, name: 'Basic' }, { id: 2, name: 'Medical Allowance' }]
  const numbers = { filled: 10, numeric: 10 }
  it('the employee number by its heading; a component only by exactly its name', () => {
    expect(suggestUse('Employee No - ID', { filled: 10, numeric: 0 }, components)).toEqual({ use: 'EMPLOYEE_CODE' })
    expect(suggestUse('Employee Name - Name', { filled: 10, numeric: 0 }, components)).toEqual({ use: 'EMPLOYEE_NAME' })
    expect(suggestUse('BASIC - Monthly', numbers, components)).toEqual({ use: 'COMPONENT', salaryComponentId: 1 })
    expect(suggestUse('MEDICAL ALLOWANCE - Monthly', numbers, components)).toEqual({ use: 'COMPONENT', salaryComponentId: 2 })
    // close is not enough - HR says what it is
    expect(suggestUse('MEDICAL - Monthly', numbers, components)).toBeNull()
    expect(suggestUse('Gross - Monthly', numbers, components)).toBeNull()
  })
  it('a column of text, or an empty one, is suggested as not used; a column of numbers never is', () => {
    expect(suggestUse('Designation', { filled: 10, numeric: 0 }, components)).toEqual({ use: 'IGNORE' })
    expect(suggestUse('Remarks', { filled: 0, numeric: 0 }, components)).toEqual({ use: 'IGNORE' })
    expect(suggestUse('S. No.', numbers, components)).toBeNull()
  })
})
