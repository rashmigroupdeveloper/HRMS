import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Clock3, Lock, LockOpen } from 'lucide-react'
import { useState } from 'react'
import { ExportButton } from '@/components/ExportButton'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from '@/components/ReasonDialog'
import { LockChecklistSkeleton } from '@/components/skeletons/payroll/LockChecklistSkeleton'
import { MonthLockSkeleton } from '@/components/skeletons/payroll/MonthLockSkeleton'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDate, formatDateTime, formatDoneBy } from '@/lib/utils'
import { LOCK_CHECKS, LOCK_HINT, LOCK_TITLE } from './payroll-labels'
import { YearStepper } from './YearStepper'

type MonthRow = Awaited<ReturnType<typeof client.attendance.locks.months>>['months'][number]

// "Jan" - a month's name on the strip
const shortMonth = (m: MonthRow) => new Date(Date.UTC(m.year, m.month - 1, 1)).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short' })
// a month's state, as its chip and its pill say it (quiet: a tint and the words, never a strong fill)
function lockState(m: MonthRow) {
  if (m.locked) return { label: 'Locked', tone: 'neutral' as const }
  if (m.ended && m.lockableFrom) return { label: 'Waiting for regularization', tone: 'info' as const }
  if (m.ended) return { label: 'Ready to lock', tone: 'warning' as const }
  return { label: 'Not over yet', tone: 'neutral' as const }
}
// the month opened first: the earliest month that is over and not locked (the one to act on), else the latest month over
const focusOf = (months: MonthRow[]) => months.find((m) => m.ended && !m.locked) ?? [...months].reverse().find((m) => m.ended) ?? months[0]!

