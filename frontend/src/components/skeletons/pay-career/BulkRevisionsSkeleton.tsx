import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { BULK_ITEM_HEADS, BULK_ITEM_WIDTHS, BULK_RESULT_TILES } from '@/pages/pay-career/components/bulk-revisions-labels'

// Mirrors BulkRevisionsDrawer's check result panel 1:1 while the sheet is checked or submitted.
export function BulkRevisionsCheckSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-4">
        {BULK_RESULT_TILES.map((tile) => (
          <div key={tile} className="rounded-2xl bg-surface-2/60 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{tile}</dt>
            <dd className="mt-1"><Skeleton className="h-7 w-12 rounded" /></dd>
          </div>
        ))}
      </dl>
      <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
        <Table className="min-w-[680px] table-fixed text-[13px]">
          <TableHeader className="bg-surface-2/50">
            <TableRow>{BULK_ITEM_HEADS.map((h, i) => <TableHead key={h} style={{ width: BULK_ITEM_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 4 }, (_, i) => (
              <TableRow key={i} className="h-12">
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-6 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-28 rounded" /><Skeleton className="mt-1.5 h-3 w-16 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-20 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 rounded" style={{ width: `${58 + ((i * 13) % 30)}%` }} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
