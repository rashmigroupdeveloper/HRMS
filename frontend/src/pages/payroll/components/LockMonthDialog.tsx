import { useMutation, useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { LockChecklistSkeleton } from '@/components/skeletons/payroll/LockChecklistSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { orpc } from '@/lib/orpc'
import { cn, formatDate, formatDateTime } from '@/lib/utils'
import { LOCK_CHECKS } from './payroll-labels'

export type LockableMonth = { year: number; month: number; name: string; from: Date; to: Date }

// "Lock November 2026?" - the last step of the month's review page (moved from the Attendance lock tab, 2026-12-18): what
// is still open in the month, read afresh (a warning), then lock - the days are worked out once more for everyone, then
// nothing in the month changes until it is opened again.
export function LockMonthDialog({ month, onClose, onLocked }: { month: LockableMonth; onClose: () => void; onLocked: () => void }) {
  const checklist = useQuery(orpc.attendance.locks.checklist.queryOptions({ input: { year: month.year, month: month.month } }))
  const lock = useMutation(orpc.attendance.locks.lock.mutationOptions({ onSuccess: () => (onLocked(), onClose()) }))
  const c = checklist.data
  const counts = c ? [c.missedPunches, c.regularizationsWaiting, c.pendingShiftChanges, c.unmatchedPunches] : []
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
