import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useDeferredValue, useState } from 'react'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { Button } from '@/components/ui/button'
import { RunArrearsSkeleton } from '@/components/skeletons/payroll/RunArrearsSkeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { type client, orpc } from '@/lib/orpc'
import { cn, formatMoney } from '@/lib/utils'
import { ARREAR_COLUMNS, ARREAR_NOTE, ARREAR_TILES, ARREAR_WIDTHS, ARREARS_NOTE, ARREARS_TITLE, type ArrearNoteKey, BEFORE_THIS_SYSTEM, NOTES_TITLE } from './payroll-labels'
import { count } from './payroll-month'
import { RecoverOverpaidDialog } from './RecoverOverpaidDialog'
import { FilterChips, Initials, RangePager, RunPanel, RunTiles, SearchPill } from './RunPanel'
import { isNamed, usePaged } from './usePaged'

type Arrears = Awaited<ReturnType<typeof client.payroll.arrears.list>>
type Person = Arrears['people'][number]
type Note = Arrears['notes'][number]
// a salary revision back-dated for everyone gives each person lines in several months: one row a person, opened for them
const PAGE = 25
const MONTH = new Intl.DateTimeFormat('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const inr = (amount: number | null) => (amount === null ? '—' : formatMoney(amount, 'INR'))

// The Arrears tab of a run (payroll stage 7, approved by the user 2026-11-28): what "Work out pay" pays this month for
// earlier approved months - per person, month and component what the month had, what it comes to now and the difference -
// and what it lists instead of paying (an overpayment, a person no longer in the run, a month open again...). The amounts
// need Salary View over the whole company too; who and why is shown to every Payroll viewer. An overpaid month can be
// recovered as instalments (2026-12-09 - `canRecover`: Payroll Edit and Salary View over the whole company).
export function RunArrears({ runId }: { runId: number }) {
  const query = useQuery(orpc.payroll.arrears.list.queryOptions({ input: { runId } }))
  const data = query.data
  const [search, setSearch] = useState('')
  const named = useDeferredValue(search)
  const people = data?.people ?? []
  const { rows, pager } = usePaged(people.filter((p) => isNamed(p, named)), PAGE, named)
  // a few people are open from the start; of more, each is opened when needed
  const [turned, setTurned] = useState<Set<number>>(new Set())
  const turn = (id: number) => setTurned((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next })
  const months = new Set(people.flatMap((p) => p.months.map((m) => m.payMonth.getTime()))).size
  return (
    <div className="space-y-3">
      {/* (the look-back comes with the data; the default 6 until it arrives) */}
      <RunPanel title={ARREARS_TITLE} hint={ARREARS_NOTE(data?.arrearsMonths ?? 6)} actions={people.length > PAGE && <SearchPill value={search} onChange={setSearch} />}>
        <FormError error={query.error} />
        {query.isPending ? (
          <RunArrearsSkeleton label="Loading the arrears" />
        ) : data && (people.length === 0 ? (
          <EmptyState className="py-5" title="No arrears" hint="Nothing approved earlier comes out differently now - or the pay is not worked out yet." />
        ) : (
          <>
            <RunTiles tiles={[count(people.length), count(months), data.seesAmounts ? inr(people.reduce((sum, p) => sum + (p.net ?? 0), 0)) : 'Hidden'].map((value, i) => ({ label: ARREAR_TILES[i]!, value }))} />
            {rows.length ? <ul aria-label="Arrears" className="divide-y divide-foreground/8 border-t border-foreground/8">{rows.map((p) => <ArrearPerson key={p.personId} person={p} open={turned.has(p.personId) !== people.length <= 3} onTurn={() => turn(p.personId)} />)}</ul> : <EmptyState className="py-5" title="Nobody matches" hint="Try another name or code." />}
            <RangePager label="Arrear pages" {...pager} />
          </>
        ))}
        {data && !data.seesAmounts && <p className="text-xs text-muted-foreground">The amounts need Salary View over the whole company as well.</p>}
      </RunPanel>
      {data && data.notes.length > 0 && <NotPaid runId={runId} notes={data.notes} canRecover={data.canRecover} />}
    </div>
  )
}

// One person's arrears: the months and the net of them; opened, each month's components - what it had, comes to, and is paid
function ArrearPerson({ person: p, open, onTurn }: { person: Person; open: boolean; onTurn: () => void }) {
  const who = p.name || p.employeeCode
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={onTurn} className="flex w-full items-center gap-3 rounded-2xl py-2.5 pr-1 text-left outline-none transition-colors hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring">
        <Initials name={who} />
        <span className="min-w-0 flex-1 md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] md:items-center md:gap-4">
          <span className="min-w-0"><span className="block truncate text-sm font-medium">{who}</span><span className="block text-xs text-muted-foreground">{p.employeeCode}</span></span>
          <span className="block truncate text-xs text-muted-foreground tabular-nums">{p.months.length > 3 ? `${p.months.length} months, ${MONTH.format(p.months[0]!.payMonth)} to ${MONTH.format(p.months.at(-1)!.payMonth)}` : p.months.map((m) => MONTH.format(m.payMonth)).join(', ')}</span>
        </span>
        {p.net !== null && <span className={cn('shrink-0 text-[15px] font-medium tabular-nums', p.net < 0 && 'text-negative-ink')}>{inr(p.net)}</span>}
        <ChevronDown aria-hidden className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="pb-3 md:pl-12">
          <Table aria-label={`Arrears of ${who}`} className="table-fixed text-[13px]">
            <TableHeader>
              <TableRow>{ARREAR_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: ARREAR_WIDTHS[i] }} className={cn(i > 0 && 'text-right')}>{h}</TableHead>)}</TableRow>
            </TableHeader>
            <TableBody>
              {p.months.flatMap((m) => [
                ...(p.months.length > 1 ? [<TableRow key={m.forRunId}><TableCell colSpan={4} className="text-xs font-medium">{MONTH.format(m.payMonth)}</TableCell></TableRow>] : []),
                ...m.lines.map((l) => (
                  <TableRow key={`${m.forRunId}-${l.component.id}-${l.kind}`}>
                    <TableCell className={cn('whitespace-normal', l.kind !== 'EARNING' && 'text-muted-foreground')}>{l.component.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{inr(l.was)}</TableCell>
                    <TableCell className="text-right tabular-nums">{inr(l.now)}</TableCell>
                    <TableCell className={cn('text-right font-medium tabular-nums', l.amount !== null && l.amount < 0 && 'text-negative-ink')}>{inr(l.amount)}</TableCell>
                  </TableRow>
                )),
              ])}
            </TableBody>
          </Table>
        </div>
      )}
    </li>
  )
}

