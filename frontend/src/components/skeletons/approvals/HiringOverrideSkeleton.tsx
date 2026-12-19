import { Skeleton } from '@/components/ui/skeleton'
import { HIRING_FACT_LABELS } from '@/pages/approvals/components/hiring-review'

// Mirrors HiringOverrideView (with ReviewDocuments and HiringTerms). The terms labels are copied from HiringTerms - change
// both together.
export function HiringOverrideSkeleton() {
  return (
    <section role="status" aria-label="Loading the hiring terms" className="space-y-4 rounded-xl border border-border/60 p-3">
      <div>
        <Skeleton className="h-3.5 w-44" />
        <Skeleton className="mt-1 h-5 w-36" />
        <Skeleton className="mt-0.5 h-3.5 w-56 max-w-full" />
      </div>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4">
        {HIRING_FACT_LABELS.map((label) => (
          <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd><Skeleton className="mt-0.5 h-5 w-20 max-w-full" /></dd>
          </div>
        ))}
      </dl>
      <section>
        <h3 className="mb-2 text-sm font-semibold">Documents</h3>
        <Skeleton className="h-11 w-full rounded-xl" />
      </section>
      <Skeleton className="h-10 w-full rounded-xl" />
      <section>
        <h3 className="mb-3 text-sm font-semibold">Employment terms</h3>
        <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3">
          {['Position', 'Work location', 'Offer valid until', 'Probation', 'Contract ends', 'Notice · probation', 'Notice · confirmed'].map((label) => (
            <div key={label}>
              <dt className="text-xs text-muted-foreground">{label}</dt>
              <dd><Skeleton className="mt-0.5 h-5 w-20" /></dd>
            </div>
          ))}
        </dl>
      </section>
      <p className="min-h-[62px] content-center border-y border-border/60 py-3 text-sm font-medium">Compensation breakdown</p>
      <section>
        <h3 className="text-sm font-semibold">Prior sign-offs</h3>
        <Skeleton className="mt-2 h-4 w-56 max-w-full" />
      </section>
    </section>
  )
}
