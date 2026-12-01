export const DOCUMENT_UPLOAD_NOTE = 'New files wait for HR review. An existing verified copy stays current until its replacement is verified.'

export const DOCUMENT_ORIGINS = [
  ['ALL', 'All submissions'],
  ['EMPLOYEE', 'Employee uploads'],
  ['HR', 'HR uploads'],
] as const

export const DOCUMENT_QUEUE_SUMMARY = ['Pending review', 'Employee uploads', 'Ready to verify', 'Restricted'] as const

export const DOCUMENT_QUEUE_COLUMNS = [
  { label: 'Employee', className: '' },
  { label: 'Document', className: 'whitespace-normal' },
  { label: 'Submitted', className: 'hidden md:table-cell' },
  { label: 'Current placement', className: 'hidden lg:table-cell' },
  { label: 'Actions', className: 'text-right' },
] as const
