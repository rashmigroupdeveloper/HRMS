import type { Tone } from '@/components/Pill'

// The cut-over's register comparison (2026-12-08) - the texts of the pay run's Compare tab, shared with its skeleton.
// The uses and the statuses follow the backend's (comparison.schema.ts COMPARE_USES, comparison.service.ts STATUS_NAME)
// - change both together.
export const COMPARE_TITLE = 'Compare with the old payroll'
export const COMPARE_NOTE =
  'Upload the old system’s salary register of this month - one row per employee - say what each column is, and see where it differs from what this run worked out. Comparing saves nothing; keep the result to give each difference its reason and send it for sign-off.'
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
// (the same order as COMPARE_TILES)
const COMPARE_TONES = [undefined, 'positive', 'warning', undefined, undefined, 'negative'] as const
export const compareTiles = (n: readonly number[]) => COMPARE_TILES.map((label, i) => ({ label, value: (n[i] ?? 0).toLocaleString('en-IN'), tone: n[i] ? COMPARE_TONES[i] : undefined }))
export const MEASURE_HEADS = ['Figure', 'In the register', 'In this run', 'Difference', 'People who differ'] as const
export const MEASURE_WIDTHS = ['32%', '18%', '18%', '17%', '15%'] as const
export const PEOPLE_HEADS = ['Row', 'Employee', 'Where it stands', 'What differs'] as const
export const PEOPLE_WIDTHS = ['8%', '26%', '18%', '48%'] as const

// The kept comparison (2026-12-09) - shared with its skeleton. The states follow the backend's (comparison.service.ts
// stateOf) - change both together.
export const KEPT_TITLE = 'Kept comparison'
export const KEEP_LABEL = 'Keep this comparison'
export const KEEP_NOTE =
  'Keeping it saves the register file and every difference, so that each one can be given its reason and the comparison sent for sign-off. Keeping again replaces it; reasons stay on the differences that are still the same.'
export const KEPT_STATE: Record<'SAVED' | 'IN_APPROVAL' | 'SIGNED_OFF', readonly [string, Tone]> = {
  SAVED: ['Kept - to explain and send', 'neutral'],
  IN_APPROVAL: ['Waiting for sign-off', 'gold'],
  SIGNED_OFF: ['Signed off', 'positive'],
}
export const KEPT_OUTDATED = 'Outdated - pay was worked out again'
export const KEPT_FACT_LABELS = ['Register', 'Compared', 'Ignoring up to'] as const
export const KEPT_HEADS = ['Employee', 'What differs', 'In the register', 'In this run', 'Difference', 'Reason'] as const
// (the first column is the tick box; the register's row is under the name)
export const KEPT_WIDTHS = ['23%', '18%', '14%', '14%', '13%', '18%'] as const
export const isKeptAmount = (i: number) => i > 1 && i < 5
export const KEPT_FILTERS = { ALL: 'All', NO_REASON: 'Without a reason' } as const
export const SEND_SIGN_OFF = 'Send for sign-off'
export const GIVE_REASON = 'Give a reason'

export const COMPARE_STATUS: Record<'DIFFERENT' | 'NOT_IN_RUN' | 'NOT_IN_REGISTER' | 'TO_CORRECT' | 'SAME', readonly [string, Tone]> = {
  DIFFERENT: ['Differs', 'warning'],
  NOT_IN_RUN: ['Only in the register', 'neutral'],
  NOT_IN_REGISTER: ['Only in the run', 'neutral'],
  TO_CORRECT: ['To correct', 'negative'],
  // (the people who are the same are counted, never listed)
  SAME: ['The same', 'positive'],
}
