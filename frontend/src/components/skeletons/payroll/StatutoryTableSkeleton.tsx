import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { CELL_CLASS, COL_WIDTH_CLASS, GROUP_CLASS, HEAD_CLASS, ROW_CLASS, TABLE_CLASS } from '@/pages/payroll/components/statutory-labels'

// A table of the statutory settings page while it loads - the tab's own column headings and widths (from
// statutory-labels.ts, as the real table uses them), with value bars in the real rows' place and height. `lines`: how
// many text lines a column's real cell has (a list of slabs) - 1 if left out. `wide`: the columns shown from md up (as
// the real table). `groups`: the real group headings (Rates by PF / ESIC..., due dates by scheme) and their rows.
// `chip`: the first column starts with a State's code chip. `fold`: how many lines the folded columns write under the first cell below md (the slabs on a phone). `spaced`: the columns with room before them (after a right-aligned figure). `scroll`: a table that scrolls sideways on a phone instead of folding its columns (opening tax figures).
export function StatutoryTableSkeleton({
  columns, widths, rows = 6, lines = [], wide = [], right = [], spaced = [], fold = 1, chip = false, groups, scroll = false, label = 'Loading statutory settings',
}: { columns: readonly string[]; widths: readonly string[]; rows?: number; lines?: number[]; wide?: number[]; right?: number[]; spaced?: number[]; fold?: number; chip?: boolean; groups?: { title: string; rows: number }[]; scroll?: boolean; label?: string }) {
  const hide = (i: number) => (wide.includes(i) ? 'hidden md:table-cell' : '')
  const row = (r: number) => (
    <tr key={r} className={ROW_CLASS}>
      {columns.map((h, i) => (
        <td key={`${h}-${i}`} className={cn(CELL_CLASS, hide(i), spaced.includes(i) && 'pl-6')}>
          {i < columns.length - 1 ? (
            <div className={cn('flex flex-col', right.includes(i) && 'items-end')}>
              {i === 0 && chip ? (
                <span className="flex items-center gap-2.5"><Skeleton className="h-7 w-9 shrink-0 rounded-lg" /><Skeleton className="h-4 w-1/2" /></span>
              ) : (
                <Skeleton className="my-0.5 h-4" style={{ width: `${[70, 55, 60, 75, 50, 65, 45][i % 7]}%` }} />
              )}
              {Array.from({ length: (lines[i] ?? 1) - 1 }, (_, n) => <Skeleton key={n} className="mt-1.5 h-3" style={{ width: `${[60, 50, 55][n % 3]}%` }} />)}
              {i === 0 && wide.length > 0 && Array.from({ length: fold }, (_, n) => <Skeleton key={`fold-${n}`} className="mt-1.5 h-3 md:hidden" style={{ width: `${[50, 70, 60, 65, 55][n % 5]}%` }} />)}
            </div>
          ) : <span className="block w-[4.5rem]" />}
        </td>
      ))}
    </tr>
  )
  return (
    <div role="status" aria-label={label} className={cn(scroll && 'overflow-x-auto')}>
      <table className={cn(TABLE_CLASS, scroll && 'min-w-[720px] table-fixed')}>
        <thead>
          <tr>{columns.map((h, i) => <th key={`${h}-${i}`} style={{ '--col-w': widths[i] } as React.CSSProperties} className={cn(HEAD_CLASS, COL_WIDTH_CLASS, hide(i), right.includes(i) && 'text-right', spaced.includes(i) && 'pl-6')}>{h}</th>)}</tr>
        </thead>
        {groups ? (
          groups.map((g, n) => (
            <tbody key={g.title} className="divide-y divide-border/60">
              <tr><th colSpan={columns.length} scope="colgroup" className={cn(GROUP_CLASS, n === 0 && 'pt-1')}>{g.title}</th></tr>
              {Array.from({ length: g.rows }, (_, r) => row(r))}
            </tbody>
          ))
        ) : (
          <tbody className="divide-y divide-border/60">{Array.from({ length: rows }, (_, r) => row(r))}</tbody>
        )}
      </table>
    </div>
  )
}
