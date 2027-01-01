import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'
import { PEOPLE_COLUMNS, PEOPLE_WIDTHS, PEOPLE_WIDTHS_NO_MONEY } from '@/pages/payroll/components/payroll-labels'

const NAME = ['w-32', 'w-40', 'w-28']

// The people of a run while they load - same cards (phone), columns and row height as RunPeople (change both together).
// `money`: the viewer may see salaries - the three amounts are there
export function RunPeopleSkeleton({ money, label = 'Loading people' }: { money: boolean; label?: string }) {
  const columns = PEOPLE_COLUMNS.map((name, i) => ({ name, i })).filter(({ i }) => money || i < 2 || i > 4)
  const widths = money ? PEOPLE_WIDTHS : PEOPLE_WIDTHS_NO_MONEY
  const who = (row: number) => (
    <span className="block space-y-1.5">
      <Skeleton className={`block h-4 max-w-full ${NAME[row % 3]}`} />
      <Skeleton className="block h-3 w-20" />
    </span>
  )
  const days = (
    <span className="block space-y-1.5">
      <Skeleton className="block h-4 w-16" />
      <Skeleton className="block h-2 w-full max-w-[9.5rem] rounded-full" />
    </span>
  )
  return (
    <div role="status" aria-label={label}>
      <ul className="divide-y divide-foreground/8 md:hidden">
        {[0, 1, 2, 3, 4].map((i) => (
          <li key={i} className="flex items-start gap-3 py-3">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <span className="min-w-0 flex-1 space-y-2.5">
              <span className="flex items-start justify-between gap-3">
                {who(i)}
                {money && <Skeleton className="h-4 w-20" />}
              </span>
              {days}
            </span>
          </li>
        ))}
      </ul>
      <div className="hidden md:block">
        <Table className="table-fixed text-[13px]">
          <TableHeader>
            <TableRow>{columns.map(({ name, i }, n) => <TableHead key={name} style={{ width: widths[n] }} className={cn(i > 1 && i < 5 && 'text-right', i === 2 && 'max-lg:hidden xl:max-[88rem]:hidden')}>{name}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 8 }, (_, row) => (
              <TableRow key={row}>
                <TableCell><span className="flex items-center gap-3"><Skeleton className="size-9 shrink-0 rounded-full" />{who(row)}</span></TableCell>
                <TableCell>{days}</TableCell>
                {money && [0, 1, 2].map((n) => <TableCell key={n} className={cn(n === 0 && 'max-lg:hidden xl:max-[88rem]:hidden')}><Skeleton className="ml-auto block h-4 w-20 max-w-full" /></TableCell>)}
                <TableCell><Skeleton className="block h-6 w-24 max-w-full rounded-full" /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
