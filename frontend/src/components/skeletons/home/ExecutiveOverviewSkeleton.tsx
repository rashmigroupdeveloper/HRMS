import type { ReactNode } from 'react'
import { Skeleton } from '@/components/ui/skeleton'

export function ReviewSkeleton({ label }: { label: string }) {
  return <div role="status" aria-label={label} className="space-y-3">
    <Skeleton className="h-9 w-40" />
    {Array.from({length: 5},(_,i)=><div key={i} className="flex h-8 items-center justify-between"><Skeleton className="h-4 w-1/2" /><Skeleton className="h-5 w-12" /></div>)}
  </div>
}

export function ExecutiveOverviewSkeleton({ label, toggle, focus }: { label: string; toggle: ReactNode; focus: ReactNode }) {
  return <>
    <div role="status" aria-label={label} className="desk-head">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3"><Skeleton className="h-12 w-56" />{toggle}</div>
        <Skeleton className="mt-6 h-9 max-w-2xl rounded-full" />
      </div>
      <div className="desk-stats">{['Headcount', 'On notice', 'Decisions'].map(name =>
        <div key={name} className="text-xs text-muted-foreground"><Skeleton className="mb-1 h-7 w-16 sm:h-14 sm:w-24" />{name}</div>)}</div>
    </div>
    <div className="desk-layout">
      <aside className="home-panel desk-work p-5"><h2 className="mb-4 text-xl">Daily work</h2><ReviewSkeleton label="Loading work" /></aside>
      <div className="desk-centre">
        <div className="home-panel min-w-0 p-5"><ReviewSkeleton label="Loading comparison" /></div>
        <section className="home-panel p-5"><h2 className="text-xl">Workforce movement</h2><Skeleton className="mt-5 h-44 w-full" /></section>
      </div>
      <div className="desk-side">
        {focus ?? <section className="home-panel home-panel-dark p-5"><Skeleton className="h-64 bg-white/10" /></section>}
        <section className="home-panel p-5"><h2 className="text-xl">Composition</h2><Skeleton className="mx-auto my-5 size-32 rounded-full" /><Skeleton className="h-12" /></section>
      </div>
    </div>
  </>
}
