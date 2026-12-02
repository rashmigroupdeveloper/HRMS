import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Ban, ChevronDown, ChevronUp, Clock, History, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { FormDialog } from '@/components/FormDialog'
import { FormError } from '@/components/FormError'
import { Pill, type Tone } from '@/components/Pill'
import { InfoCard } from '@/components/ProfileCards'
import { ProfileChangeRequestsSkeleton } from '@/components/skeletons/employees/ProfileChangeSkeleton'
import { Button } from '@/components/ui/button'
import { DialogCancel } from '@/components/FormDialog'
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { orpc } from '@/lib/orpc'
import { errorMessage, formatDate } from '@/lib/utils'
import { ProfileChangeDiffView, type ProfileChangeDetail } from './ProfileChangeDiffView'
import { RequestProfileChangeDrawer } from './RequestProfileChangeDrawer'

const SECTION_LABEL = { FAMILY: 'Family details', NOMINEES: 'Nominees & Form F' } as const
const STATUS_TONE: Record<string, { tone: Tone; label: string }> = {
  SENT_BACK: { tone: 'warning', label: 'Needs correction' },
  PENDING: { tone: 'warning', label: 'Waiting for approval' },
  APPROVED: { tone: 'positive', label: 'Approved · Applied' },
  REJECTED: { tone: 'negative', label: 'Rejected' },
  CANCELLED: { tone: 'neutral', label: 'Withdrawn' },
  EXPIRED: { tone: 'neutral', label: 'Expired' },
}

export function FamilyNomineeRequestsCard({
  items,
  isPending,
  error,
  self,
}: {
  items: ProfileChangeDetail[] | undefined
  isPending: boolean
  error: unknown
  self: boolean
}) {
  const queryClient = useQueryClient()
  const [withdrawingId, setWithdrawingId] = useState<number | null>(null)
  const [correcting, setCorrecting] = useState<ProfileChangeDetail | null>(null)
  const [expanded, setExpanded] = useState<Record<number, boolean>>({})

  const withdraw = useMutation(
    orpc.employees.profileRequests.withdraw.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: orpc.employees.profileRequests.key() })
        void queryClient.invalidateQueries({ queryKey: orpc.approvals.key() })
        setWithdrawingId(null)
      },
    }),
  )

  if (isPending) return <ProfileChangeRequestsSkeleton />
  if (error) {
    return (
      <InfoCard icon={History} title={self ? 'My change requests' : 'Family & nominee change requests'}>
        <FormError error={error} />
      </InfoCard>
    )
  }

  const list = items ?? []
  const sentBackCount = list.filter((item) => item.approvalStatus === 'SENT_BACK').length
  const pendingCount = list.filter((item) => item.approvalStatus === 'PENDING').length

  return (
    <InfoCard
      icon={History}
      title={self ? 'My change requests' : 'Family & nominee change requests'}
      aside={
        (sentBackCount > 0 || pendingCount > 0) && (
          <Pill tone="warning">
            {sentBackCount > 0 ? `${sentBackCount} needs correction` : `${pendingCount} awaiting approval`}
          </Pill>
        )
      }
    >
      {list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {self
            ? 'No family or nominee change requests submitted yet. Use "Request change" on either card above whenever your details change.'
            : 'No self-service family or nominee change requests recorded for this employee.'}
        </p>
      ) : (
        <div className="space-y-3">
          {list.map((req) => {
            const statusInfo = STATUS_TONE[req.approvalStatus] ?? { tone: 'neutral' as const, label: req.approvalStatus }
            const isOpen = expanded[req.id] ?? (req.approvalStatus === 'PENDING' || req.approvalStatus === 'SENT_BACK')
            const stepText = req.approval?.step ? `Step ${req.approval.step.stepNo} of ${req.approval.step.of} · ${req.approval.step.who}` : null
            return (
              <article key={req.id} className="rounded-2xl border border-border/70 bg-surface-2/35 p-3.5 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Pill tone="info">{SECTION_LABEL[req.section]}</Pill>
                      <Pill tone={statusInfo.tone}>{statusInfo.label}</Pill>
                      {stepText && (
                        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock aria-hidden className="size-3.5" />
                          {stepText}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Submitted {formatDate(req.createdAt)}
                      {req.appliedAt && ` · Applied ${formatDate(req.appliedAt)}`}
                      {!req.appliedAt && req.closedAt && ` · Closed ${formatDate(req.closedAt)}`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {req.canCorrect && (
                      <Button
                        variant="gold"
                        size="sm"
                        className="h-9 sm:h-8"
                        onClick={() => setCorrecting(req)}
                      >
                        <RotateCcw /> Correct &amp; resubmit
                      </Button>
                    )}
                    {req.canWithdraw && (
                      <Button
                        variant="destructive"
                        size="sm"
                        className="h-9 sm:h-8"
                        onClick={() => setWithdrawingId(req.id)}
                      >
                        <Ban /> Withdraw
                      </Button>
                    )}
                    {!self && req.approvalStatus === 'PENDING' && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-9 sm:h-8"
                        nativeButton={false}
                        render={<Link to="/manage/approvals?tab=waiting&kind=FAMILY_NOMINEE_CHANGE" />}
                      >
                        Review in Approvals
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-9 sm:h-8"
                      onClick={() => setExpanded((prev) => ({ ...prev, [req.id]: !isOpen }))}
                    >
                      {isOpen ? <ChevronUp /> : <ChevronDown />}
                      <span>{isOpen ? 'Hide details' : 'Show details'}</span>
                    </Button>
                  </div>
                </div>

                {req.cancelReason && (
                  <p className="mt-2 rounded-xl bg-destructive/8 px-3 py-1.5 text-xs text-negative-ink">
                    Note: {req.cancelReason}
                  </p>
                )}

                {isOpen && (
                  <div className="mt-3 border-t border-border/60 pt-3">
                    <ProfileChangeDiffView request={req} compact />
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}

      {withdrawingId !== null && (
        <FormDialog open onOpenChange={(open) => !open && setWithdrawingId(null)}>
          <DialogHeader>
            <DialogTitle>Withdraw this change request?</DialogTitle>
            <DialogDescription>
              The pending approval request will be cancelled and your saved family / nominee records will remain unchanged.
            </DialogDescription>
          </DialogHeader>
          <FormError error={withdraw.error ? errorMessage(withdraw.error) : null} />
          <DialogFooter>
            <DialogCancel />
            <Button
              variant="destructive"
              disabled={withdraw.isPending}
              onClick={() => withdraw.mutate({ id: withdrawingId })}
            >
              {withdraw.isPending ? 'Withdrawing…' : 'Withdraw request'}
            </Button>
          </DialogFooter>
        </FormDialog>
      )}
      {correcting && (
        <RequestProfileChangeDrawer section={correcting.section} returned={correcting} onClose={() => setCorrecting(null)} />
      )}
    </InfoCard>
  )
}
