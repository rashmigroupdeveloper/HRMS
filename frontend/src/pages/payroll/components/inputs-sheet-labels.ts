import type { Tone } from '@/components/Pill'

// A pay run's monthly inputs from a sheet (2026-12-09) - the texts of the drawer, shared with its skeleton. The uses and
// the outcomes follow the backend's SHEET_USES (payroll/inputs/inputs.schema.ts) / SHEET_OUTCOME (inputs.service.ts) -
// change both together.
export const INPUTS_SHEET_TITLE = 'Monthly inputs from a sheet'
export const INPUTS_SHEET_NOTE = 'One row per employee, one column per component. A blank or 0 cell means nothing for that person.'

// the plain uses - a component column is chosen from the components list (the groups below)
export const INPUTS_SHEET_USE = {
  EMPLOYEE_CODE: 'Employee number',
  EMPLOYEE_NAME: 'Employee name',
  NOTE: 'Note of the row',
  IGNORE: 'Not used',
} as const
export type InputsSheetUse = keyof typeof INPUTS_SHEET_USE
export const INPUTS_SHEET_USE_HELP =
  'Say what each column with values is. The sheet needs the employee number and at least one component - a component column is that component’s amount for this month. The name confirms a number the sheet writes without its leading zeros. A note column takes the place of the note below for its row.'
// the groups of components in the column choices, by the component's kind
export const KIND_GROUPS = [
  { kind: 'EARNING', label: 'Earnings' },
  { kind: 'DEDUCTION', label: 'Deductions' },
  { kind: 'EMPLOYER_CONTRIBUTION', label: 'Employer contributions' },
] as const
export const KIND_NAME = { EARNING: 'Earning', DEDUCTION: 'Deduction', EMPLOYER_CONTRIBUTION: 'Employer contribution' } as const

export const NOTE_LABEL = 'Why these amounts are entered'
export const NOTE_HINT = 'Kept on each input, unless the sheet has a note column'
export const REPLACE_LABEL = 'Replace existing inputs of these components'
export const REPLACE_HINT =
  'Not ticked: the sheet’s amounts are added next to what is there. Ticked: for each person in the sheet, their inputs of these components are removed and the sheet’s put in their place - a blank cell removes what was there.'

// the count tiles, in the order shown: ready, replaces, same, skipped, problems
export const INPUTS_SHEET_TILES = ['Will be added', 'Will replace', 'Nothing to change', 'Left out', 'To correct'] as const
// what the rows to load add up to, per component - to tick against the sheet's own totals
export const TOTALS_CAPTION = 'What the sheet’s rows add up to, per component - tick them against the sheet’s own totals'
export const TOTAL_HEADS = ['Component', 'People', 'Total'] as const
export const TOTAL_WIDTHS = ['56%', '18%', '26%'] as const
export const INPUTS_SHEET_ITEM_HEADS = ['Row', 'Employee', 'What happens', 'Why'] as const
export const INPUTS_SHEET_ITEM_WIDTHS = ['8%', '23%', '27%', '42%'] as const

export const INPUTS_SHEET_OUTCOME: Record<'READY' | 'REPLACES' | 'SAME' | 'SKIPPED' | 'PROBLEM', readonly [string, Tone]> = {
  READY: ['Will be added', 'positive'],
  REPLACES: ['Will replace the inputs there', 'gold'],
  SAME: ['Nothing to change', 'neutral'],
  SKIPPED: ['Left out', 'neutral'],
  PROBLEM: ['To correct', 'negative'],
}
