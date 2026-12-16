import { CalendarClock } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { InfoTip } from '@/components/InfoTip'
import { RegularizationEffectSkeleton } from '@/components/skeletons/attendance/RegularizationEffectSkeleton'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useRegularizationWindows } from '@/hooks/useRegularizationWindows'
import { orpc } from '@/lib/orpc'
import { cn, formatDate, formatDateTime, fromDateInput, toDateInput, todayDay } from '@/lib/utils'
import { refreshAfterDecision } from '@/pages/approvals/components/request-kinds'
import { REQUEST_KIND, type Regularization } from './labels'
import { RegularizationEffect } from './RegularizationEffect'
import '../request-dialog.css'

// Asking for time to count on one day (the user, 2026-12-16 - replaces "the whole day or one half"): a regularization - a
// late in, an early out or a missing punch - or official duty, from a clock time to a clock time. Approved, that time
// joins the day's punches and the day is judged again by the attendance policy; the form shows what the day would become
// before sending (a dry run on the server). Only a day whose regularization window is open now (the user, 2026-12-11):
// from some time after the day's shift ends until its shift's policy closes it. A request sent back keeps its day after
// the window closed.

type Kind = Regularization['kind']
// the days whose windows are read: a window may open up to a week after its shift and stay open up to a month
const LOOK_BACK = 45
const DAY_MS = 86_400_000
const KINDS: Kind[] = ['MISSED_PUNCH', 'ON_DUTY']
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/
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
  // no day given (the page's button): the latest working day open now - else the latest open day - once the windows are read
  const start = initialDate ?? windows.openDays.find((d) => windows.windowOf(d)?.working) ?? windows.openDays[0]
  const [initialKind] = useState<Kind>(() => returned?.kind ?? 'MISSED_PUNCH')
  const [initialDay, setInitialDay] = useState(() => toDateInput(returned ? returned.fromDate : start))
  const [initialReason] = useState(() => returned?.reason ?? '')
  const [kind, setKind] = useState<Kind>(initialKind)
  const [day, setDay] = useState(initialDay)
  // the page's button opened it before the windows were read: the latest open day, as what it opened with
  if (!initialDay && start) {
    setInitialDay(toDateInput(start))
    setDay(toDateInput(start))
  }
  // the time asked, and the time the form put there itself (`offered`: of which day) - a request sent back by time opens
  // with its own; any other day starts with what the server suggests for it
  const [times, setTimes] = useState({ from: returned?.fromTime ?? '', to: returned?.toTime ?? '' })
  const [offered, setOffered] = useState<{ day: string; from: string; to: string } | null>(() => (returned?.fromTime && returned.toTime ? { day: toDateInput(returned.fromDate), from: returned.fromTime, to: returned.toTime } : null))
  const [reason, setReason] = useState(initialReason)

  const date = fromDateInput(day)
  // a request sent back keeps its own day after its window closed
  const hadDay = !!returned && !!date && date >= returned.fromDate && date <= returned.toDate
  const state = date ? windows.stateOf(date) : null
  const shut = date && !hadDay && (state === 'NOT_YET' || state === 'CLOSED') ? { state, window: windows.windowOf(date)! } : null
  const askable = !!date && (hadDay || state === 'OPEN')
  // the day's facts: its shift, what the machines have, the day now, the time to start with
  const facts = useQuery({ ...orpc.attendance.regularizations.preview.queryOptions({ input: { date: date! } }), enabled: askable })
  if (facts.data && offered?.day !== day) {
    const { fromTime, toTime } = facts.data.suggested
    setOffered({ day, from: fromTime, to: toTime })
    setTimes({ from: fromTime, to: toTime })
  }
  const timed = CLOCK.test(times.from) && CLOCK.test(times.to) && offered?.day === day
  // what the day would become with this time - worked out by the server, nothing saved
  const result = useQuery({
    ...orpc.attendance.regularizations.preview.queryOptions({ input: { date: date!, kind, fromTime: times.from, toTime: times.to } }),
    enabled: askable && timed,
    retry: false,
  })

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
  // the picker offers the days open now (a request sent back: its own day too)
  const open = windows.openDays.map(toDateInput)
  const own = returned ? [toDateInput(returned.fromDate), toDateInput(returned.toDate)] : []
  const min = [...open, ...own].sort()[0]
  const max = [...open, ...own].sort().at(-1)
  const dirty = kind !== initialKind || day !== initialDay || reason !== initialReason || (!!offered && offered.day === day && (times.from !== offered.from || times.to !== offered.to))
  // sent only once the server has said what the day would become (and found the time askable)
  const ready = askable && timed && reason.trim().length >= 5 && result.isSuccess
  const effect = facts.data && { ...facts.data, result: result.data?.result ?? null, alsoChanges: result.data?.alsoChanges ?? [] }
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={dirty} className="attendance-request-dialog cycle-request max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl sm:max-w-xl">
      <DialogHeader>
        <CalendarClock className="request-icon" aria-hidden />
        <div className="flex items-center gap-1">
          <DialogTitle>{returned ? 'Correct & resubmit request' : 'Regularize / on duty'}</DialogTitle>
          <InfoTip label="How regularization and on duty work">
            Your manager approves the request. Give the time that should count on the day. Once approved it joins your punches: your in becomes the earlier of your punch and the time's start, your out the later of your punch and its
            end, and the day is judged again by your attendance policy. On duty is for work away from the office. The time never counts as overtime.
          </InfoTip>
        </div>
        <DialogDescription>{returned ? 'Every approval step will restart. Earlier decisions remain in the history.' : 'Pick the day and the time that should count.'}</DialogDescription>
      </DialogHeader>
      <div className="space-y-3.5">
        <div className="grid grid-cols-2 gap-0.5 rounded-full bg-surface-2 p-0.5">
          {KINDS.map((value) => (
            <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={chip(kind === value)}>
              {REQUEST_KIND[value]}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="rg-from" className="text-xs text-muted-foreground">
              Day
            </Label>
            <Input id="rg-from" type="date" min={min} max={max} className="h-10 rounded-xl" value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rg-time-from" className="text-xs text-muted-foreground">
              From
            </Label>
            <Input id="rg-time-from" type="time" className="h-10 rounded-xl" disabled={!askable || !facts.data} value={times.from} onChange={(e) => setTimes({ ...times, from: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rg-time-to" className="text-xs text-muted-foreground">
              To
            </Label>
            <Input id="rg-time-to" type="time" className="h-10 rounded-xl" disabled={!askable || !facts.data} value={times.to} onChange={(e) => setTimes({ ...times, to: e.target.value })} />
          </div>
        </div>
        {!returned && !windows.pending && !open.length && (
          <p className="text-xs text-muted-foreground">No day is open to regularize or ask on duty right now. A day opens after its shift ends; once its time has passed, contact HR about a correction.</p>
        )}
        {shut && date && (
          <p className="text-xs text-warning-ink">
            {shut.state === 'NOT_YET'
              ? `${formatDate(date)} can be regularized or asked on duty from ${formatDateTime(shut.window.opensAt)}, after its shift ends.`
              : `The time to regularize ${formatDate(date)} ended ${formatDateTime(shut.window.closesAt)}. Contact HR about a correction.`}
          </p>
        )}
        <FormError error={windows.error ?? facts.error} />
        {askable && facts.isPending && <RegularizationEffectSkeleton label="Loading the day" />}
        {effect && <RegularizationEffect effect={effect} resultPending={timed && result.isPending} noResult={result.isError ? 'Change the time' : undefined} />}
        {/* why the time cannot be asked (outside the day's time, ends before it starts, later than now) */}
        <FormError error={result.error} />
        <div className="space-y-1.5">
          <Label htmlFor="rg-reason" className="flex items-baseline justify-between gap-2">
            Reason
            <span className={cn('text-xs font-normal tabular-nums', reason.trim().length >= 5 ? 'text-muted-foreground' : 'text-warning-ink')}>
              {reason.trim().length < 5 ? `at least 5 letters` : `${reason.length}/500`}
            </span>
          </Label>
          <Textarea
            id="rg-reason"
            className="rounded-xl"
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={kind === 'MISSED_PUNCH' ? 'e.g. held up at the gate, the machine did not read my card' : 'e.g. client visit at the Pune plant'}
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
            const payload = { kind, date: date!, fromTime: times.from, toTime: times.to, reason }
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
