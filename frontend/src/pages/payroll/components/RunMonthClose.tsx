import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { CircleAlert, CircleCheck, Lock, Undo2 } from 'lucide-react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from '@/components/ReasonDialog'
import { RunMonthCloseSkeleton } from '@/components/skeletons/payroll/RunMonthCloseSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDoneBy, formatMoney } from '@/lib/utils'
import { DEPOSIT_STATE, SCHEME, monthPath, type DepositStateKey, type Scheme } from './deposits-labels'
import {
  BLOCKERS_TITLE,
  BOOKS_MATCH,
  CLOSED_NOTE,
  CLOSE_LABEL,
  CLOSE_TITLE,
  DEPOSITS_LINK,
  DEPOSITS_PANEL_TITLE,
  DEPOSIT_LINE_COLUMNS,
  DEPOSIT_LINE_WIDTHS,
  HELD_COLUMNS,
  HELD_SALARIES_COLUMNS,
  HELD_SALARIES_TITLE,
  HELD_TITLE,
  HISTORY_TITLE,
  MISMATCH_COLUMNS,
  MISMATCH_TITLE,
  MONTH_NOTE,
  NEEDS_EDIT,
  NEEDS_VIEW,
  NO_DEPOSITS,
  NO_HISTORY,
  NO_PAYMENTS,
  PAYMENTS_LINK,
  PAYMENTS_RULE,
  PAYMENTS_TITLE,
  PAYMENT_TILES,
  REOPEN_LABEL,
  UNVERIFIED_NOTE,
} from './month-close-labels'
import { RUN_STATUS, monthLabel } from './payroll-labels'
import { count, monthParam, plural } from './payroll-month'
import { RangePager, RunPanel, RunTiles, SearchPill } from './RunPanel'
import { isNamed, usePaged } from './usePaged'

type Month = Awaited<ReturnType<typeof client.payroll.monthClose.get>>
const AREAS = ['PAYROLL', 'PAYROLL_PAYMENTS', 'STATUTORY_DEPOSITS'] as const
const LINK = 'inline-flex min-h-9 items-center text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground'
const money = (amount: number) => formatMoney(amount, 'INR')
const people = (n: number) => plural(n, 'person', 'people')
// of a list on the page: how many are named before "show all" or another page
const FEW = 6
const PAGE = 10

// The run page's Month close tab (2026-12-09): the company's pay month - its regular run and other runs together - with
// its books (salary payments: net pay = paid + in a batch + held + still owed; each statutory scheme deducted against
// deposited), what stops closing it, and closing / reopening it. Reading needs Payroll, Payroll payments and Statutory
// deposits - each at View over the whole company (the server answers "not found" otherwise, so it is not asked); closing
// and reopening each at Edit. `runStatus`: the run the page shows - the month's own runs come with its books.
export function RunMonthClose({ companyId, payMonth }: { companyId: number; payMonth: Date; runStatus: string }) {
  const { ready, can, coversWhole } = useAccess()
  const allowed = ready && AREAS.every((area) => can(area, 'READ') && coversWhole(area, 'READ', { companyId }))
  const mayEdit = ready && AREAS.every((area) => can(area, 'WRITE') && coversWhole(area, 'WRITE', { companyId }))
  const query = useQuery({ ...orpc.payroll.monthClose.get.queryOptions({ input: { companyId, payMonth } }), enabled: allowed })
  if (!ready) return <RunMonthCloseSkeleton />
  if (!allowed) return <RunPanel title={CLOSE_TITLE}><p className="text-sm text-muted-foreground">{NEEDS_VIEW}</p></RunPanel>
  if (query.isPending) return <RunMonthCloseSkeleton />
  if (!query.data) return <FormError error={query.error} />
  return <MonthBooks month={query.data} mayEdit={mayEdit} />
}

