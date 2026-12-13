// The static texts of Payroll › CTC statements (B3), shared by the page and its loading skeleton
// (components/skeletons/payroll/CtcStatementsSkeleton.tsx) - change both together.

export const CTC_TITLE = 'CTC statements'
export const CTC_NOTE = "The salary in force and what the tax year's approved pay runs paid (months with payslips released). Employees get an e-mail with a link - never the PDF."
export const ONE_TITLE = 'One employee'
export const COMPANY_TITLE = 'Whole company'
export const BATCHES_TITLE = 'Issued to the whole company'
export const BATCHES_EMPTY = 'No statements issued to the whole company yet.'
export const NOT_READY = '(not ready - add its header or stamp + signature on Letter templates)'

// the columns of an issue to the whole company, and the grid they sit on from tablet width up
export const BATCH_COLUMNS = ['Tax year', 'Letter date', 'Template', 'Asked', 'Status', 'Made'] as const
export const BATCH_GRID = 'md:grid-cols-[4.5rem_6.5rem_minmax(0,1fr)_minmax(0,13rem)_10rem_4rem]'
