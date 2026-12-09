import type { Tone } from '@/components/Pill'

// Loans brought over from a sheet at the cut-over (2026-12-09) - the texts of the drawer, shared with its skeleton.
// The uses and the outcomes: follows the backend's LOAN_SHEET_USES / LOAN_SHEET_OUTCOME - change both together.
export const LOAN_SHEET_TITLE = 'Bring loans over from a sheet'
export const LOAN_SHEET_NOTE =
  'The old system’s running loans, one row per loan, all at once. Each starts here as it stands there: what was already repaid is kept on record, and what is still owed is taken from pay month by month. A loan already brought over is never brought over twice.'

export const USE = {
  EMPLOYEE_CODE: 'Employee number',
  EMPLOYEE_NAME: 'Employee name',
  REFERENCE: 'Loan’s reference in the old system',
  LOAN_TYPE: 'Loan type (by its name)',
  AMOUNT: 'Amount lent',
  INSTALMENTS: 'Number of instalments',
  INSTALMENT: 'Monthly instalment',
  INTEREST_RATE: 'Interest rate (% a year)',
  ALREADY_REPAID: 'Principal already repaid',
  REPAID_UP_TO: 'Repaid up to (day)',
  FIRST_RECOVERY_MONTH: 'First instalment taken here (month)',
  IGNORE: 'Not used',
} as const
export type LoanSheetUse = keyof typeof USE
export const USE_HELP =
  'Say what each column with values is. The sheet needs the employee number, the loan’s reference, the amount lent, the number of instalments, the monthly instalment and the principal already repaid. The reference tells a loan already brought over from a new one. The name confirms a number the sheet writes without its leading zeros.'

// typed once for the whole sheet, each only while the sheet has no column for it
export const WHOLE_SHEET_TITLE = 'For the whole sheet'
export const WHOLE_SHEET_NOTE = 'The sheet has no column for these, so they are the same for every loan in it.'
export const REASON_LABEL = 'Why these loans are brought over'
export const TYPE_LABEL = 'Loan type'
export const REPAID_UP_TO_LABEL = 'Repaid up to'
export const FIRST_MONTH_LABEL = 'First instalment taken here'

export const RESULT_TILES = ['Will be brought over', 'Already brought over', 'Left out', 'To correct'] as const
export const ITEM_HEADS = ['Row', 'Employee', 'Loan reference', 'What happens', 'Why'] as const
export const ITEM_WIDTHS = ['7%', '22%', '15%', '24%', '32%'] as const

export const OUTCOME: Record<'READY' | 'SAME' | 'SKIPPED' | 'PROBLEM', readonly [string, Tone]> = {
  READY: ['Will be brought over', 'positive'],
  SAME: ['Already brought over', 'neutral'],
  SKIPPED: ['Left out', 'neutral'],
  PROBLEM: ['To correct', 'negative'],
}
