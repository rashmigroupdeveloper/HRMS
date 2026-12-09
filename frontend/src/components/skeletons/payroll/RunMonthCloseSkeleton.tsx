import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { BLOCKERS_TITLE, CLOSE_TITLE, DEPOSITS_LINK, DEPOSITS_PANEL_TITLE, DEPOSIT_LINE_COLUMNS, DEPOSIT_LINE_WIDTHS, HISTORY_TITLE, MONTH_NOTE, PAYMENTS_LINK, PAYMENTS_TITLE, PAYMENT_TILES } from '@/pages/payroll/components/month-close-labels'

// The run page's Month close tab while it loads (the run, the access or the month's books) - the same four panels as
// RunMonthClose (change both together): the month with what stops closing it, the salary payments' tiles, the statutory
// deposits' table and the close with its history. Titles, tile labels and table headings stay real text.
export function RunMonthCloseSkeleton({ label = 'Loading the month close' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <p className="flex h-6 items-center"><Skeleton className="h-4 w-40" /></p>
            <p className="flex h-4 items-center"><Skeleton className="h-3 w-48" /></p>
          </div>
          <Skeleton className="h-6 w-16 rounded-full" />
        </div>
        <p className="text-xs text-muted-foreground">{MONTH_NOTE}</p>
        <p className="flex h-4 items-center"><Skeleton className="h-3 w-56" /></p>
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">{BLOCKERS_TITLE}</h3>
          {['w-64', 'w-52'].map((w) => <p key={w} className="flex h-5 items-center"><Skeleton className={`h-3.5 ${w} max-w-full`} /></p>)}
        </div>
      </section>
      <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">{PAYMENTS_TITLE}</h2>
          <span className="text-xs text-muted-foreground underline underline-offset-4">{PAYMENTS_LINK}</span>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {PAYMENT_TILES.map(([key, title], i) => (
            <div key={key} className={`min-w-0 rounded-2xl bg-surface-2/60 px-3 py-2 ${i === 0 ? 'col-span-2 sm:col-span-1' : ''}`}>
              <p className="text-xs text-muted-foreground">{title}</p>
              <p className="flex h-6 items-center"><Skeleton className="h-4 w-24" /></p>
              <p className="flex h-4 items-center"><Skeleton className="h-3 w-14" /></p>
            </div>
          ))}
        </div>
        <p className="flex h-4 items-center"><Skeleton className="h-3 w-72 max-w-full" /></p>
      </section>
      <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">{DEPOSITS_PANEL_TITLE}</h2>
          <span className="text-xs text-muted-foreground underline underline-offset-4">{DEPOSITS_LINK}</span>
        </div>
        <div className="overflow-x-auto">
          <Table aria-label={DEPOSITS_PANEL_TITLE} className="min-w-[620px] table-fixed text-[13px]">
            <TableHeader>
              <TableRow>{DEPOSIT_LINE_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: DEPOSIT_LINE_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {Array.from({ length: 4 }, (_, r) => (
                <TableRow key={r} className="[&>td]:align-top">
                  <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-20" /></p></TableCell>
                  <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
                  <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
                  <TableCell className="px-2 py-1.5"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-6" /></p></TableCell>
                  <TableCell className="px-2 py-1.5"><Skeleton className="h-6 w-24 rounded-full" /></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
      <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">{CLOSE_TITLE}</h2>
          <Skeleton className="h-9 w-36 rounded-full" />
        </div>
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">{HISTORY_TITLE}</h3>
          <p className="flex h-5 items-center"><Skeleton className="h-3.5 w-60 max-w-full" /></p>
        </div>
      </section>
    </div>
  )
}
