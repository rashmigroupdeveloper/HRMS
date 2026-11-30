import type { Tone } from '@/components/Pill'
import type { client } from '@/lib/orpc'

export type ProbationRow = Awaited<ReturnType<typeof client.employees.probation.list>>['items'][number]
export type ProbationState = NonNullable<Parameters<typeof client.employees.probation.list>[0]>['state']

export const PROBATION_STATES: [NonNullable<ProbationState>, string][] = [
  ['ATTENTION', 'Due & overdue'],
  ['OVERDUE', 'Overdue'],
  ['DUE_SOON', 'Due soon'],
  ['IN_PROBATION', 'Later'],
  ['CONFIRMED', 'Confirmed'],
  ['UNSET', 'No dates set'],
  ['ALL', 'All working'],
]

export const WINDOW_OPTIONS = [15, 30, 60, 90] as const

export const PROBATION_COLUMNS = [
  { label: 'Employee', className: '' },
  { label: 'Due / confirmed', className: 'whitespace-normal' },
  { label: 'Manager & group', className: 'hidden lg:table-cell' },
  { label: 'Current placement', className: 'hidden md:table-cell' },
  { label: 'Status', className: 'text-right' },
] as const

export const BUCKET_TONE: Record<ProbationRow['bucket'], Tone> = {
  OVERDUE: 'negative',
  DUE_SOON: 'warning',
  IN_PROBATION: 'neutral',
  CONFIRMED: 'positive',
  UNSET: 'neutral',
}

export const PROBATION_NOTE =
  'Working employees (Active / On notice) using recorded probation end and confirmation dates as of today (IST). Open an employee profile to record confirmation or issue a confirmation letter.'
