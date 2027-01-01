// Closing a company's pay month (2026-12-09) - the texts of the run page's Month close tab, shared with its skeleton
// (RunMonthCloseSkeleton) - change both together. The scheme and standing names come from deposits-labels.ts.
export const NEEDS_VIEW = 'Closing a month needs Payroll, Payroll payments and Statutory deposits - each at View for the whole company.'
export const NEEDS_EDIT = 'Closing needs Payroll, Payroll payments and Statutory deposits - each at Edit for the whole company.'
export const MONTH_NOTE = 'The company’s monthly run and its other runs of the month together. The month is closed once every run is approved, everyone is paid (or held on purpose) and every scheme is deposited.'

export const BLOCKERS_TITLE = 'What stops closing'
export const BOOKS_MATCH = 'The books match - the month can be closed.'
export const CLOSED_NOTE = 'Closed - held pay can still be released and paid, and a late deposit recorded.'

export const PAYMENTS_TITLE = 'Salary payments'
// the tiles, in this order (keys of the books' amounts and counts)
export const PAYMENT_TILES = [
  ['net', 'Net pay'],
  ['paid', 'Paid'],
  ['inBatch', 'In a batch'],
  ['held', 'Held'],
  ['owed', 'Still owed'],
] as const
export const PAYMENTS_LINK = 'Open salary payments'
export const PAYMENTS_RULE = 'Net pay = paid + in a batch + held + still owed'
export const NO_PAYMENTS = 'No run of this month is approved yet - nothing to pay.'
export const HELD_TITLE = 'Payments held'
export const HELD_COLUMNS = ['Employee', 'Amount', 'Why'] as const
export const HELD_SALARIES_COLUMNS = ['Employee', 'Why'] as const
export const HELD_SALARIES_TITLE = 'Whole salaries held back - not in the figures above'
export const MISMATCH_TITLE = 'Paid an amount other than the net pay'
export const MISMATCH_COLUMNS = ['Employee', 'Net pay', 'Paid'] as const

export const DEPOSITS_PANEL_TITLE = 'Statutory deposits'
export const DEPOSITS_LINK = 'Open statutory deposits'
export const DEPOSIT_LINE_COLUMNS = ['Scheme', 'Deducted', 'Deposited', 'Left out', 'Where it stands'] as const
export const DEPOSIT_LINE_WIDTHS = ['22%', '15%', '15%', '16%', '32%'] as const
export const NO_DEPOSITS = 'No statutory amounts this month.'
export const UNVERIFIED_NOTE = 'A run of this month is from before the line classifications - its deposits cannot be added up yet.'

export const CLOSE_TITLE = 'Month close'
export const CLOSE_LABEL = 'Close the month'
export const REOPEN_LABEL = 'Reopen'
export const HISTORY_TITLE = 'Closed so far'
export const NO_HISTORY = 'Not closed yet.'
