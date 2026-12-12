import type { Tone } from '@/components/Pill'

export const READINESS_TITLE = 'Payroll readiness & missing data'
export const READINESS_NOTE = 'Audit statutory settings, State slabs, and missing active employee records before running monthly payroll.'

export const STANDING_PILL: Record<'READY' | 'PARTIAL' | 'MISSING', [string, Tone]> = {
  READY: ['Ready', 'positive'],
  PARTIAL: ['Attention', 'warning'],
  MISSING: ['Empty', 'negative'],
}

export const GAP_LABELS = {
  NO_SALARY: 'No salary',
  NO_WORK_LOCATION: 'No location / State',
  NO_PAN: 'No PAN',
  NO_AADHAAR: 'No Aadhaar',
  NO_BANK: 'No / incomplete bank',
  NO_UAN: 'PF without UAN',
  NO_DOB: 'No birth date',
} as const

export type ReadinessGap = keyof typeof GAP_LABELS

export const FOLLOWUP_COLUMNS = [
  { label: 'Employee', width: '210px' },
  { label: 'Company · Plant', width: '190px' },
  { label: 'Department · Location', width: '185px' },
  { label: 'Gaps', width: '210px' },
  { label: 'Follow-up detail', width: '1fr' },
] as const