function MonthBooks({ month: m, mayEdit }: { month: Month; mayEdit: boolean }) {
  const [closing, setClosing] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [every, setEvery] = useState(false)
  const queryClient = useQueryClient()
  const reload = () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.monthClose.key() })
  const close = useMutation({ ...orpc.payroll.monthClose.close.mutationOptions(), onSuccess: () => setClosing(false), onSettled: reload })
  const reopen = useMutation({ ...orpc.payroll.monthClose.reopen.mutationOptions(), onSuccess: () => setReopening(false), onSettled: reload })
  const where = { companyId: m.company.id, payMonth: m.payMonth }
  const p = m.payments
  // several runs not final yet are one line - they are named, with their links, just above it
  const unfinished = m.runs.filter((r) => r.status !== 'FINALISED')
  const blockers = unfinished.length > 1 ? [`${count(unfinished.length)} runs are not approved yet`, ...m.blockers.filter((b) => !unfinished.some((r) => b.includes(`run #${r.id} is `)))] : m.blockers
  return (
    <div className="space-y-3">
      {/* the month, what stops closing it, and closing / reopening it */}
      <RunPanel
        title={`${monthLabel(m.payMonth)} · ${m.company.code}`}
        hint={MONTH_NOTE}
        state={<Pill tone={m.closed ? 'positive' : 'neutral'} className="ml-1">{m.closed ? 'Closed' : 'Open'}</Pill>}
        actions={
          m.closed
            ? m.canReopen && <Button variant="secondary" className="h-9 gap-1.5 rounded-full px-4" onClick={() => setReopening(true)}><Undo2 className="size-4" aria-hidden />{REOPEN_LABEL}</Button>
            : (m.canClose || mayEdit) && (
                <Button className="h-9 gap-1.5 rounded-full px-4" disabled={!m.canClose} title={m.canClose ? undefined : blockers.join(' · ') || undefined} onClick={() => setClosing(true)}>
                  <Lock className="size-4" aria-hidden />{CLOSE_LABEL}
                </Button>
              )
        }
      >
        {!m.canClose && !m.canReopen && !mayEdit && <p className="text-xs text-muted-foreground">{NEEDS_EDIT}</p>}
        {m.runs.length > 0 && <MonthRuns month={m} />}
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">{BLOCKERS_TITLE}</h3>
          {blockers.length > 0 ? (
            <>
              <ul className="space-y-1">
                {(every ? blockers : blockers.slice(0, FEW)).map((b) => (
                  <li key={b} className="flex items-start gap-2 text-sm"><CircleAlert className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-hidden />{b}</li>
                ))}
              </ul>
              {blockers.length > FEW && <button type="button" aria-expanded={every} className={LINK} onClick={() => setEvery((v) => !v)}>{every ? 'Show fewer' : `Show all ${blockers.length}`}</button>}
            </>
          ) : (
            <p role="status" className={cn('rounded-xl px-3 py-2 text-sm', m.closed ? 'bg-surface-2/60' : 'bg-positive/10 text-positive-ink')}>{m.closed ? CLOSED_NOTE : BOOKS_MATCH}</p>
          )}
          {m.closed && m.blockers.length > 0 && <p className="text-xs text-muted-foreground">{CLOSED_NOTE}</p>}
        </div>
      </RunPanel>

      {/* salary payments: net pay = paid + in a batch + held + still owed */}
      <RunPanel title={PAYMENTS_TITLE} actions={<Link to={`/manage/salary-payments?company=${m.company.id}`} className={LINK}>{PAYMENTS_LINK}</Link>}>
        {!p ? (
          <p className="text-sm text-muted-foreground">{NO_PAYMENTS}</p>
        ) : (
          <>
            <RunTiles tiles={PAYMENT_TILES.map(([key, label]) => ({ label, value: money(p.amounts[key]), note: people(key === 'net' ? p.count.people : p.count[key]), tone: key === 'owed' && p.amounts.owed > 0 ? 'warning' : undefined }))} />
            <p className={cn('flex items-start gap-1.5 text-xs', p.matches ? 'text-positive-ink' : 'text-warning-ink')}>
              {p.matches ? <CircleCheck className="size-4 shrink-0" aria-hidden /> : <CircleAlert className="size-4 shrink-0" aria-hidden />}
              {PAYMENTS_RULE} - {p.matches ? 'it adds up.' : 'it does not add up.'}
            </p>
            <BookPeople warns title={MISMATCH_TITLE} columns={MISMATCH_COLUMNS} widths={['50%', '25%', '25%']} amounts={2} people={p.mismatches} cells={(x) => [money(x.net), money(x.paid)]} />
            <BookPeople title={HELD_TITLE} columns={HELD_COLUMNS} widths={['35%', '20%', '45%']} amounts={1} people={p.held} cells={(h) => [money(h.amount), h.reason]} />
            <BookPeople title={HELD_SALARIES_TITLE} columns={HELD_SALARIES_COLUMNS} widths={['35%', '65%']} people={m.heldSalaries} cells={(h) => [h.reason]} />
          </>
        )}
      </RunPanel>

      {/* statutory deposits: each scheme deducted against deposited */}
      <RunPanel title={DEPOSITS_PANEL_TITLE} actions={<Link to={monthPath(m.company.id, m.payMonth)} className={LINK}>{DEPOSITS_LINK}</Link>}>
        {m.deposits.unverified && <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning-ink">{UNVERIFIED_NOTE}</p>}
        {m.deposits.lines.length === 0 ? (
          !m.deposits.unverified && <p className="text-sm text-muted-foreground">{NO_DEPOSITS}</p>
        ) : (
          <div>
            <Table aria-label={DEPOSITS_PANEL_TITLE} className="run-stack table-fixed text-[13px] sm:min-w-[620px]">
              <TableHeader>
                <TableRow>{DEPOSIT_LINE_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: DEPOSIT_LINE_WIDTHS[i] }} className={cn(i > 0 && i < 4 && 'text-right')}>{h}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {m.deposits.lines.map((l) => {
                  const [stateLabel, tone] = DEPOSIT_STATE[l.state as DepositStateKey] ?? [l.state, 'neutral']
                  return (
                    <TableRow key={`${l.scheme}-${l.stateCode ?? ''}`} className="[&>td]:align-top">
                      <TableCell className="font-medium whitespace-normal">{SCHEME[l.scheme as Scheme] ?? l.scheme}{l.stateCode && <span className="font-normal text-muted-foreground"> ({l.stateCode})</span>}</TableCell>
                      <TableCell data-label={DEPOSIT_LINE_COLUMNS[1]} className="text-right tabular-nums">{money(l.due)}</TableCell>
                      <TableCell data-label={DEPOSIT_LINE_COLUMNS[2]} className="text-right tabular-nums">{money(l.deposited)}</TableCell>
                      <TableCell data-label={DEPOSIT_LINE_COLUMNS[3]} className="text-right whitespace-normal tabular-nums">{l.leftOut.count ? <>{people(l.leftOut.count)}<span className="block text-xs text-muted-foreground">{money(l.leftOut.amount)}</span></> : '—'}</TableCell>
                      <TableCell data-label={DEPOSIT_LINE_COLUMNS[4]} className="whitespace-normal">
                        <Pill tone={tone}>{stateLabel}</Pill>
                        {standing(l) && <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">{standing(l)}</span>}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </RunPanel>

      {/* every close so far */}
      <RunPanel title={HISTORY_TITLE}>
          {m.closes.length === 0 ? (
            <p className="text-sm text-muted-foreground">{NO_HISTORY}</p>
          ) : (
            <ul className="divide-y divide-border/60">
              {m.closes.map((c) => (
                <li key={c.id} className="space-y-0.5 py-1.5 text-sm first:pt-0 last:pb-0">
                  <p>Closed {formatDoneBy(c.closedAt, c.closedBy)}</p>
                  {c.note && <p className="whitespace-pre-line break-words text-xs">{c.note}</p>}
                  {c.reopenedAt && <p className="break-words text-xs text-muted-foreground">Reopened {formatDoneBy(c.reopenedAt, c.reopenedBy)}{c.reopenReason ? ` - ${c.reopenReason}` : ''}</p>}
                </li>
              ))}
            </ul>
          )}
      </RunPanel>

      {closing && <CloseDialog month={m} pending={close.isPending} error={close.error ? errorMessage(close.error) : null} onConfirm={(note) => close.mutate({ ...where, note })} onClose={() => { if (!close.isPending) { setClosing(false); close.reset() } }} />}
      {reopening && (
        <ReasonDialog
          title={`Reopen ${monthLabel(m.payMonth)}?`}
          description="The close stays in the history; close the month again once its books match."
          label="Why it is reopened"
          confirm={REOPEN_LABEL}
          required
          destructive={false}
          pending={reopen.isPending}
          error={reopen.error ? errorMessage(reopen.error) : null}
          onConfirm={(reason) => reopen.mutate({ ...where, reason: reason ?? '' })}
          onClose={() => { if (!reopen.isPending) { setReopening(false); reopen.reset() } }}
        />
      )}
    </div>
  )
}

const RUN_NAME: Record<string, string> = { REGULAR: 'Regular', SETTLEMENT: 'Settlement', BONUS: 'Bonus', SUPPLEMENTARY: 'Supplementary', HELD: 'Held salaries' }

// The month's runs - a company may have dozens of settlements: those not final yet first, then the way to all of them
function MonthRuns({ month: m }: { month: Month }) {
  const runs = [...m.runs].sort((a, b) => Number(a.status === 'FINALISED') - Number(b.status === 'FINALISED'))
  return (
    <p className="text-xs text-muted-foreground">
      Runs:{' '}
      {runs.slice(0, FEW).map((r, i) => (
        <span key={r.id}>
          {i > 0 && ' · '}
          <Link to={`/manage/payroll/${r.id}${r.kind === 'SETTLEMENT' ? '?tab=settlement' : ''}`} className="underline underline-offset-4">{RUN_NAME[r.kind] ?? r.kind} #{r.id}</Link>{' '}
          {RUN_STATUS[r.status as keyof typeof RUN_STATUS] ?? r.status}
        </span>
      ))}
      {runs.length > FEW && <> · <Link to={`/manage/payroll?month=${monthParam(m.payMonth)}&company=${m.company.id}`} className="underline underline-offset-4">all {count(runs.length)} runs</Link></>}
    </p>
  )
}

// People of the month's books by name, a page at a time, found by name once there is more than one. `cells`: what stands
// beside each name, in the columns' order; `amounts`: how many of them, from the first, are money
function BookPeople<T extends { employeeCode: string; name: string }>({ title, columns, widths, amounts = 0, people: all, cells, warns }: { title: string; columns: readonly string[]; widths: readonly string[]; amounts?: number; people: readonly T[]; cells: (person: T) => string[]; warns?: boolean }) {
  const [search, setSearch] = useState('')
  const { rows, pager } = usePaged(all.filter((p) => isNamed(p, search)), PAGE, search)
  if (!all.length) return null
  return (
    <div data-list className="scroll-mt-24 space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={cn('text-sm font-medium', warns && 'text-warning-ink')}>{title} <span className="ml-1 text-xs font-normal text-muted-foreground tabular-nums">{count(all.length)}</span></h3>
        {all.length > PAGE && <SearchPill value={search} onChange={setSearch} />}
      </div>
      {rows.length ? (
        <Table aria-label={title} className="run-stack table-fixed text-[13px]">
          <TableHeader>
            <TableRow>{columns.map((h, i) => <TableHead key={h} style={{ width: widths[i] }} className={cn(i > 0 && i <= amounts && 'text-right')}>{h}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((p) => (
              <TableRow key={p.employeeCode} className="[&>td]:align-top">
                <TableCell><p className="truncate font-medium">{p.name || p.employeeCode}</p><p className="text-xs text-muted-foreground">{p.employeeCode}</p></TableCell>
                {cells(p).map((text, i) => <TableCell key={columns[i + 1]} data-label={columns[i + 1]} className={cn('whitespace-normal tabular-nums', i < amounts && 'text-right')}><span className="line-clamp-3 break-words" title={text}>{text}</span></TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="py-3 text-sm text-muted-foreground">Nobody matches.</p>
      )}
      <RangePager label={`${title} pages`} {...pager} />
    </div>
  )
}

// What is left of a scheme's month in words: still to deposit, deposited above what is due, or filed and not paid yet
function standing(l: Month['deposits']['lines'][number]) {
  if (l.difference > 0) return `${money(l.difference)} still to deposit${l.filedUnpaid > 0 ? ` (${money(l.filedUnpaid)} filed, not paid)` : ''}`
  if (l.difference < 0) return `${money(-l.difference)} more than due`
  return ''
}

// Closing the month - the figures of this moment are kept with the close; an optional note goes with them
function CloseDialog({ month, pending, error, onConfirm, onClose }: { month: Month; pending: boolean; error: string | null; onConfirm: (note: string | undefined) => void; onClose: () => void }) {
  const [note, setNote] = useState('')
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={!!note.trim()} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Close {monthLabel(month.payMonth)} · {month.company.code}?</DialogTitle>
        <DialogDescription>The figures of this moment are kept with the close. Held pay can still be released and paid and a late deposit recorded; reopening needs a reason.</DialogDescription>
      </DialogHeader>
      <div className="space-y-1">
        <label htmlFor="month-close-note" className="text-xs font-medium text-muted-foreground">Note (optional)</label>
        <Textarea id="month-close-note" className="rounded-xl" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} disabled={pending} />
      </div>
      {error && <p role="alert" className="text-sm text-negative-ink">{error}</p>}
      <DialogFooter>
        <DialogCancel disabled={pending} />
        <Button disabled={pending} onClick={() => onConfirm(note.trim() || undefined)}>{pending ? 'Closing…' : CLOSE_LABEL}</Button>
      </DialogFooter>
    </FormDialog>
  )
}
