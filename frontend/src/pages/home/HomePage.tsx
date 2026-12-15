import { TeamBrief } from './components/TeamBrief'
import { useQuery } from '@tanstack/react-query'
import { CalendarCheck, CircleAlert, Fingerprint, FolderOpen, IdCard, Inbox, Palmtree, ShieldCheck, UserRound, Users, Wallet } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { SegmentedControl } from '@/components/SegmentedControl'
import { FormError } from '@/components/FormError'
import { HomeMeSkeleton, HomeTodaySkeleton, HomeWeekSkeleton } from '@/components/skeletons/home/HomeWidgetsSkeleton'
import { Skeleton } from '@/components/ui/skeleton'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { cn, toDateInput, todayDay } from '@/lib/utils'
import { SELF_SERVICE_NAME } from '@/lib/active-role'
import { HomeCalendar } from './components/HomeCalendar'
import { HomeAnnouncements } from './components/HomeAnnouncements'
import { HomeAttendance } from './components/HomeAttendance'
import { HomeAwayWeek } from './components/HomeAwayWeek'
import { HomeHolidays } from './components/HomeHolidays'
import { HomeLeave } from './components/HomeLeave'
import { HomeMe } from './components/HomeMe'
import { HomeMonthStrip } from './components/HomeMonthStrip'
import { AllClear, CardTitle, CornerLink, type Headline, HeadlineStats, TILE } from './components/HomeParts'
import { HomeDecisions, HomeMyRequests } from './components/HomeRequests'
import { HomeToday } from './components/HomeToday'
import { HomeToFix } from './components/HomeToFix'
import { HomeWeek } from './components/HomeWeek'
import { greeting } from './components/greeting'
import { weekOf } from './components/home-labels'
import { QuickLink, type Shortcut } from './components/QuickLink'
import { useMyDays } from './components/useMyDays'
import { useToFix } from './components/useToFix'
import { useHomeHolidays } from './components/useHomeHolidays'

