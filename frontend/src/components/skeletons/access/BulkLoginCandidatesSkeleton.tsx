import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { CANDIDATE_HEADS, CANDIDATE_WIDTHS, SHEET_ITEM_HEADS, SHEET_ITEM_WIDTHS, SHEET_TILES, WITHOUT_LOGIN } from '@/pages/access/components/labels'

const NAME = ['w-32', 'w-40', 'w-28', 'w-36']
const PLACE = ['w-52', 'w-44', 'w-56', 'w-40']

// Loading placeholders of the "Logins in bulk" drawer (Roles & access, People tab), drawn like the real thing: the real
// headings and tile labels (shared with the drawer - pages/access/components/labels), only the values as bars.

// The people without a login: how many, then per row the tick box, the name and code, where they work and where the
// password goes
export function BulkLoginCandidatesSkeleton({ rows = 8, label = 'Loading' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-2">
      <div className="space-y-1 text-xs">
        <p className="flex min-h-5 items-center gap-1.5 text-muted-foreground"><Skeleton className="h-3.5 w-8 rounded-full" /> {WITHOUT_LOGIN}</p>
        {/* the "choose all matching" line */}
        <div className="flex min-h-9 items-center"><Skeleton className="h-8 w-44 rounded-full" /></div>
      </div>
      <div className="max-h-[min(60vh,640px)] overflow-auto rounded-2xl border border-border/80 bg-card">
      <Table className="table-fixed text-[13px] sm:min-w-[600px]">
        <TableHeader className="sticky top-0 z-10 bg-surface-2">
          <TableRow>
            <TableHead className="h-9 w-11 px-1"><span className="grid size-9 place-items-center"><Checkbox disabled aria-label="Tick everyone on this page" /></span></TableHead>
            {CANDIDATE_HEADS.map((h, i) => <TableHead key={h} className={cn('h-9 px-3 text-xs', CANDIDATE_WIDTHS[i])}>{h}</TableHead>)}
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, r) => (
            <TableRow key={r} className="h-12">
              <TableCell className="px-1 py-1"><span className="grid size-9 place-items-center"><Checkbox disabled aria-hidden tabIndex={-1} /></span></TableCell>
              <TableCell className="px-3 py-1.5">
                <span className="flex h-5 items-center"><Skeleton className={cn('h-3.5 max-w-full rounded-full', NAME[r % NAME.length])} /></span>
                <span className="flex h-4 items-center"><Skeleton className="h-3 w-20 rounded-full" /></span>
              </TableCell>
              <TableCell className="px-3 py-1.5 max-sm:hidden"><Skeleton className={cn('h-3.5 max-w-full rounded-full', PLACE[r % PLACE.length])} /></TableCell>
              <TableCell className="px-3 py-1.5"><Skeleton className="h-3.5 w-24 rounded-full" /></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      </div>
    </div>
  )
}

// An Excel list being checked: the three figures and the rows that will not get a login
export function BulkLoginCheckSkeleton({ label = 'Loading' }: { label?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      <dl className="grid grid-cols-3 gap-2 border-y border-border/60 py-3">
        {SHEET_TILES.map((tile) => (
          <div key={tile} className="rounded-2xl bg-surface-2/60 px-3 py-2">
            <dt className="text-xs text-muted-foreground">{tile}</dt>
            <dd className="mt-0.5 flex h-8 items-center"><Skeleton className="h-6 w-12 rounded" /></dd>
          </div>
        ))}
      </dl>
      {/* the line that says how many rows were checked */}
      <p className="flex min-h-10 items-center"><Skeleton className="h-3.5 w-3/4 rounded-full" /></p>
      <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
        <Table className="min-w-[600px] table-fixed text-[13px]">
          <TableHeader className="bg-surface-2">
            <TableRow>{SHEET_ITEM_HEADS.map((h, i) => <TableHead key={h} style={{ width: SHEET_ITEM_WIDTHS[i] }} className="h-8 px-3 text-xs">{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 4 }, (_, i) => (
              <TableRow key={i} className="h-12">
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-6 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 w-28 rounded" /><Skeleton className="mt-1.5 h-3 w-16 rounded" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                <TableCell className="px-3 py-1.5"><Skeleton className="h-4 rounded" style={{ width: `${60 + ((i * 13) % 30)}%` }} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