// The attendance month lock - the Payroll page's "Attendance lock" tab (`?tab=lock`; moved from Attendance setup, the user
// 2026-12-17; made compact with the page's redesign and given its own tab, 2026-12-18): one lock for the whole group, with its own area - Payroll month lock, for all companies:
// View sees the months, Edit locks and opens again. The year as a strip of twelve months (locked quiet grey, over and open
// a warning ring - the one to act on - waiting for its last regularization windows an info ring, not over yet hatched; no
// gold: the page's one gold is "New payroll run"); the month chosen on
// it below - every month over and not locked first, each with its facts and actions: "Lock" shows what is still open (a warning - it does not block), works the month
// out once more and locks it; "Open again" needs a reason. `initialYear`: the pay month's (in January, last year's
// December). The month's start day stays on Attendance setup. Keep MonthLockSkeleton in step.
export function MonthLockSection({ initialYear, className }: { initialYear: number; className?: string }) {
  const queryClient = useQueryClient()
  const [year, setYear] = useState(initialYear)
  const [chosen, choose] = useState<number | null>(null)
  const { coversGroup } = useAccess()
  const sees = coversGroup('PAYROLL_MONTH_LOCK', 'READ')
  const canLock = coversGroup('PAYROLL_MONTH_LOCK')
  const months = useQuery({ ...orpc.attendance.locks.months.queryOptions({ input: { year } }), enabled: sees })
  const [locking, setLocking] = useState<MonthRow | null>(null)
  const [opening, setOpening] = useState<MonthRow | null>(null)
  // a lock changes attendance and what payroll may work out
  const refresh = () => void Promise.all([queryClient.invalidateQueries({ queryKey: orpc.attendance.key() }), queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })])
  const unlock = useMutation(orpc.attendance.locks.unlock.mutationOptions({ onSuccess: () => (refresh(), setOpening(null)) }))
  const list = months.data?.months
  const lockedCount = list?.filter((m) => m.locked).length
  const month = list ? (list.find((m) => m.month === chosen) ?? focusOf(list)) : undefined
  const open = list?.filter((m) => m.ended && !m.locked) ?? []

  return (
    <section id="month-lock" aria-labelledby="month-lock-title" className={cn('home-panel min-w-0 space-y-3 p-5', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <h2 id="month-lock-title" className="flex items-center gap-2 text-xl font-medium tracking-tight">
            {LOCK_TITLE}
            <InfoTip label="About the attendance month lock">{LOCK_HINT}</InfoTip>
          </h2>
          {sees && months.isPending && <Skeleton className="h-6 w-24" />}
          {lockedCount !== undefined && (
            <p className="text-sm whitespace-nowrap text-muted-foreground tabular-nums">
              <span className="text-2xl font-light text-foreground">{lockedCount}</span> / 12 locked
            </p>
          )}
        </div>
        {sees && (
          <div className="flex items-center gap-1.5">
            <YearStepper year={year} onChange={(y) => (setYear(y), choose(null))} />
            <ExportButton disabled={!months.data || months.isFetching} load={() => client.attendance.locks.export({ year })} />
          </div>
        )}
      </div>
      {!sees && <p className="text-sm text-muted-foreground">One lock covers every company - it needs Payroll month lock for all companies.</p>}
      <FormError error={months.error ?? unlock.error} />
      {sees && months.isPending && <MonthLockSkeleton label="Loading the months" />}
      {list && month && (
        <>
          <ul className="grid grid-cols-6 gap-1.5 sm:grid-cols-12" aria-label={`Attendance months of ${year}`}>
            {list.map((m) => {
              const state = lockState(m)
              return (
                <li key={m.month}>
                  <button
                    type="button"
                    onClick={() => choose(m.month)}
                    aria-pressed={m.month === month.month}
                    aria-label={`${m.name}: ${state.label}`}
                    className={cn(
                      'flex h-12 w-full flex-col items-center justify-center gap-0.5 rounded-xl text-xs outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring',
                      m.locked
                        ? 'bg-surface-2 text-muted-foreground'
                        : m.ended && m.lockableFrom
                          ? 'bg-card text-info-ink ring-1 ring-info/40 ring-inset'
                          : m.ended
                            ? 'bg-card font-medium text-warning-ink ring-1 ring-warning/60 ring-inset'
                            : 'u-hatch text-muted-foreground ring-1 ring-border ring-inset',
                      m.month === month.month && 'ring-2 ring-foreground ring-inset',
                    )}
                  >
                    {shortMonth(m)}
                    {m.locked ? <Lock aria-hidden className="size-3" /> : m.ended && m.lockableFrom ? <Clock3 aria-hidden className="size-3" /> : <span aria-hidden className={cn('size-1.5 rounded-full', m.ended ? 'bg-warning' : 'bg-transparent')} />}
                  </button>
                </li>
              )
            })}
          </ul>
          {/* every month over and not locked (oldest first - the ones to act on), then the month chosen when it is not one of them */}
          <ul className="space-y-1.5">
            {[...open, ...(open.some((m) => m.month === month.month) ? [] : [month])].map((m) => (
              <li key={m.month} className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl bg-surface-2/60 px-4 py-2.5', chosen !== null && m.month === month.month && 'ring-1 ring-foreground/25 ring-inset')}>
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{m.name}</p>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatDate(m.from)} – {formatDate(m.to)}
                    </span>
                    <Pill tone={lockState(m).tone}>{lockState(m).label}</Pill>
                  </div>
                  {/* the pill says "Ready to lock" / "Not over yet" already; who locked it, and until when it waits, it cannot */}
                  {(m.locked || (m.ended && m.lockableFrom)) && (
                    <p className="text-sm text-muted-foreground">{m.locked ? `Locked ${formatDoneBy(m.locked.at, m.locked.by)}` : `Can be locked from ${formatDateTime(m.lockableFrom)}`}</p>
                  )}
                  {m.reopened.length > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Reopened {m.reopened.length === 1 ? 'once' : `${m.reopened.length} times`} · {m.reopened[0]!.reason}
                    </p>
                  )}
                </div>
                {canLock &&
                  (m.locked ? (
                    <Button variant="ghost" size="sm" className="min-h-9 rounded-full hover:bg-card" onClick={() => setOpening(m)}>
                      <LockOpen /> Open again
                    </Button>
                  ) : (
                    m.ended &&
                    !m.lockableFrom && (
                      <Button variant="outline" size="sm" className="min-h-9 rounded-full bg-card" aria-label={`Lock ${m.name}`} onClick={() => setLocking(m)}>
                        <Lock /> Lock
                      </Button>
                    )
                  ))}
              </li>
            ))}
          </ul>
        </>
      )}
      {locking && <LockDialog month={locking} onClose={() => setLocking(null)} onLocked={refresh} />}
      {opening && (
        <ReasonDialog
          title={`Open ${opening.name} again?`}
          description="Its days can change again (punches, corrections, roster days) until it is locked again. The reason is kept."
          label="Why"
          confirm="Open again"
          required
          pending={unlock.isPending}
          error={unlock.error ? errorMessage(unlock.error) : null}
          onConfirm={(reason) => unlock.mutate({ year: opening.year, month: opening.month, reason: reason ?? '' })}
          onClose={() => setOpening(null)}
        />
      )}
    </section>
  )
}

