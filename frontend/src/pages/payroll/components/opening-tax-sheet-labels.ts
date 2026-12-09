import type { Tone } from '@/components/Pill'

// Opening tax figures from a sheet (the cut-over, 2026-12-09) - the texts of the drawer, shared with its skeleton. The
// uses and the outcomes follow the backend's SHEET_USES (tax-openings.schema.ts) / SHEET_OUTCOME (tax-openings.service.ts) -
// change both together.
export const TAX_SHEET_TITLE = 'Opening tax figures from a sheet'
export const TAX_SHEET_NOTE =
  'Load everyone’s taxable income and income tax deducted so far in the tax year from the old payroll’s sheet, in one go. Nothing is saved until every row is checked.'

export const TAX_SHEET_USE = {
  EMPLOYEE_CODE: 'Employee number',
  EMPLOYEE_NAME: 'Employee name',
  TAXABLE_INCOME: 'Taxable income so far',
  TAX_DEDUCTED: 'Income tax deducted so far',
  IGNORE: 'Not used',
} as const
export type TaxSheetUse = keyof typeof TAX_SHEET_USE
export const TAX_SHEET_USE_HELP =
  'Say what each column with values is. The sheet needs the employee number, the taxable income so far and the income tax deducted so far - each once. The name confirms a number the sheet writes without its leading zeros. An amount with paise is rounded to the rupee.'
export const REPLACE_LABEL = 'Replace existing figures'
export const REPLACE_HINT = 'People who already have opening figures for this tax year are left alone unless this is ticked.'

// the count tiles, in the order shown: ready, replaces, same, skipped, problems
export const TAX_SHEET_TILES = ['Will be loaded', 'Will replace', 'Already there', 'Left out', 'To correct'] as const
export const TAX_SHEET_ITEM_HEADS = ['Row', 'Employee', 'What happens', 'Why'] as const
export const TAX_SHEET_ITEM_WIDTHS = ['8%', '23%', '31%', '38%'] as const

export const TAX_SHEET_OUTCOME: Record<'READY' | 'REPLACES' | 'SAME' | 'SKIPPED' | 'PROBLEM', readonly [string, Tone]> = {
  READY: ['Will be loaded', 'positive'],
  REPLACES: ['Will replace the figures there', 'gold'],
  SAME: ['Already there', 'neutral'],
  SKIPPED: ['Left out', 'neutral'],
  PROBLEM: ['To correct', 'negative'],
}
