import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { ArrowRight, Check, ExternalLink, LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { FormError } from '@/components/FormError'
import { orpc } from '@/lib/orpc'
import { formatDate, formatDateTime } from '@/lib/utils'
import { refreshAfterDecision } from './request-kinds'
import { hiringFacts, HIRING_FACT_LABELS, hiringMoney, type HiringReview } from './hiring-review'

type Action = 'APPROVE' | 'RETURN' | 'REJECT'
const actions: Record<Action,string> = {APPROVE:'Approve',RETURN:'Return for changes',REJECT:'Reject'}
const months = (value: number | null) => value === null ? 'Not set' : `${value} ${value === 1 ? 'month' : 'months'}`
export function RecruitmentReviewCard({ row }: {row: HiringReview}) {
  const [choice,setChoice] = useState<Action|null>(null)
  const [reason,setReason] = useState('')
  const cache = useQueryClient()
  const decision = useMutation(orpc.candidates.recruitment.decide.mutationOptions({onSuccess:()=>refreshAfterDecision(cache)}))
  const close=()=>{setChoice(null);setReason('');decision.reset()}
  const checklist = row.stage === 0 ? row.stageLabel.includes('+') ? 'Confirm candidate fit, team assignment and department budget.' : 'Confirm candidate fit and team assignment.'
    : row.stage === 1 ? 'Confirm headcount and department budget.' : row.stage === 2 ? 'Review grade, compensation and employment terms.' : 'Review the terms and prior sign-offs before authorizing the LOI.'
  const facts=hiringFacts(row)
  const terms=[['Work location',row.terms.location??'Not set'],['Offer valid until',formatDate(row.terms.validUntil)],['Probation',months(row.terms.probationMonths)],['Contract ends',formatDate(row.terms.contractEnd)],['Notice · probation',months(row.terms.noticeProbation)],['Notice · confirmed',months(row.terms.noticeConfirmed)]]
  return <article className="min-w-0 overflow-hidden rounded-3xl bg-card shadow-card">
    <header className="space-y-3 border-b border-border/60 px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium"><span className="size-1.5 rounded-full bg-gold" aria-hidden />{row.stageLabel}</span>
        <span className="text-muted-foreground">Review v{row.revision} · {formatDate(row.createdAt)}</span>
      </div>
      <div><h2 className="break-words text-2xl leading-tight font-light tracking-tight sm:text-[1.75rem]">{row.name}</h2><p className="mt-1 break-words text-sm font-medium">{row.designation}</p><p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground">{row.company} · {row.site} · {row.department??'Department not set'}</p></div>
      {row.canViewCandidate && <Link to={`/manage/onboarding/${row.candidateId}`} className="inline-flex min-h-9 items-center gap-1.5 text-xs font-medium underline underline-offset-4">View candidate <ExternalLink className="size-3.5" aria-hidden /></Link>}
    </header>
    <div className="space-y-4 px-5 py-3 sm:px-6">
      <dl className="grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-4">{HIRING_FACT_LABELS.map((label,i)=><div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className={`mt-1 break-words text-sm font-medium tabular-nums ${i===1?'capitalize':''}`}>{facts[i]}</dd>{i===3&&!!row.pay?.performance&&<dd className="mt-1 text-xs text-muted-foreground">+ {hiringMoney(row.pay.performance,row.pay.currency)} performance</dd>}</div>)}</dl>
      <section><h3 className="mb-3 text-sm font-semibold">Employment terms</h3><dl className="grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-3">{terms.map(([label,value])=><div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm">{value}</dd></div>)}</dl></section>
      <details className="border-y border-border/60 py-3"><summary className="cursor-pointer text-sm font-medium">Compensation breakdown</summary>{row.pay ? row.pay.lines.length ? <dl className="mt-3 space-y-2">{row.pay.lines.map(l=><div key={l.name} className="flex justify-between gap-4 text-sm"><dt className="min-w-0 break-words">{l.name}<span className="ml-1 text-xs text-muted-foreground">/ month</span></dt><dd className="shrink-0 tabular-nums">{hiringMoney(l.monthly,row.pay!.currency)}</dd></div>)}</dl> : <p className="mt-2 text-xs text-muted-foreground">Only annual CTC is recorded for this proposal.</p> : <p className="mt-2 flex items-start gap-2 text-xs text-muted-foreground"><LockKeyhole className="size-3.5 shrink-0" aria-hidden />Salary access is required to view compensation figures.</p>}</details>
      <section><h3 className="text-sm font-semibold">Prior sign-offs</h3>{row.decisions.length ? <ol className="mt-2 space-y-2">{row.decisions.map((d,i)=><li key={i} className="flex gap-2 text-xs"><Check className="mt-0.5 size-3.5 shrink-0 text-positive-ink" aria-hidden /><div><p className="font-medium">{d.stages.join(' + ')} · {d.actorName}</p><p className="mt-0.5 text-muted-foreground">{formatDateTime(new Date(d.at))}</p></div></li>)}</ol> : <p className="mt-1 text-xs text-muted-foreground">You are the first reviewer after HR submission.</p>}</section>
      <p className="text-sm leading-relaxed text-muted-foreground">{checklist}</p>
    </div>
    <footer className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t border-border/60 bg-card px-5 py-3 sm:px-6"><Button variant="ghost" className="rounded-full" onClick={()=>setChoice('REJECT')}>Reject</Button><Button variant="secondary" className="rounded-full" onClick={()=>setChoice('RETURN')}>Return for changes</Button><Button variant="gold" className="rounded-full" onClick={()=>setChoice('APPROVE')}>Approve <ArrowRight aria-hidden /></Button></footer>
    {choice && <FormDialog dirty={!!reason.trim()} onOpenChange={open=>{if(!open&&!decision.isPending)close()}}>
      <DialogHeader><DialogTitle>{actions[choice]} this request?</DialogTitle><DialogDescription>{row.name} · {row.stageLabel} · Review v{row.revision}. Your decision does not send a letter.</DialogDescription></DialogHeader>
      <form id={`hiring-decision-${row.id}`} className="space-y-2" onSubmit={e=>{e.preventDefault();if(!decision.isPending&&(choice==='APPROVE'||reason.trim().length>=3))decision.mutate({id:row.id,stage:row.stage,action:choice,...(reason.trim()?{reason:reason.trim()}:{})},{onSuccess:close})}}>
        <label htmlFor={`hiring-reason-${row.id}`} className="text-sm font-medium">{choice==='APPROVE'?'Note (optional)':'Reason (required)'}</label><textarea id={`hiring-reason-${row.id}`} rows={3} maxLength={500} minLength={choice==='APPROVE'?undefined:3} required={choice!=='APPROVE'} disabled={decision.isPending} value={reason} onChange={e=>setReason(e.target.value)} className="block w-full rounded-xl border border-border bg-card p-3 text-sm focus-visible:outline-2 focus-visible:outline-ring" /><FormError error={decision.error} />
      </form><DialogFooter><DialogCancel disabled={decision.isPending} /><Button type="submit" form={`hiring-decision-${row.id}`} variant={choice==='REJECT'?'destructive':'gold'} disabled={decision.isPending||(choice!=='APPROVE'&&reason.trim().length<3)}>{decision.isPending?'Recording…':`Confirm ${actions[choice].toLowerCase()}`}</Button></DialogFooter>
    </FormDialog>}
  </article>
}
