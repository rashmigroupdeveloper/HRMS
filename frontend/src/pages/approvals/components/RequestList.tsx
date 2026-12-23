import { useIsFetching, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronRight, X } from 'lucide-react'
import { useState } from 'react'
import { ApprovalStatusPill } from '@/components/ApprovalTrail'
import { Pill } from '@/components/Pill'
import { ReasonDialog } from '@/components/ReasonDialog'
import { Button } from '@/components/ui/button'
import { RequestContextSkeleton } from '@/components/skeletons/approvals/RequestContextSkeleton'
import { orpc } from '@/lib/orpc'
import { cn, errorMessage, formatDate, initialsOf } from '@/lib/utils'
import { type ApprovalRow, kindOf, type ListMode, refreshAfterDecision, ROW_GRID, subjectOf } from './request-kinds'
import { SwitchToDecide, SwitchToSelfServiceToDecide } from './SwitchToDecide'

// The requests of one Approvals tab (redesigned with the user 2026-11-22 - was a plain table): one row per request with
// its kind, what is asked, where its steps stand and how long it waits; "Waiting for me" rows have Approve / Reject
// right on the row (the user: "so that I don't have to open it when I already know what it is for"). A click elsewhere
// on the row opens the whole request.

export type Decided = { name: string; label: string; approved: boolean; override?: boolean }


const DAY = 86_400_000
const waited = (since: Date) => {
  const days = Math.floor((Date.now() - since.getTime()) / DAY)
  return days < 1 ? 'since today' : days === 1 ? '1 day' : `${days} days`
}

export function RequestList<Row extends ApprovalRow>({ rows, mode, onOpen, onDecided, onOverride }: { rows: Row[]; mode: ListMode; onOpen: (id: number) => void; onDecided?: (d: Decided) => void; onOverride?: (r: Row) => void }) {
  return (
    <ul className="divide-y divide-border/70 overflow-hidden surface-card shadow-card">
      {rows.map((r) => (
        <RequestRow key={r.id} r={r} mode={mode} onOpen={() => onOpen(r.id)} onDecided={onDecided} onOverride={onOverride ? () => onOverride(r) : undefined} />
      ))}
    </ul>
  )
}

function RequestRow({ r, mode, onOpen, onDecided, onOverride }: { r: ApprovalRow; mode: ListMode; onOpen: () => void; onDecided?: (d: Decided) => void; onOverride?: () => void }) {
  const kind = kindOf(r.feature)
  const Icon = kind.icon
  const late = r.step?.late || r.late
  return (
    <li
      className={cn(
        'group relative grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-4 py-3 transition-colors hover:bg-surface-2/50 lg:gap-x-5',
        ROW_GRID,
        late && (mode === 'decide' || mode === 'override') && 'before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-destructive/70',
      )}
      onClick={onOpen}
    >
      {/* who + kind */}
      <div className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-hero text-xs font-semibold text-hero-foreground">{initialsOf(subjectOf(r).name)}</span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">
            {subjectOf(r).name} <span className="text-xs font-normal text-muted-foreground">{mode === 'override' && r.candidate ? `Candidate #${r.candidate.id}` : subjectOf(r).employeeCode}</span>
          </p>
          <span className={cn('mt-0.5 inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium', kind.tint)}>
            <Icon aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{r.label}</span>
          </span>
        </div>
      </div>

      {/* what is asked */}
      <div className="col-span-2 min-w-0 text-sm lg:col-span-1"><p className="break-words">{r.summary}</p>{mode === 'decide' && !r.switchTo?.length && <RequestContext r={r} onOpen={onOpen} />}</div>

      {/* where it stands */}
      <div className="col-span-2 min-w-0 text-sm lg:col-span-1">
        {mode === 'held' ? (
          <span className="text-warning-ink">{r.held?.reason}</span>
        ) : mode === 'decided' && r.decision ? (
          <MyDecision r={r} />
        ) : mode === 'mine' && r.status !== 'PENDING' ? (
          <ApprovalStatusPill status={r.status} />
        ) : r.held ? (
          <div className="min-w-0 space-y-1">
            <Pill tone="warning">Held</Pill>
            {mode === 'override' && <p className="truncate text-xs text-warning-ink">{r.held.reason}</p>}
          </div>
        ) : r.step ? (
          <StepProgress step={r.step} showRole={mode === 'override'} />
        ) : null}
      </div>

      {/* when */}
      <div className="text-xs text-muted-foreground tabular-nums">
        <span className="text-sm text-foreground">{formatDate(r.raisedAt)}</span>
        {mode === 'override' && (
          <span className="block">
            {r.held ? `Held ${waited(r.held.at)}` : `Waiting ${waited(r.step?.openedAt ?? r.raisedAt)}`}
          </span>
        )}
        <span className="block">
          {mode === 'decide' && r.step?.openedAt ? `waiting ${waited(r.step.openedAt)}` : mode !== 'mine' && r.requestedBy ? `by ${r.requestedBy.name}` : null}
        </span>
      </div>

      {/* act */}
      <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
        {mode === 'decide' ? (
          <DecideButtons r={r} onDecided={onDecided} onOpen={onOpen} />
        ) : mode === 'override' ? (
          r.canOverride && onOverride ? (
            <Button variant="secondary" size="sm" onClick={onOverride}>
              Override
            </Button>
          ) : (
            <span className="flex items-center gap-1.5">
              {r.isOwn && <span className="text-xs text-muted-foreground">Own request</span>}
              <Button variant="ghost" size="icon-sm" aria-label="Open the request" onClick={onOpen}>
                <ChevronRight />
              </Button>
            </span>
          )
        ) : (
          <Button variant="ghost" size="icon-sm" aria-label="Open the request" onClick={onOpen}>
            <ChevronRight />
          </Button>
        )}
      </div>
    </li>
  )
}

