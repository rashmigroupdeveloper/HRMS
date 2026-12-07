import type { Tone } from '@/components/Pill'

// Opening salaries at the cut-over (2026-12-08) - the texts of the drawer, shared with its skeletons. The uses and the
// outcomes follow the backend's (opening-salaries.schema.ts COLUMN_USES, opening-salaries.service.ts OUTCOME_NAME) -
// change both together.
export const OPENING_TITLE = 'Opening salaries'
export const OPENING_NOTE =
  'Load everyone’s current salary once from HR’s own salary sheet - no approval per person. Someone who already has a salary is never changed here; every later change goes through a job change request.'

export const USE = {
  EMPLOYEE_CODE: 'Employee number',
  EMPLOYEE_NAME: 'Employee name',
  MONTHLY_TOTAL: 'The sheet’s monthly total',
  ANNUAL_FIXED_CTC: 'The sheet’s annual fixed CTC',
  ANNUAL_VARIABLE: 'Annual variable pay',
  IGNORE: 'Not used',
} as const
export type PlainUse = keyof typeof USE
export const USE_HELP =
  'Say what each column with values is. A salary component column is that component’s monthly amount. Point at the sheet’s own total (monthly, or the annual fixed CTC) - each row is compared with it, so a column left out by mistake shows. The name confirms a number the sheet writes without its leading zeros.'

export const COLUMN_HEADS = ['Column in the sheet', 'Rows with a value', 'What it is'] as const
export const COLUMN_WIDTHS = ['42%', '18%', '40%'] as const

export const RESULT_TILES = ['Rows', 'To load', 'Left out', 'To correct'] as const
export const ITEM_HEADS = ['Row', 'Employee', 'What happens', 'Why'] as const
export const ITEM_WIDTHS = ['9%', '26%', '20%', '45%'] as const

export const OUTCOME: Record<'READY' | 'REPLACES' | 'SAME' | 'SKIPPED' | 'PROBLEM', readonly [string, Tone]> = {
  READY: ['Will be loaded', 'positive'],
  REPLACES: ['Replaces the earlier one', 'gold'],
  SAME: ['Already loaded', 'neutral'],
  SKIPPED: ['Left out', 'neutral'],
  PROBLEM: ['To correct', 'negative'],
}
