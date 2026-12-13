import { CompanyLogo } from '@/components/CompanyLogo'
import { Building2, Users, Clock3, Inbox, ChevronLeft, ChevronRight } from 'lucide-react'
import { QuickLink, type Shortcut } from './QuickLink'

import { ArrowDown, ArrowUp, ArrowUpRight, Search } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { InfoTip } from '@/components/InfoTip'
import { SegmentedControl } from '@/components/SegmentedControl'
import { ExecutiveOverviewSkeleton } from '@/components/skeletons/home/ExecutiveOverviewSkeleton'
import { Input } from '@/components/ui/input'
import { useOrganisationLinks } from '@/hooks/useOrganisationLinks'
import type { client } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { CornerLink } from './HomeParts'
import { HomeDecisions } from './HomeRequests'
import { WorkReview } from './WorkReview'

type Board = Awaited<ReturnType<typeof client.employees.organisationBoard>>
type Basis = 'LEGAL' | 'MIS'
const number = (n: number) => n.toLocaleString('en-IN')
const signed = (n: number) => (n > 0 ? '+' : '') + number(n)
const workforce = '/manage/organisation-dashboard'
const monthLabel = (date: Date) => date.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })
const basisOptions = [{ value: 'MIS', label: 'Working' }, { value: 'LEGAL', label: 'Legal' }] as const

export function ExecutiveOverview({ board, select, decisions, group, basis, onBasis, allowBasis, date, work, priorities }: {
  select: (id?: number) => void
  board?: Board
  decisions?: number
  group: boolean
  basis: Basis
  onBasis: (next: Basis) => void
  allowBasis: boolean
  date: Date
  priorities: ReactNode
  work: Shortcut[]
}) {
  const [noticeRequest, showNotice] = useState(0)
  const [plants, setPlants] = useState(false)
  const [department, setDepartment] = useState<string>()
  const [subset, setSubset] = useState<number>()
  const choose = (id?: number) => { select(id); setSubset(undefined); setPlants(false); setDepartment(undefined); showNotice(0) }
  const toggle = allowBasis && <SegmentedControl label="Workforce placement" value={basis} options={basisOptions} onChange={value => { choose(); onBasis(value) }} />
  const focus = decisions !== 0 ? <HomeDecisions compact /> : board && <Tenure board={board} basis={basis} />
  if (!board) return <ExecutiveOverviewSkeleton label="Loading workforce overview" toggle={toggle} focus={focus} urgent={!!decisions} priorities={priorities} columns={columns} />
  const { totals, level, period } = board
  const combined = board.company ? board.departmentTotals : undefined
  const selectedDepartment = combined?.find(r => r.name === department)
  const units = selectedDepartment ? board.slices.filter(r => selectedDepartment.departmentIds.includes(r.departmentId))
    : !plants && combined ? combined : board.slices
  const comparison = { ...board, slices: units }
  const changeView = (byPlant: boolean, name?: string) => {
    setDepartment(name)
    setPlants(byPlant)
    setSubset(undefined)
    showNotice(0)
  }
  const url = workforce + '?basis=' + basis + (board.company ? '&company=' + board.company.id : '')
  const stats = [
    { label: 'Working now', icon: Users, value: number(totals.headcount), to: url },
    { label: 'Of those, on notice', icon: Clock3, value: number(totals.onNotice), to: '#comparison' },
    { label: 'Decisions', icon: Inbox, value: decisions === undefined ? '—' : number(decisions), to: '/manage/approvals' },
  ]
  return <>
    <header className="desk-head">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-3">
          {board.company && <button aria-label="All companies" className="rounded-full bg-card p-2" onClick={() => choose()}><ChevronLeft className="size-5" /></button>}
          {board.company && <CompanyLogo companyId={board.company.id} code={board.company.code} className="brand-mark hidden h-14 w-24 sm:grid" />}
          <h1>{board.company?.name ?? (level === 'COMPANY' ? group ? 'Group overview' : 'Company overview' : 'Department overview')}</h1>
          {toggle && <div className="flex items-center gap-1">{toggle}<InfoTip label="How placement works">Working uses operational assignments. Legal uses employing companies. Decisions and daily work always cover your full role.</InfoTip></div>}
        </div>
        <Distribution board={{ ...board, slices: combined ?? board.slices }} choose={choose} filter={index => { changeView(false); setSubset(index) }} />
      </div>
      <div className="desk-stats">
        {stats.map(({label,value,to,icon: Icon}) => {
          const content = <><Icon aria-hidden className="size-5" /><strong key={value} className="brief-value">{value}</strong><span>{label}</span></>
          return to.startsWith('#') ? <a key={label} href={to} onClick={() => { setDepartment(undefined); setSubset(undefined); showNotice(n => n + 1) }}>{content}</a> : <Link key={label} to={to}>{content}</Link>
        })}
      </div>
    </header>
    {priorities}
    <div className="desk-layout">
      <aside className="home-panel desk-work min-w-0 p-5">
        <h2 className="mb-4 flex items-center justify-between text-xl">Daily work <InfoTip label="Daily work scope">The brief follows the workforce selection. Attendance, hiring and payroll always cover your full role.</InfoTip></h2>
        <WorkReview date={date}>
          <MonthlyBrief board={board} inspect={row => {
            if (board.level === 'COMPANY') choose(row.companyId)
            else if (combined) changeView(true,row.name)
          }} />
        </WorkReview>
        <nav aria-label="Role shortcuts" className="mt-4 border-t border-border pt-3">
          <div className="mb-1 flex justify-between text-sm font-medium"><a href="#tasks" className="hover:underline">Tasks and deadlines ↓</a> <a href="#role-pages" className="text-xs underline">All pages</a></div>
          {work.slice(0,2).map(item => <QuickLink key={item.to} {...item} />)}
        </nav>
      </aside>
      <div className="desk-centre">
        <Comparison key={basis + '-' + board.company?.id + '-' + noticeRequest + '-' + subset + '-' + plants + '-' + department} grouped={!!combined && !plants} plants={plants} department={department} changeView={changeView} subset={subset} clear={() => setSubset(undefined)} initialSort={noticeRequest ? 'onNotice' : 'headcount'} board={comparison} basis={basis} month={monthLabel(period.to)} choose={choose} />
        <Movement board={board} key={url} />
      </div>
      <div className="desk-side" data-urgent={!!decisions}>{focus}<Composition board={board} url={url} /></div>
    </div>
  </>
}