// Fetch sensitive request context only when the manager asks for it; existing approval readers enforce ownership.
function RequestContext({ r, onOpen }: { r: ApprovalRow; onOpen: () => void }) {
  const [open, setOpen] = useState(false)
  const leave = useQuery({ ...orpc.leave.applications.forApproval.queryOptions({ input: { approvalRequestId: r.id } }), enabled: open && r.feature === 'LEAVE' })
  const regularization = useQuery({ ...orpc.attendance.regularizations.forApproval.queryOptions({ input: { approvalRequestId: r.id } }), enabled: open && r.feature === 'REGULARIZATION' })
  const shift = useQuery({ ...orpc.attendance.shiftChanges.forApproval.queryOptions({ input: { approvalRequestId: r.id } }), enabled: open && r.feature === 'SHIFT_CHANGE' })
  const compOff = useQuery({ ...orpc.leave.compOff.forApproval.queryOptions({ input: { approvalRequestId: r.id } }), enabled: open && r.feature === 'COMP_OFF' })
  const source = r.feature === 'LEAVE' ? leave : r.feature === 'REGULARIZATION' ? regularization : r.feature === 'SHIFT_CHANGE' ? shift : compOff
  const reason = leave.data ? leave.data.isCancelRequest ? leave.data.cancelReason : leave.data.reason : regularization.data?.reason ?? shift.data?.reason ?? compOff.data?.reason
  const supported = ['LEAVE', 'REGULARIZATION', 'SHIFT_CHANGE', 'COMP_OFF'].includes(r.feature)
  return <div className="mt-1" onClick={event => event.stopPropagation()}>
    <button type="button" className="min-h-9 text-xs underline underline-offset-4" aria-expanded={supported ? open : undefined} onClick={() => supported ? setOpen(value => !value) : onOpen()}>{open ? 'Hide reason' : 'Reason & request details'}</button>
    {open && <div className="space-y-1 border-t pt-2"><p className="text-xs font-medium">Employee’s reason</p>{source.isPending ? <RequestContextSkeleton /> : source.error ? <p className="text-xs text-negative-ink">{errorMessage(source.error)}</p> : <p className="whitespace-pre-wrap break-words text-sm">{reason || 'No reason recorded'}</p>}<button type="button" className="min-h-9 text-xs underline underline-offset-4" onClick={onOpen}>Open full request and approval history</button></div>}
  </div>
}

// "Decided by me": what the viewer did and when (with their reason for a rejection), and where the request stands now
function MyDecision({ r }: { r: ApprovalRow }) {
  const d = r.decision!
  const approved = d.status === 'APPROVED'
  return (
    <div className="min-w-0 space-y-1">
      <p className="flex flex-wrap items-center gap-1.5">
        <Pill tone={approved ? 'positive' : 'negative'}>{approved ? 'You approved' : 'You rejected'}</Pill>
        {d.isOverride && <Pill tone="gold">{d.overrideScope === 'FULL_REQUEST' ? 'Full override' : 'Override'}</Pill>}
        <span className="text-xs text-muted-foreground tabular-nums">{formatDate(d.decidedAt)}</span>
      </p>
      {!approved && d.comment ? (
        <p className="truncate text-xs text-muted-foreground" title={d.comment}>
          “{d.comment}”
        </p>
      ) : r.status === 'PENDING' ? (
        <p className="truncate text-xs text-muted-foreground">{r.step ? `Now at step ${r.step.stepNo} of ${r.step.of} · ${r.step.approver?.name ?? r.step.who}` : 'Held'}</p>
      ) : (
        <p className="text-xs text-muted-foreground">
          Request <span className="lowercase">{r.status === 'APPROVED' ? 'approved' : r.status === 'REJECTED' ? 'rejected' : r.status === 'CANCELLED' ? 'withdrawn' : 'expired'}</span>
        </p>
      )}
    </div>
  )
}

