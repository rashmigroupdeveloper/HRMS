import { useQuery } from '@tanstack/react-query'
import { Activity, ArrowUpRight, BedDouble, Coffee, Fingerprint, KeyRound, Users, type LucideIcon } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
import { FormError } from '@/components/FormError'
import { Skeleton } from '@/components/ui/skeleton'
import { orpc, type client } from '@/lib/orpc'
import { formatDate, formatMoney } from '@/lib/utils'
import { useAccess } from '@/hooks/useAccess'
import { addDays } from './home-labels'
import { RoleLandscape } from './RoleLandscape'
import './role-workspaces.css'

type Metric = [string, number | string | undefined, string]
type Summary = Awaited<ReturnType<typeof client.attendance.days.board>>['summary']
const count = (n?: number | string) => n?.toLocaleString('en-IN') ?? '—'

function Rows({ title, rows, loading }: { title: string; rows: Metric[]; loading?: boolean }) {
  return <section className="rw-rows">
    <h2>{title}</h2>
    {rows.map(([label, value, to]) => <Link key={label} to={to}>
      <span>{label}</span>{loading ? <Skeleton className="h-5 w-12"/> : <strong>{count(value)}</strong>}<ArrowUpRight aria-hidden/>
    </Link>)}
  </section>
}

function Feature({ icon: Icon, title, value, label, to, action, loading, scene, percentage }: {
  icon: LucideIcon; title: string; value?: number; label: string; to: string; action: string
  loading?: boolean; scene: 'city' | 'coast' | 'river' | 'hills' | 'wind'; percentage?: number
}) {
  return <section className="rw-feature">
    <div aria-hidden className="rw-scene"><RoleLandscape scene={scene}/></div>
    <h2><Icon aria-hidden/>{title}</h2>
    <div className="rw-figure">
      {loading ? <Skeleton className="h-12 w-24 bg-white/20"/> : <strong>{count(value)}</strong>}
      <span>{label}</span>
    </div>
    {percentage !== undefined && <div className="rw-meter" aria-hidden><i style={{width: percentage+'%'}}/></div>}
    <Link to={to}>{action}<ArrowUpRight aria-hidden/></Link>
  </section>
}

export function Coverage({ summary: s, title, to, loading, approvals, overdue, attendance = false }: {
  summary?: Summary; title: string; to: string; loading: boolean; approvals?: number; overdue?: number; attendance?: boolean
}) {
  const exceptions: Metric[] = [
    ['Missed punches', s?.missedPunch, to+'&state=MISSED_PUNCH'],
    ['Absent', s?.absent, to+'&state=ABSENT'],
    ['Late arrivals', s?.late, to+'&state=LATE'],
  ]
  const coverage: Metric[] = [
    ['On leave', s?.leave, to+'&state=LEAVE'], ['On duty', s?.onDuty, to+'&state=ON_DUTY'],
    ['Not in yet', s?.notIn, to+'&state=NOT_IN'],
  ]
  const inbox = '/ess/approvals'
  return <div className="rw-grid">
    <Feature icon={attendance ? Fingerprint : Users} title={title} value={s?.atWork} loading={loading}
      label={s ? 'At work now · '+count(s.total)+' people' : 'At work now'} to={to} action="View attendance"
      scene={attendance ? 'city' : title === 'Full team' ? 'coast' : 'river'}
      percentage={s?.total ? 100*s.atWork/s.total : undefined}/>
    <Rows title={attendance ? 'Today’s exceptions' : 'Coverage today'} rows={attendance ? exceptions : coverage} loading={loading}/>
    <Rows title={attendance ? 'Coverage today' : 'Needs attention'} loading={loading} rows={attendance ? coverage : [
      ...exceptions.slice(0,2), ['My approvals', approvals, inbox], ...(overdue ? [['Overdue approvals', overdue, inbox] as Metric] : []),
    ]}/>
  </div>
}