function MonthlyBrief({ board, inspect }: { board: Board; inspect: (row: Board['slices'][number]) => void }) {
  const { joined, left } = board.totals
  const rows = board.departmentTotals ?? board.slices
  const leader = rows.toSorted((a,b) => b.joined-a.joined || b.headcount-a.headcount)[0]
  const last = board.history?.at(-2)
  const share = leader && joined ? leader.joined * 100 / joined : 0
  const month = board.period.to.toLocaleDateString('en-IN',{month:'long',timeZone:'UTC'})
  return <div className="space-y-4">
    <div>
      <p className="text-xs text-muted-foreground">{month} to date · Net movement</p>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3">
        <span className="text-5xl font-light tracking-tighter">{signed(joined-left)}</span>
        <span className="text-sm">{number(joined)} joined · {number(left)} left</span>
      </div>
    </div>
    {leader && joined > 0 ? <div className="brief-driver">
      <div className="flex items-center gap-2">
        {board.level==='COMPANY' && <CompanyLogo companyId={leader.companyId} code={leader.code} className="brand-mark h-11 w-20" />}
        <b className="text-sm">{leader.name}</b>
      </div>
      <p className="mt-3 text-sm"><b>{number(leader.joined)} of {number(joined)}</b> new joiners</p>
      <div className="my-3 flex items-center gap-3">
        <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-foreground/10"><span className="home-grow block h-full rounded-full bg-gold" style={{width:share+'%'}} /></span>
        <span className="text-sm font-medium">{+share.toFixed(1)}%</span>
      </div>
      {(board.level==='COMPANY' || board.departmentTotals) && <button className="inline-flex min-h-9 items-center gap-2 rounded-full bg-hero px-4 text-xs text-hero-foreground" onClick={()=>inspect(leader)}>
        {board.level==='COMPANY' ? 'View departments' : 'View plant assignments'} <ArrowUpRight className="size-4" />
      </button>}
    </div> : <p className="text-sm text-muted-foreground">No joining dates recorded so far this month.</p>}
    {last && <div className="flex items-center justify-between gap-2 text-sm">
      <span>{last.month.toLocaleDateString('en-IN',{month:'long',timeZone:'UTC'})} · Full month</span>
      <span className="text-lg font-medium">{signed(last.joined-last.left)}</span>
    </div>}
  </div>
}

