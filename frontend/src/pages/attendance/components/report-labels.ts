// Shared by the loaded reports and their skeleton; change headings in this one place.
export const REPORT_COLUMNS = [
  { label: 'Employee / work date', className: 'pl-4 sm:pl-5 whitespace-normal' },
  { label: 'Status / shift', className: 'whitespace-normal' },
  { label: 'Punch window', className: 'hidden min-w-44 md:table-cell' },
  { label: 'Worked', className: 'hidden text-right sm:table-cell' },
  { label: 'Late / early', className: 'hidden text-right lg:table-cell' },
  { label: 'Audit', className: 'pr-4 text-right sm:pr-5' },
] as const

export const REPORT_SUMMARIES = ['Matching days', 'People', 'Worked hours', 'Late days', 'Early days', 'Absent days', 'Missed punches'] as const

export const EXCEPTION_OPTIONS = [
  ['ANY', 'Any exception'],
  ['LATE', 'Late arrival'],
  ['EARLY', 'Early departure'],
  ['ABSENT', 'Absent half or day'],
  ['MISSED_PUNCH', 'Missed punch'],
] as const

export const REPORT_SUMMARY_NOTE = 'Totals cover every matching page. Exception counts include either half and can overlap.'
