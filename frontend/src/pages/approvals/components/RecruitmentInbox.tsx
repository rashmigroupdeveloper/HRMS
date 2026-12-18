import { useRecruitmentInbox } from '@/hooks/useRecruitmentApproval'
import { ORPCError } from '@orpc/client'
import { useSearchParams } from 'react-router'
import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ChevronRight, ClipboardCheck, Inbox, Layers3, RotateCw, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { HiringQueueSkeleton } from '@/components/skeletons/approvals/HiringQueueSkeleton'
import { HiringTerms } from './HiringTerms'
import { RecruitmentReviewCard } from './RecruitmentReviewCard'
import { HIRING_FACT_LABELS, hiringFacts, hiringMoney, reviewKey, type HiringReview } from './hiring-review'
import { refreshAfterDecision } from './request-kinds'
import { DialogCancel, FormDialog } from '@/components/FormDialog'
import { DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog'
import { FormError } from '@/components/FormError'
import { orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'

type Row = HiringReview
const initials = (s: string) => s.trim().split(/\s+/).slice(0,2).map(x=>x[0]?.toUpperCase()).join('')

export function RecruitmentInbox() {
  const inbox = useRecruitmentInbox()
  const [params, setParams] = useSearchParams()
  const target = Number(params.get('candidate')) || null
  const rows = inbox.data ?? []
  const cache = useQueryClient()
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [review, setReview] = useState<Row[] | null>(null)
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [showQueue, setShowQueue] = useState(false)
  const detail = useRef<HTMLDivElement>(null)
  const status = useRef<HTMLParagraphElement>(null)
  const [activeReview, setActiveReview] = useState<Row | null>(null)
  const visible = rows.filter(r => `${r.name} ${r.designation} ${r.company} ${r.stageLabel}`.toLowerCase().includes(search.trim().toLowerCase()))
  const focusedRow = visible.find(r=>r.candidateId===target) ?? (target && !rows.some(r=>r.candidateId===target) ? undefined : visible[0])
  const displayRow = activeReview ?? focusedRow
  const hiddenSelected = rows.filter(r=>selected.has(reviewKey(r))&&!visible.includes(r)).length
  useEffect(() => {
    if (!notice) return
    const frame = requestAnimationFrame(() => status.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [notice])
  const ready = rows.filter(r => selected.has(reviewKey(r)))
  const bulk = useMutation(orpc.candidates.recruitment.approveBatch.mutationOptions({
    onSuccess: (r) => {
      setNotice(`Approved ${r.count} hiring ${r.count === 1 ? 'request' : 'requests'} at your step. No letters were sent.`)
      setSelected(new Set());setReview(null)
      refreshAfterDecision(cache)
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
  if(inbox.isPending)return <HiringQueueSkeleton />
  const accessLost = inbox.error instanceof ORPCError && [401,403].includes(inbox.error.status)
  if(inbox.isError && (!inbox.data || accessLost))return <section role="alert" className="flex flex-wrap items-center gap-4 surface-card p-5 shadow-card">
    <AlertCircle className="size-5 shrink-0 text-negative-ink" aria-hidden /><div className="min-w-0 flex-1"><h2 className="text-sm font-semibold">Hiring requests couldn’t load</h2><p className="mt-1 text-sm text-muted-foreground">Try again to see what needs your review.</p><FormError error={inbox.error} /></div><Button variant="secondary" className="rounded-full" disabled={inbox.isFetching} onClick={()=>void inbox.refetch()}><RotateCw className="size-4" aria-hidden />{inbox.isFetching?'Retrying…':'Try again'}</Button>
  </section>
  return <section aria-label="Hiring approval workspace" className="min-w-0 space-y-3">
    {inbox.isError && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl bg-warning/10 px-4 py-3 text-sm"><p className="min-w-0 flex-1">The queue couldn’t refresh. Your open review and note are kept; retry before confirming a decision.</p><Button variant="secondary" size="sm" disabled={inbox.isFetching} onClick={()=>void inbox.refetch()}>Retry refresh</Button></div>}
    {notice && <p ref={status} tabIndex={-1} role="status" className="rounded-2xl bg-positive/10 px-4 py-3 text-sm text-positive-ink">{notice}</p>}
    {rows.length===0 && !activeReview ? <div className="rounded-3xl border border-border/50 bg-card p-5 shadow-card"><Inbox className="mb-2 size-5 text-muted-foreground" /><h2 className="font-medium">You’re caught up</h2><p className="mt-1 text-sm text-muted-foreground">No hiring requests are waiting for your decision.</p></div> :
    <><Button variant="secondary" className="w-full justify-between rounded-full lg:hidden" aria-expanded={showQueue} aria-controls="hiring-review-queue" onClick={()=>setShowQueue(!showQueue)}>{showQueue ? 'Hide queue' : `${rows.length} requests · choose candidate`}<ChevronRight className={cn('size-4',showQueue&&'rotate-90')} aria-hidden /></Button><div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(260px,0.85fr)_minmax(0,1.5fr)]">
      <aside id="hiring-review-queue" aria-label="Review queue" className={cn("min-w-0 self-start overflow-hidden surface-card shadow-card", !showQueue && "max-lg:hidden")}>
        <div className="space-y-3 border-b border-border/50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Review queue</h2><span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted-foreground">{rows.length} waiting</span></div>
          <label className="relative block"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden /><Input type="search" value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search hiring requests" placeholder="Search candidate, role or company" className="h-10 rounded-xl bg-surface-2/40 pl-9 text-sm" /></label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground"><Layers3 className="size-3.5" aria-hidden /> {ready.length} selected · max 25{hiddenSelected > 0 && ` · ${hiddenSelected} outside this search`}</span>
            <Button variant="ghost" size="sm" className="rounded-full" onClick={()=>{
              if(ready.length)setSelected(new Set())
              else setSelected(new Set(visible.slice(0,25).map(reviewKey)))
            }} disabled={!ready.length&&!visible.length}>{ready.length?'Clear selection':visible.length>25?'Select first 25 matches':'Select matching'}</Button>
          </div>
        </div>
        <ul className="max-h-56 lg:max-h-[min(65dvh,38rem)] divide-y divide-border/55 overflow-y-auto">
          {visible.map(r=><li key={reviewKey(r)} className={cn('flex min-w-0 items-center gap-2 px-3',!!focusedRow && reviewKey(r)===reviewKey(focusedRow)&&'bg-gold-soft/50')}>
            <label className="grid size-10 shrink-0 cursor-pointer place-items-center">
              <input type="checkbox" aria-label={`Select ${r.name} for bulk approval`} checked={selected.has(reviewKey(r))} disabled={ready.length>=25&&!selected.has(reviewKey(r))} onChange={()=>toggle(r)} className="size-4 accent-foreground" />
            </label>
            <button type="button" aria-pressed={!!focusedRow && reviewKey(r)===reviewKey(focusedRow)} onClick={()=>{
              setShowQueue(false)
              const next = new URLSearchParams(params); next.set('candidate',String(r.candidateId)); setParams(next,{replace:true})
              if(window.matchMedia('(max-width: 1023px)').matches)requestAnimationFrame(()=>{detail.current?.focus();detail.current?.scrollIntoView({block:'start'})})
            }} className="flex min-h-[72px] min-w-0 flex-1 items-center gap-2.5 rounded-lg py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px]">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-card text-xs font-medium ring-1 ring-border" aria-hidden>{initials(r.name)}</span>
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{r.name}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{r.designation} · {r.stageLabel}</span><span className="mt-0.5 block truncate text-xs text-muted-foreground">{r.company} · {r.site}</span></span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </button>
          </li>)}
        </ul>
        {!visible.length && <p className="px-4 py-5 text-sm text-muted-foreground">No requests match your search.</p>}
        <div className="border-t border-border/50 p-3"><Button variant="secondary" className="w-full rounded-full" disabled={!ready.length} onClick={()=>{bulk.reset();setReview(ready)}}><ClipboardCheck aria-hidden /> Review selected ({ready.length})</Button></div>
      </aside>
      <div ref={detail} tabIndex={-1} aria-label="Selected candidate review" className="min-w-0 scroll-mt-6 outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-3xl">
        {displayRow ? <RecruitmentReviewCard key={reviewKey(displayRow)} row={displayRow}
          available={!inbox.isError && rows.some(r=>reviewKey(r)===reviewKey(displayRow))}
          onRefresh={()=>void inbox.refetch()} refreshing={inbox.isFetching}
          onDecisionStart={()=>setActiveReview(displayRow)} onDecisionEnd={()=>setActiveReview(null)}
          onRecorded={action=>{
            setNotice(`${displayRow.name}: ${action==='APPROVE'?'approved at your step':action==='RETURN'?'returned for changes':'rejected'}. No letters were sent.`)
            const next=new URLSearchParams(params);next.delete('candidate');setParams(next,{replace:true})
                }} /> : <div className="rounded-3xl border border-border/50 bg-card p-5 text-sm text-muted-foreground">This candidate is not in your current decision queue. The request may have moved on. Choose a candidate from the queue; recorded decisions remain under Decided by me.</div>}
      </div>
    </div></>}
    {review && <FormDialog onOpenChange={open=>{if(!open&&!bulk.isPending)setReview(null)}} className="max-h-[90dvh] overflow-y-auto rounded-3xl sm:max-w-3xl">
      <DialogHeader><DialogTitle>Approve {review.length} selected {review.length===1?'request':'requests'}?</DialogTitle><DialogDescription>This records your approval step only. No letters are sent.</DialogDescription></DialogHeader>
      <ul className="max-h-[55dvh] divide-y divide-border/60 overflow-y-auto rounded-2xl border border-border/65 bg-surface-2/50">
        {review.map(r=><li key={r.id} className="px-3 py-2.5 text-sm"><strong className="font-medium">{r.name}</strong> · {r.stageLabel}<span className="mt-0.5 block text-xs text-muted-foreground">{r.designation} · {r.company} · Review v{r.revision}</span><dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">{HIRING_FACT_LABELS.map((label,i)=><div key={label}><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-0.5 break-words text-sm font-medium tabular-nums">{hiringFacts(r)[i]}</dd>{i===3&&!!r.pay.performance&&<dd className="mt-0.5 text-xs text-muted-foreground">+ {hiringMoney(r.pay.performance,r.pay.currency)} performance</dd>}</div>)}</dl><details className="mt-2"><summary className="min-h-9 cursor-pointer content-center text-xs font-medium">Review terms, compensation and sign-offs</summary><div className="space-y-4 pt-2"><HiringTerms row={r}/></div></details></li>)}
      </ul>
      {stale&&<p role="alert" className="text-sm font-medium text-negative-ink">A selected request changed. Close this review and check the current queue.</p>}
      <FormError error={bulk.error} />
      <DialogFooter><DialogCancel disabled={bulk.isPending} /><Button variant="gold" disabled={!!stale||inbox.isError||bulk.isPending} onClick={()=>bulk.mutate({items:review.map(r=>({id:r.id,stage:r.stage,expectedStepId:r.expectedStepId}))})}>{bulk.isPending?'Approving…':'Confirm bulk approval'}</Button></DialogFooter>
    </FormDialog>}
  </section>
}