// What the run lists instead of paying, by reason; an overpaid month can be recovered from here
function NotPaid({ runId, notes, canRecover }: { runId: number; notes: Note[]; canRecover: boolean }) {
  const [reason, setReason] = useState<ArrearNoteKey | ''>('')
  const [search, setSearch] = useState('')
  const [recovering, setRecovering] = useState<Note | null>(null)
  const reasons = [...new Set(notes.map((n) => n.reason))]
  const { rows, pager } = usePaged(notes.filter((n) => (!reason || n.reason === reason) && isNamed(n.employee ?? { name: 'Everyone of the month' }, search)), PAGE, `${reason}:${search}`)
  // every row leaves room for the amount and its button, so the columns line up
  const paid = rows.some((n) => n.amount !== null)
  return (
    <RunPanel title={NOTES_TITLE} hint={<ul className="space-y-1.5">{reasons.map((r) => <li key={r}><b className="font-medium">{ARREAR_NOTE[r][0]}:</b> {ARREAR_NOTE[r][1]}</li>)}</ul>} state={<span className="ml-1 text-sm font-normal text-muted-foreground tabular-nums">{count(notes.length)}</span>}>
      {(reasons.length > 1 || notes.length > PAGE) && (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
          {notes.length > PAGE && <SearchPill value={search} onChange={setSearch} />}
          {reasons.length > 1 && <FilterChips inline label="Reason" value={reason} options={[{ value: '' as const, label: 'Every reason', n: notes.length }, ...reasons.map((r) => ({ value: r, label: ARREAR_NOTE[r][0], n: notes.filter((n) => n.reason === r).length }))]} onChange={setReason} />}
        </div>
      )}
      {(reason || reasons.length === 1) && <p className="text-xs text-muted-foreground">{ARREAR_NOTE[reason || reasons[0]!][1]}</p>}
      {!rows.length && <EmptyState className="py-5" title="Nobody matches" hint="Try another name or reason." />}
      <ul className="divide-y divide-foreground/8">
        {rows.map((n, i) => (
          <li key={i} className="flex min-h-12 items-center justify-between gap-3 py-1.5 text-sm">
            <span className="min-w-0 flex-1 md:grid md:grid-cols-[minmax(0,5fr)_minmax(0,2fr)_minmax(0,3fr)] md:items-center md:gap-4">
              <span className="block min-w-0"><span className="block truncate font-medium">{n.employee?.name || (n.employee ? n.employee.employeeCode : 'Everyone of the month')}</span>{n.employee && <span className="block text-xs text-muted-foreground">{n.employee.employeeCode}</span>}</span>
              <span className="mr-2 text-xs text-muted-foreground md:mr-0">{n.forMonth ? MONTH.format(n.forMonth) : BEFORE_THIS_SYSTEM}</span>
              <span><Pill tone={n.reason === 'OVERPAID' || n.reason === 'NOT_WORKED_OUT' ? 'warning' : 'neutral'} className="py-0.5">{ARREAR_NOTE[n.reason][0]}</Pill></span>
            </span>
            <div className={cn('flex shrink-0 items-center justify-end gap-2', paid && 'md:w-52')}>
              {n.amount !== null && <span className="tabular-nums">{inr(n.amount)}</span>}
              {canRecover && n.reason === 'OVERPAID' && n.employee?.employeeCode && n.forRunId !== null && n.forMonth && n.amount !== null && (
                <Button size="sm" variant="secondary" className="h-9 rounded-full px-4" aria-label={`Recover ${MONTH.format(n.forMonth)} from ${n.employee.name}`} onClick={() => setRecovering(n)}>Recover</Button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <RangePager label="Not paid pages" {...pager} />
      {recovering && recovering.employee && recovering.forRunId !== null && recovering.forMonth && recovering.amount !== null && (
        <RecoverOverpaidDialog runId={runId} note={{ employee: recovering.employee, forRunId: recovering.forRunId, forMonth: recovering.forMonth, amount: recovering.amount }} onClose={() => setRecovering(null)} />
      )}
    </RunPanel>
  )
}
