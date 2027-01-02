import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, ArrowRight, Check, ChevronRight, Clock3, UserRoundMinus, UserRoundPlus, Users } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { FormError } from '@/components/FormError'
import { useAccess } from '@/hooks/useAccess'
import { orpc, type client } from '@/lib/orpc'
import { formatDate, initialsOf, todayDay } from '@/lib/utils'
import { isHiringReview } from '@/pages/approvals/components/request-kinds'
import { ApprovalDrawer } from '@/pages/approvals/components/ApprovalDrawer'
import { RoleLandscape } from './RoleLandscape'
import { greeting } from './greeting'
import './executive-desk.css'

const number = (value?: number) => value?.toLocaleString('en-IN') ?? '—'
const signed = (value: number) => (value > 0 ? '+' : '') + number(value)
const workforce = '/manage/organisation-dashboard?basis=MIS'
const attendance = '/manage/team-attendance?view=all'
const movements = '/manage/employees?view=movements'
type Board = Awaited<ReturnType<typeof client.employees.organisationBoard>>
const month = (date: Date) => date.toLocaleDateString('en-IN',{month:'short',timeZone:'UTC'})

export function Decisions() {
  const navigate = useNavigate()
  const [open,setOpen] = useState<number>()
  const [filter,setFilter] = useState<'All'|'Hiring'|'Past due'>('All')
  const query = useQuery({ ...orpc.approvals.listToDecide.queryOptions(), refetchInterval: 120_000 })
  const items = [...(query.data ?? [])].sort((a,b) => Number(!!b.step?.late)-Number(!!a.step?.late) || a.raisedAt.getTime()-b.raisedAt.getTime())
  const groups = { All: items, Hiring: items.filter(r=>r.feature==='HIRING'), 'Past due': items.filter(r=>r.step?.late) }
  const [offset,page] = useState(0)
  const all = groups[filter]
  const start = offset < all.length ? offset : 0
  const rows = all.slice(start,start+3)
  return <section className="ed-box ed-inbox">

    <h2>For your decision <Link aria-label="Open approvals" to="/manage/approvals"><ArrowUpRight/></Link></h2>
    <div className="ed-tabs" role="group" aria-label="Filter decisions">
      {(['All','Hiring','Past due'] as const).map(key=><button key={key} aria-pressed={filter===key} onClick={()=>{setFilter(key);page(0)}}>{key} {query.data && groups[key].length}</button>)}
    </div>
    {query.isPending && <p role="status">Loading decisions…</p>}
    {query.isError && <button className="my-auto underline" onClick={()=>void query.refetch()}>Couldn’t load decisions. Retry</button>}
    {query.isSuccess && !rows.length && <div className="ed-clear"><Check/> {filter==='All'?'You’re all caught up':filter==='Hiring'?'No hiring decisions waiting':'Nothing past due'}</div>}
    <ul key={filter}>{rows.map(r=>{
      const name=r.candidate?.name ?? r.employee?.name ?? r.company?.name ?? r.label
      return <li key={r.id} data-late={!!r.step?.late}><button onClick={()=>isHiringReview(r) && r.candidate && r.status==='PENDING' ? void navigate('/manage/approvals?tab=hiring&candidate='+r.candidate.id) : setOpen(r.id)}>
        <span className="ed-avatar">{initialsOf(name)}</span>
        <span className="min-w-0"><strong className="block truncate">{name}</strong><small className="block line-clamp-2" title={r.summary}>{r.label} · {r.summary}</small></span>
        <small>{r.step?.late ? <span className="text-gold">Past due<br/><small>Raised {r.raisedAt.toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'Asia/Kolkata'})}</small></span> : r.raisedAt.toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'Asia/Kolkata'})}</small><ChevronRight/>
      </button></li>
    })}</ul>
    {all.length>3 && <div className="ed-pages">
      <button disabled={!start} onClick={()=>page(start-3)}>Previous</button>
      <span aria-live="polite">{start+1}–{start+rows.length} of {all.length}</span>
      <button disabled={start+3>=all.length} onClick={()=>page(start+3)}>Next</button>
    </div>}
    <footer><Link to="/manage/approvals">All approvals <ArrowRight/></Link><Link to="/manage/approvals?tab=hiring">Hiring approvals</Link><Link to="/manage/approvals?tab=mine">My requests</Link></footer>
    {open !== undefined && <ApprovalDrawer id={open} onClose={()=>setOpen(undefined)} />}
  </section>
}

export function Movement({board}: {board?: Board}) {
  const [choice,setChoice]=useState<number>()
  const history=board?.history ?? []
  const index=choice ?? history.length-1
  const current=history[index]
  const max=Math.max(1,...history.flatMap(r=>[r.joined,r.left]))
  return <section className="ed-box ed-movement">
    <h2>Net movement <Link aria-label="Joiners and leavers" to={movements}><ArrowUpRight/></Link></h2>
    {current ? <>
      <div aria-live="polite" className="ed-net"><strong>{signed(current.joined-current.left)}</strong>
        <span>{month(current.month)} {current.month.getUTCFullYear()}<br/>{index===history.length-1?'Month to date':'Full month'}</span>
      </div>
      <div className="ed-bars">{history.map((r,i)=><button key={r.month.getTime()} aria-pressed={index===i} aria-label={month(r.month)+', '+r.joined+' joined, '+r.left+' left'} onClick={()=>setChoice(i)}>
        <span><i style={{height:r.joined*100/max+'%'}}/><i style={{height:r.left*100/max+'%'}}/></span>{month(r.month)}
      </button>)}</div>
      <div className="ed-legend"><span>{number(current.joined)} joined</span><span>{number(current.left)} left</span></div>
    </> : <p className="my-auto text-sm">Movement history unavailable</p>}
  </section>
}

