import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router'
import type { ReactNode } from 'react'
import { FormError } from '@/components/FormError'
import { orpc, type client } from '@/lib/orpc'
import type { CandidateRow } from '@/pages/onboarding/components/labels'
import { RoleLandscape } from './RoleLandscape'
import { Readiness } from './WorkReview'

type Board = Awaited<ReturnType<typeof client.employees.organisationBoard>>

function Insight({scene,title,children}:{scene:'coast'|'hills'|'wind'|'city',title:string,children:ReactNode}) {
  return <section className="ri-panel">
    <div className="ri-art"><RoleLandscape scene={scene}/></div>
    <h2>{title}</h2>
    {children}
  </section>
}

function Stat({to,label,n}:{to:string,label:string,n:number}) {
  return <Link className="ri-stat" to={to}><span>{label}</span><b>{n.toLocaleString('en-IN')}</b><ArrowUpRight/></Link>
}

export function PayChecks({date}:{date:Date}) {
  return <Insight scene="wind" title="Readiness checks"><Readiness date={date} compact/></Insight>
}

export function Recruiting({rows}:{rows:CandidateRow[]}) {
  const positions=useQuery(orpc.candidates.approvedPositions.list.queryOptions({input:{includeClosed:false}}))
  return <Insight scene="hills" title="Offers and openings">
    <FormError error={positions.error}/>
    {positions.data && <Stat to="/manage/approved-vacancies" label="Available openings" n={positions.data.reduce((n,p)=>n+p.available,0)}/>}
    {/* the same stages as the Onboarding page's strip - each count opens the list it counts */}
    <Stat to="/manage/onboarding?stage=offered" label="LOI or offer sent" n={rows.filter(r=>r.status==='OFFERED').length}/>
    <Stat to="/manage/onboarding?stage=loiaccepted" label="LOI accepted" n={rows.filter(r=>r.status==='LOI_ACCEPTED').length}/>
    <Stat to="/manage/onboarding?stage=prejoining" label="Awaiting joining" n={rows.filter(r=>r.status==='ACCEPTED').length}/>
    <Stat to="/manage/onboarding?stage=joined" label="Joined" n={rows.filter(r=>r.status==='JOINED').length}/>
  </Insight>
}

export function Changes({board}:{board:Board}) {
  return <Insight scene="city" title="Workforce changes">
    <p className="text-xs text-muted-foreground">{board.period.to.toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'})} · Month to date</p>
    <Stat to="/manage/employees?view=movements" label="Joined" n={board.totals.joined}/>
    <Stat to="/manage/employees?view=movements" label="Left" n={board.totals.left}/>
    <Stat to="/manage/organisation-dashboard?basis=MIS" label="Currently on notice" n={board.totals.onNotice}/>
  </Insight>
}

export function Notice({board,basis}:{board:Board,basis:'MIS'|'LEGAL'}) {
  const rows = board.slices.filter(r=>r.onNotice>0).sort((a,b)=>b.onNotice-a.onNotice)
  const url='/manage/organisation-dashboard?basis='+basis
  return <Insight scene="coast" title="People on notice">
    <Link className="ri-total" to={url}><strong>{board.totals.onNotice.toLocaleString('en-IN')}</strong> of {board.totals.headcount.toLocaleString('en-IN')} people <ArrowUpRight/></Link>
    {!rows.length && <p className="text-sm text-muted-foreground">No active notice periods in this view.</p>}
    <div className="ri-notice">{rows.map((r,i)=><Stat key={i} to={board.level==='COMPANY'?url+'&company='+r.companyId:url} label={r.name} n={r.onNotice}/>)}</div>
  </Insight>
}