// "Step 1 of 2" as segments - done, the one waiting (gold), the ones after - with who decides it
function StepProgress({ step, showRole }: { step: NonNullable<ApprovalRow['step']>; showRole: boolean }) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex items-center gap-1" aria-hidden>
        {Array.from({ length: step.of }, (_, i) => (
          <span key={i} className={cn('h-1.5 flex-1 rounded-full', i + 1 < step.stepNo ? 'bg-positive' : i + 1 === step.stepNo ? 'bg-gold' : 'bg-surface-2')} />
        ))}
      </div>
      <p className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          Step {step.stepNo} of {step.of}
        </span>
        <span className="truncate">{step.approver?.name ?? step.who}</span>
        {step.delegatedFrom && <span className="text-xs text-muted-foreground">for {step.delegatedFrom.name}</span>}
        {step.byFallback && <Pill tone="gold">Fallback</Pill>}
        {step.late && <Pill tone="negative">Late</Pill>}
      </p>
      {showRole && step.approver && step.approver.name !== step.who && <p className="text-xs text-muted-foreground">{step.who}</p>}
    </div>
  )
}

function DecideButtons({ r, onDecided, onOpen }: { r: ApprovalRow; onDecided?: (d: Decided) => void; onOpen: () => void }) {
  // decided elsewhere (2026-12-09): one's named step in Employee self-service, a role step with that role - switch there,
  // back on this request
  if (r.switchToSelfService) return <SwitchToSelfServiceToDecide id={r.id} size="sm" />
  if (r.switchTo?.length) return <SwitchToDecide id={r.id} roles={r.switchTo} size="sm" />
  if (r.feature === 'TRAVEL_BUDGET') return <Button variant="secondary" size="sm" onClick={onOpen}>Review budget<ChevronRight /></Button>
  return <Decide r={r} onDecided={onDecided} />
}

function Decide({ r, onDecided }: { r: ApprovalRow; onDecided?: (d: Decided) => void }) {
  const queryClient = useQueryClient()
  const [rejecting, setRejecting] = useState(false)
  // decided: the buttons stay off until the lists have loaded again (the row then goes - a second click was refused)
  const refreshing = useIsFetching({ queryKey: orpc.approvals.key() }) > 0
  const decide = useMutation(
    orpc.approvals.decide.mutationOptions({
      onSuccess: (_, input) => {
        setRejecting(false)
        onDecided?.({ name: subjectOf(r).name, label: r.label, approved: input.approve })
        refreshAfterDecision(queryClient)
      },
    }),
  )
  const busy = decide.isPending || (decide.isSuccess && refreshing)
  return (
    <>
      {decide.error && !rejecting && <span className="mr-1 max-w-48 text-xs text-negative-ink">{errorMessage(decide.error)}</span>}
      <Button variant="destructive" size="sm" onClick={() => setRejecting(true)} disabled={busy} aria-label={`Reject - ${subjectOf(r).name}`}>
        <X /> Reject
      </Button>
      <Button
        variant="secondary"
        size="sm"
        className="bg-positive/15 text-positive-ink hover:bg-positive/25"
        onClick={() => decide.mutate({ id: r.id, approve: true })}
        disabled={busy}
        aria-label={`Approve - ${subjectOf(r).name}`}
      >
        <Check /> {decide.isPending && decide.variables?.approve ? 'Saving…' : 'Approve'}
      </Button>
      {rejecting && (
        <ReasonDialog
          title={`Reject ${subjectOf(r).name}'s request?`}
          description={`${r.label}: ${r.summary}. The person who asked is told, with your reason.`}
          label="Reason"
          confirm="Reject"
          required
          pending={decide.isPending}
          error={decide.error ? errorMessage(decide.error) : null}
          onConfirm={(comment) => decide.mutate({ id: r.id, approve: false, comment })}
          onClose={() => setRejecting(false)}
        />
      )}
    </>
  )
}