function Comparison({board}: {board: Board}) {
  const [rank,setRank]=useState<'Headcount'|'Net change'|'Declines'>('Headcount')
  const rows=board.slices.filter(r=>rank!=='Declines' || r.left>r.joined).sort((a,b)=>{
    const diff=(b.joined-b.left)-(a.joined-a.left)
    return rank==='Headcount'?b.headcount-a.headcount:rank==='Declines'?-diff:diff
  })
  const max=Math.max(1,...rows.map(r=>r.headcount))
  const company=board.level==='COMPANY'
  return <section className="ed-box ed-comparison">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2>{company?'Companies':'Departments'}</h2>
      <div className="ed-tabs" role="group" aria-label="Rank workforce by">
        {(['Headcount','Net change','Declines'] as const).map(key=><button key={key} aria-pressed={rank===key} onClick={()=>setRank(key)}>{key}</button>)}
      </div>
    </div>
    <small>MIS workforce · {month(board.period.to)} to date</small>
    {!rows.length && <p className="py-4">{rank==='Declines'?'No net declines this month.':'No workforce records in this view.'}</p>}
    <div key={rank} className="ed-ranks">
      <div aria-hidden className="ed-row"><span>{company?'Company':'Department'}</span><span>People</span><span>Joined</span><span>Left</span><span>Net</span></div>
      {rows.map((r,i)=><Link className="ed-row" key={r.companyId+'-'+r.name+'-'+i} to={company ? workforce+'&company='+r.companyId : workforce}>
        <span>{r.name}</span><span><i style={{width:r.headcount*100/max+'%'}}/>{number(r.headcount)}</span>
        <span>{number(r.joined)}</span><span>{number(r.left)}</span>
        <span className={r.joined>r.left?'text-positive-ink':r.left>r.joined?'text-negative-ink':''}>{signed(r.joined-r.left)}</span><ChevronRight/>
      </Link>)}
    </div>
  </section>
}

export function ExecutiveDesk() {
  const { me } = useAccess()
  const [now] = useState(() => new Date())
  const date = todayDay()
  const organisation = useQuery(orpc.employees.organisationBoard.queryOptions({ input: { basis: 'MIS', history: true } }))
  const daily = useQuery({ ...orpc.attendance.days.board.queryOptions({ input: { scope: 'ALL', date, page: 1, pageSize: 1 } }), refetchInterval: 120_000 })
  const org = organisation.data
  const totals = org?.totals
  const s = daily.data?.summary
  const rate = s?.total ? 100*s.in/s.total : null
  const role = me?.availableRoles.find(r => r.id === me.activeRoleId)
  return <div className="executive-desk">
    <header className="ed-panorama">
      <RoleLandscape scene="river"/>
      <div><small>{role?.name} · {formatDate(date)}</small>
        <h1>{greeting(now)}{me?.name && ', '+me.name.trim()}</h1>
        {!!org?.slices.length && <p className="ed-summary">
          {org.slices.filter(r=>r.joined>r.left).length} of {org.slices.length} {org.level==='COMPANY'?'companies':'departments'} grew this month
          <span> · </span>{org.slices.filter(r=>r.left>r.joined).length} declined
        </p>}
      </div>
      <div className="ed-stats">
        {([[Users,'Headcount',totals?.headcount,workforce],[UserRoundPlus,'Joined in '+month(date),totals?.joined,movements],[UserRoundMinus,'Left in '+month(date),totals?.left,movements]] as const).map(([Icon,label,n,to])=>
          <Link key={label} to={to}><Icon/><span><strong>{number(n)}</strong><small>{label}</small></span></Link>)}
      </div>
    </header>
    <FormError error={organisation.error}/>
    <div className="ed-grid">
      <Decisions/>
      {organisation.isPending ? <section className="ed-box" role="status">Loading workforce…</section> : <Movement board={org}/>}
      <section className="ed-box ed-today">
        <h2>Attendance today <Link aria-label="Open attendance" to={attendance}><ArrowUpRight/></Link></h2>
        <FormError error={daily.error}/>
        <Link to={attendance+'&state=IN'} className="ed-dial">
          <svg viewBox="0 0 220 135" aria-hidden>
            <path d="M14 116 A96 96 0 0 1 206 116" stroke="currentColor" opacity=".12"/>
            {rate !== null && rate>0 && <path d="M14 116 A96 96 0 0 1 206 116" pathLength="100" stroke="currentColor" strokeDasharray={rate+' 100'}/>}
          </svg>
          <strong>{rate===null?'—':Math.round(rate)+'%'}</strong><small>Checked in</small>
        </Link>
        <p className="text-center text-sm">{number(s?.in)} of {number(s?.total)} people</p>
        <Link className="ed-live" to={attendance+'&state=AT_WORK'}><i/>At work now <b>{number(s?.atWork)}</b><ChevronRight/></Link>
      </section>
      {org && <Comparison board={org}/>}
      <section className="ed-box ed-detail">
        <h2>Day breakdown <Clock3/></h2>
        {([['LATE','Late arrivals',s?.late],['LEAVE','On leave',s?.leave],['ON_DUTY','On duty',s?.onDuty],['ABSENT','Absent',s?.absent],['MISSED_PUNCH','Missed punch',s?.missedPunch]] as const).map(([key,label,n])=>
          <Link key={key} to={attendance+'&state='+key}>{label}<b>{number(n)}</b><ChevronRight/></Link>)}
      </section>
    </div>
  </div>
}