function Distribution({ board, choose, filter }: { filter: (index:number)=>void; board: Board; choose: (id: number) => void }) {
  const rows = board.slices.filter(r => r.headcount).toSorted((a,b) => b.headcount - a.headcount)
  if (!rows.length) return <p className="mt-3">No current employees in this view.</p>
  const groups = rows.slice(0,3).map(r => ({ label: board.level === 'COMPANY' ? r.code : r.name, title: [r.name,r.place].filter(Boolean).join(' · '), count:r.headcount, id:r.companyId }))
  if (rows.length > 3) groups.push({ label: 'Others', title: 'All remaining units', count: rows.slice(3).reduce((n,r)=>n+r.headcount,0), id:0 })
  return <div className="desk-distribution">
    {groups.map(({label,title,count,id},i) => {
      const pct = 100 * count / board.totals.headcount
      const content = <><span className="block truncate text-xs">{label}</span><b>{pct < 1 ? '<1' : +pct.toFixed(1)}%</b></>
      const props = { title: title + ' · ' + number(count), style:{ flexGrow:pct } }
      return board.level === 'COMPANY' && id ? <button key={i} {...props} onClick={() => choose(id)}>{content}</button> : <a key={i} {...props} href="#comparison" onClick={() => filter(i)}>{content}</a>
    })}
  </div>
}

function Composition({ board, url }: { board: Board; url: string }) {
  const [employment, setEmployment] = useState(false)
  const { headcount, workforceCategory, employmentType } = board.totals
  const n = employment ? employmentType.PERMANENT : workforceCategory.BLUE_COLLAR
  const share = headcount ? n * 100 / headcount : 0
  return <section className="home-panel flex flex-col justify-between gap-3 p-5">
    <div className="flex items-center justify-between"><h2 className="text-xl">Composition</h2><CornerLink to={url} label="Explore workforce composition" /></div>
    <div className="desk-ring">
      <svg viewBox="0 0 120 120" aria-hidden>
        <circle cx="60" cy="60" r="51" fill="none" stroke="currentColor" strokeWidth="11" opacity={headcount ? 1 : .08} />
        <circle cx="60" cy="60" r="51" fill="none" stroke="var(--gold)" strokeWidth="11" pathLength="100" strokeDasharray={share + ' 100'} transform="rotate(-90 60 60)" />
      </svg>
      <div className="absolute text-center"><p className="text-3xl font-light">{number(headcount)}</p><p className="text-xs text-muted-foreground">People</p></div>
    </div>
    <div className="grid grid-cols-2 gap-2 text-xs">
      {[employment ? 'Permanent' : 'Blue collar', employment ? 'Other' : 'White collar'].map((label,i)=><div key={label}><span className={cn('mr-1 inline-block size-2 rounded-full',i?'bg-foreground':'bg-gold')} />{label}<p className="text-lg">{number(i ? headcount-n : n)} <span className="text-xs text-muted-foreground">{headcount ? (i ? 100-share : share).toFixed(1)+'%' : '—'}</span></p></div>)}
    </div>
    <a href="#employment-mix" className="text-xs underline underline-offset-4">Explore employment mix ↓</a>
    <SegmentedControl label="Composition" options={[{value:'work',label:'Workforce'},{value:'type',label:'Employment'}]} value={employment?'type':'work'} onChange={v=>setEmployment(v==='type')} />
  </section>
}

