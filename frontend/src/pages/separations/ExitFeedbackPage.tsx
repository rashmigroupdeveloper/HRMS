import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { LockKeyhole } from 'lucide-react'
import { FormError } from '@/components/FormError'
import { Button } from '@/components/ui/button'
import { ExitFeedbackRowsSkeleton } from '@/components/skeletons/separations/ExitSkeleton'
import { orpc } from '@/lib/orpc'
import { formatDate } from '@/lib/utils'
import { ExitFeedback } from './components/ExitFeedback'
export function ExitFeedbackPage(){
  const q=useQuery(orpc.separations.interviews.inbox.queryOptions()),[id,setId]=useState<number>()
  return <div className="home-dashboard space-y-4"><header className="flex items-center gap-3"><LockKeyhole aria-hidden className="size-6"/><div><h1 className="text-[28px] font-light tracking-[-0.03em] sm:text-[40px]">Private exit feedback</h1><p className="mt-1 text-sm text-muted-foreground">Your designated HR reviews · latest 200 questionnaires within your active role’s scope.</p></div></header><FormError error={q.error}/><section className="home-panel p-4 sm:p-5">{q.isPending&&<ExitFeedbackRowsSkeleton/>}{q.data?.map(r=><div key={r.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-4"><div><p className="font-medium">{r.name}</p><p className="mt-1 text-xs text-muted-foreground">{r.employeeCode} · {r.companyCode} · LWD {formatDate(r.lastWorkingDay)}</p><p className="mt-1 text-sm text-muted-foreground">{r.reviewedAt?'HR reviewed':r.declinedAt?'Employee declined':r.submittedAt?'Ready for HR review':'Not submitted · drafts remain private'}</p></div><Button variant="secondary" onClick={()=>setId(r.id)}>Open feedback</Button></div>)}{q.data?.length===0&&<p className="py-5 text-sm text-muted-foreground">No questionnaires are assigned to your active role in this scope.</p>}</section>{id&&<ExitFeedback id={id} close={()=>{setId(undefined);void q.refetch()}}/>}</div>
}
