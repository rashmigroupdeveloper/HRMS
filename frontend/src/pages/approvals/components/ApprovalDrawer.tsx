import { BudgetReviewCosts } from '@/pages/travel-budgets/components/BudgetReviewCosts'
import { BudgetFacts } from '@/pages/travel-budgets/components/BudgetFacts'
import { TravelBudgetFactsSkeleton } from '@/components/skeletons/travel-budgets/TravelBudgetSkeleton'
import { BenefitRequestForm } from '@/pages/work-benefits/components/BenefitRequestForm'
import { BenefitFactsSkeleton } from '@/components/skeletons/work-benefits/BenefitsSkeleton'
import { ProbationDrawer, ProbationFacts } from '@/pages/probation-reviews/components/ProbationDrawer'
import { ProbationDetailSkeleton } from '@/components/skeletons/probation-reviews/ProbationSkeleton'
import { ResubmitLeaveForm } from './ResubmitLeaveForm'
import { ExitDetailSkeleton } from '@/components/skeletons/separations/ExitSkeleton'
import { ProfileChangeDiffSkeleton } from '@/components/skeletons/employees/ProfileChangeSkeleton'
import { ProfileChangeDiffView } from '@/pages/employees/components/ProfileChangeDiffView'
import { RequestProfileChangeDrawer } from '@/pages/employees/components/RequestProfileChangeDrawer'
import { ExitFacts } from '@/pages/separations/components/ExitDetails'
import { ResignationForm } from '@/pages/separations/components/ExitForms'
import { ShiftChangeDialog } from '@/pages/attendance/components/ShiftChangeDialog'
import { RegularizationEffect } from '@/pages/attendance/components/RegularizationEffect'
import { REQUEST_KIND, requestWhen } from '@/pages/attendance/components/labels'
import { RegularizationDialog } from '@/pages/attendance/components/RegularizationDialog'
import { CompOffDialog } from '@/pages/attendance/components/CompOffDialog'
import { ResubmitJobChangeDrawer } from '@/pages/pay-career/components/RequestChangeDrawer'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Check, RotateCcw, ShieldAlert, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { OverrideDialog } from './OverrideDialog'
import { ApprovalStatusPill, ApprovalTrail } from '@/components/ApprovalTrail'
import { FormDrawer } from '@/components/FormDrawer'
import { FormError } from '@/components/FormError'
import { ApprovalDrawerSkeleton } from '@/components/skeletons/approvals/ApprovalDrawerSkeleton'
import { JobChangeDetails } from '@/components/JobChangeDetails'
import { TeamOffNote } from '@/components/TeamOffNote'
import { CandidateSalaryRevision } from '@/components/CandidateSalaryRevision'
import { SalaryRevisionSkeleton } from '@/components/skeletons/common/SalaryRevisionSkeleton'
import { ReasonDialog } from '@/components/ReasonDialog'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/useAccess'
import { usePortal } from '@/hooks/usePortal'
import { orpc } from '@/lib/orpc'
import { errorMessage, formatDate, formatMoney } from '@/lib/utils'
import { isHiringReview, refreshAfterDecision, subjectOf } from './request-kinds'
import { SwitchToCorrect, SwitchToDecide, SwitchToSelfServiceToDecide } from './SwitchToDecide'