function Movement({ board }: { board: Board }) {
  const [selected, setSelected] = useState<number>()
  const months = board.history ?? []
  const index = selected ?? months.length - 1
  const current = months[index]
  const max = Math.max(10, Math.ceil(Math.max(0, ...months.flatMap(row => [row.joined, row.left])) / 10) * 10)
  const y = (v:number) => 106 - v * 96 / max
  const net = months.reduce((sum,m) => sum + m.joined - m.left,0)
  return <section className="home-panel flex min-w-0 flex-col justify-between gap-3 p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl">Workforce movement <InfoTip label="How movement is counted">Joining and leaving dates by current placement. Net is joins less departures. Transfers and historical headcount are excluded.</InfoTip></h2>
      <span className="rounded-full bg-card px-3 py-1.5 text-xs">6 months · net {signed(net)}</span>
    </div>
    {!current ? <p>Movement history unavailable.</p> : <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm" aria-live="polite">
        <span><i className="mr-1 inline-block size-2 rounded-full bg-gold"/>Joined {number(current.joined)}</span>
        <span><i className="mr-1 inline-block size-2 rounded-full bg-foreground"/>Left {number(current.left)}</span>
        <span className="text-xs text-muted-foreground">{monthLabel(current.month)} {current.month.getUTCFullYear()} · {index === months.length - 1 ? 'Month to date' : 'Full month'}</span>
      </div>
      <div className="desk-trend">
        <div aria-hidden className="trend-scale">{[max,max/2,0].map(v=><span key={v}>{number(v)}</span>)}</div>
        <svg aria-hidden viewBox="0 0 600 116" preserveAspectRatio="none">
          {[10,58,106].map(v=><path key={v} d={'M0 '+v+'h600'} stroke="currentColor" opacity=".09" />)}
          {(['left','joined'] as const).map(key => {
            const path = months.map((m,i) => i ? `C${i*100} ${y(months[i-1][key])} ${i*100} ${y(m[key])} ${i*100+50} ${y(m[key])}` : 'M50 '+y(m[key])).join(' ')
            return <path key={key} className="brief-bar" d={path} fill="none" stroke={key==='left'?'currentColor':'var(--gold)'} strokeDasharray={key==='left'?'4 4':undefined} strokeWidth={key==='left'?1.6:3} vectorEffect="non-scaling-stroke" />
          })}
        </svg>
        {months.map((row,i) => <button key={row.month.getTime()} type="button" aria-pressed={i===index}
          aria-label={monthLabel(row.month) + ', ' + row.joined + ' joined, ' + row.left + ' left'}
          title={number(row.joined) + ' joined · ' + number(row.left) + ' left'} className="brief-column" onClick={()=>setSelected(i)}>
          <b>{signed(row.joined-row.left)}</b>
          <span className="relative block h-28">{(['joined','left'] as const).map(key=><i key={key} style={{top:y(row[key])/116*100+'%'}} />)}</span>
          {monthLabel(row.month)}
        </button>)}
      </div>
    </>}
  </section>
}

