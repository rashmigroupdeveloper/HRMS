import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

export function ReviewSkeleton({ label }: { label: string }) {
  return <div role="status" aria-label={label} className="space-y-3">
    <Skeleton className="h-9 w-40" />
    {Array.from({length: 5},(_,i)=><div key={i} className="flex h-8 items-center justify-between"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-5 w-12" /></div>)}
  </div>
}

export function ExecutiveOverviewSkeleton({ label, toggle, focus, urgent, priorities, columns }: {
  label: string
  toggle: ReactNode
  focus: ReactNode
  urgent: boolean
  priorities: ReactNode
  columns: readonly (readonly [string, string])[]
}) {
  return <>
    <div role="status" aria-label={label} className="desk-head">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3"><Skeleton className="h-12 w-56" />{toggle}</div>
        <Skeleton className="mt-10 h-9 max-w-2xl rounded-full" />
      </div>
      <div className="desk-stats">{['Working now', 'Of those, on notice', 'Decisions'].map(name =>
        <div key={name} className="text-xs text-muted-foreground"><Skeleton className="mb-1 h-7 w-16 sm:h-14 sm:w-24" />{name}</div>)}</div>
    </div>
    {priorities}
    <div className="desk-layout">
      <aside className="home-panel desk-work p-5"><h2 className="mb-4 text-xl">Daily work</h2><ReviewSkeleton label="Loading work" /></aside>
      <div className="desk-centre">
        <section className="home-panel min-w-0 p-4 sm:p-5" role="status" aria-label="Loading comparison">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Skeleton className="h-7 w-32" /><Skeleton className="h-9 w-full rounded-full sm:w-52" />
          </div>
          <table className="mt-2 w-full table-fixed text-right text-xs text-muted-foreground">
            <thead><tr>
              <th className="h-9"><Skeleton className="h-3 w-16" /></th>
              {columns.map(([key, name]) => <th key={key} className="w-[16%] font-medium sm:w-[14%]">{name}</th>)}
              <th className="w-5" />
            </tr></thead>
            <tbody className="divide-y divide-border/60">
              {Array.from({ length: 4 }, (_, i) => <tr key={i}>
                <th><Skeleton className="h-10 w-5/6" /></th>
                {columns.map(([key]) => <td key={key}><Skeleton className="ml-auto h-4 w-2/3" /></td>)}
                <td />
              </tr>)}
            </tbody>
          </table>
          <div className="flex h-11 items-center justify-between border-t border-border/60">
            <Skeleton className="h-3 w-16" /><Skeleton className="h-9 w-20 rounded-full" />
          </div>
        </section>
        <section className="home-panel p-5"><h2 className="text-xl">Workforce movement</h2><Skeleton className="mt-5 h-56 w-full" /></section>
      </div>
      <div className="desk-side" data-urgent={urgent}>
        {focus ?? <section className="home-panel home-panel-dark p-5 text-hero-foreground"><h2 className="text-xl">Length of service</h2><Skeleton className="mt-4 h-64 bg-white/10" /></section>}
        <section className="home-panel p-5"><h2 className="text-xl">Composition</h2><Skeleton className="mx-auto my-5 size-32 rounded-full" /><Skeleton className="h-12" /></section>
      </div>
    </div>
  </>
}

// Keep the three panels in the same order as EmploymentMix.
export function EmploymentMixSkeleton({ label }: { label: string }) {
  return <section role="status" aria-label={label} className="workforce-detail pt-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-3xl font-normal tracking-tight">Employment mix</h2>
        <Skeleton className="mt-1 h-4 w-60" />
      </div>
      <span className="rounded-full bg-card px-4 py-2.5 text-xs font-medium">Full workforce breakdown</span>
    </div>
    <div className="mix-layout">
      <div className="home-panel min-w-0 p-5">
        <h2 className="mb-3 text-xl">Employment type</h2>
        <div className="grid gap-1">
          {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12 w-full rounded-full" />)}
        </div>
      </div>
      <div className="home-panel min-w-0 p-5">
        <div className="mb-2 flex items-center justify-between text-xs">
          <Skeleton className="h-7 w-28" /><span>People · Share</span>
        </div>
        <ReviewSkeleton label="Loading ranking" />
      </div>
      <div className="home-panel home-panel-dark p-5">
        <Skeleton className="mx-auto my-4 size-44 rounded-full bg-white/10" />
        <Skeleton className="h-12 bg-white/10" />
      </div>
    </div>
  </section>
}
