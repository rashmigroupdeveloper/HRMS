import { describe, expect, it } from 'vitest'
import { amountOf, codeKey, daysOf, numberMatcher, plainHeading, sameName } from './sheets.js'

// Reading a sheet somebody else made: the pure rules - made-up codes, names, headings and amounts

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

describe('amountOf, signed', () => {
  it('a register writes some deductions with a minus sign: read as they are when asked for', () => {
    expect(amountOf(-1800, true)).toEqual({ paise: -180000 })
    expect(amountOf('-1,800.50', true)).toEqual({ paise: -180050 })
    expect(amountOf(-1800)).toMatchObject({ problem: expect.stringContaining('below zero') })
  })
})

describe('daysOf', () => {
  it('a number of days up to 31, halves too; empty is nothing given', () => {
    expect(daysOf(26)).toEqual({ days: 26 })
    expect(daysOf('25.5')).toEqual({ days: 25.5 })
    expect(daysOf(null)).toEqual({ days: null })
    expect(daysOf(40)).toMatchObject({ problem: expect.stringContaining('not a number of days') })
    expect(daysOf('all')).toMatchObject({ problem: expect.stringContaining('not a number of days') })
  })
})

describe('numberMatcher', () => {
  const people = [{ employeeCode: 'ZZQ012345' }, { employeeCode: 'ZZQ000077' }, { employeeCode: 'ZZR0077' }, { employeeCode: 'ZZR00077' }]
  const whom = numberMatcher(people, [{ employeeCode: 'OLD001', person: people[1]! }])
  it('as written first - also by another code of theirs - and never "by number" then', () => {
    expect(whom(' zzq012345 ')).toEqual({ found: people[0], byNumber: false })
    expect(whom('OLD001')).toEqual({ found: people[1], byNumber: false })
  })
  it('else by the same letters and number with the zeros apart, when exactly one person has it', () => {
    expect(whom('ZZQ12345')).toEqual({ found: people[0], byNumber: true })
    expect(whom('ZZQ-77')).toEqual({ found: people[1], byNumber: true })
    // two people share the letters and the number: nobody is chosen
    expect(whom('ZZR77')).toEqual({ found: null, several: true })
    expect(whom('ZZQ999')).toEqual({ found: null, several: false })
    expect(whom('12345')).toEqual({ found: null, several: false })
  })
})
