import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { Download, LogOut } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FormError } from '@/components/FormError'
import { ExitDocumentRowsSkeleton } from '@/components/skeletons/separations/ExitSkeleton'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { client, orpc } from '@/lib/orpc'
import { downloadFile, formatDate } from '@/lib/utils'
import { MyResignationPage } from './MyResignationPage'
export function FormerEmployeePage(){
  const me=useCurrentUser(),navigate=useNavigate(),[tab,setTab]=useState<'exit'|'documents'>('exit'),[error,setError]=useState<string|null>(null)
  const slips=useQuery(orpc.payroll.payslips.mine.queryOptions()),letters=useQuery({...orpc.employeeLetters.list.queryOptions({input:{employeeCode:me.data?.employeeCode??''}}),enabled:!!me.data?.employeeCode})
  const logout=useMutation(orpc.accounts.logout.mutationOptions({onSuccess:()=>{window.sessionStorage.clear();void navigate('/login',{replace:true});window.location.reload()}}))
  return <main className="mx-auto min-h-svh max-w-5xl px-4 py-6 sm:px-8"><header className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-2xl font-light">Your exit & documents</h1><p className="mt-1 text-sm text-muted-foreground">{me.data?.name} · {me.data?.employeeCode} · business access has ended</p></div><Button variant="secondary" disabled={logout.isPending} onClick={()=>logout.mutate({})}><LogOut aria-hidden/>Log out</Button></header><div className="mb-5 flex gap-2"><Button variant={tab==='exit'?'default':'ghost'} onClick={()=>setTab('exit')}>Exit progress & feedback</Button><Button variant={tab==='documents'?'default':'ghost'} onClick={()=>setTab('documents')}>Issued documents</Button></div>{tab==='exit'?<MyResignationPage/>:<div className="space-y-5"><FormError error={slips.error??letters.error??error}/><section className="home-panel p-5"><h2 className="text-lg font-medium">Released payslips</h2>{slips.isPending&&<ExitDocumentRowsSkeleton/>}{slips.data?.map(s=><div key={s.personId} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm"><span>{s.company.code} · {formatDate(s.payFrom)} – {formatDate(s.payTo)}</span>{s.id?<Button variant="secondary" onClick={()=>{void downloadFile(()=>client.payroll.payslips.downloadMine({id:s.id!}),setError)}}><Download aria-hidden/>Download</Button>:<span>Being prepared</span>}</div>)}{slips.data?.length===0&&<p className="mt-3 text-sm text-muted-foreground">No released payslips yet.</p>}</section><section className="home-panel p-5"><h2 className="text-lg font-medium">Issued letters</h2>{letters.isPending&&<ExitDocumentRowsSkeleton/>}{letters.data?.map(l=><div key={l.id} className="flex flex-wrap items-center justify-between gap-3 border-b py-3 text-sm"><span>{l.letterNumber} · {formatDate(l.letterDate)}</span><Button variant="secondary" onClick={()=>{void downloadFile(()=>client.employeeLetters.download({id:l.id}),setError)}}><Download aria-hidden/>Download</Button></div>)}{letters.data?.length===0&&<p className="mt-3 text-sm text-muted-foreground">HR’s issued letters appear here.</p>}</section></div>}</main>
}
