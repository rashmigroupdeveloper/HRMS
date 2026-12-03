import { CheckCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { CanteenSummary } from '@/pages/canteen/components/CanteenSummary'
import { COLUMNS, GRID, METRICS, SELECT_READY_LABEL } from '@/pages/canteen/components/canteen-labels'
export function CanteenSkeleton({ canWrite = false }: { canWrite?: boolean }) {
  return <div role="status" aria-label="Loading canteen bookings" className="space-y-4">
    <CanteenSummary values={METRICS.map(h => <Skeleton key={h} className="my-1 h-6 w-24 bg-hero-foreground/10" />)} note="Period totals before progress filter · estimates until released" />
    <section className="home-panel px-4 py-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-medium">Meal bookings<Skeleton className="h-3 w-20" /></h2>{canWrite && <div className="flex items-center gap-2"><Button variant="ghost" size="sm" disabled>{SELECT_READY_LABEL}</Button><Button variant="secondary" size="sm" disabled><CheckCheck className="size-4" />Review charges</Button></div>}</div><div className={`mt-3 hidden gap-3 py-2 text-xs text-muted-foreground sm:grid ${GRID}`}>{COLUMNS.map(h => <span key={h}>{h}</span>)}</div>{Array.from({ length: 6 }, (_, i) => <div key={i} className={`grid gap-3 border-t py-3 sm:items-center ${GRID}`}><div className="flex items-start gap-2">{canWrite && <Skeleton className="mt-1 size-4 shrink-0 rounded" />}<div><Skeleton className="h-5 w-36" /><Skeleton className="h-4 w-44" /><Skeleton className="mt-1 h-4 w-40" /></div></div><div className="grid grid-cols-3 gap-3 sm:contents">{COLUMNS.slice(1, 4).map(h => <div key={h}><span className="mb-1 block text-xs text-muted-foreground sm:hidden">{h}</span><Skeleton className="h-5 w-16 sm:ml-auto" /></div>)}</div><div className="flex items-start justify-between gap-2 sm:contents"><Skeleton className="h-6 w-28" /><Skeleton className="h-8 w-16" /></div></div>)}</section>
  </div>
}
export function CanteenReviewSkeleton() {
  return <div role="status" aria-label="Reviewing canteen file" className="space-y-3"><h3 className="font-medium">File review</h3><div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl bg-surface-2 px-3 py-2">{['New bookings', 'Exact repeats', 'Excluded for review', 'Missing prices'].map(h => <div key={h} className="flex items-center justify-between gap-2"><p className="text-xs text-muted-foreground">{h}</p><Skeleton className="h-6 w-10" /></div>)}</div><h3 className="font-medium">Source issues</h3>{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
}
