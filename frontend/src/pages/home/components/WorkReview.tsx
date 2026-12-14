import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { InfoTip } from '@/components/InfoTip'
import { FormError } from '@/components/FormError'
import { SegmentedControl } from '@/components/SegmentedControl'
import { ReviewSkeleton } from '@/components/skeletons/home/ExecutiveOverviewSkeleton'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { toDateInput } from '@/lib/utils'
import { hiringState } from '@/pages/onboarding/components/labels'
import { GAP_LABELS, type ReadinessGap } from '@/pages/payroll/components/readiness-labels'
import { CornerLink } from './HomeParts'

type Area = 'Brief' | 'Attendance' | 'Hiring' | 'Payroll'
const fmt = (n: number) => n.toLocaleString('en-IN')

export function WorkReview({ date, children }: { date: Date; children: ReactNode }) {
  const { can, me } = useAccess()
  const [selected,setSelected] = useState<Area>()
  const options: {value: Area; label: string}[] = [{ value: 'Brief', label: 'Brief' }]
  if (can('ATTENDANCE') || me?.hodPosts) options.push({ value: 'Attendance', label: 'Attendance' })
  if (can('ONBOARDING')) options.push({ value: 'Hiring', label: 'Hiring' })
  if (can('PAYROLL')) options.push({ value: 'Payroll', label: 'Payroll' })
  const area = options.find(o => o.value === selected)?.value ?? options[0]?.value
  if (!area) return null
  return <section className="min-w-0" aria-label="Operational review">
    {options.length > 1 ? <SegmentedControl label="Operational area" className="work-tabs" options={options} value={area} onChange={setSelected} /> : null}
    <div key={area} className="brief-value mt-3">
      {area === 'Brief' ? children : area === 'Attendance' ? <Today date={date} all={can('ATTENDANCE')} /> : area === 'Hiring' ? <Hiring /> : <Readiness date={date} />}
    </div>
  </section>
}

function Line({ to, label, count }: { to: string; label: string; count: number }) {
  return <Link className="flex min-h-10 items-center gap-3 border-t border-border/60 text-sm hover:underline" to={to}>
    <span className="flex-1">{label}</span><span className="font-medium tabular-nums">{fmt(count)}</span><ArrowUpRight className="size-4 text-muted-foreground" />
  </Link>
}

function Today({ date, all }: { date: Date; all: boolean }) {
  const { can } = useAccess()
  const scope = all ? 'ALL' : 'DEPARTMENT'
  const url = '/manage/team-attendance?view=' + (all ? 'all' : 'department')
  const query = useQuery({ ...orpc.attendance.days.board.queryOptions({ input: { scope, date, page: 1, pageSize: 1 } }), refetchInterval: 120_000 })
  if (query.isError) return <FormError error={query.error} />
  if (query.isPending) return <ReviewSkeleton label="Loading attendance" />
  const s = query.data.summary
  return <>
    <div className="flex items-center justify-between">
      <div><p className="text-xs text-muted-foreground">Today · {all ? 'Attendance roster' : 'My department'} <InfoTip label="Who is on the roster">Attendance uses employment dates and your attendance access. Workforce counts active and on-notice employees. Missing leaving dates can affect the roster.</InfoTip></p>
        <p className="text-3xl font-light tabular-nums">{fmt(s.in)} <span className="text-base text-muted-foreground">of {fmt(s.total)}</span></p></div>
      <CornerLink to={url} label="Open attendance" />
    </div>
    <div className="my-3 h-2 overflow-hidden rounded-full bg-foreground/10"><div className="home-grow h-full rounded-full bg-gold" style={{ width: (s.total ? 100*s.in/s.total : 0) + '%' }} /></div>
    {s.total > 0 && !s.in && <p className="mb-2 text-xs text-warning-ink">No check-ins recorded. {can('ATTENDANCE_SETUP') ? <Link className="underline" to="/manage/attendance-setup?part=punches">Review punch imports</Link> : 'Verify punches before marking absences.'}</p>}
    <Line to={url + '&state=NOT_IN'} label="Not in yet" count={s.notIn} />
    <Line to={url + '&state=MISSED_PUNCH'} label="Missed punch" count={s.missedPunch} />
    <Line to={url + '&state=LATE'} label="Late arrivals" count={s.late} />
    <Line to={url + '&state=ABSENT'} label="Marked absent" count={s.absent} />
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
      <Link to={url + '&state=LEAVE'}>{fmt(s.leave)} on leave</Link>
      <Link to={url + '&state=ON_DUTY'}>{fmt(s.onDuty)} on duty</Link>
      <Link to={url + '&state=OFF'}>{fmt(s.off)} off</Link>
    </div>
  </>
}

