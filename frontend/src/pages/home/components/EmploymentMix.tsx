import { CompanyLogo } from '@/components/CompanyLogo'
import { ArrowUpRight, BadgeCheck, BriefcaseBusiness, ChevronDown, FileSignature, GraduationCap, Hammer, Search } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { InfoTip } from '@/components/InfoTip'
import { SegmentedControl } from '@/components/SegmentedControl'
import { Input } from '@/components/ui/input'
import { EMPLOYMENT_TYPE } from '@/lib/choices'
import type { client } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import type { PeopleHref } from '@/pages/organisation/components/OrganisationBoard'

type Board = Awaited<ReturnType<typeof client.employees.organisationBoard>>
type Kind = keyof Board['totals']['employmentType']
const icons = { PERMANENT: BadgeCheck, APPRENTICE: Hammer, CONTRACT: FileSignature, CONSULTANT: BriefcaseBusiness, TRAINEE: GraduationCap }
const num = (n: number) => n.toLocaleString('en-IN')
const percent = (n: number, total: number) => !total ? '—' : n && n/total < .001 ? '<0.1%' : +(n*100/total).toFixed(1) + '%'

export function EmploymentMix({ board, basis, peopleHref, children }: {
  board: Board
  basis: 'LEGAL' | 'MIS'
  peopleHref?: PeopleHref
  children: ReactNode
}) {
  const [open,setOpen] = useState(false)
  const [selected,setSelected] = useState<Kind>()
  const [order,setOrder] = useState<'count'|'share'>('count')
  const [search,setSearch] = useState('')
  const { employmentType, headcount } = board.totals
  const entries = (Object.keys(employmentType) as Kind[]).sort((a,b)=>employmentType[b]-employmentType[a])
  const kind = selected ?? entries[0]!
  const count = employmentType[kind]
  const ratio = headcount ? count/headcount : 0
  const companies = board.level === 'COMPANY'
  const unit = companies ? 'Companies' : 'Departments'
  const query = search.trim().toLowerCase()
  // Percentages in the ranking use each row's own workforce, including for small plants.
  const rows = board.slices.map(row => ({
    row, n: row.employmentType[kind],
    share: row.headcount ? row.employmentType[kind]/row.headcount : 0,
    name: companies ? row.name : [row.name,row.place].filter(Boolean).join(' · '),
  })).filter(r=>r.n>0).sort((a,b)=>(order==='share' ? b.share-a.share : 0) || b.n-a.n || a.name.localeCompare(b.name))
  const matches = rows.filter(r=>(r.row.code+' '+r.name).toLowerCase().includes(query))
  const lead = rows[0]
  const tied = lead && rows.filter(r => order==='share' ? r.share===lead.share : r.n===lead.n).length
  const heading = board.company?.name ?? (companies ? 'All companies in your role' : 'Your departments')
  return <section id="employment-mix" className="workforce-detail scroll-mt-24 pt-5">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-3xl font-normal tracking-tight">Employment mix</h2>
        <p className="mt-1 text-xs text-muted-foreground">{heading} · {basis==='MIS'?'Working':'Legal'} placement · {num(headcount)} people</p>
      </div>
      <button className="inline-flex items-center gap-2 rounded-full bg-card px-4 py-2.5 text-xs font-medium" aria-expanded={open} onClick={()=>setOpen(!open)}>
        {open?'Hide full breakdown':'Full workforce breakdown'} <ChevronDown className={cn('size-4',open&&'rotate-180')} />
      </button>
    </div>
    <div className="mix-layout">
      <div className="home-panel min-w-0 p-5">
        <h2 className="mb-3 text-xl">Employment type</h2>
        <div role="group" aria-label="Employment type" className="grid gap-1">
          {entries.map(key=>{
            const Icon = icons[key]
            return <button key={key} className="mix-choice" aria-pressed={key===kind} onClick={()=>{setSelected(key);setSearch('')}}>
              <span><Icon className="size-4" /></span>
              <span>{EMPLOYMENT_TYPE[key]}</span>
              <strong>{num(employmentType[key])}</strong>
            </button>
          })}
        </div>
      </div>
      <div className="home-panel min-w-0 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl">{unit} <InfoTip label="How units are ranked">People ranks units by the selected headcount. Share ranks by the percentage of each unit in this employment type. Only units with matching employees are listed.</InfoTip></h2>
          <SegmentedControl label="Rank employment mix by" options={[{value:'count',label:'People'},{value:'share',label:'Share'}]} value={order} onChange={setOrder} />
        </div>
        <div className="my-2 flex items-center justify-between gap-2">
          <label className="relative flex min-w-0 items-center">
            <Search className="absolute left-3 size-4 text-muted-foreground" />
            <Input className="h-9 w-full rounded-full pl-9 sm:w-52" type="search" aria-label="Search employment mix" placeholder={companies?'Find company':'Department or plant'} value={search} onChange={event=>setSearch(event.target.value)}/>
          </label>
          <span className="shrink-0 text-xs text-muted-foreground">{matches.length} of {rows.length} · {EMPLOYMENT_TYPE[kind]}</span>
        </div>
        <div key={kind+order+heading+query} className="max-h-[13.5rem] overflow-auto">
          {matches.map(({row,n,name,share})=>{
            const href = peopleHref?.(row,{param:'type',value:kind})
            const measure = order==='share' ? share : n/(lead?.n || 1)
            const key = [row.companyId,row.plantId,row.departmentId].join('/')
            const item = <>
              <span className="flex min-w-0 items-center gap-3">
                {companies && <CompanyLogo companyId={row.companyId} code={row.code} className="brand-mark hidden h-10 w-16 sm:grid" />}
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{name}</span>
                <span className="block text-xs text-muted-foreground">{order==='count' ? percent(n,row.headcount)+' of '+num(row.headcount) : num(n)+' of '+num(row.headcount)}</span>
              </span></span>
              <span className="mix-meter"><i className="home-grow" style={{width:measure*100+'%'}} /></span>
              <span className="text-right text-sm tabular-nums">{order==='count' ? num(n) : percent(n,row.headcount)}</span>
              {href ? <ArrowUpRight className="size-4" /> : <span/>}
            </>
            return href ? <Link key={key} title={name} to={href} className="mix-unit">{item}</Link> : <div key={key} title={name} className="mix-unit">{item}</div>
          })}
          {!matches.length && <p className="py-4 text-sm text-muted-foreground">{query?'No matches. Try another name or code.':'No employees of this type in the selected scope.'}</p>}
        </div>
      </div>
      <div className="home-panel home-panel-dark flex min-w-0 flex-col justify-between gap-3 p-5 text-hero-foreground" aria-live="polite">
        <h2 className="text-xl">{EMPLOYMENT_TYPE[kind]}</h2>
        <div className="mix-gauge">
          <svg viewBox="0 0 220 134" aria-hidden>
            {Array.from({length:41},(_,i)=><path key={i} d="M110 4v9" stroke="currentColor" opacity=".45" strokeWidth={i%5===0?2:1} transform={'rotate('+(-100+i*5)+' 110 110)'} />)}
            <path d="M22 125 A89 89 0 1 1 198 125" stroke="currentColor" opacity=".15" strokeWidth="13" fill="none" strokeLinecap="round" />
            <path d="M22 125 A89 89 0 1 1 198 125" stroke="var(--gold)" strokeWidth="13" fill="none" strokeLinecap="round" pathLength="1" strokeDasharray={ratio+' 1'} opacity={count?1:0} />
          </svg>
          <div><strong>{percent(count,headcount)}</strong><p>{num(count)} of {num(headcount)}</p></div>
        </div>
        <div key={kind+order} className="brief-value border-t border-white/15 pt-3 text-sm text-hero-foreground/80 [overflow-wrap:anywhere]">
          {tied > 1 ? <>{tied} {companies ? 'companies' : 'departments'} share the lead at {order==='share' ? percent(lead.n,lead.row.headcount) : num(lead.n)+' each'}.</> : lead ? <><strong className="font-medium text-gold">{lead.name}</strong> {order==='count'
            ? <>accounts for {percent(lead.n,count)} of this category ({num(lead.n)} {lead.n===1?'person':'people'}).</>
            : <>has the highest share at {percent(lead.n,lead.row.headcount)} ({num(lead.n)} of {num(lead.row.headcount)}).</>}</> : 'No recorded employees in this category.'}
        </div>
      </div>
    </div>
    {open && <div className="brief-value mt-4">{children}</div>}
  </section>
}