export function LeaveOutlook({ department, date }: { department: boolean; date: Date }) {
  const scope = department ? 'DEPARTMENT' : 'DIRECT'
  const leave = useQuery(orpc.leave.applications.list.queryOptions({ input: { scope, from:date, to:addDays(date,6) } }))
  const days = Array.from({length:7}, (_, index) => {
    const day = addDays(date,index)
    const approved = new Set<string>()
    const pending = new Set<string>()
    for (const row of leave.data ?? []) {
      if (row.fromDate > day || row.toDate < day) continue
      if (row.status === 'APPROVED') approved.add(row.employee.employeeCode)
      if (row.status === 'PENDING') pending.add(row.employee.employeeCode)
    }
    for (const code of approved) pending.delete(code)
    return {day,approved:approved.size,pending:pending.size}
  })
  return <section className="rw-week">
    <div><Link to={'/ess/team-leave?view='+(department?'department':'team')}>{department ? 'Leave' : 'Direct reports’ leave'} · next 7 days <ArrowUpRight aria-hidden/></Link>
      <p>Approved <span>+ waiting</span></p></div>
    <FormError error={leave.error}/>
    {!leave.isError && <div className="rw-days">{days.map(({day,approved,pending},i)=>
      <div key={i} aria-label={formatDate(day)+', '+approved+' approved, '+pending+' waiting'}>
        <span>{i ? day.toLocaleDateString('en-IN',{weekday:'short',timeZone:'UTC'}) : 'Today'}</span>
        {leave.isPending ? <Skeleton className="h-5 w-6"/> : <b>{approved}{pending>0 && <small> +{pending}</small>}</b>}
      </div>)}</div>}
  </section>
}

export function Services({ date, meals, stays }: { date: Date; meals: boolean; stays: boolean }) {
  // Match the canteen register's initial period. Draft accommodation charges can span checkout months.
  const from = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth()-1, 26))
  const canteen = useQuery({...orpc.canteen.list.queryOptions({input:{from,to:date,status:'ALL',page:1}}),enabled:meals})
  const guest = useQuery({...orpc.guestHouses.list.queryOptions({input:{status:'DRAFT',page:1}}),enabled:stays})
  const c = canteen.data?.summary
  const g = guest.data
  const { can } = useAccess()
  const departments = [...(canteen.data?.departments ?? [])].sort((a,b)=>b.quantity-a.quantity).slice(0,5)
  const food = '/manage/canteen'
  const rooms = '/manage/guest-house'
  const drafts = rooms+'?status=DRAFT'
  return <>
    <div className="rw-grid" data-pair={!meals || !stays}>
      {meals ? <Feature title="Canteen" icon={Coffee} value={c?.quantity} label={'Portions · '+formatDate(from)+' – '+formatDate(date)}
        scene="hills" to={c?.review ? food+'?status=REVIEW' : food} action={c?.review ? 'Review bookings' : 'Open canteen'} loading={canteen.isPending}/>
        : <Feature title="Guest house" icon={BedDouble} value={g?.total} label="Draft charges · all dates" scene="river" to={drafts} action="Review drafts" loading={guest.isPending}/>}
      {meals && <Rows title="Meal bookings" loading={canteen.isPending} rows={[
        ['Bookings', c?.bookings, food], ['Needs review', c?.review, food+'?status=REVIEW'],
        ['Estimated charges', c && formatMoney(c.amount,'INR'), food],
      ]}/>}
      {stays && <Rows title="Guest house" loading={guest.isPending} rows={[
        ['Drafts · all dates', g?.total, drafts], ['Draft amount', g && formatMoney(g.totalAmount,'INR'), drafts],
        ['All charges', 'Open', rooms],
      ]}/>}
    </div>
    <FormError error={canteen.error ?? guest.error}/>
    {meals && !!c?.unknownCosts && <p className="mt-3 text-sm">{count(c.unknownCosts)} bookings with unknown costs excluded from the estimate.</p>}
    <div className="rw-actions">
      {meals && can('CANTEEN','WRITE') && <Link to={food+'?open=import'}>Import meal usage <ArrowUpRight/></Link>}
      {meals && <Link to={food+'?open=history'}>Import history <ArrowUpRight/></Link>}
      {stays && can('GUEST_HOUSE','WRITE') && <Link to={rooms+'?open=import'}>Import guest bookings <ArrowUpRight/></Link>}
      {stays && <Link to={rooms+'?status=RELEASED'}>Released charges <ArrowUpRight/></Link>}
    </div>
    {meals && departments.length>0 && <section className="rw-usage">
      <h2>Most portions by department</h2>
      {departments.map(d=><Link key={d.id} to={food+'?department='+d.id}>
        <span>{d.name}</span><i aria-hidden><b style={{width:100*d.quantity/Math.max(1,departments[0]!.quantity)+'%'}}/></i>
        <strong>{count(d.quantity)}</strong><ArrowUpRight aria-hidden/>
      </Link>)}
    </section>}
  </>
}

