import { useQuery } from '@tanstack/react-query'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { RunArrearsSkeleton } from '@/components/skeletons/payroll/RunArrearsSkeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { orpc } from '@/lib/orpc'
import { cn, formatMoney } from '@/lib/utils'
import { ARREAR_COLUMNS, ARREAR_NOTE, ARREAR_WIDTHS, ARREARS_NOTE, ARREARS_TITLE, BEFORE_THIS_SYSTEM, NOTES_TITLE } from './payroll-labels'

const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const inr = (amount: number | null) => (amount === null ? '—' : formatMoney(amount, 'INR'))

// The Arrears tab of a run (payroll stage 7, approved by the user 2026-11-28): what "Work out pay" pays this month for
// earlier approved months - per person, month and component what the month had, what it comes to now and the difference -
// and what it lists instead of paying (an overpayment, a person no longer in the run, a month open again...). The amounts
// need Salary View over the whole company too; who and why is shown to every Payroll viewer.
export function RunArrears({ runId }: { runId: number }) {
  const query = useQuery(orpc.payroll.arrears.list.queryOptions({ input: { runId } }))
  const data = query.data
  return (
    <div className="space-y-3">
      <section className="min-w-0 space-y-2 rounded-2xl bg-card p-3 shadow-card sm:p-4">
        <div className="space-y-1">
          <h2 className="text-base font-medium">{ARREARS_TITLE}</h2>
          {/* (the look-back comes with the data; the default 6 until it arrives) */}
          <p className="max-w-3xl text-xs text-muted-foreground">{ARREARS_NOTE(data?.arrearsMonths ?? 6)}</p>
        </div>
        <FormError error={query.error} />
        {query.isPending ? (
          <RunArrearsSkeleton label="Loading the arrears" />
        ) : data && (data.people.length === 0 ? (
          <EmptyState className="py-5" title="No arrears" hint="Nothing approved earlier comes out differently now - or the pay is not worked out yet." />
        ) : (
          <div className="overflow-x-auto">
            <Table aria-label="Arrears" className="min-w-[720px] table-fixed text-[13px]">
              <TableHeader>
                <TableRow>{ARREAR_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: ARREAR_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {data.people.flatMap((p) =>
                  p.months.flatMap((m, mi) =>
                    m.lines.map((l, li) => (
                      <TableRow key={`${p.personId}-${m.forRunId}-${l.component.id}`} className={cn(mi === 0 && li === 0 && 'border-t-2')}>
                        <TableCell className="px-2 py-1.5 align-top">
                          {mi === 0 && li === 0 && (
                            <>
                              <p className="truncate font-medium">{p.name || p.employeeCode}</p>
                              <p className="text-xs text-muted-foreground">{p.employeeCode}{p.net !== null ? ` · net ${inr(p.net)}` : ''}</p>
                            </>
                          )}
                        </TableCell>
                        <TableCell className="px-2 py-1.5 align-top">{li === 0 ? MONTH.format(m.payMonth) : ''}</TableCell>
                        <TableCell className={cn('px-2 py-1.5 align-top', l.kind !== 'EARNING' && 'text-muted-foreground')}>{l.component.name}</TableCell>
                        <TableCell className="px-2 py-1.5 align-top tabular-nums">{inr(l.was)}</TableCell>
                        <TableCell className="px-2 py-1.5 align-top tabular-nums">{inr(l.now)}</TableCell>
                        <TableCell className={cn('px-2 py-1.5 align-top font-medium tabular-nums', l.amount !== null && l.amount < 0 && 'text-negative-ink')}>{inr(l.amount)}</TableCell>
                      </TableRow>
                    )),
                  ),
                )}
              </TableBody>
            </Table>
          </div>
        ))}
        {data && !data.seesAmounts && <p className="text-xs text-muted-foreground">The amounts need Salary View over the whole company as well.</p>}
      </section>
      {data && data.notes.length > 0 && (
        <section className="min-w-0 space-y-2 rounded-2xl bg-card p-3 shadow-card sm:p-4">
          <h2 className="text-base font-medium">{NOTES_TITLE}</h2>
          <ul className="divide-y">
            {data.notes.map((n, i) => (
              <li key={i} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2 text-sm">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    <Pill tone={n.reason === 'OVERPAID' || n.reason === 'NOT_WORKED_OUT' ? 'warning' : 'neutral'} className="py-0.5">{ARREAR_NOTE[n.reason][0]}</Pill>
                    <span className="font-medium">{n.employee ? `${n.employee.name} · ${n.employee.employeeCode}` : 'Everyone of the month'}</span>
                    <span className="text-muted-foreground">{n.forMonth ? MONTH.format(n.forMonth) : BEFORE_THIS_SYSTEM}</span>
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{ARREAR_NOTE[n.reason][1]}</p>
                </div>
                {n.amount !== null && <span className="shrink-0 tabular-nums">{inr(n.amount)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
