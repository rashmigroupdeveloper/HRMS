import { Skeleton } from '@/components/ui/skeleton'

export function TravelBudgetSkeleton({ label = 'Loading travel budgets' }: { label?: string }) {
  return <div className="divide-y" role="status" aria-label={label}>
    {Array.from({ length: 4 }, (_, i) => <div className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-3 sm:grid-cols-[2fr_1fr_1fr_auto]" key={i}>
      <div className="space-y-2"><Skeleton className="h-4 w-36 max-w-full" /><Skeleton className="h-3 w-24 max-w-full" /></div>
      <Skeleton className="hidden h-4 w-24 sm:block" /><Skeleton className="hidden h-4 w-16 sm:block" /><Skeleton className="h-6 w-20 rounded-full" />
    </div>)}
  </div>
}

export function TravelBudgetFactsSkeleton() {
  return <div className="space-y-3" role="status" aria-label="Loading travel budget details">
    <div className="space-y-2 rounded-2xl bg-hero p-4"><Skeleton className="h-4 w-24 bg-hero-foreground/10" /><Skeleton className="h-5 w-48 bg-hero-foreground/10" /></div>
    <div className="space-y-2 rounded-2xl border p-4">{['Travel fare', 'Hotel', 'Food and meals', 'Advance requested'].map(label => <div key={label} className="flex justify-between gap-3 text-sm"><span>{label}</span><Skeleton className="h-4 w-16" /></div>)}</div>
  </div>
}