export function AccessWork({ history, rules }: { history: boolean; rules: boolean }) {
  const navigate = useNavigate()
  const accounts = useQuery({...orpc.accounts.list.queryOptions(), gcTime:0, select: rows => ({
    total: rows.length, locked: rows.filter(r=>r.lockedUntil).length, disabled: rows.filter(r=>r.disabled).length,
    temporary: rows.filter(r=>r.mustChangePassword).length,
  })})
  const roles = useQuery(orpc.accounts.roles.list.queryOptions())
  const a = accounts.data
  const people = '/manage/access?tab=people'
  return <>
    <div className="rw-grid">
      <Feature icon={KeyRound} title="Login access" scene="wind" value={a?.total} label="Employees with a login" loading={accounts.isPending}
        to={a?.locked ? people+'&filter=locked' : people} action={a?.locked ? 'Review locked logins' : 'Manage logins'}/>
      <Rows title="Account review" loading={accounts.isPending} rows={[
        ['Locked', a?.locked, people+'&filter=locked'], ['Temporary password', a?.temporary, people+'&filter=temporary'],
        ['Disabled', a?.disabled, people+'&filter=disabled'],
      ]}/>
      <Rows title="Permissions" rows={[
        ['Roles', roles.data?.roles.length, '/manage/access'], ['Active sessions', 'View', '/manage/access?tab=sessions'],
        ...(rules ? [['Approval rules','Open','/manage/approval-chains'] as Metric] : []),
        ...(history ? [['Change history','Open','/manage/change-history'] as Metric] : []),
      ]}/>
    </div>
    <FormError error={accounts.error ?? roles.error}/>
    <form className="rw-search" action="/manage/access" onSubmit={event=>{
      event.preventDefault()
      const term = String(new FormData(event.currentTarget).get('q') ?? '').trim()
      navigate(people+'&q='+encodeURIComponent(term))
    }}>
      <input name="q" type="search" required aria-label="Find a login" placeholder="Employee name or code"/>
      <button type="submit">Find login <ArrowUpRight aria-hidden/></button>
    </form>
  </>
}

export function SystemStatus() {
  const overview = useQuery({...orpc.masterControl.overview.queryOptions(),retry:false,gcTime:0,refetchInterval:60000})
  const d = overview.data
  const base = '/manage/master-control'
  return <>
    <nav className="rw-status" aria-label="System checks">
      <Link to={base}><Activity aria-hidden/>System checks<ArrowUpRight aria-hidden/></Link>
      {overview.isPending ? <Skeleton className="h-9 flex-1"/> : d && <>
        <Link to={base+'?view=Job+explorer&status=FAILED'}>Failed jobs · 24h <b>{d.jobs.failed}</b></Link>
        <Link to={base+'?view=Mail+queue'}>Mail queue <b>{d.mail.pending} waiting · {d.mail.failed} failed</b></Link>
        <Link to={base}>Worker activity <b>{d.worker.recent ? 'Recent' : 'Check'}</b></Link>
        <Link to={base}>Storage <b>{d.storage.available ? 'Available' : 'Check'}</b></Link>
      </>}
    </nav>
    <FormError error={overview.error}/>
  </>
}
