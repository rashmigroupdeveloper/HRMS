import { CalendarClock } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useRegularizationWindows } from '@/hooks/useRegularizationWindows'
import { orpc } from '@/lib/orpc'
import { cn, formatDate, formatDateTime, fromDateInput, toDateInput, todayDay } from '@/lib/utils'
import { refreshAfterDecision } from '@/pages/approvals/components/request-kinds'
import type { Regularization } from './labels'

// Asking for a missed punch to count as present, or to be marked on official duty outside the office - the whole day(s)
// or one half of a single day. Approved through the approval chain (2026-11-22, the old HRMS's regularisation and on
// duty). Only days whose regularization window is open now (the user, 2026-12-11 - replaces "30 days back, on duty
// ahead"): from some time after the day's shift ends until its shift's policy closes it. A request sent back keeps its
// dates after their windows closed.

type Kind = 'MISSED_PUNCH' | 'ON_DUTY'
type Portion = 'FULL_DAY' | 'FIRST_HALF' | 'SECOND_HALF'
// the days whose windows are read: a window may open up to a week after its shift and stay open up to a month
const LOOK_BACK = 45
const DAY_MS = 86_400_000
const KINDS: [Kind, string][] = [
  ['MISSED_PUNCH', 'Missed punch'],
  ['ON_DUTY', 'On duty'],
]
const PORTIONS: [Portion, string][] = [
  ['FULL_DAY', 'Whole day'],
  ['FIRST_HALF', 'First half'],
  ['SECOND_HALF', 'Second half'],
]
// the small segmented control of the dialog (as the shift-change dialog's)
const chip = (active: boolean) =>
  cn('rounded-full px-3 py-2.5 text-xs leading-4 font-medium sm:py-1.5', active ? 'bg-card text-foreground shadow-card' : 'text-muted-foreground hover:text-foreground')

