import { useRecruitmentInbox } from '@/hooks/useRecruitmentApproval'
import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, ChevronRight, ClipboardCheck, Inbox, Layers3, ListChecks, Search, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { FormError } from '@/components/FormError'
import { orpc, type client } from '@/lib/orpc'
import { cn, formatDate } from '@/lib/utils'

type Row = Awaited<ReturnType<typeof client.candidates.recruitment.inbox>>[number]
type Action = 'APPROVE' | 'RETURN' | 'REJECT'
const actions: Record<Action, string> = { APPROVE: 'Approve', RETURN: 'Return for changes', REJECT: 'Reject' }
const reviewKey = (r: Row) => `${r.id}-${r.stage}`
const initials = (s: string) => s.trim().split(/\s+/).slice(0,2).map(x=>x[0]?.toUpperCase()).join('')
function money(value: number, currency: string | null) {
  try { return new Intl.NumberFormat('en-IN', {style:'currency', currency: currency || 'INR', maximumFractionDigits: 2}).format(value) }
  catch { return `${value.toLocaleString('en-IN')} ${currency ?? ''}` }
}
function facts(row: Row) {
  return [
    ['Proposed start', formatDate(row.joiningDate)],
    ['Employment', row.employmentType.toLowerCase()],
    ['Grade', row.grade ?? 'Not set'],
    ['Annual fixed CTC', row.pay ? money(row.pay.annual, row.pay.currency) : 'Restricted'],
  ] as const
}

function ReviewCard({ row }: { row: Row }) {
  const [choice, setChoice] = useState<Action | null>(null)
  const [reason, setReason] = useState('')
  const cache = useQueryClient()
  const decision = useMutation(orpc.candidates.recruitment.decide.mutationOptions({ onSuccess: () => {
    void cache.invalidateQueries({queryKey: orpc.candidates.recruitment.key()})
  } }))
  const checkpoints = row.stageLabel.includes('+') ? ['Confirm candidate fit and team assignment.','Confirm headcount and department budget.']
    : row.stage === 0 ? ['Confirm candidate fit and team assignment.']
    : row.stage === 1 ? ['Confirm headcount and department budget.']
    : row.stage === 2 ? ['Check grade, pay band, and employment terms.']
    : ['Review prior sign-offs and authorize HR to send the Letter of Intent.']
  const close = () => { setChoice(null);setReason('');decision.reset() }
  return (
    <article className="min-w-0 overflow-hidden rounded-3xl border border-border/55 bg-card shadow-card">
      <header className="border-b border-border/50 bg-surface-2/55 px-4 py-4 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-0">
            <p className="text-xs font-medium text-muted-foreground">Candidate review · v{row.revision}</p>
            <h3 className="mt-1 break-words text-2xl leading-tight font-light tracking-tight">{row.name}</h3>
            <p className="mt-1 break-words text-sm text-muted-foreground">{row.designation} · {row.company}</p>
          </div>
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card px-2.5 py-1 text-xs font-medium"><ShieldCheck className="size-3.5 shrink-0" aria-hidden /> {row.stageLabel}</span>
        </div>
      </header>
      <div className="space-y-4 p-4 sm:p-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
          {facts(row).map(([label,value]) => <div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className={cn('mt-0.5 break-words text-sm font-medium tabular-nums',label==='Employment' && 'capitalize')}>{value}</dd>
            {label==='Annual fixed CTC' && !!row.pay?.performance && <dd className="mt-0.5 break-words text-xs text-muted-foreground">+ {money(row.pay.performance,row.pay.currency)} performance</dd>}</div>)}
        </dl>
        <section aria-label="Your checks" className="space-y-2 rounded-2xl bg-surface-2/75 p-3">
          <h4 className="flex items-center gap-2 text-xs font-semibold"><ListChecks className="size-4" aria-hidden /> Your checks</h4>
          <ul className="space-y-1 text-sm">{checkpoints.map(c => <li key={c} className="flex gap-2"><ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden /> {c}</li>)}</ul>
        </section>
        <section aria-label="Prior approvals" className="text-xs text-muted-foreground">
          <h4 className="mb-1 font-medium text-foreground">Prior approvals</h4>
          {row.decisions.length ? <ul className="flex flex-wrap gap-1.5">{row.decisions.map((d,i) => <li key={i} className="inline-flex items-center gap-1 rounded-full border border-border/60 px-2 py-1"><Check className="size-3 text-positive-ink" aria-hidden />{d.stages.join(' + ')} <span className="sr-only">by {d.actorName}</span></li>)}</ul> : <p>This is the first review after HR submission.</p>}
        </section>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/55 pt-3">
          <Button className="rounded-full" variant="ghost" onClick={()=>setChoice('REJECT')}>Reject</Button>
          <Button className="rounded-full" variant="secondary" onClick={()=>setChoice('RETURN')}>Return for changes</Button>
          <Button className="rounded-full" variant="gold" onClick={()=>setChoice('APPROVE')}>Approve<ArrowRight aria-hidden /></Button>
        </div>
      </div>
      {choice && <FormDialog dirty={!!reason.trim()} onOpenChange={open=>{if(!open&&!decision.isPending)close()}}>
        <DialogHeader><DialogTitle>{actions[choice]} this request?</DialogTitle><DialogDescription>{row.name} · {row.stageLabel} · Review v{row.revision}. This does not send a letter.</DialogDescription></DialogHeader>
        <form id={`hiring-decision-${row.id}`} className="space-y-2" onSubmit={e => {
          e.preventDefault()
          if (!decision.isPending && (choice==='APPROVE'||reason.trim())) decision.mutate({id:row.id,stage:row.stage,action:choice,...(reason.trim()?{reason:reason.trim()}:{})},{onSuccess:close})
        }}>
          <label htmlFor={`hiring-reason-${row.id}`} className="text-sm font-medium">{choice==='APPROVE'?'Note (optional)':'Reason (required)'}</label>
          <textarea id={`hiring-reason-${row.id}`} rows={3} maxLength={1000} required={choice!=='APPROVE'} value={reason} onChange={e=>setReason(e.target.value)} className="block w-full rounded-xl border border-border bg-card p-2.5 text-sm" />
          <FormError error={decision.error} />
        </form>
        <DialogFooter><DialogCancel /><Button type="submit" form={`hiring-decision-${row.id}`} variant={choice==='REJECT'?'destructive':'gold'} disabled={decision.isPending||(choice!=='APPROVE'&&!reason.trim())}>Confirm {actions[choice].toLowerCase()}</Button></DialogFooter>
      </FormDialog>}
    </article>
  )
}

