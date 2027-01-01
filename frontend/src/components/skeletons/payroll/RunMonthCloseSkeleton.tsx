import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { BLOCKERS_TITLE, DEPOSITS_LINK, DEPOSITS_PANEL_TITLE, DEPOSIT_LINE_COLUMNS, DEPOSIT_LINE_WIDTHS, HISTORY_TITLE, PAYMENTS_LINK, PAYMENTS_TITLE, PAYMENT_TILES } from '@/pages/payroll/components/month-close-labels'
import { RunPanel, RunTiles } from '@/pages/payroll/components/RunPanel'

// The run page's Month close tab while it loads (the run, the access or the month's books) - the same four panels as
// RunMonthClose (change both together): the month with what stops closing it, the salary payments' tiles, the statutory
// deposits' table and every close so far. Titles, tile labels and table headings stay real text.
export function RunMonthCloseSkeleton({ label = 'Loading the month close' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <section className="home-panel space-y-3 p-3 sm:px-5 sm:py-4">
        <div className="flex items-center justify-between gap-2"><p className="flex h-7 items-center gap-2"><Skeleton className="h-5 w-44" /><Skeleton className="h-6 w-16 rounded-full" /></p><Skeleton className="h-9 w-36 rounded-full" /></div>
        <p className="flex h-4 items-center"><Skeleton className="h-3 w-56" /></p>
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">{BLOCKERS_TITLE}</h3>
          {['w-64', 'w-52'].map((w) => <p key={w} className="flex h-5 items-center"><Skeleton className={`h-3.5 ${w} max-w-full`} /></p>)}
        </div>
      </section>
      <RunPanel title={PAYMENTS_TITLE} actions={<span className="inline-flex min-h-9 items-center text-xs text-muted-foreground underline underline-offset-4">{PAYMENTS_LINK}</span>}>
        <RunTiles tiles={PAYMENT_TILES.map(([, label]) => ({ label, value: <Skeleton className="inline-block h-6 w-24 max-w-full align-middle" />, note: <Skeleton className="inline-block h-3 w-14 align-middle" /> }))} />
        <p className="flex h-4 items-center"><Skeleton className="h-3 w-72 max-w-full" /></p>
      </RunPanel>
      <RunPanel title={DEPOSITS_PANEL_TITLE} actions={<span className="inline-flex min-h-9 items-center text-xs text-muted-foreground underline underline-offset-4">{DEPOSITS_LINK}</span>}>
        <div>
          <Table aria-label={DEPOSITS_PANEL_TITLE} className="run-stack table-fixed text-[13px] sm:min-w-[620px]">
            <TableHeader>
              <TableRow>{DEPOSIT_LINE_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: DEPOSIT_LINE_WIDTHS[i] }} className={cn(i > 0 && i < 4 && 'text-right')}>{h}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 4 }, (_, r) => (
                <TableRow key={r} className="[&>td]:align-top">
                  <TableCell><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-20" /></p></TableCell>
                  {['w-16', 'w-16', 'w-6'].map((w, i) => <TableCell key={i} data-label={DEPOSIT_LINE_COLUMNS[i + 1]}><p className="flex h-5 items-center justify-end"><Skeleton className={`h-3.5 ${w}`} /></p></TableCell>)}
                  <TableCell data-label={DEPOSIT_LINE_COLUMNS[4]}><Skeleton className="h-6 w-24 rounded-full" /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </RunPanel>
      <RunPanel title={HISTORY_TITLE}>
        <p className="flex h-5 items-center"><Skeleton className="h-3.5 w-60 max-w-full" /></p>
      </RunPanel>
    </div>
  )
}
