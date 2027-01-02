import { InfoTip } from '@/components/InfoTip'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CLEARANCE_TITLE, LEAVE_BALANCE_TITLE, SETTLEMENT_FACT_LABELS, SETTLEMENT_ITEM_COLUMNS, SETTLEMENT_ITEM_WIDTHS, SETTLEMENT_ITEMS_TITLE, SETTLEMENT_NOTE, SETTLEMENT_ROLE, SETTLEMENT_TITLE } from '@/pages/payroll/components/payroll-labels'
import { RunPanel } from '@/pages/payroll/components/RunPanel'

const VALUE = ['w-24', 'w-20', 'w-28', 'w-24', 'w-10', 'w-20']

// Loading placeholder for a settlement's tab (payroll stage 7), drawn like the real one: the leaver card with its real fact
// labels and value bars, the leaving items table with its real headings and item names, and the notice and clearance card
export function SettlementSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <RunPanel title={SETTLEMENT_TITLE} hint={SETTLEMENT_NOTE} sub={<Skeleton className="inline-block h-3 w-40 align-middle" />}>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3 2xl:grid-cols-6">
          {SETTLEMENT_FACT_LABELS.map((l, i) => (
            <div key={l} className="min-w-0">
              <dt className="text-xs text-muted-foreground">{l}</dt>
              <dd className="mt-0.5 flex h-6 items-center"><Skeleton className={`h-3.5 ${VALUE[i]}`} /></dd>
            </div>
          ))}
        </dl>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">{LEAVE_BALANCE_TITLE}</p>
          <div className="flex h-5 items-center gap-3"><Skeleton className="h-3.5 w-16" /><Skeleton className="h-3.5 w-16" /><Skeleton className="h-3.5 w-16" /></div>
        </div>
      </RunPanel>
      <RunPanel title={SETTLEMENT_ITEMS_TITLE}>
        <div>
          <Table aria-label={SETTLEMENT_ITEMS_TITLE} className="run-stack table-fixed text-[13px] sm:min-w-[640px]">
            <TableHeader>
              <TableRow>{SETTLEMENT_ITEM_COLUMNS.map((h, i) => <TableHead key={i} style={{ width: SETTLEMENT_ITEM_WIDTHS[i] }} className={i > 0 ? 'text-right' : undefined}>{h}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {Object.values(SETTLEMENT_ROLE).map(([name, hint]) => (
                <TableRow key={name}>
                  <TableCell className="align-top"><p className="flex items-center gap-1 font-medium">{name}<InfoTip label={`About ${name.toLowerCase()}`} className="-my-1.5">{hint}</InfoTip></p></TableCell>
                  {['w-16', 'w-16', 'w-12'].map((w, i) => <TableCell key={i} data-label={SETTLEMENT_ITEM_COLUMNS[i + 1]} className="align-top"><p className="flex h-5 items-center justify-end"><Skeleton className={`h-3.5 ${w}`} /></p></TableCell>)}
                  <TableCell data-corner />
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </RunPanel>
      <RunPanel title={CLEARANCE_TITLE}>
        <p className="flex h-5 items-center gap-1 text-sm">Notice not served: <Skeleton className="h-3.5 w-14" /></p>
        <p className="flex h-6 items-center gap-2"><Skeleton className="h-5 w-24 rounded-full" /><Skeleton className="h-3 w-72" /></p>
      </RunPanel>
    </div>
  )
}
