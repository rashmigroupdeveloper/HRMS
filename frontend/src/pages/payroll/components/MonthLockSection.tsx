import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Clock3, Lock, LockOpen } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { ExportButton } from '@/components/ExportButton'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from '@/components/ReasonDialog'
import { MonthLockSkeleton } from '@/components/skeletons/payroll/MonthLockSkeleton'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDate, formatDateTime, formatDoneBy, todayDay } from '@/lib/utils'
import { LOCK_HINT, LOCK_TITLE, reviewPath } from './payroll-labels'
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
// its link's words: the step to take on a month over and open, else a look at it
const reviewLabel = (m: MonthRow, canLock: boolean) => (m.ended && !m.locked ? (canLock && !m.lockableFrom ? 'Review and lock' : 'Review') : 'View')
// the month opened first: the earliest month that is over and not locked (the one to act on), else the latest month over
const focusOf = (months: MonthRow[]) => months.find((m) => m.ended && !m.locked) ?? [...months].reverse().find((m) => m.ended) ?? months[0]!

// The attendance month lock - the Payroll page's "Attendance lock" tab (`?tab=lock`; moved from Attendance setup, the user
// 2026-12-17; made compact with the page's redesign and given its own tab, 2026-12-18): one lock for the whole group, with its own area - Payroll month lock, for all companies:
// View sees the months, Edit locks and opens again. The year as a strip of twelve months (locked quiet grey, over and open
// a warning ring - the one to act on - waiting for its last regularization windows an info ring, not over yet hatched; no
// gold: the page's one gold is "New payroll run"); the month chosen on
// it below - every month over and not locked first, each with its facts and actions: "Review and lock" opens the month's
// review page (the user, 2026-12-18 - everyone's month, each session, a summary; the lock is its last step), "Open again"
// needs a reason. `initialYear`: the pay month's (in January, last year's December). The month's start day stays on
// Attendance setup. Keep MonthLockSkeleton in step.
export function MonthLockSection({ initialYear, className }: { initialYear: number; className?: string }) {
  const queryClient = useQueryClient()
  const [year, setYear] = useState(initialYear)
  const [chosen, choose] = useState<number | null>(null)
  const { coversGroup } = useAccess()
  const sees = coversGroup('PAYROLL_MONTH_LOCK', 'READ')
  const canLock = coversGroup('PAYROLL_MONTH_LOCK')
  const months = useQuery({ ...orpc.attendance.locks.months.queryOptions({ input: { year } }), enabled: sees })
  const [opening, setOpening] = useState<MonthRow | null>(null)
  // a lock changes attendance and what payroll may work out
  const refresh = () => void Promise.all([queryClient.invalidateQueries({ queryKey: orpc.attendance.key() }), queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })])
  const unlock = useMutation(orpc.attendance.locks.unlock.mutationOptions({ onSuccess: () => (refresh(), setOpening(null)) }))
  const list = months.data?.months
  const lockedCount = list?.filter((m) => m.locked).length
  const month = list ? (list.find((m) => m.month === chosen) ?? focusOf(list)) : undefined
  const open = list?.filter((m) => m.ended && !m.locked) ?? []
  const now = todayDay()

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
                <div className="flex flex-wrap items-center gap-1.5">
                  {canLock && m.locked && (
                    <Button variant="ghost" size="sm" className="min-h-9 rounded-full hover:bg-card" onClick={() => setOpening(m)}>
                      <LockOpen /> Open again
                    </Button>
                  )}
                  {/* the month's review page - locking is its last step; a month not begun has nothing to show */}
                  {m.from <= now && (
                    <Button
                      variant={m.ended && !m.locked ? 'outline' : 'ghost'}
                      size="sm"
                      className={cn('min-h-9 rounded-full', m.ended && !m.locked ? 'bg-card' : 'hover:bg-card')}
                      aria-label={`${reviewLabel(m, canLock)} ${m.name}`}
                      nativeButton={false}
                      render={<Link to={reviewPath(m)} />}
                    >
                      {reviewLabel(m, canLock)}
                      <ArrowRight />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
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
