import { TaxSheetSkeleton } from '@/components/skeletons/common/TaxSheetSkeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { PERSON_DECLARATION, REGIME_CARD, SHEET_CARD } from '@/pages/payroll/components/tax-labels'

// Loading placeholder for one person's income tax in Payroll › Income tax (the drawer), laid out like the real panel: the
// regime, the declaration and the tax sheet under their real titles - only the values are bars
export function TaxPersonSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4 text-sm">
      <section className="space-y-1.5">
        <h3 className="text-xs font-medium text-muted-foreground">{REGIME_CARD}</h3>
        <p className="flex h-6 items-center"><Skeleton className="h-5 w-28" /></p>
        <p className="flex h-4 items-center"><Skeleton className="h-3 w-64 max-w-full" /></p>
      </section>
      <section className="space-y-2">
        <h3 className="flex h-8 items-center text-xs font-medium text-muted-foreground">{PERSON_DECLARATION}</h3>
        {['w-40', 'w-32', 'w-24'].map((width) => (
          <div key={width} className="flex h-5 items-center justify-between gap-3">
            <Skeleton className={`h-4 ${width}`} />
            <Skeleton className="h-3 w-28" />
          </div>
        ))}
      </section>
      <section className="space-y-2">
        <h3 className="text-xs font-medium text-muted-foreground">{SHEET_CARD}</h3>
        <TaxSheetSkeleton />
      </section>
    </div>
  )
}
