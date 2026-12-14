import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, ArrowUpRight } from 'lucide-react'
import { type CandidateRow, fullName, hiringState, hiringStatus } from '@/pages/onboarding/components/labels'
import type { usePayrollRuns } from './usePayrollRuns'
import { formatDate, initialsOf, toDateInput } from '@/lib/utils'
import type { client } from '@/lib/orpc'

export function RunProgress({ payroll, checkMonth }: { checkMonth:Date, payroll: ReturnType<typeof usePayrollRuns> }) {
  const [pendingOnly,filter] = useState(false)
  const runs = payroll.ofLatest
  const pending = runs.filter(r=>!r.computedAt)
  const rows = pendingOnly ? pending : [...pending,...runs.filter(r=>r.computedAt)]
  const done = runs.length-pending.length
  return <>
    <section className="sw-dark">
      <h2>Payroll calculation</h2>
      <p>{payroll.latest?.toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'}) ?? 'Regular monthly runs'}</p>
      <div className="sw-progress">
        <div className="sw-ring">
          <svg viewBox="0 0 120 120" aria-hidden>
            <circle cx="60" cy="60" r="52" fill="none" stroke="#ffffff25" strokeWidth="10"/>
            <circle cx="60" cy="60" r="52" pathLength="100" fill="none" stroke="var(--gold)" strokeWidth="10" strokeDasharray={(runs.length?100*done/runs.length:0)+' 100'}/>
          </svg>
          <strong>{runs.length ? Math.round(100*done/runs.length)+'%' : '—'}</strong>
        </div>
        <div><b>{done} of {runs.length}</b><p>Runs calculated</p>
          <b>{runs.reduce((n,r)=>n+r.people,0).toLocaleString('en-IN')}</b><p>People in runs</p></div>
      </div>
      <Link to={'/manage/payroll/readiness?month='+toDateInput(checkMonth).slice(0,7)}>Check readiness <ArrowRight/></Link>
    </section>
    <section className="sw-list">
      <h2>Company runs</h2>
      <div className="sw-filters">{['All runs','Pending'].map((label,i)=><button key={label} aria-pressed={pendingOnly===!!i} onClick={()=>filter(!!i)}>{label} {i?pending.length:runs.length}</button>)}</div>
      <div className="sw-scroll">
        {rows.map(r=><Link key={r.id} to={'/manage/payroll/'+r.id}><span>{r.company.name}<small>{r.people.toLocaleString('en-IN')} people</small></span><em>{r.computedAt?'Calculated':'Pending'}</em><ArrowUpRight/></Link>)}
        {!rows.length && <p>{runs.length?'All visible runs calculated.':'No monthly runs within your access.'}</p>}
      </div>
      <Link to="/manage/payroll">Payroll history <ArrowRight/></Link>
    </section>
  </>
}

export function HiringWork({ candidates }: { candidates: CandidateRow[] }) {
  const steps = [['attention','Needs review'],['review','Awaiting approval'],['ready','Approved']] as const
  const [selected, select] = useState<typeof steps[number][0]>()
  const buckets = steps.map(([key,label])=>({key,label,rows:candidates.filter(c=>hiringState(c)===key)}))
  const active = buckets.find(b=>b.key===selected) ?? buckets.find(b=>b.rows.length) ?? buckets[0]!
  const total = buckets.reduce((n,b)=>n+b.rows.length,0)
  return <>
    <section className="sw-dark">
      <h2>Hiring approvals</h2>
      <p>Drafts and accepted LOIs</p>
      <div className="sw-stages">
        {buckets.map(({key,label,rows})=><button key={key} onClick={()=>select(key)} aria-pressed={active.key===key}>
          {label}<b>{rows.length}</b><span><i style={{width:(total?100*rows.length/total:0)+'%'}}/></span>
        </button>)}
      </div>
      <Link to="/manage/onboarding">All candidates <ArrowRight/></Link>
    </section>
    <section className="sw-list">
      <h2>{active.label} · {active.rows.length}</h2>
      <div className="sw-scroll">
        {active.rows.map(c=><Link key={c.id} to={'/manage/onboarding/'+c.id}><i>{initialsOf(fullName(c))}</i>
          <span>{fullName(c)}<small>{c.designation.name} · {hiringStatus(c)}</small></span><ArrowUpRight/></Link>)}
        {!active.rows.length && <p>No candidates at this stage.</p>}
      </div>
      <Link to={'/manage/onboarding?approval='+active.key}>View filtered list <ArrowRight/></Link>
    </section>
  </>
}

type Joining = Awaited<ReturnType<typeof client.joiningTasks.list>>
export function RecordsWork({tasks,headcount}:{tasks:Joining,headcount?:number}) {
  const [search,setSearch]=useState('')
  const rows=[...tasks.items].filter(t=>(t.employee.name+' '+t.name).toLowerCase().includes(search.trim().toLowerCase())).sort((a,b)=>a.dueDate.getTime()-b.dueDate.getTime())
  return <>
    <section className="sw-dark">
      <h2>Employee records</h2>
      <div className="sw-records">
        <strong>{headcount?.toLocaleString('en-IN') ?? '—'}</strong>
        <p>People within your access</p>
        <div>{tasks.teams.reduce((n,t)=>n+t.open,0)} assigned joining tasks</div>
      </div>
      <Link to="/manage/employees?view=records">Find an employee <ArrowRight/></Link>
    </section>
    <section className="sw-list">
      <h2>My joining deadlines</h2>
      <input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find an employee or task" aria-label="Filter joining deadlines"/>
      <div className="sw-scroll">
        {rows.map(t=><Link key={t.id} to="/manage/joining-tasks?tab=mine" state={{joiningEmployee:t.employee.employeeCode}}><span>{t.employee.name}<small>{t.name}</small></span><em>{t.overdue?'Overdue · ':''}{formatDate(t.dueDate)}</em></Link>)}
        {!rows.length && <p>{search?'No matching tasks.':'No open joining tasks.'}</p>}
      </div>
      <Link to="/manage/joining-tasks?tab=mine">Joining checklist <ArrowRight/></Link>
    </section>
  </>
}
