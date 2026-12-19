import { useQuery } from '@tanstack/react-query'
import { FormError } from '@/components/FormError'
import { HiringOverrideSkeleton } from '@/components/skeletons/approvals/HiringOverrideSkeleton'
import { orpc } from '@/lib/orpc'
import { HiringTerms } from './HiringTerms'
import { ReviewDocuments } from './ReviewDocuments'
import { HIRING_FACT_LABELS, hiringFacts, hiringMoney } from './hiring-review'

// A pending hiring review, read-only, for a Super Admin / Master Control about to override it (the user, 2026-12-19: they
// see what they approve) - the terms, pay, LOI and documents its reviewers see; the decision is the drawer's Override.
export function HiringOverrideView({ requestId }: { requestId: number }) {
  const review = useQuery(orpc.candidates.recruitment.inbox.queryOptions({ input: { requestId } }))
  const row = review.data?.[0]
  if (review.isPending) return <HiringOverrideSkeleton />
  if (!row) return <FormError error={review.error} />
  const facts = hiringFacts(row)
  return (
    <section aria-label="Hiring terms under review" className="space-y-4 rounded-xl border border-border/60 p-3">
      <div>
        <p className="text-xs text-muted-foreground">Waiting at {row.stageLabel} · Review v{row.revision}</p>
        <p className="mt-1 break-words text-sm font-medium">{row.designation}</p>
        <p className="mt-0.5 break-words text-xs text-muted-foreground">{row.company} · {row.site} · {row.department ?? 'Department not set'}</p>
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4">
        {HIRING_FACT_LABELS.map((label, i) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className={`mt-0.5 break-words text-sm font-medium tabular-nums ${i === 1 ? 'capitalize' : ''}`}>{facts[i]}</dd>
            {i === 3 && !!row.pay.performance && <dd className="mt-0.5 text-xs text-muted-foreground">+ {hiringMoney(row.pay.performance, row.pay.currency)} performance</dd>}
          </div>
        ))}
      </dl>
      <ReviewDocuments requestId={requestId} />
      <HiringTerms row={row} readOnly />
    </section>
  )
}
