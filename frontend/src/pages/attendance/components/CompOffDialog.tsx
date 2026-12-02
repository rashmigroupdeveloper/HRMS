import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { type client, orpc } from '@/lib/orpc'
import { formatDate, fromDateInput, toDateInput, todayDay } from '@/lib/utils'
import { refreshAfterDecision } from '@/pages/approvals/components/request-kinds'
import { compOffDays, hours, type MonthDay } from './labels'

export type CompOffClaim = Awaited<ReturnType<typeof client.leave.compOff.mine>>[number]

// Claiming comp-off for work on a weekly off / holiday (the user, 2026-11-22): the day's punches decide (compOffDays).
// Approved by the manager, the comp-off is credited and used later like any leave; it expires 90 days after the day worked.

export function CompOffDialog({
  day,
  returned,
  onClose,
  onSent,
}: {
  day?: MonthDay
  returned?: CompOffClaim
  onClose: () => void
  onSent?: (message: string) => void
}) {
  const queryClient = useQueryClient()
  const [initialDate] = useState(() => toDateInput(returned ? returned.workDate : day!.date))
  const [initialReason] = useState(() => returned?.reason ?? '')
  const [workDateText, setWorkDateText] = useState(initialDate)
  const [reason, setReason] = useState(initialReason)
  const claim = useMutation(
    orpc.leave.compOff.claim.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.leave.key() })
        onSent?.('Comp-off claim sent. It is with your manager.')
        onClose()
      },
    }),
  )
  const resubmit = useMutation(
    orpc.approvals.resubmit.mutationOptions({
      onSuccess: () => {
        refreshAfterDecision(queryClient)
        onSent?.('Comp-off claim corrected and resubmitted for approval.')
        onClose()
      },
    }),
  )
  const pending = claim.isPending || resubmit.isPending
  const parsedWorkDate = fromDateInput(workDateText)
  const days = day ? compOffDays(day.workedMinutes) : (returned?.days ?? 0)
  const yesterday = toDateInput(new Date(todayDay().getTime() - 86_400_000))
  const dirty = workDateText !== initialDate || reason !== initialReason
  return (
    <FormDialog onOpenChange={(open) => !open && onClose()} dirty={dirty} className="attendance-request-dialog max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-3xl sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{returned ? 'Correct & resubmit comp-off claim' : 'Claim comp-off'}</DialogTitle>
        <DialogDescription>
          {returned
            ? 'Every approval step will restart. Worked hours and weekly-off/holiday eligibility are checked again.'
            : 'Your manager approves it; then use it like any leave within 90 days.'}
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-4">
        {day ? (
          <p className="rounded-xl bg-surface-2/60 px-3 py-2 text-sm">
            {formatDate(day.date)} ({day.holiday ?? 'weekly off'}) · worked <strong>{hours(day.workedMinutes)}</strong>
            {day.inAt && ` (${day.inAt}–${day.outAt ?? '?'})`} → <strong>{days === 1 ? '1 day' : 'half a day'}</strong> comp-off
          </p>
        ) : returned && (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="co-date" className="text-xs text-muted-foreground">
                Weekly off / holiday worked
              </Label>
              <Input id="co-date" type="date" max={yesterday} className="h-10 rounded-xl" value={workDateText} onChange={(e) => setWorkDateText(e.target.value)} />
            </div>
            <p className="rounded-xl bg-surface-2/60 px-3 py-2 text-xs text-muted-foreground">
              {workDateText === initialDate
                ? `${formatDate(returned.workDate)} · currently ${days === 1 ? '1 day' : 'half a day'} comp-off`
                : 'New day selected — punches and weekly-off eligibility will be re-checked on resubmit.'}
            </p>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="co-reason" className="text-xs text-muted-foreground">
            What was the work (required)
          </Label>
          <Textarea id="co-reason" className="rounded-xl" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. month-end stock count" />
        </div>
      </div>
      <FormError error={claim.error ?? resubmit.error} />
      <DialogFooter>
        <DialogCancel />
        <Button
          variant="gold"
          disabled={!parsedWorkDate || reason.trim().length < 3 || pending}
          onClick={() => {
            if (!parsedWorkDate) return
            if (returned) resubmit.mutate({ id: returned.approvalRequestId, correction: { workDate: parsedWorkDate, reason } })
            else if (day) claim.mutate({ workDate: day.date, reason })
          }}
        >
          {pending ? 'Sending…' : returned ? 'Resubmit for approval' : 'Send claim'}
        </Button>
      </DialogFooter>
    </FormDialog>
  )
}
