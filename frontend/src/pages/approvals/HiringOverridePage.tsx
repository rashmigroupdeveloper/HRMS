import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, ShieldAlert, TriangleAlert } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ApprovalStatusPill, ApprovalTrail } from '@/components/ApprovalTrail'
import { EmptyState } from '@/components/EmptyState'
import { FormError } from '@/components/FormError'
import { HiringOverrideSkeleton } from '@/components/skeletons/approvals/HiringOverrideSkeleton'
import { Button } from '@/components/ui/button'
import { useAccess } from '@/hooks/useAccess'
import { usePortal } from '@/hooks/usePortal'
import { orpc } from '@/lib/orpc'
import { formatDateTime } from '@/lib/utils'
import { HiringTerms } from './components/HiringTerms'
import { HIRING_FACT_LABELS, hiringFacts, hiringMoney } from './components/hiring-review'
import { OverrideDialog } from './components/OverrideDialog'
import { ReviewDocuments } from './components/ReviewDocuments'
import { isHiringReview, subjectOf } from './components/request-kinds'

const ACTIONS = { APPROVE: 'Approved', RETURN: 'Returned', REJECT: 'Rejected' } as const

// A pending hiring review on a screen of its own for an active Super Admin / verified Master Control about to override it
// (the user, 2026-12-19: "he should see all details and in a proper screen") - everything its reviewers see (terms, pay
// at each stage, the replacement salary comparison, LOI, documents) and the review's own record (its steps, every
// decision with its reason, the changes made while it ran), with Override. Opened from Approvals > Master Override.
export function HiringOverridePage() {
  const id = Number(useParams().requestId)
  const { me, ready } = useAccess()
  const { to } = usePortal()
  const [overriding, setOverriding] = useState(false)
  const canOverride = Boolean(me?.isSuperAdmin || me?.canMasterControl)
  const request = useQuery({ ...orpc.approvals.get.queryOptions({ input: { id } }), enabled: canOverride && id > 0 })
  const r = request.data
  const pending = r?.status === 'PENDING'
  const review = useQuery({ ...orpc.candidates.recruitment.inbox.queryOptions({ input: { requestId: id } }), enabled: pending && !!r && isHiringReview(r) })
  const row = review.data?.[0]
  const back = to('/approvals?tab=override&kind=HIRING')

  const title = (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="ghost" size="sm" className="rounded-full" nativeButton={false} render={<Link to={back} />}><ArrowLeft aria-hidden /> Master Override</Button>
    </div>
  )
  if (ready && !canOverride) return <div className="space-y-3">{title}<h1 className="page-title">Hiring review</h1><EmptyState title="Only an active Super Admin or Master Control can open a hiring review for an override." hint="Switch to the Super Admin role, or open it from Approvals." /></div>
  if (!ready || request.isPending || (pending && review.isPending)) return <div className="space-y-3">{title}<HiringOverrideSkeleton label="Loading the hiring review" /></div>
  if (!r || !isHiringReview(r)) return <div className="space-y-3">{title}<h1 className="page-title">Hiring review</h1><FormError error={request.error} />{!request.error && <EmptyState title="This is not a hiring review." />}</div>
  // decided (by the override or anyone else): the steps say how it ended
  if (!pending || !row) return (
    <div className="space-y-3">
      {title}
      <header className="flex flex-wrap items-center gap-2"><h1 className="page-title">{subjectOf(r).name}</h1><ApprovalStatusPill status={r.status} /></header>
      <FormError error={review.error} />
      <section className="surface-card space-y-2 p-4 shadow-card sm:p-5"><h2 className="text-sm font-semibold">Approval steps</h2><ApprovalTrail request={r} /></section>
    </div>
  )

  const facts = hiringFacts(row)
  const record = row.record
  return (
    <div className="space-y-3">
      {title}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="page-title break-words">{row.name}</h1>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-card px-3 py-1 text-xs font-medium shadow-card"><span className="size-1.5 rounded-full bg-gold" aria-hidden />Waiting at {row.stageLabel}</span>
          </div>
          <p className="mt-1 break-words text-sm font-medium">{row.designation}</p>
          <p className="mt-0.5 break-words text-xs text-muted-foreground">{row.company} · {row.site} · {row.department ?? 'Department not set'} · Review v{row.revision}{record ? ` · sent ${formatDateTime(new Date(record.submittedAt))}` : ''}</p>
        </div>
        {r.canOverride
          ? <Button variant="gold" className="rounded-full" onClick={() => setOverriding(true)}><ShieldAlert aria-hidden /> Override</Button>
          : r.overrideBlockedOwn && <p className="max-w-xs text-sm text-muted-foreground">Only Master Control can override requests about you or raised by you.</p>}
      </header>
      {record?.heldReason && <p role="alert" className="rounded-2xl bg-destructive/10 px-4 py-2 text-sm text-negative-ink">Held: {record.heldReason}</p>}
      {!!record?.vacancyMismatch.length && <p role="alert" className="flex items-start gap-2 rounded-2xl bg-gold-soft/55 px-4 py-2 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />No longer matches the approved vacancy: {record.vacancyMismatch.join(', ')}.</p>}

      <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,1fr)]">
        <article className="surface-card min-w-0 space-y-5 p-4 shadow-card sm:p-6">
          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">
            {HIRING_FACT_LABELS.map((label, i) => (
              <div key={label}>
                <dt className="text-xs text-muted-foreground">{label}</dt>
                <dd className={`mt-1 break-words text-sm font-medium tabular-nums ${i === 1 ? 'capitalize' : ''}`}>{facts[i]}</dd>
                {i === 3 && !!row.pay.performance && <dd className="mt-1 text-xs text-muted-foreground">+ {hiringMoney(row.pay.performance, row.pay.currency)} performance</dd>}
              </div>
            ))}
          </dl>
          <ReviewDocuments requestId={id} />
          <HiringTerms row={row} readOnly />
        </article>
        <aside className="min-w-0 space-y-3">
          <section className="surface-card space-y-2 p-4 shadow-card sm:p-5">
            <h2 className="text-sm font-semibold">Approval steps</h2>
            <ApprovalTrail request={r} />
          </section>
          <section className="surface-card p-4 shadow-card sm:p-5">
            <h2 className="text-sm font-semibold">Decisions and changes</h2>
            {!record?.decisions.length && !record?.changes.length
              ? <p className="mt-2 text-xs text-muted-foreground">No step decided and no change made yet.</p>
              : <ol className="mt-2 space-y-2">
                  {[
                    ...(record?.decisions ?? []).map((d) => ({ at: d.at, key: `d${d.at}${d.actorId}`, node: <><span className="font-medium">{d.actorName}</span> · {d.stages.join(' + ')} · {ACTIONS[d.action]}{d.isOverride ? ' (override)' : ''}{d.reason && <span className="mt-0.5 block break-words text-muted-foreground">{d.reason}</span>}</> })),
                    ...(record?.changes ?? []).map((c, i) => ({ at: new Date(c.at).toISOString(), key: `c${i}`, node: <><span className="font-medium">{c.by?.name ?? 'Someone'} changed the terms</span>{c.reopenedFromStepNo ? ` · step ${c.reopenedFromStepNo} onward approve again` : ' · stayed at its step'}<span className="mt-0.5 block break-words text-muted-foreground">{c.summary}</span></> })),
                  ].sort((a, b) => a.at.localeCompare(b.at)).map((e) => (
                    <li key={e.key} className="rounded-xl bg-surface-2/60 px-3 py-2 text-xs">{e.node}<span className="mt-0.5 block text-muted-foreground">{formatDateTime(new Date(e.at))}</span></li>
                  ))}
                </ol>}
          </section>
        </aside>
      </div>

      {overriding && (() => {
        const roundSteps = r.steps.filter((s) => s.roundNo === r.currentRound)
        const step = roundSteps.find((s) => s.status === 'OPEN') ?? (r.held ? roundSteps.find((s) => s.status === 'WAITING') : undefined)
        return (
          <OverrideDialog
            target={{ id, isOwn: r.isOwn, expectedStepId: r.expectedStepId, label: r.label, subjectName: subjectOf(r).name, summary: r.summary, step: step ? { stepNo: step.stepNo, totalSteps: roundSteps.length, who: step.who } : null, heldReason: r.held?.reason ?? null, hiringReview: true }}
            onClose={() => setOverriding(false)}
            onOverridden={() => setOverriding(false)}
          />
        )
      })()}
    </div>
  )
}
