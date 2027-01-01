import type { client } from '@/lib/orpc'

// A whole salary HR held back in an approved month (payroll.held.list)
export type HeldItem = Awaited<ReturnType<typeof client.payroll.held.list>>['items'][number]

// still to pay, by someone who may do it: nothing pays the month yet, or only a draft would
export const mayPay = (item: HeldItem) => item.canChange && (item.state === 'WAITING' || (item.state === 'LATER' && item.paidBy?.status === 'DRAFT'))
// released already: the next month's draft pays it (once its pay is worked out)
export const isReleased = (item: HeldItem) => item.state === 'LATER' || (item.state === 'WAITING' && !!item.nextDraft && !item.nextDraft.held)