function Tenure({ board, basis }: { board: Board; basis: Basis }) {
  const { tenure, headcount } = board.totals
  const bands = board.breakdowns.find(b => b.key === 'tenure')?.values ?? []
  const [selected, setSelected] = useState(0)
  const count = (key:string) => tenure[key as keyof typeof tenure]
  const peak = Math.max(1,...bands.map(b=>count(b.key)))
  const active = bands[selected] ?? bands[0]
  return <section className="home-panel home-panel-dark flex min-w-0 flex-col justify-between gap-3 p-5 text-hero-foreground">
    <div className="flex items-center justify-between"><h2 className="text-xl">Length of service</h2><CornerLink dark to={workforce + '?basis=' + basis + (board.company ? '&company='+board.company.id : '')} label="Open workforce breakdown" /></div>
    {active && <div className="flex flex-wrap items-baseline gap-2" aria-live="polite"><span className="text-4xl font-light tracking-tight">{number(count(active.key))}</span><span className="text-sm text-hero-foreground/75">{active.label} · {headcount ? (count(active.key)*100/headcount).toFixed(1)+'%' : '—'}</span></div>}
    <div className="desk-dots">
      {bands.map(({key,label},i) => <button key={key} aria-pressed={selected===i} aria-label={label+' · '+number(count(key))} onClick={()=>setSelected(i)}>
        <span>{Array.from({length:24},(_,j)=><i key={j} data-filled={j < Math.round(24*count(key)/peak)} style={{animationDelay:j*15+'ms'}} />)}</span>
        {label.replace(' yrs','').replace(' yr','')}
      </button>)}
    </div>
    <Link className="flex min-h-9 items-center justify-between border-t border-white/15 pt-2 text-xs text-hero-foreground/80" to="/manage/approvals">No decisions waiting · View approvals <ArrowUpRight className="size-4" /></Link>
  </section>
}

const columns = [['headcount','People'], ['joined','Joined'], ['left','Left'], ['onNotice','Notice']] as const
type Sort = typeof columns[number][0]

