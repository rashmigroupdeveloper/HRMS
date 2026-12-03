export const STATUS = { ALL: 'All bookings', REVIEW: 'Needs review', READY: 'Ready to release', RELEASED: 'Released', IN_PAYROLL: 'In payroll', COLLECTED: 'Deducted in payroll', FREE: 'Free meal' } as const
export const MODE = { FULL_COST: 'Full cost', DISCOUNT_PERCENT: 'Discount', FREE: 'Free meals' } as const
export const COLUMNS = ['Employee & meal', 'Actual cost', 'Discount', 'Employee charge', 'Progress', 'Review']
export const GRID = 'sm:grid-cols-[minmax(210px,2fr)_repeat(3,minmax(88px,0.8fr))_minmax(130px,1fr)_80px]'
export const METRICS = ['Bookings', 'Full actual cost', 'Policy discount', 'Employee charges']

export const SELECT_READY_LABEL = 'Select ready in this view'
