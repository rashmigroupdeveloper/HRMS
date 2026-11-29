import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CLEARANCE_TITLE, LEAVE_BALANCE_TITLE, SETTLEMENT_FACT_LABELS, SETTLEMENT_ITEM_COLUMNS, SETTLEMENT_ITEM_WIDTHS, SETTLEMENT_ITEMS_TITLE, SETTLEMENT_NOTE, SETTLEMENT_ROLE, SETTLEMENT_TITLE } from '@/pages/payroll/components/payroll-labels'

const VALUE = ['w-24', 'w-20', 'w-28', 'w-24', 'w-10', 'w-20']

// Loading placeholder for a settlement's tab (payroll stage 7), drawn like the real one: the leaver card with its real fact
// labels and value bars, the leaving items table with its real headings and item names, and the notice and clearance card
export function SettlementSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <section className="min-w-0 space-y-3 rounded-2xl bg-card p-3 shadow-card sm:p-4">
        <div className="space-y-1">
          <h2 className="text-base font-medium">{SETTLEMENT_TITLE}</h2>
          <p className="flex h-5 items-center"><Skeleton className="h-3.5 w-48" /></p>
          <p className="max-w-3xl text-xs text-muted-foreground">{SETTLEMENT_NOTE}</p>
        </div>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3 lg:grid-cols-6">
          {SETTLEMENT_FACT_LABELS.map((l, i) => (
            <div key={l} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{l}</dt>
              <dd className="flex h-5 items-center"><Skeleton className={`h-3.5 ${VALUE[i]}`} /></dd>
            </div>
          ))}
        </dl>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{LEAVE_BALANCE_TITLE}</p>
          <div className="flex h-5 items-center gap-3"><Skeleton className="h-3.5 w-16" /><Skeleton className="h-3.5 w-16" /><Skeleton className="h-3.5 w-16" /></div>
        </div>
      </section>
      <section className="min-w-0 space-y-2 rounded-2xl bg-card p-3 shadow-card sm:p-4">
        <h2 className="text-base font-medium">{SETTLEMENT_ITEMS_TITLE}</h2>
        <div className="overflow-x-auto">
          <Table aria-label={SETTLEMENT_ITEMS_TITLE} className="min-w-[640px] table-fixed text-[13px]">
            <TableHeader>
              <TableRow>{SETTLEMENT_ITEM_COLUMNS.map((h, i) => <TableHead key={i} style={{ width: SETTLEMENT_ITEM_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {Object.values(SETTLEMENT_ROLE).map(([name, hint]) => (
                <TableRow key={name}>
                  <TableCell className="px-2 py-1.5 align-top"><p className="truncate font-medium">{name}</p><p className="text-xs text-muted-foreground">{hint}</p></TableCell>
                  <TableCell className="px-2 py-1.5 align-top"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
                  <TableCell className="px-2 py-1.5 align-top"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-16" /></p></TableCell>
                  <TableCell className="px-2 py-1.5 align-top"><p className="flex h-5 items-center"><Skeleton className="h-3.5 w-12" /></p></TableCell>
                  <TableCell className="px-2 py-1.5" />
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
      <section className="min-w-0 space-y-2 rounded-2xl bg-card p-3 shadow-card sm:p-4">
        <div className="flex min-h-8 items-center"><h2 className="text-base font-medium">{CLEARANCE_TITLE}</h2></div>
        <p className="flex h-5 items-center gap-1 text-sm">Notice not served: <Skeleton className="h-3.5 w-14" /></p>
        <p className="flex h-6 items-center gap-2"><Skeleton className="h-5 w-24 rounded-full" /><Skeleton className="h-3 w-72" /></p>
      </section>
    </div>
  )
}
