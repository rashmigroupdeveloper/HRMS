import { describe, expect, it } from 'vitest'
import { amountOf, codeKey, columnsOf, columnUseProblems, dayOf, daysOf, monthOf, numberMatcher, numberOf, plainHeading, sameName, wholeOf, whomRowsMean } from './sheets.js'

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

describe('columnsOf and columnUseProblems', () => {
  const grid = { headings: ['No', 'Name', 'Amount', ''], rows: [{ cells: ['A1', 'Asha', 10, null] }, { cells: ['A2', 'Ravi', '12', 'x'] }] }
  it('counts the values and the numbers of each column, naming a column without a heading', () => {
    expect(columnsOf(grid)).toEqual([
      { index: 0, heading: 'No', filled: 2, numeric: 0 },
      { index: 1, heading: 'Name', filled: 2, numeric: 0 },
      { index: 2, heading: 'Amount', filled: 2, numeric: 1 },
      { index: 3, heading: 'Column 4', filled: 1, numeric: 0 },
    ])
  })
  it('says what is wrong with the choice of columns - every column with values needs a use', () => {
    const rules = { once: ['CODE', 'AMOUNT'], atMostOnce: ['NAME'], names: { CODE: 'employee number', NAME: 'employee name', AMOUNT: 'amount', IGNORE: 'not used' } }
    expect(columnUseProblems(grid, [{ index: 0, use: 'CODE' }, { index: 1, use: 'NAME' }, { index: 2, use: 'AMOUNT' }, { index: 3, use: 'IGNORE' }], rules)).toEqual([])
    expect(columnUseProblems(grid, [{ index: 0, use: 'CODE' }, { index: 1, use: 'NAME' }, { index: 2, use: 'NAME' }], rules)).toEqual([
      'Choose exactly one column as the amount',
      'Only one column can be the employee name',
      '"Column 4" has values in 1 row and no use - say what it is, or "not used"',
    ])
    expect(columnUseProblems(grid, [{ index: 0, use: 'CODE' }, { index: 0, use: 'AMOUNT' }, { index: 9, use: 'IGNORE' }], rules).slice(0, 2)).toEqual(['A chosen column is not in this sheet - read the file again', 'A column is given two uses'])
  })
})

describe('wholeOf, numberOf, dayOf, monthOf', () => {
  const utc = (year: number, month: number, date = 1) => new Date(Date.UTC(year, month - 1, date))
  it('reads whole numbers and rates', () => {
    expect(wholeOf(24)).toEqual({ whole: 24 })
    expect(wholeOf(' 1,200 ')).toEqual({ whole: 1200 })
    expect(wholeOf(null)).toEqual({ whole: null })
    expect(wholeOf(2.5)).toHaveProperty('problem')
    expect(wholeOf('two')).toHaveProperty('problem')
    expect(numberOf(8.5)).toEqual({ number: 8.5 })
    expect(numberOf('8.5 %')).toEqual({ number: 8.5 })
    expect(numberOf(null)).toEqual({ number: null })
    expect(numberOf(-1)).toHaveProperty('problem')
  })
  it('reads a day only when it can be read one way', () => {
    expect(dayOf(utc(2026, 11, 30))).toEqual({ day: utc(2026, 11, 30) })
    expect(dayOf('2026-11-30')).toEqual({ day: utc(2026, 11, 30) })
    expect(dayOf('30-Nov-2026')).toEqual({ day: utc(2026, 11, 30) })
    expect(dayOf('30 November 2026')).toEqual({ day: utc(2026, 11, 30) })
    expect(dayOf(null)).toEqual({ day: null })
    // 5 June or 6 May? - never guessed
    expect(dayOf('05/06/2026')).toEqual({ problem: expect.stringContaining('can be read two ways') })
    expect(dayOf('31-Feb-2026')).toHaveProperty('problem')
    expect(dayOf(46356)).toHaveProperty('problem')
    expect(dayOf('soon')).toHaveProperty('problem')
  })
  it('reads a month as its first day', () => {
    expect(monthOf(utc(2026, 11, 17))).toEqual({ month: utc(2026, 11) })
    expect(monthOf('2026-11')).toEqual({ month: utc(2026, 11) })
    expect(monthOf('Nov 2026')).toEqual({ month: utc(2026, 11) })
    expect(monthOf('November-2026')).toEqual({ month: utc(2026, 11) })
    expect(monthOf(null)).toEqual({ month: null })
    expect(monthOf('Nov-26')).toHaveProperty('problem')
    expect(monthOf('13/2026')).toHaveProperty('problem')
  })
})

describe('whomRowsMean', () => {
  const people = [{ employeeCode: 'ZZQ012345', name: 'Asha Verma' }, { employeeCode: 'ZZQ000777', name: 'Ravi Kumar' }]
  const mean = (rows: { typed: string; name: string | null }[]) => whomRowsMean(rows, people, [], (p) => p.name)
  it('takes a number as written, or with its zeros apart only when the name agrees', () => {
    const { matches, needNames } = mean([{ typed: 'ZZQ012345', name: 'Someone' }, { typed: 'zzq777', name: 'RAVI KUMAR' }, { typed: 'ZZQ12345', name: 'Someone Else' }, { typed: '', name: 'Total' }, { typed: 'ZZQ999', name: 'Nobody' }])
    expect(needNames).toBe(0)
    expect(matches).toEqual([
      { person: people[0], byNumber: false },
      { person: people[1], byNumber: true },
      { person: null, why: 'OTHER_NAME', as: 'ZZQ012345', near: people[0] },
      { person: null, why: 'NO_NUMBER' },
      { person: null, why: 'NOBODY' },
    ])
  })
  it('counts the numbers found only with their zeros apart when the sheet has no name column', () => {
    expect(mean([{ typed: 'ZZQ777', name: null }, { typed: 'ZZQ012345', name: null }]).needNames).toBe(1)
  })
  it('reads someone the uploader may not see as nobody, whatever the row says', () => {
    const onlyRavi = (p: (typeof people)[number]) => p.name === 'Ravi Kumar'
    const { matches, needNames } = whomRowsMean([{ typed: 'ZZQ012345', name: 'Asha Verma' }, { typed: 'ZZQ12345', name: 'Someone Else' }, { typed: 'ZZQ12345', name: null }, { typed: 'ZZQ777', name: 'Ravi Kumar' }], people, [], (p) => p.name, onlyRavi)
    expect(needNames).toBe(0)
    expect(matches).toEqual([{ person: null, why: 'NOBODY' }, { person: null, why: 'NOBODY' }, { person: null, why: 'NOBODY' }, { person: people[1], byNumber: true }])
  })
})