function Comparison({ board, basis, month, initialSort, choose, subset, clear, grouped, plants, department, changeView }: {
  grouped:boolean
  plants:boolean
  department?:string
  changeView:(plants:boolean, name?:string)=>void
  subset?:number; clear:()=>void; choose: (id:number)=>void; initialSort: Sort; board: Board; basis: Basis; month: string }) {
  const [search,setSearch] = useState('')
  const [sort,setSort] = useState<Sort>(initialSort)
  const [ascending,setAscending] = useState(false)
  const [page,setPage] = useState(0)
  const links = useOrganisationLinks(grouped ? undefined : board, undefined, basis)
  const companies = board.level === 'COMPANY'
  const q = search.trim().toLowerCase()
  const ranked = subset === undefined ? board.slices : board.slices.filter(r => r.headcount).toSorted((a,b)=>b.headcount-a.headcount)
  const visible = subset === undefined ? ranked : subset === 3 ? ranked.slice(3) : ranked.slice(subset,subset+1)
  const rows = visible.filter(r => [r.name,r.place,r.code].join(' ').toLowerCase().includes(q))
    .sort((a,b) => (ascending ? 1 : -1) * (a[sort] - b[sort]) || a.name.localeCompare(b.name))
  const start = Math.min(page, Math.max(0,Math.ceil(rows.length / 4)-1)) * 4
  const Direction = ascending ? ArrowUp : ArrowDown
  return <section id="comparison" className="home-panel min-w-0 scroll-mt-24 p-4 sm:p-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="text-xl">{companies ? 'Companies' : department ?? (plants ? 'Plant assignments' : 'Departments')} <span className="text-sm text-muted-foreground">· {rows.length}</span>{subset !== undefined && <button className="ml-3 rounded-full bg-gold px-3 py-1 text-xs text-gold-foreground" onClick={clear}>Show all</button>}</h2>
      {board.company && board.departmentTotals && <button className="rounded-full bg-card px-3 py-2 text-xs hover:underline" onClick={() => changeView(!plants)}>{plants ? 'All departments' : 'By plant'}</button>}
      <label className="relative flex items-center"><Search className="absolute left-3 size-4 text-muted-foreground" />
        <Input type="search" aria-label="Search workforce units" placeholder={companies ? 'Find company' : grouped ? 'Find department' : 'Department or plant'} className="h-9 w-full rounded-full pl-9 sm:w-52" value={search} onChange={e=>{setPage(0);setSearch(e.target.value)}} /></label>
    </div>
    <div className="mt-2">
      <table className="w-full table-fixed text-right text-xs tabular-nums sm:text-sm">
        <thead className="sticky top-0 z-10 bg-card text-xs text-muted-foreground"><tr>
          <th className="text-left font-normal">{month} to date</th>
          {columns.map(([key,label]) => <th key={key} className="w-[16%] sm:w-[14%]" aria-sort={sort !== key ? 'none' : ascending ? 'ascending' : 'descending'}>
            <button className="inline-flex min-h-9 items-center justify-end font-medium" onClick={() => { setPage(0); setAscending(sort === key && !ascending); setSort(key) }}>
              {sort === key && <Direction className="size-3 shrink-0 max-sm:hidden" />}{label}</button>
          </th>)}<th className="w-5" />
        </tr></thead>
        <tbody className="divide-y divide-border/60">{rows.slice(start,start+4).map(r => {
          const href = companies ? workforce + '?company=' + r.companyId + '&basis=' + basis : links.peopleHref?.(r)
          const title = [r.name,r.place].filter(Boolean).join(' · ')
          const name = <><span className="block truncate font-medium">{companies ? r.code : r.name}</span><span className="line-clamp-2 text-xs text-muted-foreground [overflow-wrap:anywhere]">{companies ? r.name : r.place}</span></>
          return <tr key={grouped ? r.name : [r.companyId,r.plantId,r.departmentId].join('/')} className="group hover:bg-gold/10">
            <th scope="row" className="py-1.5 text-left font-normal" title={title}>{companies || grouped ? <button onClick={() => companies ? choose(r.companyId) : changeView(true,r.name)} className="flex w-full items-center gap-2 text-left hover:underline">{companies ? <CompanyLogo companyId={r.companyId} code={r.code} className="brand-mark hidden h-10 w-[4.5rem] sm:grid" /> : <span className="hidden size-8 shrink-0 place-items-center rounded-full bg-surface-2 sm:grid"><Building2 className="size-4" /></span>}<span className="min-w-0">{name}</span></button> : href ? <Link className="block hover:underline" to={href}>{name}</Link> : name}</th>
            <td className="font-medium">{number(r.headcount)}<span className="mt-1 block h-1 overflow-hidden rounded-full bg-foreground/5"><span className="home-grow block h-full rounded-full bg-foreground/60" style={{ width: (board.totals.headcount ? 100 * r.headcount / board.totals.headcount : 0) + '%' }} /></span></td>
            <td>{number(r.joined)}</td><td>{number(r.left)}</td><td>{number(r.onNotice)}</td>
            <td>{grouped && <button className="inline-flex min-h-9 items-center" aria-label={'Plants for '+r.name} onClick={()=>changeView(true,r.name)}><ArrowUpRight className="size-4" /></button>}{href && <Link to={href} aria-label={'Open ' + title} className="inline-flex min-h-9 items-center"><ArrowUpRight className="size-4" /></Link>}</td>
          </tr>
        })}</tbody>
      </table>
      {rows.length>4 && <div className="flex items-center justify-between border-t border-border/60 pt-1 text-xs text-muted-foreground">
        <span aria-live="polite">{start+1}–{Math.min(start+4,rows.length)} of {rows.length}</span>
        <div className="flex gap-1">
          <button className="unit-page" aria-label="Previous four rows" disabled={!start} onClick={()=>setPage(start/4-1)}><ChevronLeft className="size-4"/></button>
          <button className="unit-page" aria-label="Next four rows" disabled={start+4>=rows.length} onClick={()=>setPage(start/4+1)}><ChevronRight className="size-4"/></button>
        </div>
      </div>}
      {!rows.length && <p className="py-5 text-sm text-muted-foreground">{q ? 'No matches. Try a different name or code.' : 'No units in this view.'}</p>}
    </div>
  </section>
}