function QueueSkeleton() {
  return <section role="status" aria-label="Loading hiring approvals" className="grid gap-4 lg:grid-cols-[minmax(260px,0.8fr)_minmax(0,1.5fr)]">
    <div className="rounded-3xl border border-border/55 bg-card p-4 shadow-card">
      <h2 className="font-medium">Review queue</h2><Skeleton className="my-3 h-10 w-full rounded-xl" />
      {[1,2].map(i=><div key={i} className="flex items-center gap-3 border-t border-border/55 py-3"><Skeleton className="size-9 rounded-full" /><div className="space-y-2"><Skeleton className="h-3 w-24" /><Skeleton className="h-3 w-36" /></div></div>)}
    </div>
    <div className="rounded-3xl border border-border/55 bg-card p-4 shadow-card sm:p-5">
      <h2 className="text-xs text-muted-foreground">Candidate review</h2><Skeleton className="my-3 h-7 w-40" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{['Proposed start','Employment','Grade','Annual fixed CTC'].map(t=><div key={t}><p className="text-xs text-muted-foreground">{t}</p><Skeleton className="mt-1 h-3 w-16" /></div>)}</div>
      <p className="mt-4 text-xs font-medium">Your checks</p><Skeleton className="mt-2 h-10 w-full" />
    </div>
  </section>
}