// Keep the personal row independent of team size and pending work.
export function HomePage() {
  const { me, ready } = useAccess()
  const [now] = useState(() => new Date())
  const [date] = useState(todayDay)
  const holidays = useHomeHolidays(date)
  const profile = useQuery({ ...orpc.employees.getByCode.queryOptions({ input: { employeeCode: me?.employeeCode ?? '' } }), enabled: !!me })
  const overview = useQuery(orpc.attendance.overview.queryOptions())
  // Start the decision reader alongside overview: choosing a layout must not create a second loading sequence.
  const toDecide = useQuery({ ...orpc.approvals.listToDecide.queryOptions(), enabled: ready })
  const requests = useQuery({ ...orpc.approvals.listMine.queryOptions(), enabled: ready })
  // the announcements showing to me (2026-12-16) - a tile only while one is showing
  const announcements = useQuery(orpc.announcements.mine.queryOptions())
  const o = overview.data
  // what this browser showed last, so the loading state draws the tiles that will load - a per-browser convenience
  // only; the answers always come from the readers (2026-11-27)
  const [remembered] = useState(readRemembered)
  const hasPeople = o ? o.directReports > 0 : overview.isPending && remembered.team
  const [params, setParams] = useSearchParams()
  const canViewTeam = hasPeople || !!o?.departmentSize
  const teamView = canViewTeam && params.get('home') === 'team'
  const fix = useToFix(o)
  const my = useMyDays(o)
  const [selected, choose] = useState(() => toDateInput(date))
  const week = weekOf(date)
  // the direct reports' leave this week - the same query "Away this week" reads
  const away = useQuery({ ...orpc.leave.applications.list.queryOptions({ input: { scope: 'DIRECT', from: week[0]!, to: week[6]! } }), enabled: !!o && hasPeople })
  const decisionsWaiting = toDecide.data ? toDecide.data.length > 0 : remembered.decisions
  const fixWaiting = !overview.isError && (!fix.pending ? !!fix.error || fix.days.length > 0 : remembered.fix)
  const someoneAway = away.data ? away.data.length > 0 : remembered.away
  const anyRequests = requests.data ? requests.data.length > 0 : remembered.requests
  const anyAnnouncements = announcements.data ? announcements.data.showing.length > 0 : remembered.announcements
  useEffect(() => {
    if (o && toDecide.data && requests.data && announcements.data && !fix.pending && (!(o.directReports > 0) || away.data)) {
      remember({ team: o.directReports > 0, decisions: toDecide.data.length > 0, fix: fix.days.length > 0, away: (away.data?.length ?? 0) > 0, requests: requests.data.length > 0, announcements: announcements.data.showing.length > 0 })
    }
  }, [o, toDecide.data, requests.data, announcements.data, fix.pending, fix.days.length, away.data])
  // The personal view always reports the employee’s own numbers.
  const board = useQuery({ ...orpc.attendance.days.board.queryOptions({ input: { scope: hasPeople ? 'TEAM' : 'DEPARTMENT', date, page: 1, pageSize: 1 } }), enabled: !!o && teamView, refetchInterval: 120_000 })
  const balances = useQuery({ ...orpc.leave.balances.get.queryOptions(), enabled: ready && !teamView })
  const attendanceUrl = '/ess/team-attendance?view=' + (hasPeople ? 'team' : 'department')
  const headlines: { icon: Headline['icon']; label: string; value: number | null; to: string }[] = teamView
    ? [
        { icon: Users, label: hasPeople ? 'Full team' : 'Department', value: board.data?.summary.total ?? null, to: attendanceUrl },
        { icon: Fingerprint, label: hasPeople ? 'Team punched in' : 'Punched in today', value: board.data?.summary.in ?? null, to: attendanceUrl + '&state=IN' },
        { icon: Inbox, label: 'Decisions waiting', value: toDecide.data?.length ?? null, to: '/ess/approvals' },
      ]
    : [
        { icon: Palmtree, label: 'Leave days left', value: balances.data ? balances.data.balances.reduce((n, b) => n + (b.available ?? 0), 0) : null, to: '/ess/leave' },
        { icon: CircleAlert, label: 'Days to fix', value: fix.pending || fix.error ? null : fix.days.length, to: '/ess/attendance' },
        { icon: CalendarCheck, label: 'Present this month', value: my.month && !my.pending ? my.month.totals.present : null, to: '/ess/attendance' },
      ]
  const loadingHeadlines = overview.isPending || (teamView ? board.isLoading || toDecide.isLoading : !overview.isError && (fix.pending || balances.isLoading))
  const tiles: { key: string; span: 1 | 2; node: ReactNode }[] = [
    { key: 'me', span: 1 as const, node: me && !profile.isPending ? <HomeMe name={me.name} employeeCode={me.employeeCode} job={[profile.data?.designation?.name, profile.data?.department?.name].filter(Boolean).join(' · ')} joined={profile.data?.dateOfJoining ?? null} /> : <HomeMeSkeleton /> },
    ...(!overview.isError ? [
      { key: 'today', span: 1 as const, node: o ? <HomeToday overview={o} /> : <HomeTodaySkeleton /> },
      { key: 'week', span: 1 as const, node: o ? <HomeWeek overview={o} selected={selected} choose={choose} /> : <HomeWeekSkeleton /> },
    ] : []),
    { key: 'leave', span: 1, node: <HomeLeave /> },
    ...(anyAnnouncements || announcements.isError ? [{ key: 'announcements', span: 2 as const, node: <HomeAnnouncements showing={announcements.data?.showing} pending={announcements.isPending} error={announcements.error} /> }] : []),
    ...(decisionsWaiting || toDecide.isError ? [{ key: 'decisions', span: 2 as const, node: <HomeDecisions light /> }] : []),
    ...(!overview.isError && !my.error && (my.pending || my.month?.days.length) ? [{
      key: 'calendar', span: 2 as const,
      node: <HomeCalendar days={my.month?.days} selectedDay={my.days.find(d => toDateInput(d.date) === selected)} today={o?.today.date ?? date} selected={selected} choose={choose} />,
    }] : []),
    ...(fixWaiting ? [{ key: 'fix', span: 1 as const, node: <HomeToFix overview={o} dark /> }] : []),
    ...(holidays.pending || holidays.error || holidays.coming.length > 0 ? [{ key: 'holidays', span: 1 as const, node: <HomeHolidays holidays={holidays} /> }] : []),
    ...(anyRequests ? [{ key: 'requests', span: 1 as const, node: <HomeMyRequests dark={!fixWaiting} /> }] : []),
  ]
  // the details tile completes the last row (four columns wide, two from md), so the grid ends square
  const used = tiles.reduce((n, t) => n + t.span, 0)
  const detailsSpan = (4 - (used % 4)) as 1 | 2 | 3 | 4
  const detailsSpanMd = used % 2 === 0 ? 2 : 1
  // what needs nothing: a check in the calm line instead of a tile
  const clear = [
    ...(!holidays.pending && !holidays.error && holidays.coming.length === 0 ? [{ label: holidays.noList ? 'No holiday list assigned yet' : 'No upcoming holidays', to: '/ess/holidays' }] : []),
    ...(!overview.isError && !fix.error && !fix.pending && !fixWaiting ? [{ label: 'Every working day of the last 30 in order', to: '/ess/attendance' }] : []),
    ...(requests.data && !anyRequests ? [{ label: 'No requests raised', to: '/ess/approvals?tab=mine' }] : []),
  ]
  return <div className="home-dashboard ess-home space-y-4">
    {/* one compact band (the user, 2026-11-27: the header took too much space): greeting and numbers on one row, the
        attendance month as a thin bar under them */}
    <header className="home-arrive ess-heading">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' })} · {SELF_SERVICE_NAME}</p>
          <div className="ess-welcome">
            <h1 className="page-title">{greeting(now)}{me ? `, ${me.name.split(' ')[0]}` : ''}</h1>
            {canViewTeam && <SegmentedControl label="Home view" tone="hero" className="ess-mode"
              options={[{ value: 'me', label: 'My day' }, { value: 'team', label: hasPeople ? 'My team' : 'Department' }]}
              value={teamView ? 'team' : 'me'}
              onChange={value => {
                const next = new URLSearchParams(params)
                if (value === 'team') next.set('home', 'team')
                else next.delete('home')
                setParams(next, { replace: true, preventScrollReset: true })
              }} />}
          </div>
        </div>
        <HeadlineStats stats={headlines.map((h) => ({ ...h, value: h.value ?? '—' }))} loading={loadingHeadlines} />
      </div>
      {!overview.isError && <HomeMonthStrip overview={o} />}
    </header>
    {teamView ? <div className="space-y-3">
      {o && <TeamBrief department={o.departmentSize > 0} direct={hasPeople} />}
      <div className="ess-grid grid gap-3 md:grid-cols-2">
        {(decisionsWaiting || toDecide.isError) && <div className="md:col-span-2"><HomeDecisions light /></div>}
        {o && hasPeople && <div className={cn(!someoneAway && 'ess-direct md:col-span-2')}><HomeAttendance overview={o} date={date} dark direct /></div>}
        {o && hasPeople && someoneAway && <div><HomeAwayWeek directReports={o.directReports} /></div>}
      </div>
    </div> : <>
      {decisionsWaiting && !!toDecide.data?.length && <Link className="ess-pending" to="/ess/approvals"><Inbox aria-hidden className="size-4" />{toDecide.data.length} awaiting your decision{toDecide.data.some(r => r.step?.late) && ' · Overdue'}<span>Review →</span></Link>}
      {overview.isError && <section className="home-panel p-4"><h2 className="text-lg font-light">Attendance</h2><FormError error={overview.error} /><Link to="/ess/attendance" className="flex min-h-9 items-center text-sm underline underline-offset-4">Open attendance to retry</Link></section>}
      <div className="ess-grid grid min-w-0 grid-flow-row-dense gap-3 md:grid-cols-2 xl:grid-cols-4">
        {tiles.map((t) => <div key={t.key} data-tile={t.key} className={cn('home-tile min-w-0', t.span === 2 && 'md:col-span-2')}>{t.node}</div>)}
        <div data-tile="details" className={cn('min-w-0', detailsSpan < 4 && 'home-tile', MD_SPAN[detailsSpanMd], XL_SPAN[detailsSpan])}>
          <PersonalLinks span={detailsSpan} hasSalary={!!profile.data?.salary} loading={profile.isPending} />
        </div>
      </div>
      <AllClear items={clear} />
    </>}
  </div>
}

