// Texts shared by the loans pages and their skeletons (payroll stage 7, 2026-12-02) - change both together.
// The enums follow the backend's LoanMethod / LoanStatus / LoanDisbursalMode / LoanRecoveryKind.
export const LOANS_TITLE = 'Loans & advances'
export const MY_LOANS_NOTE = 'Ask for a loan or a salary advance. Once approved it is paid out with your salary or by bank transfer; the instalments are then taken from your pay each month.'
export const LOANS_NOTE = 'Approved loans are paid out with salary or outside payroll; the pay run takes each month’s instalment. A leaver’s balance is taken by the final settlement.'
export const LOAN_TABS = [{ value: 'loans', label: 'Loans' }, { value: 'types', label: 'Loan types' }] as const
export const METHOD = {
  REDUCING_BALANCE: 'Loan - interest on the reducing balance',
  FLAT: 'Loan - flat interest',
  NO_INTEREST: 'Loan - no interest',
  SALARY_ADVANCE: 'Salary advance',
  TRAVEL_ADVANCE: 'Travel advance',
} as const
export const STATUS = {
  REQUESTED: ['Waiting for approval', 'gold'],
  APPROVED: ['Approved - to pay out', 'info'],
  ACTIVE: ['Running', 'positive'],
  CLOSED: ['Closed', 'neutral'],
  REJECTED: ['Rejected', 'negative'],
  CANCELLED: ['Cancelled', 'neutral'],
  WRITTEN_OFF: ['Written off', 'warning'],
} as const
export type StatusKey = keyof typeof STATUS
export const MODE = { WITH_SALARY: 'With salary (next pay run)', OUTSIDE_PAYROLL: 'Outside payroll (finance pays)' } as const
export const RECOVERY_KIND = { OPENING: 'Repaid before (brought over)', INSTALMENT: 'Instalment from pay', PREPAYMENT: 'Paid back early', SETTLEMENT: 'From the final settlement', WRITE_OFF: 'Written off' } as const
export const LOAN_COLUMNS = ['Employee', 'Loan', 'Amount', 'Instalment', 'Still owed', 'Status'] as const
export const LOAN_WIDTHS = ['24%', '22%', '13%', '13%', '13%', '15%'] as const
export const MY_LOAN_FACTS = ['Amount', 'Instalment', 'Repaid', 'Still owed'] as const
export const TYPE_COLUMNS = ['Loan type', 'Interest', 'Least service', 'Most instalments', 'Open at once', 'Instalment at most', 'Taken on', ''] as const
export const TYPE_WIDTHS = ['24%', '9%', '11%', '12%', '10%', '12%', '15%', '7%'] as const
export const TYPES_NOTE = 'Your lending policy, as settings: nothing here is assumed - a loan can only be asked for within these limits. Changing a type never changes a loan already given.'
export const LEDGER_TITLE = 'Repaid so far'
export const SCHEDULE_TITLE = 'Still to come'
export const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
