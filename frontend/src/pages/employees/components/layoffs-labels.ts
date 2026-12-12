// Shared headings, filter options and KPI labels for the HR Lay offs & return to work screen and its skeleton.

export const LAYOFF_STATUS_OPTIONS = [
  { value: 'ALL', label: 'All' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'ACTIVE', label: 'Still laid off' },
  { value: 'RETURNED', label: 'Returned' },
] as const

export type LayoffStatusFilter = (typeof LAYOFF_STATUS_OPTIONS)[number]['value']

export const LAYOFF_TILES = [
  { key: 'all', label: 'Total recorded', hint: 'Filtered view' },
  { key: 'scheduled', label: 'Scheduled', hint: 'Starts later' },
  { key: 'active', label: 'Still laid off', hint: 'Ongoing' },
  { key: 'returned', label: 'Returned', hint: 'Back at work' },
] as const

export const LAYOFF_STATUS = {
  SCHEDULED: { label: 'Scheduled', tone: 'info' },
  ACTIVE: { label: 'Still laid off', tone: 'warning' },
  RETURNED: { label: 'Returned', tone: 'positive' },
} as const

export const LAYOFF_COLUMNS = ['Employee', 'Period & days', 'Reason', 'Status', 'Actions'] as const

export const LAYOFF_INFO_NOTE =
  'History HR keeps of temporary lay offs, each from its first day until the employee returns to work. Only one lay off per employee may stay open at a time and dates cannot overlap. Recording a lay off does not change employment status.'