// (literal class names, so the stylesheet keeps them)
const MD_SPAN: Record<1 | 2, string> = { 1: 'md:col-span-1', 2: 'md:col-span-2' }
const XL_SPAN: Record<1 | 2 | 3 | 4, string> = { 1: 'xl:col-span-1', 2: 'xl:col-span-2', 3: 'xl:col-span-3', 4: 'xl:col-span-4' }
const LINK_COLUMNS: Record<1 | 2 | 3 | 4, string> = { 1: 'grid-cols-2', 2: 'grid-cols-2 sm:grid-cols-3', 3: 'grid-cols-2 sm:grid-cols-3', 4: 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 xl:has-[a:nth-child(7)]:grid-cols-7' }

function PersonalLinks({ hasSalary, loading, span }: { hasSalary: boolean; loading: boolean; span: 1 | 2 | 3 | 4 }) {
  const links: Shortcut[] = [{ to: '/ess/pay-career?view=payslips', icon: Wallet, title: 'Payslips', text: 'View and download monthly pay slips' }, { to: '/ess/me?tab=personal', icon: UserRound, title: 'Personal details', text: 'Family & contacts' }, { to: '/ess/me?tab=ids', icon: IdCard, title: 'IDs & bank', text: 'Your saved information' }, { to: '/ess/me?tab=documents', icon: FolderOpen, title: 'My documents', text: 'Joining documents' }, { to: '/ess/employees', icon: Users, title: 'People directory', text: 'Find a colleague' }, { to: '/ess/me?tab=statutory', icon: ShieldCheck, title: 'PF & ESIC', text: 'Your statutory numbers' }]
  const all = hasSalary ? [...links, { to: '/ess/me?tab=salary', icon: Wallet, title: 'My salary', text: 'CTC & monthly breakup' }] : links
  if (span === 1) return <section className={TILE}><CardTitle title="My details" action={<CornerLink to="/ess/me" label="Open my profile" />} /><ul className="ess-links mt-2 divide-y divide-border/60">{all.map(({ to, icon: Icon, title }) => <li key={to}><Link to={to} className="flex min-h-9 items-center gap-2.5 rounded-lg text-sm outline-none hover:bg-surface-2/60 focus-visible:ring-2 focus-visible:ring-ring"><Icon aria-hidden className="size-4 text-muted-foreground" />{title}</Link></li>)}</ul></section>
  return <section className={TILE}><CardTitle title="My details & documents" action={<CornerLink to="/ess/me" label="Open my profile" />} /><div className={cn('mt-1 grid gap-x-3', LINK_COLUMNS[span])}>{links.map(item => <QuickLink key={item.to} {...item} />)}{loading ? <div role="status" aria-label="Loading your salary link" className="flex min-h-14 items-center gap-2"><Skeleton className="size-8 shrink-0 rounded-full" /><div className="space-y-2"><Skeleton className="h-3 w-24 rounded" /><Skeleton className="h-3 w-20 rounded" /></div></div> : hasSalary && <QuickLink to="/ess/me?tab=salary" icon={Wallet} title="My salary" text="CTC & monthly breakup" />}</div></section>
}

const REMEMBER_KEY = 'hrms.home.layout'
type Remembered = { team: boolean; decisions: boolean; fix: boolean; away: boolean; requests: boolean; announcements: boolean }
function readRemembered(): Remembered {
  try {
    const v = JSON.parse(window.localStorage.getItem(REMEMBER_KEY) ?? '{}') as Partial<Remembered>
    return { team: v.team === true, decisions: v.decisions === true, fix: v.fix === true, away: v.away === true, requests: v.requests !== false, announcements: v.announcements === true }
  } catch {
    return { team: false, decisions: false, fix: false, away: false, requests: true, announcements: false }
  }
}
function remember(value: Remembered) {
  try { window.localStorage.setItem(REMEMBER_KEY, JSON.stringify(value)) } catch { /* storage blocked: the default layout loads */ }
}
