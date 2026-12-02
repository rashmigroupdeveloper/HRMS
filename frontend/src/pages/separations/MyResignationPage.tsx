import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, FilePenLine, Route } from 'lucide-react'
import { useSearchParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { Skeleton } from '@/components/ui/skeleton'
import { ExitRowsSkeleton } from '@/components/skeletons/separations/ExitSkeleton'
import { orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { ResignationForm } from './components/ExitForms'
import { ExitDetails } from './components/ExitDetails'
import { EXIT_STATES } from './components/exit-labels'
export function MyResignationPage() {
  const query=useQuery(orpc.separations.mine.queryOptions()),[creating,setCreating]=useState(false),[params,setParams]=useSearchParams()
  const data=query.isError?undefined:query.data, id=Number(params.get('case')), open=data?.items.some(r=>r.state==='SUBMITTED'||r.state==='APPROVED')
  const detail=(id:number|null)=>setParams(id?{case:String(id)}:{},{replace:true})
  return <div className="home-dashboard mx-auto max-w-5xl space-y-4"><header className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-[28px] font-light tracking-[-0.03em] sm:text-[40px]">My exit & handover</h1><p className="mt-1 text-sm text-muted-foreground">Separation approval, clearance and post-clearance progress.</p></div><Button variant="gold" disabled={!data?.canSubmit||open} onClick={()=>setCreating(true)}><FilePenLine aria-hidden className="size-4"/>Submit resignation</Button></header><FormError error={query.error}/>
    <section className="grid gap-5 rounded-3xl bg-hero p-5 text-hero-foreground shadow-card sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:p-6"><div><h2 className="text-xl font-light">{open?'Follow your handover':'Plan your handover'}</h2><p className="mt-2 max-w-xl text-sm text-hero-foreground/75">{open?'Follow the agreed last day, clearance checks and HR closure in your exit record. Private feedback stays separate from clearance and payment.':'Choose your requested last day and explain your reason. Your company’s approval rules decide who reviews it.'}</p></div><div className="border-t border-hero-foreground/15 pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-6"><p className="text-xs text-hero-foreground/75">Your recorded notice</p>{query.isPending?<Skeleton className="mt-2 h-7 w-32 bg-hero-foreground/10"/>:<p className="mt-1 text-2xl font-light">{data?.noticeMonths==null?'Needs HR review':`${data.noticeMonths} ${data.noticeMonths===1?'month':'months'}`}</p>}</div></section>
    <section className="home-panel p-4 sm:p-5"><div className="mb-4 flex items-center gap-2"><Route aria-hidden className="size-4"/><h2 className="text-lg font-medium">Your requests</h2></div>{query.isPending&&<ExitRowsSkeleton own/>}{data&&<>{data.items.length?data.items.map(r=>{const sentBack=r.state==='SUBMITTED'&&r.approval?.status==='SENT_BACK';return <button key={r.id} type="button" className="group flex w-full flex-wrap items-center justify-between gap-3 rounded-xl border-t px-2 py-4 text-left hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-ring" onClick={()=>detail(r.id)}><div><p className="font-medium">Requested last day · {formatDate(r.requestedLwd)}</p><p className="mt-1 text-xs text-muted-foreground">Submitted {formatDate(r.filedOn)} · {r.company.code}{sentBack&&' · sent back for correction'}</p></div><div className="flex items-center gap-3"><Pill tone={r.state==='APPROVED'?'positive':sentBack?'warning':'neutral'}>{sentBack?'Needs correction':EXIT_STATES[r.state]}</Pill><ArrowUpRight aria-hidden className="size-4"/></div></button>}):<div className="py-3"><p className="text-lg font-light">No resignation submitted</p><p className="mt-2 max-w-xl text-sm text-muted-foreground">When you are ready, review your request before sending it. Submitting does not change your employment or payroll.</p></div>}{open&&<p className="mt-3 text-sm text-muted-foreground">You already have an open exit case. Open it to follow the approval or withdraw while it is pending.</p>}{!data.canSubmit&&!open&&<p className="mt-3 text-sm text-muted-foreground">Your employment already has a leaving date or is no longer active. Contact HR for help.</p>}</>}</section>
    {creating&&data&&<ResignationForm noticeMonths={data.noticeMonths} close={()=>setCreating(false)} saved={id=>{void query.refetch();detail(id)}}/>}{Number.isSafeInteger(id)&&id>0&&<ExitDetails id={id} close={()=>{detail(null);void query.refetch()}}/>}
  </div>
}