function Hiring() {
  const candidates = useQuery(orpc.candidates.list.queryOptions())
  const positions = useQuery(orpc.candidates.approvedPositions.list.queryOptions({ input: { includeClosed: false } }))
  if (candidates.error || positions.error) return <FormError error={candidates.error ?? positions.error} />
  if (!candidates.data || !positions.data) return <ReviewSkeleton label="Loading hiring" />
  const rows = candidates.data
  const url = '/manage/onboarding'
  const available = positions.data.reduce((sum,p) => sum + p.available,0)
  const reserved = positions.data.reduce((sum,p) => sum + p.reserved,0)
  return <>
    <div className="mb-2 flex items-center justify-between">
      <p className="text-sm"><span className="mr-2 text-3xl font-light">{fmt(rows.length)}</span>candidate records</p>
      <CornerLink to={url} label="Open onboarding" />
    </div>
    {([['attention','Needs HR attention'],['review','In approval'],['ready','Approved hiring terms']] as const).map(([key,label]) =>
      <Line key={key} to={url + '?approval=' + key} label={label} count={rows.filter(r=>hiringState(r) === key).length} />)}
    <Line to={url + '?stage=prejoining'} label="Accepted · awaiting joining" count={rows.filter(r=>r.status === 'ACCEPTED').length} />
    <Link to="/manage/approved-vacancies" className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-surface-2 px-3 py-2 text-xs">
      {positions.data.length ? fmt(available) + ' openings available · ' + fmt(reserved) + ' reserved' : 'No open approved vacancy records'}<ArrowUpRight className="size-4" />
    </Link>
  </>
}

export function Readiness({ date, compact }: { date: Date; compact?: boolean }) {
  const payMonth = new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),1))
  const query = useQuery(orpc.payroll.readiness.get.queryOptions({ input: { payMonth, page: 1, pageSize: 1 } }))
  if (query.isError) return <FormError error={query.error} />
  if (query.isPending) return <ReviewSkeleton label="Loading payroll readiness" />
  const data = query.data
  const url = '/manage/payroll/readiness?month=' + toDateInput(payMonth).slice(0,7)
  const issues = data.checklist.filter(c => c.standing !== 'READY')
  const gaps = (Object.keys(GAP_LABELS) as ReadinessGap[]).filter(k => data.counts[k] !== null).sort((a,b)=>(data.counts[b] ?? 0)-(data.counts[a] ?? 0))
  return <>
    <div className="mb-3 flex items-center justify-between gap-2"><div>
      <p className="text-xs text-muted-foreground">{payMonth.toLocaleDateString('en-IN',{ month: 'long', year: 'numeric', timeZone:'UTC' })} · Payroll readiness</p>
      {data.canAuditEmployees ? <p className="text-sm"><span className="text-3xl font-light">{fmt(data.employeesWithGaps)}</span> of {fmt(data.totalChecked)} staff with gaps</p> : <p className="text-sm">Configuration checks only</p>}
    </div><CornerLink to={url} label="Open payroll readiness" /></div>
    <Line to={url} label="Setup checks to review" count={issues.length} />
    {data.canAuditEmployees && gaps.filter(k=>!compact || (data.counts[k] ?? 0)>0).slice(0,compact?2:4).map(k => <Line key={k} to={url + '&gap=' + k} label={GAP_LABELS[k]} count={data.counts[k]!} />)}
    {issues[0] && <Link to={url} className="mt-3 block text-xs text-warning-ink">{issues[0].title} · {issues[0].standing === 'MISSING' ? 'Missing' : 'Incomplete'}</Link>}
  </>
}
