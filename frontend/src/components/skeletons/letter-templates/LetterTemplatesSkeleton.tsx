import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const NAME = ['w-72', 'w-80', 'w-64', 'w-72', 'w-56', 'w-80']
const META = ['w-80', 'w-44', 'w-72', 'w-40', 'w-80', 'w-44']

// Loading placeholder for the Letter templates list (LetterTemplatesPage): the rows of the chosen letter as the page draws
// them - grouped by company two by two (the company's tile and a firmer rule on its first row), the name and the line
// under it, the actions; on a phone the name across (two lines) and the line under it beside the actions - with bars for
// all of it (the page's title, search, side list of letters and filters stay real and usable around it). Change with the
// page's rows.
export function LetterTemplatesSkeleton({ label = 'Loading letter templates', rows = 6 }: { label?: string; rows?: number }) {
  return (
    <div role="status" aria-label={label} className="overflow-hidden surface-card shadow-card">
      {Array.from({ length: rows }, (_, i) => {
        const first = i % 2 === 0
        return (
          <div key={i} className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:flex sm:px-4', i > 0 && (first ? 'border-t border-border' : 'border-t border-border/30'))}>
            {first ? <Skeleton className="h-9 w-14 shrink-0 rounded-xl max-sm:hidden" /> : <span aria-hidden className="h-9 w-14 shrink-0 max-sm:hidden" />}
            <div className="contents sm:block sm:min-w-0 sm:flex-1">
              {/* the name - two lines on a phone */}
              <span className="col-span-2 block">
                <span className="flex h-5 items-center"><Skeleton className={cn('h-3.5 max-w-full rounded-full', NAME[i % NAME.length])} /></span>
                <span className="flex h-5 items-center sm:hidden"><Skeleton className="h-3.5 w-32 rounded-full" /></span>
              </span>
              <span className="flex h-4 items-center"><Skeleton className={cn('h-3 max-w-full rounded-full', META[i % META.length])} /></span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Skeleton className="h-8 w-16 rounded-full max-sm:h-9" />
              <Skeleton className="h-8 w-16 rounded-full max-sm:h-9" />
            </div>
          </div>
        )
      })}
    </div>
  )
}
