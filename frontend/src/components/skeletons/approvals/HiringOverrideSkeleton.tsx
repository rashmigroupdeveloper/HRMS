import { Skeleton } from '@/components/ui/skeleton'
import { HIRING_FACT_LABELS } from '@/pages/approvals/components/hiring-review'

// Mirrors HiringOverridePage (with ReviewDocuments and HiringTerms readOnly). The terms labels are copied from HiringTerms
// - change both together.
export function HiringOverrideSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><Skeleton className="h-8 w-56 max-w-full" /><Skeleton className="h-6 w-40 rounded-full" /></div>
          <Skeleton className="mt-1 h-5 w-36" />
          <Skeleton className="mt-0.5 h-3.5 w-72 max-w-full" />
        </div>
        <Skeleton className="h-9 w-28 rounded-full" />
      </header>
      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
        <article className="surface-card min-w-0 space-y-5 p-4 shadow-card sm:p-6">
          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
            {HIRING_FACT_LABELS.map((l) => (
              <div key={l}><dt className="text-xs text-muted-foreground">{l}</dt><dd><Skeleton className="mt-1 h-5 w-20 max-w-full" /></dd></div>
            ))}
          </dl>
          <section><h3 className="mb-2 text-sm font-semibold">Documents</h3><Skeleton className="h-11 w-full rounded-xl" /></section>
          <section><h3 className="mb-3 text-sm font-semibold">Current pay and background</h3><Skeleton className="h-36 w-full rounded-2xl" /><dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3">{['Last company', 'Total experience', 'Age', 'Final interviewer', 'Recruiter'].map((l) => <div key={l}><dt className="text-xs text-muted-foreground">{l}</dt><dd><Skeleton className="mt-0.5 h-5 w-20" /></dd></div>)}</dl></section>
          <Skeleton className="h-10 w-full rounded-xl" />
          <section>
            <h3 className="mb-3 text-sm font-semibold">Employment terms</h3>
            <dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3">
              {['Position', 'Work location', 'Offer valid until', 'Probation', 'Contract ends', 'Notice · probation', 'Notice · confirmed'].map((l) => (
                <div key={l}><dt className="text-xs text-muted-foreground">{l}</dt><dd><Skeleton className="mt-0.5 h-5 w-20" /></dd></div>
              ))}
            </dl>
          </section>
          <p className="min-h-[62px] content-center border-y border-border/60 py-3 text-sm font-medium">Compensation breakdown</p>
        </article>
        <aside className="min-w-0 space-y-3">
          <section className="surface-card space-y-2 p-4 shadow-card sm:p-5">
            <h2 className="text-sm font-semibold">Approval steps</h2>
            {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full rounded-xl" />)}
          </section>
          <section className="surface-card p-4 shadow-card sm:p-5">
            <h2 className="text-sm font-semibold">Decisions and changes</h2>
            <Skeleton className="mt-2 h-12 w-full rounded-xl" />
          </section>
        </aside>
      </div>
    </div>
  )
}
