import { Skeleton } from '@/components/ui/skeleton'
import { DECLARATION_NOTE, IT_DECLARATION, IT_FACTS } from '@/pages/payroll/components/tax-labels'

// Loading placeholder for the IT declaration page (/ess/it-declaration), laid out like the real one: the facts card with
// its real labels (regime, age, proof period, last confirmed) and the declaration card with its title and note - only
// the values and the lines are bars. The back link, the title and the tax-year switch stay real above it.
export function ItDeclarationSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="grid items-start gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
      <div className="surface-card grid gap-4 p-4 shadow-card sm:grid-cols-2 sm:p-5 lg:grid-cols-1">
        {Object.values(IT_FACTS).map((title) => (
          <div key={title} className="space-y-0.5">
            <p className="text-xs text-muted-foreground">{title}</p>
            <p className="flex h-7 items-center"><Skeleton className="h-5 w-28" /></p>
            <p className="flex h-4 items-center"><Skeleton className="h-3 w-44 max-w-full" /></p>
          </div>
        ))}
      </div>
      <div className="surface-card min-w-0 space-y-4 p-4 shadow-card sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg tracking-tight">{IT_DECLARATION}</p>
            <p className="flex h-4 items-center"><Skeleton className="h-3 w-32" /></p>
          </div>
          <Skeleton className="h-10 w-44 rounded-full" />
        </div>
        {/* one row a claim head, as the heads are always listed (their lines open under them) */}
        <div className="space-y-3">
          {['w-72', 'w-80', 'w-56', 'w-80', 'w-60', 'w-72', 'w-64', 'w-44', 'w-72', 'w-64'].map((width, i) => (
            <div key={i} className="flex h-7 items-center justify-between gap-3"><Skeleton className={`h-4 ${width} max-w-[60%]`} /><Skeleton className="h-3 w-44 max-w-[30%]" /></div>
          ))}
        </div>
        <p className="border-t pt-3 text-xs text-muted-foreground">{DECLARATION_NOTE}</p>
      </div>
    </div>
  )
}
