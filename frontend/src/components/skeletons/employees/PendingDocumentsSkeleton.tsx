import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DOCUMENT_QUEUE_COLUMNS, DOCUMENT_QUEUE_SUMMARY } from '@/pages/employees/components/document-labels'

// Loading placeholder matching PendingDocumentsView's summary strip and queue columns.
export function PendingDocumentsSkeleton({ label = 'Loading pending documents' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <dl className="grid grid-cols-2 gap-2 border-y border-border/60 py-3 sm:grid-cols-4">
        {DOCUMENT_QUEUE_SUMMARY.map((title) => (
          <div key={title} className="rounded-2xl bg-surface-2/50 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{title}</dt>
            <dd className="mt-1">
              <Skeleton className="h-7 w-10 rounded" />
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted-foreground">Pending submissions appear oldest-first inside your directory and document access.</p>
      <div className="overflow-x-auto">
        <Table className="max-md:[&_th]:px-1.5 max-md:[&_td]:px-1.5">
          <TableHeader>
            <TableRow>
              {DOCUMENT_QUEUE_COLUMNS.map((c) => (
                <TableHead key={c.label} className={c.className}>
                  {c.label}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 5 }, (_, i) => (
              <TableRow key={i} className="h-20">
                {DOCUMENT_QUEUE_COLUMNS.map((c, idx) => (
                  <TableCell key={c.label} className={c.className}>
                    {idx === DOCUMENT_QUEUE_COLUMNS.length - 1 ? (
                      <div className="flex justify-end gap-1">
                        <Skeleton className="h-8 w-8 rounded-full sm:w-14" />
                        <Skeleton className="h-8 w-14 rounded-full sm:w-16" />
                      </div>
                    ) : (
                      <>
                        <Skeleton className="h-4 w-20 max-w-full rounded md:w-32" />
                        <Skeleton className="mt-2 h-3 w-14 max-w-full rounded md:w-24" />
                      </>
                    )}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
