import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, ShieldAlert, X } from 'lucide-react'
import { useState } from 'react'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { InfoTip } from '@/components/InfoTip'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { refreshAfterDecision } from './request-kinds'

export type OverrideTarget = {
  id: number
  isOwn: boolean
  expectedStepId: number | null
  label: string
  subjectName: string
  summary: string
  step?: { stepNo: number; totalSteps: number; who: string } | null
  heldReason?: string | null
  // its HR Head step approves the review's documents too
  hiringReview?: boolean
}

// Super Admin / Master Control override dialog: record an explicit decision (current step or full request) with a
// mandatory audit reason. Built on FormDialog so accidental outside clicks never discard the typed reason.
export function OverrideDialog({
  target,
  onClose,
  onOverridden,
}: {
  target: OverrideTarget
  onClose: () => void
  onOverridden: (result: { approve: boolean; scope: 'STEP' | 'FULL_REQUEST' }) => void
}) {
  const queryClient = useQueryClient()
  const [approve, setApprove] = useState(true)
  const [scope, setScope] = useState<'STEP' | 'FULL_REQUEST'>('STEP')
  const [reason, setReason] = useState('')
  const trimmed = reason.trim()
  const finalScope: 'STEP' | 'FULL_REQUEST' = approve ? scope : 'FULL_REQUEST'
  // a hiring review's HR Head step (3) overridden - alone or with the rest - approves its documents too (2026-12-19)
  const stepNo = target.step?.stepNo
  const approvesDocuments = approve && target.hiringReview && stepNo !== undefined && (finalScope === 'STEP' ? stepNo === 3 : stepNo <= 3)

  const override = useMutation(
    orpc.approvals.override.mutationOptions({
      onSuccess: (_, vars) => {
        refreshAfterDecision(queryClient)
        onOverridden({ approve: vars.approve, scope: vars.scope ?? 'FULL_REQUEST' })
      },
    }),
  )

  return (
    <FormDialog
      open
      dirty={trimmed.length > 0 || !approve || scope !== 'STEP'}
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      className="sm:max-w-md"
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (trimmed.length < 3 || override.isPending) return
          override.mutate({ id: target.id, expectedStepId: target.expectedStepId, approve, scope: finalScope, reason: trimmed })
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert aria-hidden className="size-4 text-warning-ink" />
            Override approval
          </DialogTitle>
          <DialogDescription className="line-clamp-2">
            {target.label} · {target.subjectName} — {target.summary}
          </DialogDescription>
        </DialogHeader>
        {target.isOwn && (
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-warning-ink">
            This request concerns you or was raised by you. The approval history will flag your override as an own request.
          </p>
        )}

        <div className="space-y-1.5">
          <Label>Decision</Label>
          <div role="radiogroup" aria-label="Override decision" className="grid grid-cols-2 gap-2">
            <button
              type="button"
              role="radio"
              aria-checked={approve}
              onClick={() => setApprove(true)}
              className={cn(
                'flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition-colors',
                approve ? 'border-positive/40 bg-positive/15 text-positive-ink' : 'border-border bg-card text-muted-foreground hover:bg-surface-2',
              )}
            >
              <Check aria-hidden className="size-4" /> Approve
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={!approve}
              onClick={() => setApprove(false)}
              className={cn(
                'flex min-h-10 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-sm font-medium transition-colors',
                !approve ? 'border-destructive/40 bg-destructive/10 text-negative-ink' : 'border-border bg-card text-muted-foreground hover:bg-surface-2',
              )}
            >
              <X aria-hidden className="size-4" /> Reject
            </button>
          </div>
        </div>

        {approve && (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1">
              <Label>Scope</Label>
              <InfoTip label="How override scope works">
                Current step decides only the open step{target.heldReason ? ' and releases the hold' : ''} so remaining steps still run. Full request decides all remaining steps immediately.
              </InfoTip>
            </div>
            <div role="radiogroup" aria-label="Override scope" className="grid grid-cols-2 gap-2">
              <button
                type="button"
                role="radio"
                aria-checked={scope === 'STEP'}
                onClick={() => setScope('STEP')}
                className={cn(
                  'min-h-10 rounded-xl border px-3 py-2 text-left text-xs transition-colors',
                  scope === 'STEP' ? 'border-hero bg-hero text-hero-foreground' : 'border-border bg-card text-foreground hover:bg-surface-2',
                )}
              >
                <span className="block font-medium">Current step</span>
                <span className={cn('block', scope === 'STEP' ? 'text-hero-muted' : 'text-muted-foreground')}>
                  {target.heldReason ? 'Release hold & advance' : target.step ? `Step ${target.step.stepNo} of ${target.step.totalSteps}` : 'Advance chain'}
                </span>
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={scope === 'FULL_REQUEST'}
                onClick={() => setScope('FULL_REQUEST')}
                className={cn(
                  'min-h-10 rounded-xl border px-3 py-2 text-left text-xs transition-colors',
                  scope === 'FULL_REQUEST' ? 'border-hero bg-hero text-hero-foreground' : 'border-border bg-card text-foreground hover:bg-surface-2',
                )}
              >
                <span className="block font-medium">Full request</span>
                <span className={cn('block', scope === 'FULL_REQUEST' ? 'text-hero-muted' : 'text-muted-foreground')}>
                  Complete all steps
                </span>
              </button>
            </div>
          </div>
        )}

        {approvesDocuments && (
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm">
            The review’s documents are approved too, in the HR Head’s place - rejected ones included.
          </p>
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="override-reason">Reason</Label>
            <span className="text-xs text-muted-foreground tabular-nums">{trimmed.length} / 500</span>
          </div>
          <Textarea
            id="override-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            rows={3}
            autoFocus
            placeholder="Why are you overriding the normal approval flow?"
          />
          {trimmed.length > 0 && trimmed.length < 3 && (
            <p className="text-xs text-muted-foreground">Enter at least 3 characters.</p>
          )}
        </div>

        <FormError error={override.error} />

        <DialogFooter>
          <DialogCancel disabled={override.isPending} />
          <Button type="submit" variant={approve ? 'gold' : 'destructive'} disabled={override.isPending || trimmed.length < 3}>
            {override.isPending ? 'Saving…' : approve ? 'Override & approve' : 'Override & reject'}
          </Button>
        </DialogFooter>
      </form>
    </FormDialog>
  )
}