// "Lock November 2026?" - what is still open in the month (a warning), then lock
function LockDialog({ month, onClose, onLocked }: { month: MonthRow; onClose: () => void; onLocked: () => void }) {
  const checklist = useQuery(orpc.attendance.locks.checklist.queryOptions({ input: { year: month.year, month: month.month } }))
  const lock = useMutation(orpc.attendance.locks.lock.mutationOptions({ onSuccess: () => (onLocked(), onClose()) }))
  const c = checklist.data
  const counts = c ? [c.missedPunches, c.pendingShiftChanges, c.unmatchedPunches] : []
  const items: [string, number, string][] = counts.map((count, i) => [LOCK_CHECKS[i]![0], count, LOCK_CHECKS[i]![1]])
  const open = items.reduce((n, [, count]) => n + count, 0)
  return (
    <FormDialog onOpenChange={(o) => !o && onClose()} dirty={false} busy={lock.isPending} className="rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>Lock {month.name}?</DialogTitle>
        <DialogDescription>
          {formatDate(month.from)} – {formatDate(month.to)}, every company. The days are worked out once more, then nothing in the month changes until it is opened again.
        </DialogDescription>
      </DialogHeader>
      {checklist.isPending ? (
        <LockChecklistSkeleton checks={LOCK_CHECKS} label="Checking the month" />
      ) : (
        <ul className="divide-y rounded-2xl bg-surface-2/60 px-3 text-sm">
          {items.map(([label, count, hint]) => (
            <li key={label} className="flex items-center justify-between gap-3 py-2">
              <span>
                {label}
                <span className="block text-xs text-muted-foreground">{hint}</span>
              </span>
              <span className={cn('font-semibold tabular-nums', count ? 'text-warning-ink' : 'text-positive-ink')}>{count}</span>
            </li>
          ))}
        </ul>
      )}
      {/* every day of the month keeps its full regularization window first (the user, 2026-12-17) */}
      {!!c?.lockableFrom && <p role="alert" className="text-xs text-negative-ink">Its last days can still be regularized - it can be locked from {formatDateTime(c.lockableFrom)}.</p>}
      {/* days of the month still being worked out again in the background (or failed to be) block the lock (2026-12-15) */}
      {!!c?.recalculations && <p role="alert" className="text-xs text-negative-ink">Attendance of this month is still being recalculated, or that failed (see the top of Attendance setup) - it can be locked once that is done.</p>}
      {open > 0 && !c?.recalculations && !c?.lockableFrom && <p className="text-xs text-warning-ink">Some things are still open - you can lock anyway, or fix them first.</p>}
      <FormError error={checklist.error ?? lock.error} />
      <DialogFooter>
        <DialogCancel disabled={lock.isPending} />
        <Button variant="gold" disabled={!c || !!c.recalculations || !!c.lockableFrom || lock.isPending} onClick={() => lock.mutate({ year: month.year, month: month.month })}>
          <Lock /> {lock.isPending ? 'Locking…' : open ? 'Lock anyway' : 'Lock'}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
