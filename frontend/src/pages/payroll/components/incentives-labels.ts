export type IncentiveSource = 'SALARY' | 'PAYROLL'
export type IncentiveKind = 'ALL' | 'PERFORMANCE_PAY' | 'BONUS' | 'ALLOWANCES'
export type IncentiveStatusFilter = 'ALL_EVER' | 'ACTIVE_CURRENT'

export const KIND_LABELS: Record<IncentiveKind, string> = {
  ALL: 'All variable pay',
  PERFORMANCE_PAY: 'Perf. pay & incentives',
  BONUS: 'Fixed bonus only',
  ALLOWANCES: 'Other allowances only',
}

export const STATUS_LABELS: Record<IncentiveStatusFilter, string> = {
  ALL_EVER: 'All (past & current)',
  ACTIVE_CURRENT: 'Active / on notice, current salary',
}

// Change both IncentivesReportPage and IncentivesReportSkeleton together via these column definitions.
export const SALARY_COLUMNS: { label: string; numeric?: boolean }[] = [
  { label: 'Employee' },
  { label: 'Company & plant' },
  { label: 'Designation' },
  { label: 'Status' },
  { label: 'Perf. pay & incentives', numeric: true },
  { label: 'Bonus / mo', numeric: true },
  { label: 'Allowances / mo', numeric: true },
  { label: 'Annual CTC', numeric: true },
]

export const PAYROLL_COLUMNS: { label: string; numeric?: boolean }[] = [
  { label: 'Pay month' },
  { label: 'Employee' },
  { label: 'Company & plant' },
  { label: 'Component' },
  { label: 'Note' },
  { label: 'Amount', numeric: true },
]
