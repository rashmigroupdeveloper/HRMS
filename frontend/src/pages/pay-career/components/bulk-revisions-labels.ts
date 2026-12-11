import type { Tone } from '@/components/Pill'

export const BULK_REVISION_TITLE = 'Bulk increments from Excel'
export const BULK_REVISION_NOTE = 'Upload an Excel breakup to raise salary revision requests through each company approval chain.'

export type BulkUse =
  | 'EMPLOYEE_CODE'
  | 'EMPLOYEE_NAME'
  | 'EFFECTIVE_FROM'
  | 'REASON'
  | 'ANNUAL_VARIABLE'
  | 'MONTHLY_TOTAL'
  | 'ANNUAL_FIXED_CTC'
  | 'IGNORE'

export const BULK_USE: Record<BulkUse, string> = {
  EMPLOYEE_CODE: 'Employee code (required)',
  EMPLOYEE_NAME: 'Employee name (optional)',
  EFFECTIVE_FROM: 'Effective from date (optional)',
  REASON: 'Reason (optional)',
  ANNUAL_VARIABLE: 'Annual variable / perf. pay (optional)',
  MONTHLY_TOTAL: 'Monthly breakup total',
  ANNUAL_FIXED_CTC: 'Annual fixed CTC',
  IGNORE: 'Not used',
}

export const BULK_RESULT_TILES = ['Rows in sheet', 'Ready to submit', 'Left out', 'To correct'] as const

export const BULK_ITEM_HEADS = ['Row', 'Employee', 'Effective', 'What happens', 'Why'] as const
export const BULK_ITEM_WIDTHS = ['56px', '175px', '96px', '132px', '1fr'] as const

export const BULK_OUTCOME: Record<'READY' | 'SAME' | 'SKIPPED' | 'PROBLEM', [string, Tone]> = {
  READY: ['Ready to submit', 'positive'],
  SAME: ['Unchanged', 'neutral'],
  SKIPPED: ['Left out', 'neutral'],
  PROBLEM: ['To correct', 'negative'],
}
