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

type Month = Awaited<ReturnType<typeof client.payroll.monthClose.get>>
const AREAS = ['PAYROLL', 'PAYROLL_PAYMENTS', 'STATUTORY_DEPOSITS'] as const
const money = (amount: number) => formatMoney(amount, 'INR')
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`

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
  if (!allowed) return <p className="surface-card p-3 text-sm text-muted-foreground shadow-card sm:p-4">{NEEDS_VIEW}</p>
  if (query.isPending) return <RunMonthCloseSkeleton />
  if (!query.data) return <FormError error={query.error} />
  return <MonthBooks month={query.data} mayEdit={mayEdit} />
}

function MonthBooks({ month: m, mayEdit }: { month: Month; mayEdit: boolean }) {
  const [closing, setClosing] = useState(false)
  const [reopening, setReopening] = useState(false)
  const queryClient = useQueryClient()
  const reload = () => void queryClient.invalidateQueries({ queryKey: orpc.payroll.monthClose.key() })
  const close = useMutation({ ...orpc.payroll.monthClose.close.mutationOptions(), onSuccess: () => setClosing(false), onSettled: reload })
  const reopen = useMutation({ ...orpc.payroll.monthClose.reopen.mutationOptions(), onSuccess: () => setReopening(false), onSettled: reload })
  const where = { companyId: m.company.id, payMonth: m.payMonth }
  const p = m.payments
  return (
    <div className="space-y-3">
      {/* the month and what stops closing it */}
      <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-medium">{monthLabel(m.payMonth)} · {m.company.code}</h2>
            <p className="text-xs text-muted-foreground">{m.company.name}</p>
          </div>
          <Pill tone={m.closed ? 'positive' : 'neutral'}>{m.closed ? 'Closed' : 'Open'}</Pill>
        </div>
        <p className="text-xs text-muted-foreground">{MONTH_NOTE}</p>
        {m.runs.length > 0 && (
          <p className="text-xs text-muted-foreground">
            Runs:{' '}
            {m.runs.map((r, i) => (
              <span key={r.id}>
                {i > 0 && ' · '}
                <Link to={`/manage/payroll/${r.id}${r.kind === 'SETTLEMENT' ? '?tab=settlement' : ''}`} className="underline underline-offset-4">{r.kind === 'SETTLEMENT' ? 'Settlement' : r.kind === 'BONUS' ? 'Bonus' : r.kind === 'SUPPLEMENTARY' ? 'Supplementary' : r.kind === 'HELD' ? 'Held salaries' : 'Regular'} #{r.id}</Link>{' '}
                {RUN_STATUS[r.status as keyof typeof RUN_STATUS] ?? r.status}
              </span>
            ))}
          </p>
        )}
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">{BLOCKERS_TITLE}</h3>
          {m.blockers.length > 0 ? (
            <ul className="space-y-1">
              {m.blockers.map((b) => (
                <li key={b} className="flex items-start gap-2 text-sm"><CircleAlert className="mt-0.5 size-4 shrink-0 text-warning-ink" aria-hidden />{b}</li>
              ))}
            </ul>
          ) : (
            <p role="status" className={cn('rounded-xl px-3 py-2 text-sm', m.closed ? 'bg-surface-2/60' : 'bg-positive/10 text-positive-ink')}>{m.closed ? CLOSED_NOTE : BOOKS_MATCH}</p>
          )}
          {m.closed && m.blockers.length > 0 && <p className="text-xs text-muted-foreground">{CLOSED_NOTE}</p>}
        </div>
      </section>

      {/* salary payments: net pay = paid + in a batch + held + still owed */}
      <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">{PAYMENTS_TITLE}</h2>
          <Link to={`/manage/salary-payments?company=${m.company.id}`} className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">{PAYMENTS_LINK}</Link>
        </div>
        {!p ? (
          <p className="text-sm text-muted-foreground">{NO_PAYMENTS}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {PAYMENT_TILES.map(([key, title], i) => (
                <div key={key} className={cn('min-w-0 rounded-2xl bg-surface-2/60 px-3 py-2', i === 0 && 'col-span-2 sm:col-span-1')}>
                  <p className="text-xs text-muted-foreground">{title}</p>
                  <p className="truncate text-base font-medium tabular-nums">{money(p.amounts[key])}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">{people(key === 'net' ? p.count.people : p.count[key])}</p>
                </div>
              ))}
            </div>
            <p className={cn('flex items-start gap-1.5 text-xs', p.matches ? 'text-positive-ink' : 'text-warning-ink')}>
              {p.matches ? <CircleCheck className="size-4 shrink-0" aria-hidden /> : <CircleAlert className="size-4 shrink-0" aria-hidden />}
              {PAYMENTS_RULE} - {p.matches ? 'it adds up.' : 'it does not add up.'}
            </p>
            {p.held.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-sm font-medium">{HELD_TITLE}</h3>
                <div className="overflow-x-auto">
                  <Table aria-label={HELD_TITLE} className="min-w-[480px] table-fixed text-[13px]">
                    <TableHeader>
                      <TableRow>{HELD_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: ['35%', '20%', '45%'][i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
                    </TableHeader>
                    <TableBody>
                      {p.held.map((h) => (
                        <TableRow key={h.employeeCode} className="[&>td]:align-top">
                          <TableCell className="px-2 py-1.5"><p className="font-medium">{h.name || h.employeeCode}</p><p className="text-xs text-muted-foreground">{h.employeeCode}</p></TableCell>
                          <TableCell className="px-2 py-1.5 tabular-nums">{money(h.amount)}</TableCell>
                          <TableCell className="whitespace-normal break-words px-2 py-1.5">{h.reason}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
            {m.heldSalaries.length > 0 && (
              <div>
                <h3 className="text-sm font-medium">{HELD_SALARIES_TITLE}</h3>
                <ul className="divide-y divide-border/60">
                  {m.heldSalaries.map((h) => (
                    <li key={h.employeeCode} className="py-1.5 text-[13px]">
                      <span className="font-medium">{h.name || h.employeeCode}</span> <span className="text-xs text-muted-foreground">{h.employeeCode} · {h.reason}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {p.mismatches.length > 0 && (
              <div className="space-y-1">
                <h3 className="text-sm font-medium text-warning-ink">{MISMATCH_TITLE}</h3>
                <div className="overflow-x-auto">
                  <Table aria-label={MISMATCH_TITLE} className="min-w-[420px] table-fixed text-[13px]">
                    <TableHeader>
                      <TableRow>{MISMATCH_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: ['50%', '25%', '25%'][i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
                    </TableHeader>
                    <TableBody>
                      {p.mismatches.map((x) => (
                        <TableRow key={x.employeeCode} className="[&>td]:align-top">
                          <TableCell className="px-2 py-1.5"><p className="font-medium">{x.name || x.employeeCode}</p><p className="text-xs text-muted-foreground">{x.employeeCode}</p></TableCell>
                          <TableCell className="px-2 py-1.5 tabular-nums">{money(x.net)}</TableCell>
                          <TableCell className="px-2 py-1.5 tabular-nums">{money(x.paid)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* statutory deposits: each scheme deducted against deposited */}
      <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">{DEPOSITS_PANEL_TITLE}</h2>
          <Link to={monthPath(m.company.id, m.payMonth)} className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">{DEPOSITS_LINK}</Link>
        </div>
        {m.deposits.unverified && <p role="status" className="rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning-ink">{UNVERIFIED_NOTE}</p>}
        {m.deposits.lines.length === 0 ? (
          !m.deposits.unverified && <p className="text-sm text-muted-foreground">{NO_DEPOSITS}</p>
        ) : (
          <div className="overflow-x-auto">
            <Table aria-label={DEPOSITS_PANEL_TITLE} className="min-w-[620px] table-fixed text-[13px]">
              <TableHeader>
                <TableRow>{DEPOSIT_LINE_COLUMNS.map((h, i) => <TableHead key={h} style={{ width: DEPOSIT_LINE_WIDTHS[i] }} className="h-8 px-2 text-xs">{h}</TableHead>)}</TableRow>
              </TableHeader>
              <TableBody>
                {m.deposits.lines.map((l) => {
                  const [stateLabel, tone] = DEPOSIT_STATE[l.state as DepositStateKey] ?? [l.state, 'neutral']
                  return (
                    <TableRow key={`${l.scheme}-${l.stateCode ?? ''}`} className="[&>td]:align-top">
                      <TableCell className="whitespace-normal px-2 py-1.5">{SCHEME[l.scheme as Scheme] ?? l.scheme}{l.stateCode && <span className="text-muted-foreground"> ({l.stateCode})</span>}</TableCell>
                      <TableCell className="px-2 py-1.5 tabular-nums">{money(l.due)}</TableCell>
                      <TableCell className="px-2 py-1.5 tabular-nums">{money(l.deposited)}</TableCell>
                      <TableCell className="whitespace-normal px-2 py-1.5 tabular-nums">{l.leftOut.count ? <>{people(l.leftOut.count)}<span className="block text-xs text-muted-foreground">{money(l.leftOut.amount)}</span></> : '—'}</TableCell>
                      <TableCell className="whitespace-normal px-2 py-1.5">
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
      </section>

      {/* closing / reopening, and every close so far */}
      <section className="space-y-3 surface-card p-3 shadow-card sm:p-4">
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-medium">{CLOSE_TITLE}</h2>
          {m.closed
            ? m.canReopen && <Button variant="secondary" className="min-h-9 gap-1.5 rounded-full" onClick={() => setReopening(true)}><Undo2 className="size-4" aria-hidden />{REOPEN_LABEL}</Button>
            : (m.canClose || mayEdit) && (
                <Button variant="gold" className="min-h-9 gap-1.5 rounded-full" disabled={!m.canClose} title={m.canClose ? undefined : m.blockers.join(' · ') || undefined} onClick={() => setClosing(true)}>
                  <Lock className="size-4" aria-hidden />{CLOSE_LABEL}
                </Button>
              )}
        </div>
        {!m.canClose && !m.canReopen && !mayEdit && <p className="text-xs text-muted-foreground">{NEEDS_EDIT}</p>}
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">{HISTORY_TITLE}</h3>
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
        </div>
      </section>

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
        <Button variant="gold" disabled={pending} onClick={() => onConfirm(note.trim() || undefined)}>{pending ? 'Closing…' : CLOSE_LABEL}</Button>
      </DialogFooter>
    </FormDialog>
  )
}