// One approval request in a side panel (the user, 2026-11-20): what it is about (the feature's own detail - a job change
// with the salary if this step may see it), its steps, and - for whoever may - Approve / Reject (a reason needed),
// Cancel (the requester, or HR for the employee), Send through again (a held request, after its routing was repaired).
export function ApprovalDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const queryClient = useQueryClient()
  const request = useQuery(orpc.approvals.get.queryOptions({ input: { id } }))
  const r = request.data
  const { me, can } = useAccess()
  const { to } = usePortal()
  // the employee's profile - only for whoever may open it (the backend's `link` is the requester's own page for leave and
  // attendance, and a profile without Employees View bounced to the home page)
  // (a pay run: its page, which checks Payroll access itself)
  const profile = !r ? null : r.candidate ? r.candidate.canView ? `/manage/onboarding/${r.candidate.id}` : null : !r.employee ? r.link : me?.employeeCode === subjectOf(r).employeeCode ? '/ess/me' : can('EMPLOYEES') ? `/manage/employees/${subjectOf(r).employeeCode}` : null
  // after a decision the request loads again: no second click on what it showed before (it would be refused)
  const settling = request.isFetching
  // a role step another of the viewer's roles decides (2026-12-09): its details load once that role is active
  const needsRole = !!r?.decideWith.length
  const canSeeDetails = !needsRole || !!r?.canOverride
  const jobChange = useQuery({ ...orpc.jobChanges.get.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'JOB_CHANGE' })
  // a leave: its reason and the employee's balance of its type now (2026-11-22)
  const leave = useQuery({ ...orpc.leave.applications.forApproval.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'LEAVE' })
  const revision = useQuery({ ...orpc.candidates.salaryRevisions.get.queryOptions({ input: { requestId: id } }), enabled: canSeeDetails && r?.feature === 'HIRING' && !isHiringReview(r) })
  const separation = useQuery({ ...orpc.separations.get.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'SEPARATION' })
  const probation = useQuery({ ...orpc.probationReviews.get.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'PROBATION_REVIEW' })
  const travel = useQuery({ ...orpc.travelBudgets.forApproval.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'TRAVEL_BUDGET' })
  const loan = useQuery({ ...orpc.loans.forApproval.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'LOANS' })
  const overtime = useQuery({ ...orpc.overtime.get.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'OVERTIME' })
  const encashment = useQuery({ ...orpc.leave.benefits.get.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'LEAVE_ENCASHMENT' })
  const profileChange = useQuery({ ...orpc.employees.profileRequests.get.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'FAMILY_NOMINEE_CHANGE' })
  const shiftChange = useQuery({ ...orpc.attendance.shiftChanges.forApproval.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'SHIFT_CHANGE' })
  const regularization = useQuery({ ...orpc.attendance.regularizations.forApproval.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'REGULARIZATION' })
  const compOff = useQuery({ ...orpc.leave.compOff.forApproval.queryOptions({ input: { approvalRequestId: id } }), enabled: canSeeDetails && r?.feature === 'COMP_OFF' })
  const [adjusting, setAdjusting] = useState(false)
  const [asking, setAsking] = useState<'reject' | 'cancel' | 'return' | 'resubmit' | 'override' | null>(null)
  const refresh = () => {
    refreshAfterDecision(queryClient)
    setAsking(null)
  }
  const decide = useMutation(orpc.approvals.decide.mutationOptions({ onSuccess: refresh }))
  const sendBack = useMutation(orpc.approvals.sendBack.mutationOptions({ onSuccess: refresh }))
  const cancel = useMutation(orpc.approvals.cancel.mutationOptions({ onSuccess: refresh }))
  const retry = useMutation(orpc.approvals.retryRouting.mutationOptions({ onSuccess: refresh }))
  const error = decide.error ?? cancel.error ?? retry.error ?? sendBack.error

  return (
    <FormDrawer
      onClose={onClose}
      width={600}
      title={r ? `${r.label} · ${subjectOf(r).name}` : 'Approval'}
      description={
        r && (
          <span className="flex flex-wrap items-center gap-2">
            {profile ? (
              <Link to={profile} className="underline-offset-4 hover:underline">
                {subjectOf(r).employeeCode}
              </Link>
            ) : (
              <span>{subjectOf(r).employeeCode}</span>
            )}
            <ApprovalStatusPill status={r.status} />
            <span>
              asked by {r.requestedBy?.name ?? 'System'}, {formatDate(r.raisedAt)}
            </span>
            {/* the colleagues its raiser had copied on the first e-mail (2026-12-17) */}
            {r.cc.length > 0 && <span>CC: {r.cc.map((c) => c.name).join(', ')}</span>}
          </span>
        )
      }
      footer={
        r && (
          <>
            {r.canCancel && (
              // "Cancel the request" read like closing the panel (the user, 2026-11-21): red, on the left, "Withdraw request"
              <Button variant="destructive" className="mr-auto" onClick={() => setAsking('cancel')} disabled={cancel.isPending || settling}>
                <Ban /> Withdraw request
              </Button>
            )}
            {r.canResubmit && r.feature === 'TRAVEL_BUDGET' && travel.data && <Button variant="gold" nativeButton={false} render={<Link to={`/ess/travel-budgets?budget=${travel.data.id}`} />}><RotateCcw /> Correct budget</Button>}
            {r.canResubmit && r.feature !== 'TRAVEL_BUDGET' && <Button variant="gold" disabled={settling} onClick={() => setAsking('resubmit')}><RotateCcw /> Correct & resubmit</Button>}
            {r.resubmitInSelfService && <SwitchToCorrect id={id} />}
            {needsRole && <SwitchToDecide id={id} roles={r.decideWith} />}
            {r.decideInSelfService && <SwitchToSelfServiceToDecide id={id} />}
            {r.canSendBack && !isHiringReview(r) && <Button variant="secondary" disabled={settling || sendBack.isPending} onClick={() => setAsking('return')}><RotateCcw /> Send back</Button>}
            {r.canRetry && !isHiringReview(r) && (
              <Button variant="secondary" onClick={() => retry.mutate({ id })} disabled={retry.isPending || settling}>
                <RotateCcw /> Send through again
              </Button>
            )}
            {r.canDecide && !isHiringReview(r) && (
              <>
                <Button variant="destructive" onClick={() => setAsking('reject')} disabled={decide.isPending || settling}>
                  <X /> Reject
                </Button>
                <Button variant="gold" onClick={() => decide.mutate({ id, approve: true, expectedStepId: r.expectedStepId ?? undefined })} disabled={decide.isPending || settling}>
                  <Check /> {decide.isPending ? 'Saving…' : 'Approve'}
                </Button>
              </>
            )}
            {r.canOverride && (
              <Button variant="secondary" onClick={() => setAsking('override')} disabled={settling}>
                <ShieldAlert /> Override
              </Button>
            )}
          </>
        )
      }
    >
      <FormError error={request.error ?? (asking ? null : error)} />
      {request.isPending && <ApprovalDrawerSkeleton label="Loading the request" />}
      {r && (
        <>
          {r.feature !== 'TRAVEL_BUDGET' && <p className="text-sm">{r.summary}</p>}
          {needsRole && (
            <p className="rounded-xl bg-gold-soft px-3 py-2 text-sm">
              {r.canOverride
                ? `It waits for ${r.decideWith.map((role) => role.name).join(' or ')} - switch to that role to decide normally, or use Override below.`
                : `It waits for ${r.decideWith.map((role) => role.name).join(' or ')} - switch to that role to see its details and decide it.`}
            </p>
          )}
          {r.decideInSelfService && <p className="rounded-xl bg-gold-soft px-3 py-2 text-sm">It waits for you as a person ({r.steps.find((s) => s.status === 'OPEN')?.who.toLowerCase() ?? 'named approver'}), not for a role - switch to Employee self-service to decide it.</p>}
          {r.resubmitInSelfService && <p className="rounded-xl bg-gold-soft px-3 py-2 text-sm">It was sent back to you for a correction. Your own requests are corrected in Employee self-service.</p>}
          {r.overrideBlockedOwn && <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">Only Master Control can override requests about you or raised by you.</p>}
          {isHiringReview(r) && r.candidate && <div className="space-y-2 rounded-xl bg-surface-2 px-3 py-3 text-sm">
            <p>{r.canDecide ? 'Review the candidate’s employment terms and prior sign-offs before recording your decision.' : 'This is the recorded approval history. HR manages corrections and letter sending from the candidate page.'}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{r.canDecide && <Button nativeButton={false} render={<Link to={to(`/approvals?tab=hiring&candidate=${r.candidate.id}`)} onClick={onClose} />} variant="gold">Review hiring request</Button>}
            {r.candidate.canView && <Link className="inline-flex min-h-9 items-center font-medium underline underline-offset-4" to={`/manage/onboarding/${r.candidate.id}`} onClick={onClose}>Open candidate and approval route</Link>}</div>
          </div>}
          {/* what an override would approve, on a screen of its own (2026-12-19): every detail of the review, read-only */}
          {isHiringReview(r) && r.status === 'PENDING' && r.canOverride && <Button variant="gold" className="w-fit" nativeButton={false} render={<Link to={to(`/approvals/hiring/${id}`)} onClick={onClose} />}><ShieldAlert /> Open the full hiring review</Button>}
          {r.feature === 'HIRING' && !isHiringReview(r) && canSeeDetails && <><FormError error={revision.error} />{revision.isPending ? <SalaryRevisionSkeleton /> : revision.data && <CandidateSalaryRevision revision={revision.data} candidateLink={r.candidate?.canView ? `/manage/onboarding/${r.candidate.id}` : null} />}</>}
          {r.status === 'SENT_BACK' && <p className="rounded-xl bg-warning/10 px-3 py-2 text-sm text-warning-ink">The requester must correct and resubmit. Every approval step will restart.</p>}
          {r.feature === 'PROBATION_REVIEW' && <><FormError error={probation.error}/>{probation.isPending ? <ProbationDetailSkeleton/> : probation.data && <ProbationFacts record={probation.data}/>}</>}
          {(r.feature === 'OVERTIME' || r.feature === 'LEAVE_ENCASHMENT') && <><FormError error={overtime.error ?? encashment.error}/>{(r.feature === 'OVERTIME' ? overtime.isPending : encashment.isPending) && <BenefitFactsSkeleton/>}{(overtime.data ?? encashment.data) && <div className="rounded-xl bg-surface-2 p-3 text-sm"><p>{(overtime.data ?? encashment.data)?.reason}</p><p className="mt-2 text-xs text-muted-foreground">Policy version {(overtime.data ?? encashment.data)?.policyVersion} · valued on final approval</p></div>}</>}

          {r.feature === 'TRAVEL_BUDGET' && <><FormError error={travel.error} />{travel.isPending ? <TravelBudgetFactsSkeleton /> : travel.data && <BudgetFacts row={travel.data} />}
            {travel.data && r.canDecide && r.expectedStepId && <Button variant="secondary" disabled={settling} onClick={() => setAdjusting(true)}>{travel.data.reviewDraft ? 'Resume saved edits' : 'Review and edit budget'}</Button>}
          </>}
          {r.feature === 'LOANS' && <><FormError error={loan.error}/>{loan.isPending ? <BenefitFactsSkeleton/> : loan.data && <div className="rounded-xl bg-surface-2 p-3 text-sm"><p>{loan.data.writeOff?.requestId === id ? `Write off ${formatMoney(loan.data.outstanding, 'INR')} still owed: ${loan.data.writeOff.reason ?? ''}` : loan.data.reason}</p><p className="mt-2 text-xs text-muted-foreground tabular-nums">{loan.data.type.name} · {formatMoney(loan.data.amount, 'INR')} · {formatMoney(loan.data.instalment, 'INR')} a month × {loan.data.instalments}{loan.data.interestRatePercent ? ` · ${loan.data.interestRatePercent}% a year` : ''} · first instalment {formatDate(loan.data.firstRecoveryMonth)}</p></div>}</>}
          {r?.feature === 'SEPARATION' && <><FormError error={separation.error} />{separation.isPending && <ExitDetailSkeleton />}{separation.data && <ExitFacts record={separation.data} />}</>}
          {r?.feature === 'FAMILY_NOMINEE_CHANGE' && (
            <>
              <FormError error={profileChange.error} />
              {profileChange.isPending && <ProfileChangeDiffSkeleton />}
              {profileChange.data && <ProfileChangeDiffView request={profileChange.data} showReason={false} />}
            </>
          )}
          {jobChange.data && <JobChangeDetails change={jobChange.data} meta={false} />}
          {leave.data && (
            <dl className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2/60 px-3 py-2 text-sm">
              <div className="col-span-2 min-w-0">
                <dt className="text-xs text-muted-foreground">{leave.data.isCancelRequest ? 'Why cancel' : 'Reason'}</dt>
                <dd>{leave.data.isCancelRequest ? leave.data.cancelReason : leave.data.reason}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Days</dt>
                <dd className="tabular-nums">{leave.data.days}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{leave.data.leaveType.code} balance now</dt>
                <dd className="tabular-nums">
                  {leave.data.balance ? `${leave.data.balance.balance}${leave.data.balance.pending ? ` (${leave.data.balance.pending} waiting)` : ''}` : 'Unpaid - no balance'}
                </dd>
              </div>
            </dl>
          )}
          {leave.data && !leave.data.isCancelRequest && <TeamOffNote away={leave.data.teamOff} />}
          {shiftChange.data && (
            <dl className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2/60 px-3 py-2 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Day</dt>
                <dd>{formatDate(shiftChange.data.date)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">{shiftChange.data.kind === 'SWAP' ? 'Swap with' : 'Requested shift'}</dt>
                <dd>{shiftChange.data.kind === 'SWAP' ? (shiftChange.data.swapWith?.name ?? '—') : (shiftChange.data.requestedShift?.name ?? 'Off')}</dd>
              </div>
              <div className="col-span-2 min-w-0">
                <dt className="text-xs text-muted-foreground">Reason</dt>
                <dd className="break-words">{shiftChange.data.reason}</dd>
              </div>
            </dl>
          )}
          {regularization.data && (
            <>
              <dl className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2/60 px-3 py-2 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Type</dt>
                  <dd>{REQUEST_KIND[regularization.data.kind]}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">{regularization.data.fromTime ? 'Day and time asked' : 'Period'}</dt>
                  <dd className="tabular-nums">{requestWhen(regularization.data)}</dd>
                </div>
                <div className="col-span-2 min-w-0">
                  <dt className="text-xs text-muted-foreground">Reason</dt>
                  <dd className="break-words">{regularization.data.reason}</dd>
                </div>
              </dl>
              {/* while it waits: the real punches, the day now and what approving would make of it (2026-12-16) */}
              {regularization.data.effect && <RegularizationEffect effect={regularization.data.effect} />}
            </>
          )}
          {compOff.data && (
            <dl className="grid grid-cols-2 gap-2 rounded-xl bg-surface-2/60 px-3 py-2 text-sm">
              <div>
                <dt className="text-xs text-muted-foreground">Day worked</dt>
                <dd>{formatDate(compOff.data.workDate)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Comp-off credit</dt>
                <dd className="tabular-nums">{compOff.data.days === 1 ? '1 day' : `${compOff.data.days} day`}</dd>
              </div>
              <div className="col-span-2 min-w-0">
                <dt className="text-xs text-muted-foreground">Work done</dt>
                <dd className="break-words">{compOff.data.reason}</dd>
              </div>
            </dl>
          )}
          {r.submissions.length > 0 && <details className="rounded-xl bg-surface-2 px-3 py-2 text-sm"><summary className="cursor-pointer font-medium">Submission history · {r.currentRound}</summary><ol className="mt-2 space-y-2">{r.submissions.map(s => <li key={s.roundNo}><span className="text-xs text-muted-foreground">Submission {s.roundNo}</span><p>{s.summary}</p></li>)}</ol></details>}
          <section className="space-y-2">
            <h3 className="text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">Steps</h3>
            <ApprovalTrail request={r} />
          </section>
        </>
      )}
      {adjusting && travel.data && r?.expectedStepId && <BudgetReviewCosts row={travel.data} expectedStepId={r.expectedStepId} close={() => setAdjusting(false)} saved={() => { setAdjusting(false); refresh() }} />}
      {asking === 'return' && <ReasonDialog title="Send back for correction?" description="Explain what needs to change. Existing decisions remain in the history." label="Required correction" confirm="Send back" required pending={sendBack.isPending} error={sendBack.error ? errorMessage(sendBack.error) : null} onConfirm={reason => sendBack.mutate({id,reason:reason??'',expectedStepId:r?.expectedStepId ?? undefined})} onClose={() => setAsking(null)}/>}
      {asking === 'resubmit' && r?.feature === 'LEAVE' && leave.data && <ResubmitLeaveForm record={leave.data} approvalId={id} onClose={() => setAsking(null)}/>}
      {asking === 'resubmit' && r?.feature === 'OVERTIME' && overtime.data && <BenefitRequestForm kind="overtime" returned={overtime.data} onClose={() => setAsking(null)}/>}
      {asking === 'resubmit' && r?.feature === 'LEAVE_ENCASHMENT' && encashment.data && <BenefitRequestForm kind="encashment" returned={encashment.data} onClose={() => setAsking(null)}/>}
      {asking === 'resubmit' && r?.feature === 'PROBATION_REVIEW' && probation.data && <ProbationDrawer id={probation.data.id} returned onClose={() => setAsking(null)}/>}
      {asking === 'resubmit' && r?.feature === 'SHIFT_CHANGE' && shiftChange.data && <ShiftChangeDialog returned={shiftChange.data} onClose={() => setAsking(null)}/>}
      {asking === 'resubmit' && r?.feature === 'REGULARIZATION' && regularization.data && <RegularizationDialog returned={regularization.data} onClose={() => setAsking(null)}/>}
      {asking === 'resubmit' && r?.feature === 'COMP_OFF' && compOff.data && <CompOffDialog returned={compOff.data} onClose={() => setAsking(null)}/>}
      {asking === 'resubmit' && r?.feature === 'JOB_CHANGE' && jobChange.data && <ResubmitJobChangeDrawer change={jobChange.data} onClose={() => setAsking(null)}/>}
      {asking === 'resubmit' && r?.feature === 'SEPARATION' && separation.data && <ResignationForm noticeMonths={separation.data.noticeMonths} returned={{ approvalRequestId: id, requestedLwd: separation.data.requestedLwd, reason: separation.data.reason, noticeMonths: separation.data.noticeMonths, filedOn: separation.data.filedOn }} close={() => setAsking(null)} saved={() => refresh()}/>}
      {asking === 'resubmit' && r?.feature === 'FAMILY_NOMINEE_CHANGE' && profileChange.data && <RequestProfileChangeDrawer section={profileChange.data.section} returned={profileChange.data} onClose={() => setAsking(null)}/>}
      {asking === 'reject' && (
        <ReasonDialog
          title="Reject this request?"
          description="The person who asked is told, with your reason."
          label="Reason"
          confirm="Reject"
          required
          pending={decide.isPending}
          error={decide.error ? errorMessage(decide.error) : null}
          onConfirm={(comment) => decide.mutate({ id, approve: false, comment, expectedStepId: r?.expectedStepId ?? undefined })}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === 'cancel' && (
        <ReasonDialog
          title="Withdraw this request?"
          description="Nobody is asked any more, and it will not apply."
          label="Why (optional)"
          confirm="Withdraw request"
          pending={cancel.isPending}
          error={cancel.error ? errorMessage(cancel.error) : null}
          onConfirm={(reason) => cancel.mutate({ id, reason })}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === 'override' && r && (() => {
        const roundSteps = r.steps.filter((s) => s.roundNo === r.currentRound)
        // a held request: the step it is stuck at (an override decides it)
        const openStep = roundSteps.find((s) => s.status === 'OPEN') ?? (r.held ? roundSteps.find((s) => s.status === 'WAITING') : undefined)
        return (
          <OverrideDialog
            target={{
              id,
              isOwn: r.isOwn,
              expectedStepId: r.expectedStepId,
              label: r.label,
              subjectName: subjectOf(r).name,
              summary: r.summary,
              step: openStep ? { stepNo: openStep.stepNo, totalSteps: roundSteps.length, who: openStep.who } : null,
              heldReason: r.held?.reason ?? null,
              hiringReview: isHiringReview(r),
            }}
            onClose={() => setAsking(null)}
            onOverridden={() => refresh()}
          />
        )
      })()}
    </FormDrawer>
  )
}
