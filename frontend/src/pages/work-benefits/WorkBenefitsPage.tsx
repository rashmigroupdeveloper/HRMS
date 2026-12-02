import {useState} from 'react'
import {useQuery,useMutation,useQueryClient} from '@tanstack/react-query'
import {ArrowUpRight,Clock3,Plus,SlidersHorizontal,Wallet,ShieldCheck} from 'lucide-react'
import {Link} from 'react-router'
import {Button} from '@/components/ui/button'
import {Input} from '@/components/ui/input'
import {FormError} from '@/components/FormError'
import {Pill} from '@/components/Pill'
import {ExportButton} from '@/components/ExportButton'
import {ApprovalStatusPill} from '@/components/ApprovalTrail'
import {ApprovalDrawer} from '@/pages/approvals/components/ApprovalDrawer'
import {useAccess} from '@/hooks/useAccess'
import {usePortal} from '@/hooks/usePortal'
import {client,orpc} from '@/lib/orpc'
import {formatDate,formatMoney,fromDateInput,toDateInput,todayDay} from '@/lib/utils'
import {BenefitsSkeleton,BenefitPolicySkeleton} from '@/components/skeletons/work-benefits/BenefitsSkeleton'
import {BenefitRequestForm} from './components/BenefitRequestForm'
import {BenefitPolicyForm} from './components/BenefitPolicyForm'
import {BENEFIT_COLUMNS,BENEFIT_GRID,POLICY_NOTE,type BenefitKind} from './components/benefit-labels'
type OtPolicy=NonNullable<Awaited<ReturnType<typeof client.overtime.policy>>['policy']>
type EncashPolicy=Awaited<ReturnType<typeof client.leave.benefits.policies>>['policies'][number]
const selectClass='min-h-10 min-w-0 rounded-full border bg-card px-3 text-sm'
export function WorkBenefitsPage({kind}:{kind:BenefitKind}) {
 const overtime=kind==='overtime',title=overtime?'Working-day overtime':'Leave encashment'
 const {portal,to}=usePortal(),{can,ready}=useAccess(),queryClient=useQueryClient(),own=portal==='ess'
 const permitted=own||can(overtime?'OVERTIME':'LEAVE_ENCASHMENT')
 const [todayDate]=useState(todayDay)
 const [from,setFrom]=useState(()=>toDateInput(new Date(Date.UTC(todayDay().getUTCFullYear(),todayDay().getUTCMonth(),1)))),[until,setUntil]=useState(()=>toDateInput(todayDay()))
 const [companyId,setCompanyId]=useState(''),[request,setRequest]=useState(false),[approvalId,setApprovalId]=useState<number|null>(null)
 const [editor,setEditor]=useState<{policy:OtPolicy|EncashPolicy|null;version:number}|null>(null)
 const dates={from:fromDateInput(from)??todayDate,to:fromDateInput(until)??todayDate,...(companyId&&{companyId:Number(companyId)})}
 const ot=useQuery({...orpc.overtime.list.queryOptions({input:dates}),enabled:ready&&permitted&&overtime})
 const encash=useQuery({...orpc.leave.benefits.list.queryOptions({input:dates}),enabled:ready&&permitted&&!overtime})
 const otSetup=useQuery({...orpc.overtime.setup.queryOptions(),enabled:ready&&!own&&overtime&&permitted})
 const encashSetup=useQuery({...orpc.leave.benefits.setup.queryOptions(),enabled:ready&&!own&&!overtime&&permitted})
 const companies=overtime?otSetup.data?.companies:encashSetup.data?.companies
 const selected=companies?.find(c=>c.id===Number(companyId))
 const otPolicy=useQuery({...orpc.overtime.policy.queryOptions({input:{companyId:Number(companyId)}}),enabled:!!selected?.canViewPolicy&&overtime})
 const encashPolicies=useQuery({...orpc.leave.benefits.policies.queryOptions({input:{companyId:Number(companyId)}}),enabled:!!selected?.canViewPolicy&&!overtime})
 const refresh=()=>{void queryClient.invalidateQueries({queryKey:orpc.overtime.key()});void queryClient.invalidateQueries({queryKey:orpc.leave.key()})}
 const toggleOt=useMutation(orpc.overtime.savePolicy.mutationOptions({onSuccess:refresh})),toggleEncash=useMutation(orpc.leave.benefits.savePolicy.mutationOptions({onSuccess:refresh}))
 const rows=overtime?ot.data:encash.data,loading=overtime?ot.isPending:encash.isPending
 const waiting=rows?.filter(r=>r.approvalRequest.status==='PENDING').length??0
 const approved=rows?.filter(r=>r.approvalRequest.status==='APPROVED').length??0
 const policyBusy=toggleOt.isPending||toggleEncash.isPending
 const policyRows: (OtPolicy|EncashPolicy)[]=overtime?(otPolicy.data?.policy?[otPolicy.data.policy]:[]):encashPolicies.data?.policies??[]
 function toggle(p:OtPolicy|EncashPolicy){
  const changes={isEnabled:!p.isEnabled,expectedVersion:p.version,effectiveFrom:fromDateInput(toDateInput(todayDate))!}
  if('minimumMinutes' in p) toggleOt.mutate({...p,...changes,onBreach:p.onBreach as 'WAIT'|'EXPIRE'|'AUTO_REJECT'})
  else toggleEncash.mutate({...p,...changes})
 }

 if(ready&&!permitted)return <div className="py-10"><h1 className="text-2xl">{title}</h1><p className="mt-2 text-muted-foreground">Your active role does not have access to this workspace.</p></div>
 return <div className="home-dashboard space-y-4">
  <header className="flex flex-wrap items-end justify-between gap-3"><div><h1 className="text-2xl font-medium tracking-tight">{title}</h1><p className="mt-1 max-w-2xl text-sm text-muted-foreground">{overtime?'Recorded time, clear decisions, one approved outcome.':'Turn eligible leave into pay with a recorded balance and valuation.'}</p></div><div className="flex items-center gap-2"><ExportButton disabled={loading} load={()=>overtime?client.overtime.export(dates):client.leave.benefits.export(dates)}/>{own&&<Button variant="gold" onClick={()=>setRequest(true)}><Plus/> New request</Button>}</div></header>
  <nav className="flex flex-wrap gap-2" aria-label="Time and benefits"><Link to={to('/overtime')} className={`rounded-full px-4 py-2 text-sm ${overtime?'bg-foreground text-background':'bg-card'}`}>Overtime</Link><Link to={to('/leave-encashments')} className={`rounded-full px-4 py-2 text-sm ${!overtime?'bg-foreground text-background':'bg-card'}`}>Leave encashment</Link><Link to={to('/approvals')} className="flex items-center gap-1 rounded-full bg-card px-4 py-2 text-sm">Approvals <ArrowUpRight className="size-3.5"/></Link></nav>
  <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-hero px-5 py-4 text-hero-foreground"><div className="flex items-center gap-3">{overtime?<Clock3 className="size-6 text-gold"/>:<Wallet className="size-6 text-gold"/>}<div><p className="font-medium">{own?'Your requests':'Scoped request register'}</p><p className="mt-1 text-xs text-hero-foreground/70">{own?'Only your own records':'The active role controls employees, policy changes and salary visibility'}</p></div></div><div className="flex gap-6 text-sm"><span><strong className="mr-1 text-2xl font-medium tabular-nums">{loading?'—':waiting}</strong> Waiting</span><span><strong className="mr-1 text-2xl font-medium tabular-nums">{loading?'—':approved}</strong> Approved</span></div></section>
  <div className="flex flex-wrap items-end gap-2">{!own&&<label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">Company<select aria-label="Company" className={selectClass} value={companyId} onChange={e=>setCompanyId(e.target.value)}><option value="">All covered companies</option>{companies?.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}<label className="flex flex-col gap-1 text-xs text-muted-foreground">From<Input aria-label="From" className="h-10 w-40 rounded-full bg-card" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label className="flex flex-col gap-1 text-xs text-muted-foreground">To<Input aria-label="To" className="h-10 w-40 rounded-full bg-card" type="date" value={until} onChange={e=>setUntil(e.target.value)}/></label></div>
  <FormError error={ot.error??encash.error??otSetup.error??encashSetup.error??otPolicy.error??encashPolicies.error??toggleOt.error??toggleEncash.error}/>
  {!own&&selected?.canViewPolicy&&<section className="home-panel px-4 py-3"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-medium"><ShieldCheck className="size-4"/> Company policy</h2>{selected.canEdit&&<Button variant="secondary" size="sm" disabled={policyBusy||otPolicy.isFetching||encashPolicies.isFetching} onClick={()=>setEditor({policy:overtime?otPolicy.data?.policy??null:null,version:overtime?otPolicy.data?.version??0:0})}><SlidersHorizontal className="size-3.5"/>{overtime?'Configure':'Add leave type'}</Button>}</div>{(overtime?otPolicy.isPending:encashPolicies.isPending)&&<BenefitPolicySkeleton/>}{policyRows.map(p=><div key={p.id} className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"><div><span className="font-medium">{'leaveType' in p?p.leaveType.name:'Working-day overtime'}</span><span className="ml-2 text-xs text-muted-foreground">Version {p.version} · {formatDate(p.effectiveFrom)}</span></div><div className="flex items-center gap-2"><Pill tone={p.isEnabled?'positive':'neutral'}>{p.isEnabled?'On':'Off'}</Pill>{selected.canEdit&&<><Button variant="ghost" size="sm" disabled={policyBusy} onClick={()=>setEditor({policy:p,version:p.version})}>Edit</Button><Button variant="secondary" size="sm" disabled={policyBusy} onClick={()=>toggle(p)}>{p.isEnabled?'Turn off':'Turn on'}</Button></>}</div></div>)}{policyRows.length===0&&!(otPolicy.isFetching||encashPolicies.isFetching)&&<p className="mt-2 text-sm text-muted-foreground">Off · HR has not configured a policy.</p>}<p className="mt-3 text-xs text-muted-foreground">{POLICY_NOTE}</p></section>}
  <section className="home-panel overflow-hidden px-3 py-2">{(overtime?ot.isError:encash.isError)?<div className="space-y-3 py-8 text-center"><p className="text-sm">These requests could not be loaded.</p><Button variant="secondary" onClick={()=>void(overtime?ot.refetch():encash.refetch())}>Try again</Button></div>:loading?<BenefitsSkeleton/>:<><div className={`hidden gap-4 px-3 py-2 text-xs text-muted-foreground sm:grid ${BENEFIT_GRID}`}>{BENEFIT_COLUMNS.map(h=><span key={h}>{h}</span>)}</div>{rows?.map(r=><div key={r.id} className={`grid items-center gap-3 border-t px-3 py-3 text-sm ${BENEFIT_GRID}`}><div className="min-w-0"><p className="truncate font-medium">{r.employee.name}</p><p className="text-xs text-muted-foreground">{r.employee.employeeCode}</p></div><div>{formatDate('workDate' in r?r.workDate:r.effectiveDate)}<p className="mt-1 text-xs text-muted-foreground">{'minutes' in r?`${r.minutes} minutes`:`${r.days} days ${r.leaveType.code}`}</p></div><div>{'outcome' in r?(r.outcome==='PAY'?'Overtime pay':`${r.leaveCredit?.days??'Pending'} comp-off days`):'Leave encashment'}{r.amount!==null&&<p className="text-xs tabular-nums text-muted-foreground">{formatMoney(r.amount,r.currency??'INR')}</p>}</div><ApprovalStatusPill status={r.approvalRequest.status}/><Button variant="ghost" size="sm" onClick={()=>setApprovalId(r.approvalRequestId)}>Review <ArrowUpRight className="size-3.5"/></Button></div>)}{!rows?.length&&<div className="py-10 text-center"><p className="font-medium">No requests in this period</p><p className="mt-1 text-sm text-muted-foreground">{own?'Your requests and their decisions will appear here.':'Try a different date range or company.'}</p></div>}</>}</section>
  {request&&<BenefitRequestForm kind={kind} onClose={()=>setRequest(false)}/>}
  {editor&&selected&&<BenefitPolicyForm kind={kind} companyId={selected.id} version={editor.version} policy={editor.policy} components={(overtime?otSetup.data?.components:encashSetup.data?.components)??[]} types={encashSetup.data?.types} onClose={()=>setEditor(null)}/>}
  {approvalId!==null&&<ApprovalDrawer id={approvalId} onClose={()=>setApprovalId(null)}/>}
 </div>
}
