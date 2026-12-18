import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ArrowRight, ExternalLink, Pencil } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { FormError } from '@/components/FormError'
import { orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { refreshAfterDecision } from './request-kinds'
import { HiringTerms } from './HiringTerms'
import { ReviewDocuments } from './ReviewDocuments'
import { hiringFacts, HIRING_FACT_LABELS, hiringMoney, type HiringReview } from './hiring-review'

export type HiringAction = 'APPROVE' | 'RETURN' | 'REJECT'
const actions: Record<HiringAction,string> = {APPROVE:'Approve',RETURN:'Return for changes',REJECT:'Reject'}
export function RecruitmentReviewCard({ row, available = true, onDecisionStart, onDecisionEnd, onRecorded, onRefresh, refreshing }: { row: HiringReview; available?: boolean; onDecisionStart?: () => void; onDecisionEnd?: () => void; onRecorded?: (action: HiringAction) => void; onRefresh?: () => void; refreshing?: boolean }) {
  const [choice,setChoice] = useState<HiringAction|null>(null)
  const [reason,setReason] = useState('')
  const [decisionStep,setDecisionStep] = useState<number>()
  const cache = useQueryClient()
  const decision = useMutation(orpc.candidates.recruitment.decide.mutationOptions({onSuccess:(_, input)=>{ onRecorded?.(input.action); close(); refreshAfterDecision(cache) }}))
  const close=()=>{setChoice(null);setDecisionStep(undefined);setReason('');decision.reset();onDecisionEnd?.()}
  const choose=(action: HiringAction)=>{onDecisionStart?.();setDecisionStep(row.expectedStepId);setChoice(action)}
  const checklist = row.stage === 0 ? row.stageLabel.includes('+') ? 'Confirm candidate fit, team assignment and department budget.' : 'Confirm candidate fit and team assignment.'
    : row.stage === 1 ? 'Confirm headcount and department budget.' : row.stage === 2 ? 'Approve each document, then review grade, compensation and employment terms.' : 'Review the terms and prior sign-offs before authorizing the LOI.'
  const facts=hiringFacts(row)

  return <article className="min-w-0 overflow-clip rounded-2xl border border-border bg-card">
    <header className="space-y-3 border-b border-border bg-surface-2/55 px-5 py-5 sm:px-7">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium"><span className="size-1.5 rounded-full bg-gold" aria-hidden />{row.stageLabel}</span>
        <span className="text-muted-foreground">Review v{row.revision} · {formatDate(row.createdAt)}</span>
      </div>
      <div><div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><h2 className="min-w-0 break-words text-2xl leading-tight font-medium tracking-tight sm:text-3xl">{row.name}</h2>
        {row.canViewCandidate && <Link to={`/manage/onboarding/${row.candidateId}${row.canEditCandidate ? '?edit=details' : ''}`} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium hover:bg-surface-2">
          {row.canEditCandidate ? <><Pencil className="size-3.5" />Edit candidate details</> : <>View candidate <ExternalLink className="size-3.5" /></>}
        </Link>}
      </div><p className="mt-1 break-words text-sm font-medium">{row.designation}</p><p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground">{row.company} · {row.site} · {row.department??'Department not set'}</p></div>
    </header>
    <div className="space-y-5 px-5 py-5 sm:px-7">
      <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">{HIRING_FACT_LABELS.map((label,i)=><div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className={`mt-1 break-words text-sm font-medium tabular-nums ${i===1?'capitalize':''}`}>{facts[i]}</dd>{i===3&&!!row.pay.performance&&<dd className="mt-1 text-xs text-muted-foreground">+ {hiringMoney(row.pay.performance,row.pay.currency)} performance</dd>}</div>)}</dl>
      {row.stage === 2 && <ReviewDocuments requestId={row.requestId} />}
      <HiringTerms row={row} />
      {row.stage !== 2 && <ReviewDocuments requestId={row.requestId} />}
      <p className="text-sm leading-relaxed text-muted-foreground">{checklist}</p>
    </div>
    <footer className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 rounded-b-3xl border-t border-border/60 bg-card px-3 py-3 sm:px-6"><Button size="sm" variant="ghost" className="rounded-full" disabled={!available} onClick={()=>choose('REJECT')}>Reject</Button><Button size="sm" variant="secondary" className="rounded-full" disabled={!available} onClick={()=>choose('RETURN')}>Return for changes</Button><Button size="sm" variant="gold" className="rounded-full" disabled={!available} onClick={()=>choose('APPROVE')}>Approve <ArrowRight aria-hidden /></Button></footer>
    {choice && <FormDialog dirty={!!reason.trim()} className="max-h-[90dvh] overflow-y-auto" onOpenChange={open=>{if(!open&&!decision.isPending)close()}}>
      <DialogHeader><DialogTitle>{actions[choice]} this request?</DialogTitle><DialogDescription>{row.name} · {row.stageLabel} · Review v{row.revision}. Your decision does not send a letter.</DialogDescription></DialogHeader>
      {!available && <p role="alert" className="text-sm text-warning-ink">This request cannot be confirmed right now. Your note is kept here. Refresh the queue, or copy your note before closing if the request has moved on.</p>}
      {!available && onRefresh && <Button variant="secondary" className="w-fit" disabled={refreshing} onClick={onRefresh}>{refreshing ? 'Refreshing…' : 'Refresh queue'}</Button>}
      <form id={`hiring-decision-${row.id}`} className="space-y-2" onSubmit={e=>{e.preventDefault();if(available&&decisionStep&&!decision.isPending&&(choice==='APPROVE'||reason.trim().length>=3))decision.mutate({id:row.id,stage:row.stage,expectedStepId:decisionStep,action:choice,...(reason.trim()?{reason:reason.trim()}:{})})}}>
        <label htmlFor={`hiring-reason-${row.id}`} className="text-sm font-medium">{choice==='APPROVE'?'Note (optional)':'Reason (required)'}</label><textarea id={`hiring-reason-${row.id}`} rows={3} maxLength={500} minLength={choice==='APPROVE'?undefined:3} required={choice!=='APPROVE'} disabled={decision.isPending} value={reason} onChange={e=>setReason(e.target.value)} className="block w-full rounded-xl border border-border bg-card p-3 text-sm focus-visible:outline-2 focus-visible:outline-ring" /><FormError error={decision.error} />
      </form><DialogFooter><DialogCancel disabled={decision.isPending} /><Button type="submit" form={`hiring-decision-${row.id}`} variant={choice==='REJECT'?'destructive':'gold'} disabled={!available||decision.isPending||(choice!=='APPROVE'&&reason.trim().length<3)}>{decision.isPending?'Recording…':`Confirm ${actions[choice].toLowerCase()}`}</Button></DialogFooter>
    </FormDialog>}
  </article>
}
