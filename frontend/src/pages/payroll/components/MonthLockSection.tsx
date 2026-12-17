import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, LockOpen } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ExportButton } from '@/components/ExportButton'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { ReasonDialog } from '@/components/ReasonDialog'
import { LockChecklistSkeleton } from '@/components/skeletons/payroll/LockChecklistSkeleton'
import { MonthTilesSkeleton } from '@/components/skeletons/payroll/MonthLockSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAccess } from '@/hooks/useAccess'
import { client, orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDate, formatDateTime, formatDoneBy, todayDay } from '@/lib/utils'
import { LOCK_CHECKS, LOCK_HINT, LOCK_TITLE } from './payroll-labels'

type MonthRow = Awaited<ReturnType<typeof client.attendance.locks.months>>['months'][number]

// "26 Oct" - a day of a month's range on its tile
const shortDay = (d: Date) => d.toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' })

// The attendance month lock on the Payroll page (moved from Attendance setup, the user 2026-12-17): one lock for the whole
// group, with its own area - Payroll month lock, for all companies: View sees the months, Edit locks and opens again. Each
// attendance month of a year (the 26th to the 25th) as a tile - locked quiet grey, over and still open soft gold (the one to
// act on), not over yet hatched. A month that is over waits until every day of it has had its full regularization window
// ("Can be locked from ..."); "Lock" shows what is still open (a warning - it does not block), works the month out once
// more and locks it; "Open again" needs a reason. The month's start day stays on Attendance setup.
export function MonthLockSection() {
  const queryClient = useQueryClient()
  const [year, setYear] = useState(todayDay().getUTCFullYear())
  const { coversGroup } = useAccess()
  const sees = coversGroup('PAYROLL_MONTH_LOCK', 'READ')
  const canLock = coversGroup('PAYROLL_MONTH_LOCK')
  const months = useQuery({ ...orpc.attendance.locks.months.queryOptions({ input: { year } }), enabled: sees })
  const [locking, setLocking] = useState<MonthRow | null>(null)
  const [opening, setOpening] = useState<MonthRow | null>(null)
  // a lock changes attendance and what payroll may work out
  const refresh = () => void Promise.all([queryClient.invalidateQueries({ queryKey: orpc.attendance.key() }), queryClient.invalidateQueries({ queryKey: orpc.payroll.key() })])
  const unlock = useMutation(orpc.attendance.locks.unlock.mutationOptions({ onSuccess: () => (refresh(), setOpening(null)) }))
  const lockedCount = months.data?.months.filter((m) => m.locked).length
  // opened from a link to it (the home's month card, search): shown once its months are there
  const shown = useRef(false)
  useEffect(() => {
    if (shown.current || !months.data || window.location.hash !== '#month-lock') return
    shown.current = true
    document.getElementById('month-lock')?.scrollIntoView({ block: 'start' })
  }, [months.data])

  return (
    <section id="month-lock" aria-labelledby="month-lock-title" className="home-panel min-w-0 space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 id="month-lock-title" className="text-lg font-medium">{LOCK_TITLE}</h2>
          <InfoTip label="About the attendance month lock">{LOCK_HINT}</InfoTip>
          {lockedCount !== undefined && <span className="text-sm text-muted-foreground">{lockedCount} locked</span>}
        </div>
        {sees && (
          <div className="flex flex-wrap items-center gap-2">
            <ExportButton disabled={!months.data || months.isFetching} load={() => client.attendance.locks.export({ year })} />
            <NativeSelect className="[&_select]:h-9 [&_select]:rounded-full" aria-label="Year" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
              {[year - 1, year, year + 1].map((y) => (
                <NativeSelectOption key={y} value={String(y)}>
                  {y}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
        )}
      </div>
      {!sees && <p className="text-sm text-muted-foreground">One lock covers every company - it needs Payroll month lock for all companies.</p>}
      <FormError error={months.error ?? unlock.error} />
      {sees && months.isPending && <MonthTilesSkeleton label="Loading the months" />}
      {months.data && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {months.data.months.map((m) => (
            <li
              key={m.month}
              className={cn(
                'flex min-w-0 flex-col justify-between gap-2 rounded-2xl p-3',
                m.locked ? 'bg-surface-2' : m.ended ? 'bg-gold-soft' : 'u-hatch ring-1 ring-border ring-inset',
              )}
            >
              <div className="min-w-0">
                <p className="flex items-center justify-between gap-1 text-sm font-medium">
                  <span className="truncate">{m.name}</span>
                  {m.locked && <Lock aria-label="Locked" className="size-3.5 shrink-0 text-muted-foreground" />}
                </p>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {shortDay(m.from)} – {shortDay(m.to)}
                </p>
              </div>
              <div className="min-w-0 space-y-1.5">
                {m.locked ? (
                  <p className="text-xs text-muted-foreground">Locked {formatDoneBy(m.locked.at, m.locked.by)}</p>
                ) : m.ended && m.lockableFrom ? (
                  <p className="text-xs font-medium">Can be locked from {formatDateTime(m.lockableFrom)}</p>
                ) : (
                  <p className={cn('text-xs', m.ended ? 'font-medium' : 'text-muted-foreground')}>{m.ended ? 'Over - not locked yet' : 'Not over yet'}</p>
                )}
                {m.reopened.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Opened again {m.reopened.length}× - last: {m.reopened[0]!.reason}
                  </p>
                )}
                {canLock &&
                  (m.locked ? (
                    <Button variant="ghost" size="sm" className="-ml-2 hover:bg-card" onClick={() => setOpening(m)}>
                      <LockOpen /> Open again
                    </Button>
                  ) : (
                    m.ended &&
                    !m.lockableFrom && (
                      <Button variant="outline" size="sm" className="bg-card" onClick={() => setLocking(m)}>
                        <Lock /> Lock
                      </Button>
                    )
                  ))}
              </div>
            </li>
          ))}
        </ul>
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
