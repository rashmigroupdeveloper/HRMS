import { Skeleton } from '@/components/ui/skeleton'
import { COLUMNS, GRID, METRICS } from '@/pages/canteen/components/canteen-labels'
export function CanteenSkeleton() {
  return <div role="status" aria-label="Loading canteen bookings" className="space-y-4">
    <section className="home-panel grid grid-cols-2 gap-4 px-4 py-4 lg:grid-cols-4">{METRICS.map(h => <div key={h}><p className="text-xs text-muted-foreground">{h}</p><Skeleton className="mt-2 h-7 w-24" /></div>)}</section>
    <section className="home-panel px-4 py-3"><h2 className="font-medium">Meal bookings</h2><div className={`mt-3 hidden gap-3 text-xs text-muted-foreground sm:grid ${GRID}`}>{COLUMNS.map(h => <span key={h}>{h}</span>)}</div>{Array.from({ length: 6 }, (_, i) => <div key={i} className={`grid gap-3 border-t py-3 sm:items-center ${GRID}`}><div><Skeleton className="h-4 w-36" /><Skeleton className="mt-2 h-3 w-44" /></div>{Array.from({ length: 5 }, (_, j) => <Skeleton key={j} className="h-5 w-16" />)}</div>)}</section>
  </div>
}
export function CanteenReviewSkeleton() {
  return <div role="status" aria-label="Reviewing canteen file" className="space-y-4"><h3 className="font-medium">File review</h3><div className="grid grid-cols-2 gap-3">{['New bookings', 'Exact repeats', 'Excluded for review', 'Missing prices'].map(h => <div key={h}><p className="text-xs text-muted-foreground">{h}</p><Skeleton className="mt-2 h-6 w-16" /></div>)}</div><h3 className="font-medium">Source issues</h3>{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
}
