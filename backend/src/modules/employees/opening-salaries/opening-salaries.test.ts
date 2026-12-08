import { describe, expect, it } from 'vitest'
import { suggestUse } from './opening-salaries.service.js'

// Opening salaries at the cut-over: what a column probably is (the rules of numbers, names and amounts: shared/utils/sheets.test.ts)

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
