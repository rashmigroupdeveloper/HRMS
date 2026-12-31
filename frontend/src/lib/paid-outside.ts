import type { Tone } from '@/components/Pill'
import type { client } from '@/lib/orpc'

// The words of "Paid outside HRMS" shared by its page, its dialogs and the card on the profile (the user, 2026-12-31)

type Person = Awaited<ReturnType<typeof client.payroll.outside.person>>
export type LeftOver = Person['left'][number]

const LEFT: Record<LeftOver, string> = {
  LOAN_RUNNING: 'a loan to recover',
  LOAN_TO_PAY_OUT: 'a loan to pay out',
  CANTEEN: 'canteen charges',
  GUEST_HOUSE: 'guest house charges',
  OVERTIME: 'approved overtime to pay',
  LEAVE_ENCASHMENT: 'leave encashment to pay',
}
export const leftText = (left: LeftOver[]) => left.map((l) => LEFT[l]).join(', ')

export const OUTSIDE_STATE: Record<Person['entries'][number]['state'], [string, Tone]> = {
  OUTSIDE: ['Paid outside HRMS', 'warning'],
  LATER: ['Outside from a later month', 'info'],
  BACK: ['Paid in HRMS again', 'neutral'],
}

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
export const monthText = (month: Date) => MONTH.format(month)
