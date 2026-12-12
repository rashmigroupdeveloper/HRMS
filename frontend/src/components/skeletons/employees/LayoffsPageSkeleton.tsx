import { Skeleton } from '@/components/ui/skeleton'
import { LAYOFF_COLUMNS, LAYOFF_TILES } from '@/pages/employees/components/layoffs-labels'

const NAME_W = ['w-36', 'w-28', 'w-40', 'w-32', 'w-44']
const REASON_W = ['w-48', 'w-36', 'w-52', 'w-40', 'w-32']

// Loading placeholder for Lay offs & return to work: keeps the real tile headings and table column headings, replacing
// only dynamic counts and rows with bars.
export function LayoffsPageSkeleton({ label = 'Loading lay offs' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {LAYOFF_TILES.map((tile, idx) => (
          <div key={tile.key} className="surface-card rounded-2xl p-3 sm:px-4 sm:py-3.5">
            <p className="text-xs text-muted-foreground">{tile.label}</p>
            <Skeleton className={`mt-1.5 h-6 rounded-full ${idx === 1 ? 'w-10' : 'w-14'}`} />
            <p className="mt-1 hidden text-xs text-muted-foreground sm:block">{tile.hint}</p>
          </div>
        ))}
      </div>

      <section className="home-panel overflow-hidden">
        <div className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_auto] gap-4 border-b px-4 py-2.5 text-xs font-medium text-muted-foreground md:grid">
          {LAYOFF_COLUMNS.map((col, i) => (
            <span key={col} className={i === LAYOFF_COLUMNS.length - 1 ? 'text-right' : undefined}>
              {col}
            </span>
          ))}
        </div>
        <div className="divide-y">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="grid gap-2 px-4 py-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_auto] md:items-center md:gap-4">
              <div className="min-w-0 space-y-1.5">
                <Skeleton className={`h-4 max-w-full rounded-full ${NAME_W[i % NAME_W.length]}`} />
                <Skeleton className="h-3 w-36 max-w-full rounded-full" />
              </div>
              <div className="space-y-1.5">
                <Skeleton className="h-3.5 w-36 rounded-full" />
                <Skeleton className="h-3 w-20 rounded-full" />
              </div>
              <Skeleton className={`h-3.5 max-w-full rounded-full ${REASON_W[i % REASON_W.length]}`} />
              <div className="space-y-1.5">
                <Skeleton className="h-5 w-20 rounded-full" />
                <Skeleton className="h-3 w-24 rounded-full" />
              </div>
              <div className="flex justify-end gap-1.5">
                <Skeleton className="h-8 w-24 rounded-full" />
                <Skeleton className="size-8 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