export function RegularizationDialog({
  initialDate,
  returned,
  onClose,
  onSent,
}: {
  initialDate?: Date
  returned?: Regularization
  onClose: () => void
  onSent?: (message: string) => void
}) {
  const queryClient = useQueryClient()
  const today = todayDay()
  const windows = useRegularizationWindows(new Date(today.getTime() - LOOK_BACK * DAY_MS), new Date(today.getTime() + DAY_MS))
  // no day given (the page's button): the latest day open now, once the windows are read
  const start = initialDate ?? windows.openDays[0]
  const [initialKind] = useState<Kind>(() => returned?.kind ?? 'MISSED_PUNCH')
  const [initialFrom, setInitialFrom] = useState(() => toDateInput(returned ? returned.fromDate : start))
  const [initialTo, setInitialTo] = useState(() => toDateInput(returned ? returned.toDate : start))
  const [initialPortion] = useState<Portion>(() => returned?.portion ?? 'FULL_DAY')
  const [initialReason] = useState(() => returned?.reason ?? '')
  const [kind, setKind] = useState<Kind>(initialKind)
  const [from, setFrom] = useState(initialFrom)
  const [to, setTo] = useState(initialTo)
  // the page's button opened it before the windows were read: the latest open day, as what it opened with
  if (!initialFrom && start) {
    const day = toDateInput(start)
    setInitialFrom(day)
    setInitialTo(day)
    setFrom(day)
    setTo(day)
  }
  const [portion, setPortion] = useState<Portion>(initialPortion)
  const [reason, setReason] = useState(initialReason)
  const create = useMutation(
    orpc.attendance.regularizations.create.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.attendance.key() })
        onSent?.(kind === 'ON_DUTY' ? 'On-duty request sent. It is with your manager.' : 'Regularization sent. It is with your manager.')
        onClose()
      },
    }),
  )
  const resubmit = useMutation(
    orpc.approvals.resubmit.mutationOptions({
      onSuccess: () => {
        refreshAfterDecision(queryClient)
        onSent?.('Attendance request corrected and resubmitted for approval.')
        onClose()
      },
    }),
  )
  const pending = create.isPending || resubmit.isPending
  const oneDay = from === to
  // the pickers offer the days open now (a request sent back: its own dates too)
  const open = windows.openDays.map(toDateInput)
  // a request sent back keeps its own days after their windows closed - it may also drop some
  const hadDay = (day: string) => !!returned && day >= initialFrom && day <= initialTo
  const min = [...open, ...(returned ? [initialFrom] : [])].sort()[0]
  const max = [...open, ...(returned ? [initialTo] : [])].sort().at(-1)
  // the first working day newly chosen that is not open now - the server refuses it (weekly offs and holidays have no
  // window)
  const shut = !from || !to || to < from ? undefined : (() => {
    for (let day = fromDateInput(from)!; day <= fromDateInput(to)!; day = new Date(day.getTime() + DAY_MS)) {
      if (hadDay(toDateInput(day))) continue
      const state = windows.stateOf(day)
      if (state === 'NOT_YET' || state === 'CLOSED') return { day, state, window: windows.windowOf(day)! }
    }
    return undefined
  })()
  const dirty = kind !== initialKind || from !== initialFrom || to !== initialTo || portion !== initialPortion || reason !== initialReason
  const ready = !!from && !!to && to >= from && reason.trim().length >= 5 && !shut
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={dirty} className="attendance-request-dialog cycle-request max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl sm:max-w-lg">
      <DialogHeader>
          <CalendarClock className="request-icon" aria-hidden />
        <DialogTitle>{returned ? 'Correct & resubmit request' : 'Regularize / on duty'}</DialogTitle>
        <DialogDescription>
          {returned
            ? 'Every approval step will restart. Earlier decisions remain in the history.'
            : kind === 'MISSED_PUNCH'
              ? 'Report a missing punch for time you worked. Your manager’s approval marks it present.'
              : 'Request on-duty attendance for travel, a site visit or client work. Your manager reviews the dates.'}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-0.5 rounded-full bg-surface-2 p-0.5">
          {KINDS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={chip(kind === value)}>
              {label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="rg-from" className="text-xs text-muted-foreground">
              From
            </Label>
            <Input
              id="rg-from"
              type="date"
              min={min}
              max={max}
              className="h-10 rounded-xl"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value)
                if (!to || e.target.value > to) setTo(e.target.value)
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rg-to" className="text-xs text-muted-foreground">
              To
            </Label>
            <Input id="rg-to" type="date" min={from || min} max={max} className="h-10 rounded-xl" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        {/* a half only for one day */}
        {oneDay && (
          <div className="grid grid-cols-3 gap-0.5 rounded-full bg-surface-2 p-0.5">
            {PORTIONS.map(([value, label]) => (
              <button key={value} type="button" aria-pressed={portion === value} onClick={() => setPortion(value)} className={chip(portion === value)}>
                {label}
              </button>
            ))}
          </div>
        )}
        {!returned && !windows.pending && !open.length && (
          <p className="text-xs text-muted-foreground">No day is open to regularize or ask on duty right now. A day opens after its shift ends; once its time has passed, contact HR about a correction.</p>
        )}
        {shut && (
          <p className="text-xs text-warning-ink">
            {shut.state === 'NOT_YET'
              ? `${formatDate(shut.day)} can be regularized or asked on duty from ${formatDateTime(shut.window.opensAt)}, after its shift ends.`
              : `The time to regularize ${formatDate(shut.day)} ended ${formatDateTime(shut.window.closesAt)}. Contact HR about a correction.`}
          </p>
        )}
        <FormError error={windows.error} />
        <div className="space-y-1.5">
          <Label htmlFor="rg-reason" className="text-xs text-muted-foreground">
            Reason (at least 5 characters)
          </Label>
          <Textarea
            id="rg-reason"
            className="rounded-xl"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={kind === 'MISSED_PUNCH' ? 'e.g. forgot my ID card, came in at 09:05' : 'e.g. client visit at the Pune plant'}
          />
        </div>
      </div>
      <FormError error={create.error ?? resubmit.error} />
      <DialogFooter>
        <DialogCancel />
        <Button
          variant="gold"
          disabled={!ready || pending}
          onClick={() => {
            const payload = { kind, fromDate: fromDateInput(from)!, toDate: fromDateInput(to)!, portion: oneDay ? portion : 'FULL_DAY', reason }
            if (returned) resubmit.mutate({ id: returned.approvalRequestId, correction: payload })
            else create.mutate(payload)
          }}
        >
          {pending ? 'Sending…' : returned ? 'Resubmit for approval' : 'Send request'}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
