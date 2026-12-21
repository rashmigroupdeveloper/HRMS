// The Salaries page (the user, 2026-12-19): everyone's salary (Salary · Details View) and the salary setup moved from
// Organization (Salary · Setup View). Shared by the page, its skeleton and the workspace search.

export type SalariesTab = 'list' | 'components' | 'structures'

// The tabs one may open, in order (the list needs Salary · Details; the components and structures Salary · Setup)
export function salariesTabs(list: boolean, setup: boolean): [SalariesTab, string][] {
  return [
    ...(list ? [['list', "Employees' salaries"] as [SalariesTab, string]] : []),
    ...(setup ? ([['components', 'Salary components'], ['structures', 'Salary structures']] as [SalariesTab, string][]) : []),
  ]
}

// The list's fixed columns, before one column per salary component (the list and its skeleton - change both together)
export const SALARY_LIST_HEADINGS = ['Employee', 'Company · plant · department', 'Salary from', 'Structure', 'Annual CTC', 'Monthly gross', 'Monthly CTC'] as const
// the first heading of an amount (right-aligned from here on)
export const FIRST_AMOUNT_HEADING = 4

export const STATUS_CHOICES = [
  { value: 'WORKING', label: 'Working' },
  { value: 'EXITED', label: 'Left' },
  { value: 'ALL', label: 'All' },
] as const

export const PAGE_SIZES = [50, 100] as const

// The two views of "Employees' salaries" (the user, 2026-12-19): one employee at a time as the profile's Salary tab
// (the default - one's own first), or everyone in a table
export const SALARY_VIEWS = [
  { value: 'one', label: 'One employee' },
  { value: 'table', label: 'Table' },
] as const
export type SalaryView = (typeof SALARY_VIEWS)[number]['value']
