import type { client } from '@/lib/orpc'
import { monthLabel } from './payroll-labels'
import type { RunView } from './run-steps'

// A whole salary HR held back in an approved month (payroll.held.list)
export type HeldItem = Awaited<ReturnType<typeof client.payroll.held.list>>['items'][number]

// still to pay, by someone who may do it: nothing pays the month yet, or only a draft would
export const mayPay = (item: HeldItem) => item.canChange && (item.state === 'WAITING' || (item.state === 'LATER' && item.paidBy?.status === 'DRAFT'))
// released already: the next month's draft pays it (once its pay is worked out)
export const isReleased = (item: HeldItem) => item.state === 'LATER' || (item.state === 'WAITING' && !!item.nextDraft && !item.nextDraft.held)

// Someone HR holds back in a run (payroll.get's heldPeople): the run's card names a few, its People tab everyone
export type HeldPerson = RunView['heldPeople'][number]
export const HELD_WHAT = { SALARY: 'Whole salary held back', PAYMENT: 'Only the payment held' } as const
// a whole salary held back in an approved month that no run has paid, nor is paying
export const isUnpaid = ({ month }: HeldPerson) => !!month && !month.paidBy && month.state !== 'OUTSIDE'
// what is held - or, of an approved month, what became of it and the run that has it
export function heldWords(person: HeldPerson): { words: string; runId: number | null } {
  const { month } = person
  if (!month) return { words: HELD_WHAT[person.what], runId: null }
  if (month.state === 'OUTSIDE') return { words: 'Paid outside HRMS', runId: null }
  if (!month.paidBy) return { words: `${HELD_WHAT[person.what]} · still to pay`, runId: null }
  const where = month.state === 'APART' ? 'in a run of its own' : month.state === 'SETTLED' ? 'with the final settlement' : `with ${monthLabel(month.paidBy.payMonth)}`
  return { words: `${month.paidBy.status === 'FINALISED' ? 'Paid' : 'Being paid'} ${where}`, runId: month.paidBy.id }
}