export function RecruitmentInbox() {
  const inbox = useRecruitmentInbox()
  const rows = inbox.data ?? []
  const cache = useQueryClient()
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [review, setReview] = useState<Row[] | null>(null)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [focused, setFocused] = useState<string | null>(null)
  const detail = useRef<HTMLDivElement>(null)
  const visible = rows.filter(r => `${r.name} ${r.designation} ${r.company} ${r.stageLabel}`.toLowerCase().includes(search.trim().toLowerCase()))
  const focusedRow = visible.find(r=>reviewKey(r)===focused) ?? visible[0]
  const ready = rows.filter(r => selected.has(reviewKey(r)))
  const bulk = useMutation(orpc.candidates.recruitment.approveBatch.mutationOptions({
    onSuccess: (r) => {
      setNotice(`Approved ${r.count} hiring ${r.count === 1 ? 'request' : 'requests'} at your step. No letters were sent.`)
      setSelected(new Set());setReview(null)
      void cache.invalidateQueries({queryKey:orpc.candidates.recruitment.key()})
    },
    onError: () => void inbox.refetch(),
  }))
  function toggle(row: Row) {
    setNotice('')
    setSelected(previous=>{
      const next=new Set(rows.filter(r=>previous.has(reviewKey(r))).map(reviewKey))
      const key=reviewKey(row)
      if(next.has(key))next.delete(key)
      else if(next.size<25)next.add(key)
      return next
    })
  }
  const stale=review?.some(r=>!rows.some(x=>reviewKey(x)===reviewKey(r)))
  if(inbox.isPending)return <QueueSkeleton />
  return <section aria-label="Hiring approval workspace" className="min-w-0 space-y-3">
    <FormError error={inbox.error} />
    {notice && <p role="status" className="rounded-2xl bg-positive/10 px-4 py-3 text-sm text-positive-ink">{notice}</p>}
    {rows.length===0 ? <div className="rounded-3xl border border-border/50 bg-card p-5 shadow-card"><Inbox className="mb-2 size-5 text-muted-foreground" /><h2 className="font-medium">You’re caught up</h2><p className="mt-1 text-sm text-muted-foreground">No hiring requests are waiting for your decision.</p></div> :
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(260px,0.85fr)_minmax(0,1.5fr)]">
      <aside aria-label="Review queue" className="min-w-0 self-start overflow-hidden rounded-3xl border border-border/55 bg-card shadow-card">
        <div className="space-y-3 border-b border-border/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Review queue</h2><span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted-foreground">{rows.length} waiting</span></div>
          <label className="relative block"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input type="search" value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search hiring requests" placeholder="Search candidate, role or company" className="h-10 rounded-xl bg-surface-2/40 pl-9 text-sm" /></label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Layers3 className="size-3.5" aria-hidden /> {ready.length} selected · max 25</span>
            <Button variant="ghost" size="sm" className="rounded-full" onClick={()=>{
              if(ready.length)setSelected(new Set())
              else setSelected(new Set(visible.slice(0,25).map(reviewKey)))
            }} disabled={!ready.length&&!visible.length}>{ready.length?'Clear selection':visible.length>25?'Select first 25':'Select all'}</Button>
          </div>
        </div>
        <ul className="max-h-[min(50dvh,28rem)] divide-y divide-border/55 overflow-y-auto">
          {visible.map(r=><li key={reviewKey(r)} className={cn('flex min-w-0 items-center gap-2 px-3',reviewKey(r)===reviewKey(focusedRow!)&&'bg-gold-soft/50')}>
            <label className="grid size-10 shrink-0 cursor-pointer place-items-center">
              <input type="checkbox" aria-label={`Select ${r.name} for bulk approval`} checked={selected.has(reviewKey(r))} disabled={ready.length>=25&&!selected.has(reviewKey(r))} onChange={()=>toggle(r)} className="size-4 accent-foreground" />
            </label>
            <button type="button" aria-pressed={reviewKey(r)===reviewKey(focusedRow!)} onClick={()=>{
              setFocused(reviewKey(r))
              if(window.matchMedia('(max-width: 1023px)').matches)requestAnimationFrame(()=>detail.current?.scrollIntoView({block:'start'}))
            }} className="flex min-h-[66px] min-w-0 flex-1 items-center gap-2.5 rounded-lg py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px]">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-card text-xs font-medium ring-1 ring-border" aria-hidden>{initials(r.name)}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{r.name}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{r.designation} · {r.stageLabel}</span></span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </li>)}
        </ul>
        {!visible.length && <p className="px-4 py-5 text-sm text-muted-foreground">No requests match your search.</p>}
        <div className="border-t border-border/50 p-3"><Button variant="secondary" className="w-full rounded-full" disabled={!ready.length} onClick={()=>{bulk.reset();setReview(ready)}}><ClipboardCheck aria-hidden /> Review selected ({ready.length})</Button></div>
      </aside>
      <div ref={detail} className="min-w-0 scroll-mt-6">
        {focusedRow ? <ReviewCard key={reviewKey(focusedRow)} row={focusedRow} /> : <div className="rounded-3xl border border-border/50 bg-card p-5 text-sm text-muted-foreground">Select a candidate in the queue to review the request.</div>}
      </div>
    </div>}
    {review && <FormDialog onOpenChange={open=>{if(!open&&!bulk.isPending)setReview(null)}} className="rounded-3xl sm:max-w-lg">
      <DialogHeader><DialogTitle>Approve {review.length} selected {review.length===1?'request':'requests'}?</DialogTitle><DialogDescription>This records your approval step only. No letters are sent.</DialogDescription></DialogHeader>
      <ul className="max-h-[42dvh] divide-y divide-border/60 overflow-y-auto rounded-2xl border border-border/65 bg-surface-2/50">
        {review.map(r=><li key={r.id} className="px-3 py-2.5 text-sm"><strong className="font-medium">{r.name}</strong> · {r.stageLabel}<span className="mt-0.5 block text-xs text-muted-foreground">{r.designation} · {r.company} · Review v{r.revision}</span></li>)}
      </ul>
      {stale&&<p role="alert" className="text-sm font-medium text-negative-ink">A selected request changed. Close this review and check the current queue.</p>}
      <FormError error={bulk.error} />
      <DialogFooter><DialogCancel /><Button variant="gold" disabled={!!stale||bulk.isPending} onClick={()=>bulk.mutate({items:review.map(r=>({id:r.id,stage:r.stage}))})}>{bulk.isPending?'Approving…':'Confirm bulk approval'}</Button></DialogFooter>
    </FormDialog>}
  </section>
}
