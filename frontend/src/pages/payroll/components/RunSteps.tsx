import { useState } from 'react'
import { useAccess } from '@/hooks/useAccess'
import { formatDate, formatDateTime, formatDoneBy, todayDay } from '@/lib/utils'
import { CloseInputsDialog } from './CloseInputsDialog'
import { COMPUTE_LABEL, OUTDATED_NOTE, RELEASE_LABEL, RUN_STEPS_HINT, RUN_STEPS_TITLE, SEND_LABEL, reviewPath } from './payroll-labels'
import { count, plural } from './payroll-month'
import { ReleaseDialog } from './RunPayslips'
import { RUN_STEP, type RunPlan, type RunStepKey, type RunView } from './run-steps'
import { type Step, StepButton, StepsCard } from './StepsCard'

// A run's steps on the page's one charcoal card (2027-01-02): lock the attendance, close the inputs, work out the pay, clear
// its warnings (a settlement: and its clearance), approve, release the payslips, pay the salaries - each with who did it and
// when, or what it waits for. The next one is lit and carries the page's one gold button. `onReveal`: brings the tab a
// button opens into view. Keep RunStepsSkeleton in step.
export function RunSteps({ run, plan, computing, onCompute, onSend, onReveal, className }: { run: RunView; plan: RunPlan; computing: boolean; onCompute: () => void; onSend: () => void; onReveal: () => void; className?: string }) {
  const { can, coversWhole } = useAccess()
  const [closing, setClosing] = useState(false)
  const [releasing, setReleasing] = useState(false)
  const { toWorkOut, stuck, locked } = plan
  const sent = run.status !== 'DRAFT'
  const { approval, payslips, payments } = run
  const again = run.peopleToWorkOutAgain ?? 0
  const month = { year: run.payMonth.getUTCFullYear(), month: run.payMonth.getUTCMonth() + 1 }
  const approvalPath = approval && `/manage/approvals?request=${approval.requestId}`
  const salariesPath = `/manage/salary-payments?company=${run.company.id}&run=${run.id}`
  const ended = plan.steps.find((s) => s.key === 'LOCK')?.can || run.attendanceTo < todayDay()

  const text: Record<RunStepKey, string> = {
    LOCK: run.attendanceLocked || sent ? 'Locked for every company' : !ended ? 'The month is not over yet' : can('PAYROLL_MONTH_LOCK') ? 'Open - days can still change' : 'Open - someone with Payroll month lock locks it',
    INPUTS: run.inputsClosedAt ? formatDoneBy(run.inputsClosedAt, run.inputsClosedBy) : sent ? 'Closed' : run.inputs ? `${plural(run.inputs, 'input', 'inputs')} so far` : 'Nothing typed yet',
    PAY: sent || (!toWorkOut && !stuck)
      ? formatDoneBy(run.computedAt, run.computedBy)
      : !locked
        ? 'Waits for the attendance lock'
        : !run.computedAt
          ? 'Not worked out yet'
          : run.daysOutdated
            ? OUTDATED_NOTE
            : [stuck ? `${count(stuck)} cannot be worked out - fix ${stuck === 1 ? 'it' : 'them'}${run.kind === 'REGULAR' ? ', or hold the salary to go on without them' : ''}` : '', again ? `${count(again)} to work out again` : '', !stuck && !again ? 'To work out again' : ''].filter(Boolean).join(' · '),
    CHECKS: run.openWarnings ? `${count(run.openWarnings)} to acknowledge` : sent || (!toWorkOut && !stuck) ? 'Nothing left to acknowledge' : 'After the pay is worked out',
    CLEARANCE: run.settlement?.cleared ? 'Recorded' : 'The settlement is sent only once it is recorded',
    APPROVE:
      run.status === 'FINALISED'
        ? `Final since ${formatDateTime(run.finalisedAt)}${run.finalisedBy ? ` · last by ${run.finalisedBy.name}` : ''}`
        : run.status === 'IN_APPROVAL' && approval
          ? `${approval.held ? `Held: ${approval.held}` : approval.step ? `With ${approval.step.who} - step ${approval.step.stepNo} of ${approval.step.of}${approval.step.late ? ', late' : ''}` : 'Waiting for approval'}. Sent by ${approval.sentBy?.name ?? '—'}, ${formatDateTime(approval.sentAt)}`
          : approval
            ? `The last request was ${approval.status === 'REJECTED' ? 'rejected' : approval.status === 'CANCELLED' ? 'withdrawn' : approval.status.toLowerCase()}`
            : 'Not sent yet',
    PAYSLIPS: payslips?.releasedAt
      ? [`${count(payslips.made)} of ${count(payslips.total)} made${payslips.made < payslips.total ? ', the rest within a few minutes' : ''}`, formatDoneBy(payslips.releasedAt, payslips.releasedBy), payslips.template ? `“${payslips.template.name}”` : ''].filter(Boolean).join(' · ')
      : 'Employees see theirs once released',
    SALARIES: payments
      ? [`${count(payments.paid)} of ${count(payments.total)} paid`, payments.inBatch ? `${count(payments.inBatch)} in a batch` : '', payments.toPay ? `${count(payments.toPay)} to pay` : '', payments.held ? `${count(payments.held)} held` : '', payments.returned ? `${count(payments.returned)} returned` : ''].filter(Boolean).join(' · ')
      : 'Once the run is approved',
  }
  const more = (key: RunStepKey, lit: boolean): Step['more'] => {
    if (key === 'LOCK' && !run.attendanceLocked && !sent && !can('PAYROLL_MONTH_LOCK') && can('ATTENDANCE')) return { to: `/manage/team-attendance?view=all&display=muster&year=${month.year}&month=${month.month}&company=${run.company.id}`, words: 'See the attendance' }
    if (key === 'PAY' && stuck && !(lit && !toWorkOut)) return { to: '?tab=people&show=PAY_NOT_WORKED_OUT', words: 'See who', onClick: onReveal }
    if (key === 'APPROVE' && approvalPath && !(lit && run.status === 'IN_APPROVAL')) return { to: approvalPath, words: 'Open the approval' }
    if (key === 'SALARIES' && payments && !lit) return { to: salariesPath, words: 'Open' }
  }
  const action = (key: RunStepKey) => {
    switch (key) {
      case 'LOCK':
        return <StepButton to={reviewPath(month)}>Review the month</StepButton>
      case 'INPUTS':
        return <StepButton onClick={() => setClosing(true)}>Close inputs</StepButton>
      case 'PAY':
        return toWorkOut ? <StepButton disabled={computing} onClick={onCompute}>{computing ? 'Working out…' : COMPUTE_LABEL}</StepButton> : <StepButton to="?tab=people&show=PAY_NOT_WORKED_OUT" onClick={onReveal}>See who</StepButton>
      case 'CHECKS':
        return <StepButton to="?tab=checks" onClick={onReveal}>{run.canChange ? 'Review' : 'See'} {plural(run.openWarnings, 'warning', 'warnings')}</StepButton>
      case 'CLEARANCE':
        return <StepButton to="?tab=settlement" onClick={onReveal}>Record the clearance</StepButton>
      case 'APPROVE':
        return run.status === 'IN_APPROVAL' ? <StepButton to={approvalPath!}>Open the approval</StepButton> : <StepButton onClick={onSend}>{SEND_LABEL}</StepButton>
      case 'PAYSLIPS':
        return <StepButton onClick={() => setReleasing(true)}>{RELEASE_LABEL}</StepButton>
      case 'SALARIES':
        return <StepButton to={salariesPath}>Open salary payments</StepButton>
    }
  }
  const share = (key: RunStepKey) =>
    key === 'PAY' && run.computedAt && run.people ? ((run.people - (run.peopleLeftOut ?? 0) - stuck - again) * 100) / run.people : key === 'SALARIES' && payments?.total ? (payments.paid * 100) / payments.total : key === 'APPROVE' && approval?.step && !approval.held ? ((approval.step.stepNo - 1) * 100) / approval.step.of : 0
  const closesMonth = run.kind === 'REGULAR' && (['PAYROLL_PAYMENTS', 'STATUTORY_DEPOSITS'] as const).every((area) => can(area) && coversWhole(area, 'READ', { companyId: run.company.id }))

  return (
    <>
      <StepsCard
        title={RUN_STEPS_TITLE}
        hint={RUN_STEPS_HINT}
        sub={`${formatDate(run.payFrom)} – ${formatDate(run.payTo)}`}
        steps={plan.steps.map(({ key, done, can: able }, i) => {
          const lit = i === plan.now
          return { ...RUN_STEP[key], done, text: text[key], share: share(key), more: more(key, lit), action: lit && able && action(key) }
        })}
        now={plan.now}
        fold
        foot={plan.now === -1 && closesMonth && <StepButton to="?tab=close" onClick={onReveal}>Go to month close</StepButton>}
        className={className}
      />
      {closing && <CloseInputsDialog runId={run.id} onClose={() => setClosing(false)} />}
      {releasing && payslips && <ReleaseDialog runId={run.id} templates={payslips.templates} close={() => setReleasing(false)} />}
    </>
  )
}
