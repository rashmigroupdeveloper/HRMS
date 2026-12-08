import type { Tone } from '@/components/Pill'

// The cut-over's register comparison (2026-12-08) - the texts of the pay run's Compare tab, shared with its skeleton.
// The uses and the statuses follow the backend's (comparison.schema.ts COMPARE_USES, comparison.service.ts STATUS_NAME)
// - change both together.
export const COMPARE_TITLE = 'Compare with the old payroll'
export const COMPARE_NOTE =
  'Upload the old system’s salary register of this month - one row per employee - say what each column is, and see where it differs from what this run worked out. Nothing is saved or changed.'
export const COMPARE_USE = {
  EMPLOYEE_CODE: 'Employee number',
  EMPLOYEE_NAME: 'Employee name',
  PAID_DAYS: 'Paid days',
  UNPAID_DAYS: 'Unpaid (loss of pay) days',
  GROSS: 'The register’s gross',
  TOTAL_DEDUCTIONS: 'The register’s total deductions',
  NET_PAY: 'The register’s net pay',
  IGNORE: 'Not used',
} as const
export type CompareUse = keyof typeof COMPARE_USE
export const COMPARE_HELP =
  'Say what each column with values is. A salary component column is what the register paid or deducted on it this month. The name confirms a number the register writes without its leading zeros.'
// the kinds of salary component, as the dropdown groups them
export const COMPONENT_GROUPS = { EARNING: 'Earnings', DEDUCTION: 'Deductions', EMPLOYER_CONTRIBUTION: 'Paid by the employer' } as const

export const COMPARE_TILES = ['Compared', 'The same', 'Differ', 'Only in the register', 'Only in the run', 'Rows to correct'] as const
export const MEASURE_HEADS = ['Figure', 'In the register', 'In this run', 'Difference', 'People who differ'] as const
export const MEASURE_WIDTHS = ['32%', '18%', '18%', '17%', '15%'] as const
export const PEOPLE_HEADS = ['Row', 'Employee', 'Where it stands', 'What differs'] as const
export const PEOPLE_WIDTHS = ['8%', '26%', '18%', '48%'] as const

export const COMPARE_STATUS: Record<'DIFFERENT' | 'NOT_IN_RUN' | 'NOT_IN_REGISTER' | 'TO_CORRECT' | 'SAME', readonly [string, Tone]> = {
  DIFFERENT: ['Differs', 'warning'],
  NOT_IN_RUN: ['Only in the register', 'neutral'],
  NOT_IN_REGISTER: ['Only in the run', 'neutral'],
  TO_CORRECT: ['To correct', 'negative'],
  // (the people who are the same are counted, never listed)
  SAME: ['The same', 'positive'],
}
