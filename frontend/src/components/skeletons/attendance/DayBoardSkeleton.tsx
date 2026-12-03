import { Sparkles } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const BOARD_KPI_LABELS = [
  'In today',
  'Late arrivals',
  'Not in yet',
  'Absent',
  'Missed punch',
  'On leave',
  'On duty',
  'Off / Holiday',
] as const

// Loading placeholder for PeopleView's day board: mirrors the Crextio gradient-shell hero (dark ring surface +
// 8 glass KPI cards with real labels) and the Employee day board table with real column headings.
export function DayBoardSkeleton({ rows = 8, label }: { rows?: number; label?: string }) {
  return (
    <div role={label ? 'status' : undefined} aria-label={label} className="space-y-4">
      <section className="crextio-shell">
        <div className="grid gap-3 lg:grid-cols-12">
          <div className="crextio-dark-surface flex flex-col justify-between gap-4 p-5 lg:col-span-4">
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-6 w-24 rounded-full bg-hero-foreground/10" />
              <Skeleton className="h-4 w-16 rounded-full bg-hero-foreground/10" />
            </div>
            <div className="flex items-center gap-4">
              <div className="grid size-36 shrink-0 place-items-center sm:size-40">
                <Skeleton className="size-32 rounded-full bg-hero-foreground/10" />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-xs text-hero-muted">Checked in</p>
                <Skeleton className="h-10 w-16 rounded-xl bg-hero-foreground/10" />
                <Skeleton className="h-3.5 w-24 rounded bg-hero-foreground/10" />
              </div>
            </div>
            <div className="flex gap-2 border-t border-hero-foreground/10 pt-3">
              <Skeleton className="h-6 w-28 rounded-full bg-hero-foreground/10" />
              <Skeleton className="h-6 w-24 rounded-full bg-hero-foreground/10" />
            </div>
          </div>

          <div className="crextio-glass flex flex-col justify-between gap-4 p-4 sm:p-5 lg:col-span-8">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-foreground">Daily attendance pulse</h2>
              <p className="text-xs text-muted-foreground">Click any card to filter the board · “Not in yet” is never counted absent</p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {BOARD_KPI_LABELS.map((title) => (
                <div key={title} className="crextio-glass-card flex flex-col justify-between gap-2 p-3">
                  <span className="truncate text-xs font-medium text-muted-foreground">{title}</span>
                  <Skeleton className="h-6 w-10 rounded-lg" />
                </div>
              ))}
            </div>
            <Skeleton className="h-2.5 w-full rounded-full" />
          </div>
        </div>
      </section>

      <section className="crextio-glass overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-foreground">Employee day board</h2>
            <Skeleton className="h-5 w-16 rounded-full" />
          </div>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <Sparkles className="size-3.5 text-warning-ink" aria-hidden />
            Select any person to open their month calendar
          </p>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="pl-4 sm:pl-5">Employee</TableHead>
                <TableHead className="hidden min-w-52 md:table-cell">Shift &amp; punch timeline</TableHead>
                <TableHead className="hidden text-right sm:table-cell">Worked</TableHead>
                <TableHead className="hidden text-right lg:table-cell">Late / Early</TableHead>
                <TableHead className="pr-4 text-right sm:pr-5">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: rows }, (_, i) => (
                <TableRow key={i}>
                  <TableCell className="py-3 pl-4 sm:pl-5">
                    <div className="flex items-center gap-3">
                      <Skeleton className="size-9 shrink-0 rounded-full" />
                      <div className="space-y-1.5">
                        <Skeleton className="h-3.5 w-36 rounded-full" />
                        <Skeleton className="h-3 w-44 rounded-full" />
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden py-3 md:table-cell">
                    <div className="space-y-1.5">
                      <Skeleton className="h-3 w-28 rounded-full" />
                      <Skeleton className="h-1.5 w-36 rounded-full" />
                    </div>
                  </TableCell>
                  <TableCell className="hidden py-3 sm:table-cell">
                    <Skeleton className="ml-auto h-3.5 w-12 rounded-full" />
                  </TableCell>
                  <TableCell className="hidden py-3 lg:table-cell">
                    <Skeleton className="ml-auto h-3.5 w-10 rounded-full" />
                  </TableCell>
                  <TableCell className="py-3 pr-4 sm:pr-5">
                    <Skeleton className="ml-auto h-6 w-20 rounded-full" />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  )
}
