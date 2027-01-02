import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type CSSProperties, useDeferredValue, useState } from 'react'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { RunPeopleSkeleton } from '@/components/skeletons/payroll/RunPeopleSkeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { type client, orpc } from '@/lib/orpc'
import { cn, formatDate, formatMoney } from '@/lib/utils'
import { PersonDetails } from './PersonDetails'
import { HOLD_REASON, HOLD_WHAT, PEOPLE_COLUMNS, PEOPLE_FLAGS, PEOPLE_WIDTHS, PEOPLE_WIDTHS_NO_MONEY, dayCount } from './payroll-labels'
import { RunHeldList } from './RunHeldList'
import { FilterChips, Initials, RangePager, RunPanel, SearchPill } from './RunPanel'
import type { PeopleFlag, RunView } from './run-steps'

const PAGE = 50
type Counts = { all: number; noSalary: number; changed: number; hasInputs: number; notInPeriod: number; unpaidDays: number; unclearDays: number; allAbsent: number; payNotWorkedOut: number; manualHold: number; noPf: number }
type Person = Awaited<ReturnType<typeof client.payroll.people.list>>['items'][number]

// The people of a run: who is paid, for how many days - paid and unpaid once the pay is worked out from the locked attendance
// (stage 3) - with what salary, what they earned and their net pay (if the viewer may see salaries). `flag`: only those it
// names - in the page's address, so the run's figures and steps open the list already narrowed. `period`: the run's pay
// period - a person's own days are named only where they differ. Cards on a phone; no monthly gross on a tablet or a small laptop (the steps stand beside the list). "Held by
// HR" lists the run's held people with why and what may be done (RunHeldList), as the run names them.
export function RunPeople({ runId, run, canChange, flag, onFlag, money }: { runId: number; run?: RunView; canChange: boolean; flag: PeopleFlag; onFlag: (flag: PeopleFlag) => void; money: boolean }) {
  const [search, setSearch] = useState('')
  // the page of this very list: another filter or name starts at its first page
  const [at, setAt] = useState({ flag, page: 1 })
  const page = at.flag === flag ? at.page : 1
  const setPage = (next: number) => setAt({ flag, page: next })
  const [open, setOpen] = useState<number | null>(null)
  const deferred = useDeferredValue(search.trim())
  const query = useQuery({
    ...orpc.payroll.people.list.queryOptions({ input: { runId, search: deferred || undefined, flag: flag || undefined, page, pageSize: PAGE } }),
    placeholderData: keepPreviousData,
  })
  const data = query.data
  const period = run && { from: run.payFrom, to: run.payTo }
  const held = flag === 'MANUAL_HOLD' && run
  const stale = query.isFetching || search.trim() !== deferred
  const chips = data ? PEOPLE_FLAGS.map((f) => ({ ...f, n: f.value === 'MANUAL_HOLD' && run ? run.heldPeople.length : countOf(data.counts, f.value) })).filter((f) => f.n > 0 || f.value === flag || !f.value) : PEOPLE_FLAGS.filter((f) => !f.value || f.value === flag)
  const columns = PEOPLE_COLUMNS.map((name, i) => ({ name, i })).filter(({ i }) => !data?.salaryHidden || i < 2 || i > 4)
  const widths = data?.salaryHidden ? PEOPLE_WIDTHS_NO_MONEY : PEOPLE_WIDTHS
  return (
    <RunPanel label="People of the run">
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2">
        <SearchPill className="sm:max-w-48 sm:flex-[1_0_10rem]" value={search} onChange={(text) => { setSearch(text); setPage(1) }} />
        {(!data || chips.length > 1) && <FilterChips inline most={data && data.counts.all > 999 ? 3 : 4} label="Show" value={flag} options={chips} onChange={onFlag} />}
        {query.isPending && ['w-28', 'w-36', 'w-24'].map((w) => <Skeleton key={w} className={cn('hidden h-9 rounded-full sm:block', w)} />)}
      </div>
      <FormError error={query.error} />
      {held ? <RunHeldList run={held} search={deferred} onOpen={setOpen} /> : query.isPending ? <RunPeopleSkeleton money={money} /> : data && (data.total === 0 ? (
        <EmptyState className="py-6" title={data.counts.all ? 'Nobody matches' : 'Nobody is in this run'} hint={data.counts.all ? 'Try another name or filter.' : 'Nobody worked for this company in the pay period by the job timeline. Refresh after adding employees.'} />
      ) : (
        <div className={cn('transition-opacity', stale && 'opacity-50')}>
          <ul aria-label="People in the run" className="divide-y divide-foreground/8 md:hidden">
            {data.items.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => setOpen(p.id)} className="flex w-full items-start gap-3 rounded-2xl py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Initials name={p.name || p.employeeCode} />
                  <span className="min-w-0 flex-1 space-y-2">
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{p.name || p.employeeCode}</span>
                        <span className="block text-xs text-muted-foreground">{p.employeeCode}</span>
                      </span>
                      {!data.salaryHidden && <span className="text-base tabular-nums">{rupees(p.netPay)}</span>}
                    </span>
                    <Days person={p} period={period} />
                    <Notes person={p} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
            <Table aria-label="People in the run" className="table-fixed text-[13px]">
              <TableHeader>
                <TableRow>{columns.map(({ name, i }, n) => <TableHead key={name} style={{ width: widths[n] }} className={cn(i > 1 && i < 5 && 'text-right', i === 2 && 'max-lg:hidden xl:max-[88rem]:hidden')}>{name}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((p) => (
                  <TableRow key={p.id} className="cursor-pointer" onClick={() => setOpen(p.id)}>
                    <TableCell>
                      <span className="flex items-center gap-3">
                        <Initials name={p.name || p.employeeCode} />
                        <span className="min-w-0">
                          <button type="button" className="block max-w-full truncate rounded text-left text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={(e) => { e.stopPropagation(); setOpen(p.id) }}>{p.name || p.employeeCode}</button>
                          <span className="block text-xs text-muted-foreground">{p.employeeCode}</span>
                        </span>
                      </span>
                    </TableCell>
                    <TableCell><Days person={p} period={period} /></TableCell>
                    {!data.salaryHidden && (
                      <>
                        <TableCell className="text-right text-muted-foreground tabular-nums max-lg:hidden xl:max-[88rem]:hidden">{rupees(p.monthlyGross)}</TableCell>
                        <TableCell className="text-right tabular-nums">{rupees(p.earnedGross)}</TableCell>
                        <TableCell className="text-right text-[15px] font-medium tabular-nums">{rupees(p.netPay)}</TableCell>
                      </>
                    )}
                    <TableCell><Notes person={p} line /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      ))}
      {data && !held && <RangePager label="People pages" page={page} size={PAGE} total={data.total} busy={stale} onPage={setPage} />}
      {open !== null && <PersonDetails runId={runId} personId={open} canChange={canChange} close={() => setOpen(null)} />}
    </RunPanel>
  )
}

const rupees = (amount: number | null) => (amount === null ? '—' : formatMoney(amount, 'INR'))

// Their days as a bar: paid, to check, unpaid - of the days they are in the run (only those, until the pay is worked out)
function Days({ person: p, period }: { person: Person; period?: { from: Date; to: Date } }) {
  const paid = p.paidDays, unpaid = p.unpaidDays ?? 0, check = p.unclearDays ?? 0
  const parts = [{ key: 'paid', n: paid ?? 0 }, { key: 'check', n: check }, { key: 'unpaid', n: unpaid }].filter((d) => d.n > 0)
  const own = p.from && p.to && period && (p.from.getTime() !== period.from.getTime() || p.to.getTime() !== period.to.getTime())
  return (
    <span className="block text-xs text-muted-foreground tabular-nums">
      <span className="flex max-w-[9.5rem] flex-wrap items-baseline justify-between gap-x-2">
        <span>
          {paid === null ? `${dayCount(p.days)} days` : <><b className="text-sm font-medium text-foreground">{dayCount(paid)}</b> of {p.days}</>}
        </span>
        {unpaid > 0 && <span className="text-negative-ink">{dayCount(unpaid)} unpaid</span>}
      </span>
      {paid !== null && (
        <span aria-hidden className="run-days mt-1">
          {parts.length ? parts.map((d) => <i key={d.key} data-day={d.key} style={{ '--share': d.n } as CSSProperties} />) : <i data-day="none" style={{ '--share': 1 } as CSSProperties} />}
        </span>
      )}
      {own && <span className="mt-1 block whitespace-normal">{formatDate(p.from)} – {formatDate(p.to)}</span>}
    </span>
  )
}

// What to know about them, as pills, what needs a look first: three, or two and how many more - in the table (`line`) the
// first and how many more, so every row is as tall (their details say all)
function Notes({ person: p, line }: { person: Person; line?: boolean }) {
  const why = p.payStatus === 'HELD' ? p.heldFor.filter((r) => !['NO_SALARY', 'DAYS_MISSING', 'NOT_IN_PERIOD', 'MANUAL_HOLD'].includes(r)) : []
  const notes = [
    p.hold && { text: p.hold.what === 'SALARY' ? 'Salary held back' : 'Payment held', warns: true, title: `${HOLD_WHAT[p.hold.what][0]} held: ${p.hold.reason}` },
    p.payStatus === 'AGAIN' && { text: 'Work out again', warns: true },
    ...why.map((r) => ({ text: HOLD_REASON[r], warns: true })),
    // (the reason says it - this only where no other note does)
    p.payStatus === 'HELD' && p.hold?.what !== 'SALARY' && !why.length && !p.flags.noSalary && !p.flags.unclearDays && !p.flags.notInPeriod && { text: 'Cannot be worked out', warns: true },
    p.flags.noSalary && { text: 'No salary', warns: true },
    p.flags.unclearDays && { text: `Check ${dayCount(p.unclearDays ?? 0)} ${p.unclearDays === 1 ? 'day' : 'days'}`, warns: true },
    p.flags.allAbsent && { text: 'Absent throughout', warns: true },
    p.flags.notInPeriod && { text: 'Not in the period', warns: true },
    p.flags.noPf && { text: 'No PF', warns: false },
    p.flags.changed && { text: 'Changed', warns: false },
    p.inputs > 0 && { text: `${p.inputs} ${p.inputs === 1 ? 'input' : 'inputs'}`, warns: false },
  ].filter((n): n is { text: string; warns: boolean; title?: string } => !!n)
  const shown = line ? 1 : notes.length > 3 ? 2 : 3
  return (
    <span className={cn('flex gap-1', !line && 'flex-wrap')}>
      {notes.slice(0, shown).map((n) => <Pill key={n.text} tone={n.warns ? 'warning' : 'neutral'} className={line ? 'min-w-0' : 'whitespace-normal'}><span className={cn(line && 'truncate')} title={n.title ?? n.text}>{n.text}</span></Pill>)}
      {notes.length > shown && <Pill tone="neutral" className="shrink-0"><span title={notes.slice(shown).map((n) => n.text).join(', ')}>+{notes.length - shown}{!line && ' more'}</span></Pill>}
    </span>
  )
}

function countOf(counts: Counts, flag: PeopleFlag) {
  return { '': counts.all, NO_SALARY: counts.noSalary, CHANGED: counts.changed, HAS_INPUTS: counts.hasInputs, NOT_IN_PERIOD: counts.notInPeriod, UNPAID_DAYS: counts.unpaidDays, UNCLEAR_DAYS: counts.unclearDays, ALL_ABSENT: counts.allAbsent, PAY_NOT_WORKED_OUT: counts.payNotWorkedOut, MANUAL_HOLD: counts.manualHold, NO_PF: counts.noPf }[flag]
}
