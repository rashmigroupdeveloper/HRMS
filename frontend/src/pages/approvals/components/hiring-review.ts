import type { client } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
export type HiringReview = Awaited<ReturnType<typeof client.candidates.recruitment.inbox>>[number]
export const HIRING_FACT_LABELS = ['Proposed start', 'Employment', 'Grade', 'Annual fixed CTC'] as const
export function hiringMoney(value: number, currency: string | null) {
  return new Intl.NumberFormat('en-IN', {style:'currency', currency:currency || 'INR', maximumFractionDigits:2}).format(value)
}
export function hiringFacts(row: HiringReview) {
  return [formatDate(row.joiningDate), row.employmentType.replaceAll('_',' ').toLowerCase(), row.grade ?? 'Not set', row.pay ? hiringMoney(row.pay.annual,row.pay.currency) : 'Restricted']
}
export const reviewKey = (r: HiringReview) => `${r.id}-${r.stage}`
