import { isHiringReview } from '@/pages/approvals/components/request-kinds'
import { Link } from 'react-router'
import { ArrowUpRight } from 'lucide-react'
import { hiringState } from '@/pages/onboarding/components/labels'
import { useQuery } from '@tanstack/react-query'
import { BedDouble, Utensils, Building2, CalendarCog, CircleAlert, FileText, Fingerprint, HandCoins, History, Inbox, Landmark, ListChecks, ShieldCheck, UserPlus, Users, Workflow } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { SegmentedControl } from '@/components/SegmentedControl'
import { FormError } from '@/components/FormError'
import { EmploymentMixSkeleton } from '@/components/skeletons/home/ExecutiveOverviewSkeleton'
import { OrganisationBoard } from '@/pages/organisation/components/OrganisationBoard'
import { useOrganisationLinks } from '@/hooks/useOrganisationLinks'
import { CycleDeskSkeleton, HomeAttendanceSkeleton } from '@/components/skeletons/home/HomePanelsSkeleton'
import { ManageWorkspaceSkeleton } from '@/components/skeletons/home/ManageWorkspaceSkeleton'
import { useAccess } from '@/hooks/useAccess'
import { orpc } from '@/lib/orpc'
import { cn, todayDay } from '@/lib/utils'
import { Changes, Notice, PayChecks, Recruiting } from './components/RoleInsights'
import { AccessWork, Coverage, Services, SystemStatus } from './components/RoleWorkspaces'
import { RoleBrief, type Focus } from './components/RoleBrief'
import { RunProgress, HiringWork, RecordsWork } from './components/SpecialistWork'
import { ExecutiveDesk, Decisions, Movement } from './components/ExecutiveDesk'
import { HomeAttendance } from './components/HomeAttendance'
import { ExecutiveOverview } from './components/ExecutiveOverview'
import { usePinnedPages } from './components/usePinnedPages'
import { EmploymentMix } from './components/EmploymentMix'
import { TaskDesk } from './components/TaskDesk'
import { CycleDesk } from './components/CycleDesk'
import { HomeAwayWeekContent } from './components/HomeAwayWeek'
import { useHomeAwayWeek } from './components/useHomeAwayWeek'
import { HomeMonthClose } from './components/HomeMonthClose'
import { HomeMovements } from './components/HomeMovements'
import { HomePayroll } from './components/HomePayroll'
import { HomeJoiningWork, HomePreJoining } from './components/HomeOnboarding'
import { HomeDecisions, HomeMyRequests } from './components/HomeRequests'
import { greeting } from './components/greeting'
import { QuickLink, type Shortcut } from './components/QuickLink'
import { AllClear, CardTitle, TILE } from './components/HomeParts'
import { useMonthClose } from './components/useMonthClose'
import { usePayrollRuns } from './components/usePayrollRuns'

// The role portal's home (/manage - the user, 2026-11-25): only the active role's work - its approval steps, joining work
// (Onboarding), the people today in its data access plus one's own team, the requests raised for others, the role's
// numbers (the attendance month to close, payroll runs, joiners & leavers, who is away) and its pages - each shown only
// with the access its reader needs (a role switch reloads the page with the new role's). One's own attendance, leave and
// details are on Employee self-service's home (/ess), never here.
// Workforce readers get the briefing and decision queue first. Operational work stays in urgency order below.
export function ManageHomePage() {
  const { me, can, ready } = useAccess()
  // Read-only workforce and attendance reviewers have a decision desk. Role names never confer access.
  if (ready && me?.activeRoleId && can('EMPLOYEES') && can('ATTENDANCE') &&
      Object.keys(me.access).every(key => ['EMPLOYEES', 'ATTENDANCE', 'SALARY'].includes(key)) &&
      Object.values(me.access).every(level => level === 'READ')) {
    return <ExecutiveDesk />
  }
  return <OperationsHome />
}

const homeViews = [{ value: 'work', label: 'My work' }, { value: 'workforce', label: 'Workforce' }] as const

function OperationsHome() {
  const { me, can, coversGroup, ready } = useAccess()
  const pinned = usePinnedPages(me?.activeRoleId)
  const [now] = useState(() => new Date())
  const [date] = useState(todayDay)
  const overview = useQuery(orpc.attendance.overview.queryOptions())
  const o = overview.data
  const role = me?.availableRoles.find((r) => r.id === me.activeRoleId)?.name
  const isHR = can('ONBOARDING')
  const hasPeople = !!o && (o.canSeeAll || o.teamSize > 0 || o.departmentSize > 0)
  const joining = can('JOINING_TASKS') || can('ONBOARDING')
  const locks = coversGroup('PAYROLL_MONTH_LOCK')
  const canPayroll = can('PAYROLL')
  const maySeeOrg = can('EMPLOYEES') || canPayroll || (me?.hodPosts ?? 0) > 0 || !!me?.isSuperAdmin
  const [placement, setPlacement] = useState<'MIS' | 'LEGAL'>('MIS')
  const basis = can('EMPLOYEES') ? placement : canPayroll ? 'LEGAL' : 'MIS'
  const org = useQuery({ ...orpc.employees.organisationBoard.queryOptions({ input: { basis, history: true } }), enabled: ready && maySeeOrg })
  const [selected, select] = useState<number>()
  const companyId = org.data?.level === 'COMPANY' && org.data.slices.some(r => r.companyId === selected) ? selected : undefined
  const detail = useQuery({ ...orpc.employees.organisationBoard.queryOptions({ input: { basis, companyId, history: true } }), enabled: ready && maySeeOrg && companyId !== undefined })
  const activeBoard = companyId !== undefined && !detail.isError ? detail.data : org.data
  const orgLinks = useOrganisationLinks(org.isError ? undefined : activeBoard, undefined, basis)
  const away = useHomeAwayWeek({ enabled: ready && can('LEAVE') })
  const showAway = away.pending || !!away.error || away.rows.length > 0 || away.selected !== null
  // the readers behind the numbers and the order - the same queries the tiles read (shared, so nothing loads twice)
  const toDecide = useQuery({ ...orpc.approvals.listToDecide.queryOptions(), enabled: ready })
  const raised = useQuery({ ...orpc.approvals.listMine.queryOptions(), enabled: ready })
  const briefing = ready && maySeeOrg && !org.isError && (org.isPending || org.data?.level !== 'NONE')
  const board = useQuery({ ...orpc.attendance.days.board.queryOptions({ input: { scope: 'ALL', date, page: 1, pageSize: 1 } }), enabled: ready && can('ATTENDANCE'), refetchInterval: 120_000 })
  const applicants = useQuery({ ...orpc.candidates.list.queryOptions(), enabled: ready && isHR })
  const taskUrl = isHR ? '/manage/joining-tasks?tab=all' : '/manage/joining-tasks?tab=mine'
  const tasks = useQuery({ ...orpc.joiningTasks.list.queryOptions({ input: { scope: isHR ? 'ALL' : 'MINE', status: 'OPEN' } }), enabled: ready && joining })
  const offers = useQuery({ ...orpc.candidates.list.queryOptions({ input: { status: 'ACCEPTED' } }), enabled: ready && isHR })
  const month = useMonthClose(o, ready && locks)
  const payroll = usePayrollRuns(o, ready && canPayroll)
  const openTasks = tasks.data ? tasks.data.teams.reduce((n, t) => n + t.open, 0) : null
  // what this browser saw last, so the loading state draws the order that will load - a per-browser convenience only;
  // the answers always come from the readers (2026-11-27)
  const [remembered] = useState(readRemembered)
  const decisionsWaiting = toDecide.data ? toDecide.data.length > 0 : remembered.decisions
  const monthUrgent = month.pending ? remembered.month : !!month.overdue
  const payrollUrgent = payroll.pending ? remembered.payroll : payroll.dueMissing
  const anyRaised = raised.data ? raised.data.length > 0 : remembered.raised
  const anyOffers = offers.data ? offers.data.length > 0 : remembered.offers
  useEffect(() => {
    if (toDecide.data && raised.data && (!locks || !month.pending) && (!canPayroll || !payroll.pending) && (!isHR || offers.data)) {
      remember({ decisions: toDecide.data.length > 0, month: !!month.overdue, payroll: payroll.dueMissing, raised: raised.data.length > 0, offers: (offers.data?.length ?? 0) > 0 })
    }
  }, [toDecide.data, raised.data, locks, month.pending, month.overdue, canPayroll, payroll.pending, payroll.dueMissing, isHR, offers.data])
  const work: Shortcut[] = [
    ...(me?.canMasterControl ? [{to:'/manage/master-control',icon:ShieldCheck,title:'Master Control',text:'System controls'}] : []),
    { to: '/manage/approvals', icon: Inbox, title: 'Approvals', text: 'Decisions and history' },
    ...(briefing ? [{ to: `/manage/organisation-dashboard?basis=${basis}`, icon: Building2, title: 'Workforce', text: 'Explore headcount' }] : []),
    ...(canPayroll ? [{ to: '/manage/payroll/readiness', icon: HandCoins, title: 'Payroll readiness', text: 'Review pending checks' }] : []),
    ...(can('GUEST_HOUSE') ? [{ to: '/manage/guest-house', icon: BedDouble, title: 'Guest house', text: 'Stays and charges' }] : []),
    ...(can('CANTEEN') ? [{ to: '/manage/canteen', icon: Utensils, title: 'Canteen', text: 'Usage and deductions' }] : []),
    ...(can('ONBOARDING') ? [{ to: '/manage/onboarding', icon: UserPlus, title: 'Onboarding', text: 'Offers & joining' }] : []),
    ...(can('EMPLOYEES') ? [{ to: '/manage/employees?view=records', icon: Users, title: 'Employee records', text: 'Find a colleague' }] : []),
    ...(can('JOINING_TASKS') || can('ONBOARDING') || can('JOINING_TASK_TYPES') ? [{ to: '/manage/joining-tasks', icon: ListChecks, title: 'Joining checklist', text: 'Tasks for new joiners' }] : []),
    ...(can('ORGANIZATION') || can('HOD_APPOINTMENTS') ? [{ to: '/manage/organization', icon: Building2, title: 'Organization', text: 'Companies & places' }] : []),
    ...(can('ATTENDANCE') ? [{to:'/manage/team-attendance?view=all',icon:Fingerprint,title:'Attendance',text:'Review daily punches'}] : []),
    ...(can('LEAVE') ? [{to:'/manage/team-leave',icon:CalendarCog,title:'Leave',text:'Review time off'}] : []),
    ...(can('ATTENDANCE_SETUP') ? [{ to: '/manage/attendance-setup', icon: CalendarCog, title: 'Attendance setup', text: 'Shifts, holidays & punches' }] : []),
    ...(can('PAYROLL_PAYMENTS') ? [{ to: '/manage/salary-payments', icon: HandCoins, title: 'Salary payments', text: 'Batches & what is owed' }] : []),
    ...(can('STATUTORY_DEPOSITS') ? [{ to: '/manage/statutory-deposits', icon: Landmark, title: 'Statutory deposits', text: 'PF, ESIC, PT & LWF due' }] : []),
    ...(can('LETTER_TEMPLATES') ? [{ to: '/manage/letter-templates', icon: FileText, title: 'Letter templates', text: 'Manage your letters' }] : []),
    ...(can('ACCESS') ? [{ to: '/manage/access', icon: ShieldCheck, title: 'Roles & access', text: 'Logins & permissions' }] : []),
    ...(can('APPROVAL_CHAINS') ? [{ to: '/manage/approval-chains', icon: Workflow, title: 'Approval rules', text: 'Who approves what' }] : []),
    ...(can('CHANGE_HISTORY') ? [{ to: '/manage/change-history', icon: History, title: 'Change history', text: 'Who changed what' }] : []),
  ]
  const shortcuts = [...pinned.pins.flatMap(url => work.filter(item => item.to === url)),
    ...work.filter(item => item.title !== 'Workforce' && !pinned.pins.includes(item.to))]
  // Keep a single charcoal focus when the briefing is present.
  const late = toDecide.data?.some((r) => r.step?.late) ?? false
  const peopleTile = overview.isPending
    ? <section className={cn(TILE, !briefing && !isHR && 'home-panel-dark home-people-dark text-hero-foreground')}><h2 className="text-xl leading-tight font-light tracking-tight">People today</h2><HomeAttendanceSkeleton dark={!briefing && !isHR} figures={false} /></section>
    : <HomeAttendance overview={o!} date={date} dark={!briefing && !isHR} figures={false} />
  const allTiles: { key: string; score: number; span: 1 | 2; node: ReactNode }[] = [
    ...(decisionsWaiting ? [{ key: 'decisions', score: late ? 50 : 40, span: 2 as const, node: <HomeDecisions light /> }] : []),
    ...(locks && !overview.isError ? [{ key: 'month', score: monthUrgent ? 35 : 8, span: 1 as const, node: <HomeMonthClose overview={o} /> }] : []),
    ...(joining && openTasks !== 0 ? [{ key: 'joining', score: 28, span: 1 as const, node: <HomeJoiningWork light={briefing} /> }] : []),
    ...(canPayroll ? [{ key: 'payroll', score: payrollUrgent ? 26 : 6, span: 1 as const, node: <HomePayroll overview={o} /> }] : []),
    ...((overview.isPending || hasPeople) && (!briefing || !!o?.teamSize || !!o?.departmentSize || !can('ATTENDANCE')) ? [{ key: 'people', score: 15, span: 1 as const, node: peopleTile }] : []),
    ...(isHR && anyOffers ? [{ key: 'offers', score: 7, span: 1 as const, node: <HomePreJoining /> }] : []),
    ...(anyRaised ? [{ key: 'raised', score: 5, span: 1 as const, node: <HomeMyRequests /> }] : []),
    ...(can('EMPLOYEES') ? [{ key: 'movements', score: 4, span: 1 as const, node: <HomeMovements upcomingOnly={briefing} /> }] : []),
    ...(can('LEAVE') && showAway ? [{ key: 'away', score: 3, span: 2 as const, node: <HomeAwayWeekContent state={away} /> }] : []),
  ].sort((x, y) => y.score - x.score)
  // Operational work follows the role, independently of the workforce drill-down.
  const lateCount = toDecide.data?.filter(r => r.step?.late).length ?? 0
  const attention = isHR ? applicants.data?.filter(r => hiringState(r) === 'attention').length : 0
  const uncalculated = canPayroll ? payroll.ofLatest.filter(r => !r.computedAt) : []
  const priorities = [
    ...(lateCount ? [{ icon: Inbox, to: '/manage/approvals', text: lateCount + (lateCount===1?' overdue approval':' overdue approvals') }] : []),
    ...(locks && month.overdue && !month.overdue.lockableFrom ? [{ icon: CalendarCog, to: '/manage/payroll?tab=lock', text: month.overdue.name + ' lock pending' }] : []),
    ...(attention ? [{ icon: UserPlus, to: '/manage/onboarding?approval=attention', text: attention + (attention===1?' candidate needs HR review':' candidates need HR review') }] : []),
    ...(uncalculated.length ? [{ icon: HandCoins, to: uncalculated.length===1 ? '/manage/payroll/'+uncalculated[0].id : '/manage/payroll',
      text: uncalculated.length === 1 ? uncalculated[0].company.code+' payroll pending · '+uncalculated[0].people.toLocaleString('en-IN')+' people' : uncalculated.length+' companies awaiting payroll calculation' }] : []),
  ]
  // Keep group monitoring first for administrators. Use the loaded account on first paint.
  const [selection, selectArea] = useState('')
  const [selectedView, setAnalytics] = useState<boolean>()
  const analytics = selectedView ?? !!(me?.isSuperAdmin || can('ACCESS'))
  const showAnalytics = briefing && analytics
  const groups: Focus[] = []
  const approvals = '/manage/approvals'
  const attendance = '/manage/team-attendance?view=all'
  const hiring = '/manage/onboarding?approval='
  const count = toDecide.data?.length
  const decisions: Focus = {
    insight: isHR && can('EMPLOYEES') && org.data && <Notice board={org.data} basis={basis}/>,
    content: isHR && can('EMPLOYEES') && org.data ? <><Decisions/><Movement board={org.data}/></> : undefined,
    title: 'Decisions', value: count, label: 'Awaiting your decision', action: 'Review approvals', to: approvals,
    note: 'Approval inbox', rows: [
      ['Past due', toDecide.data && lateCount, approvals],
      ['Hiring decisions', toDecide.data?.filter(isHiringReview).length, approvals+'?tab=hiring'],
      ['My requests', raised.data?.length, approvals+'?tab=mine'],
    ],
  }
  if (can('ACCESS') || me?.isSuperAdmin) {
    const priority = priorities.length ? priorities[0] : undefined
    groups.push({ title: 'Administration', value: count, message: priority?.text, label: 'Decisions waiting', action: priority ? 'Review now' : 'Open approvals', to: priority?.to ?? approvals,
      note: 'Operational checks', rows: [
        ['Past due', toDecide.data && lateCount, approvals],
        ...(joining ? [['Joining tasks',openTasks ?? undefined,taskUrl] as Focus['rows'][number]] : []),
        ...(canPayroll ? [['Runs to calculate', payroll.latest ? uncalculated.length : undefined, '/manage/payroll'] as Focus['rows'][number]] : []),
        ...(can('ATTENDANCE') ? [['Missed punches', board.data?.summary.missedPunch,attendance+'&state=MISSED_PUNCH'] as Focus['rows'][number]] : []),
      ] })
  }
  if (can('ACCESS') && !me?.isSuperAdmin && groups[0]?.title === 'Administration') {
    groups[0].panel = <AccessWork rules={can('APPROVAL_CHAINS')} history={can('CHANGE_HISTORY')}/>
  }
  if (can('CANTEEN') || can('GUEST_HOUSE')) {
    const services: Focus = {
      title:'Facilities', label:'Charges', value:undefined, action:'Open register', to:can('CANTEEN') ? '/manage/canteen' : '/manage/guest-house', rows:[],
      panel:<Services date={date} meals={can('CANTEEN')} stays={can('GUEST_HOUSE')}/>,
    }
    if (me?.isSuperAdmin || can('ACCESS') || isHR || canPayroll) groups.push(services)
    else groups.unshift(services)
  }
  if (isHR && (can('APPROVAL_CHAINS') || can('JOB_CHANGE_APPROVAL'))) groups.push(decisions)
  if (canPayroll) {
    const checkMonth = payroll.dueMissing ? payroll.due ?? date : payroll.latest ?? payroll.due ?? date
    const latest = payroll.latest?.toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'})
    groups.push({insight: <PayChecks date={checkMonth}/>, content: !payroll.pending && !payroll.error ? <RunProgress payroll={payroll} checkMonth={checkMonth}/> : undefined, title:'Payroll', label: latest ? 'Company runs to calculate' : payroll.pending ? 'Loading payroll…' : payroll.error ? 'Payroll unavailable' : 'No regular runs in view',
      value: latest ? uncalculated.length : payroll.error || payroll.pending ? undefined : 0, action:'Check payroll readiness',to:'/manage/payroll/readiness',
      note:latest ?? 'Regular payroll', rows:[
        ...(latest ? [
          ['Runs calculated',payroll.ofLatest.length-uncalculated.length,'/manage/payroll'],
          ['People in runs',payroll.ofLatest.reduce((n,r)=>n+r.people,0),'/manage/payroll'],
        ] : [['View payroll history','','/manage/payroll'],['Review readiness','','/manage/payroll/readiness']]) as Focus['rows'],
        ['Decisions waiting', count, approvals],
      ]})
  }
  if (isHR) groups.push({insight: applicants.data && <Recruiting rows={applicants.data}/>, content: applicants.data ? <HiringWork candidates={applicants.data}/> : undefined, title:'Hiring',value:attention,label:'Candidates needing HR review',action:'Review candidates',to:hiring+'attention',
    note:'Hiring pipeline',rows:[
      ['Awaiting approval',applicants.data?.filter(r=>hiringState(r)==='review').length,hiring+'review'],
      ['Approved',applicants.data?.filter(r=>hiringState(r)==='ready').length,hiring+'ready'],
      ['Open joining tasks',openTasks ?? undefined,taskUrl],
    ]})
  if (can('EMPLOYEES','WRITE') && !isHR && !canPayroll && !locks) {
    const totals = org.data?.totals
    const moves = '/manage/employees?view=movements'
    groups.push({insight: org.data && <Changes board={org.data}/>, content: joining && tasks.data ? <RecordsWork tasks={tasks.data} headcount={totals?.headcount}/> : undefined, title:'Employee records',value:totals?.headcount,label:'People within your access',action:'Find an employee',to:'/manage/employees?view=records',
      note:'Workforce this month', rows:[
        ['Joined', totals?.joined,moves], ['Left',totals?.left,moves],['On notice',totals?.onNotice,'/manage/employees?view=records'],
      ]})
  }
  if (joining) groups.push({title:'Joining',value:openTasks ?? undefined,label:isHR?'Open joining tasks':'Assigned to me',action:'View checklist',to:taskUrl,
    note:'Joining teams',rows:[
      ['Teams with open tasks',tasks.data?.teams.filter(t=>t.open>0).length,taskUrl],
      ...[...(tasks.data?.teams ?? [])].sort((a,b)=>b.open-a.open).slice(0,3).map(t=>[t.team,t.open,taskUrl] as Focus['rows'][number]),
      ['Decisions waiting',count,approvals],
    ]})
  if (can('ATTENDANCE')) groups.push({title:'Attendance',value:board.data?.summary.atWork,label:'At work now',action:'Open attendance',to:attendance,rows:[],
    panel:<><Coverage attendance title="Attendance today" summary={board.data?.summary} loading={board.isPending} to={attendance}/>
      <nav aria-label="My attendance approvals" className="rw-actions">
        <Link to={approvals+'?kind=REGULARIZATION'}>Regularization &amp; OD · {toDecide.data?.filter(r=>r.feature==='REGULARIZATION').length ?? '—'}<ArrowUpRight/></Link>
        <Link to={approvals+'?kind=SHIFT_CHANGE'}>Shift changes · {toDecide.data?.filter(r=>r.feature==='SHIFT_CHANGE').length ?? '—'}<ArrowUpRight/></Link>
        <Link to={attendance+'&display=muster'}>Month muster<ArrowUpRight/></Link>
        {can('PAYROLL_MONTH_LOCK') && <Link to="/manage/payroll?tab=lock">Attendance lock<ArrowUpRight/></Link>}
      </nav></>,
  })
  if (!groups.includes(decisions)) groups.push(decisions)
  const preferred = groups[0]?.title==='Administration' ? ['Master Control','Roles & access','Approval rules','Change history','Organization']
    : canPayroll ? ['Salary payments','Statutory deposits','Payroll readiness','Approvals']
    : isHR ? ['Onboarding','Joining checklist','Employee records','Approvals']
    : joining ? ['Joining checklist','Employee records','Approvals'] : ['Attendance','Leave','Attendance setup','Employee records','Approvals']
  const tools = [...shortcuts].sort((a,b)=>{
    const rank = (s:Shortcut)=>pinned.pins.includes(s.to) ? -1 : preferred.includes(s.title) ? preferred.indexOf(s.title) : 99
    return rank(a)-rank(b)
  }).slice(0,4)
  const active = groups.find(g=>g.title===selection) ?? groups[0]
  const repeat = !showAnalytics && active?.content && active.insight
    ? ({'Employee records':'joining', Payroll:'payroll', Decisions:'decisions'} as Record<string,string>)[active.title]
    : undefined
  const tiles = allTiles.filter(t=>t.key!==repeat && !(!showAnalytics && active?.title==='Attendance' && t.key==='people' && !o?.teamSize && !o?.departmentSize))
  const showDirectory = active?.panel ? work.some(item=>!tools.includes(item)) : !active?.insight || tiles.length>0 || work.some(item=>!tools.includes(item))
  const pairWithPages = tiles.length === 1 && tiles[0].span === 1
  // what needs nothing: a check in the calm line instead of a tile
  const clear = [
    ...(can('LEAVE') && !showAway && !away.noScope ? [{ label: 'No leave waiting or approved in this week’s view', to: `/manage/team-leave?view=${away.view}` }] : []),
    ...(!briefing && toDecide.data && !decisionsWaiting ? [{ label: 'No decisions waiting', to: '/manage/approvals' }] : []),
    ...(joining && openTasks === 0 ? [{ label: 'No open joining tasks', to: taskUrl }] : []),
    ...(isHR && offers.data && !anyOffers ? [{ label: 'No accepted offers waiting to join', to: '/manage/onboarding' }] : []),
    ...(raised.data && !anyRaised ? [{ label: 'Nothing raised for others', to: '/manage/approvals?tab=mine' }] : []),
  ]
  const welcome = <h1 className="page-title">{greeting(now)}{me?.name && ', '+me.name.trim().split(/\s+/)[0]}</h1>
  return (
    <div className="home-dashboard home-role-dashboard space-y-4" data-home-switch={briefing || undefined}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">{role} · {now.toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long',timeZone:'Asia/Kolkata'})}</p>
          {!briefing && welcome}
        </div>
        {briefing && <div className="flex flex-wrap items-center gap-3">
          {me?.canMasterControl && <Link className="flex items-center gap-1.5 rounded-full px-3 py-2 text-sm hover:bg-card" to="/manage/master-control"><ShieldCheck className="size-4"/>Master Control</Link>}
          <SegmentedControl
            label="Home view"
            tone="hero"
            className="home-view-switch bg-card"
            options={homeViews}
            value={analytics ? 'workforce' : 'work'}
            onChange={view => {
              const next = view === 'workforce'
              if (next !== analytics) setAnalytics(next)
            }}
          />
        </div>}
      </header>
      {me?.canMasterControl && <SystemStatus/>}
      <div className="space-y-4" data-home-panel={briefing && selectedView !== undefined ? (showAnalytics ? 'workforce' : 'work') : undefined}>
        {showAnalytics ? <>
          <ExecutiveOverview date={date} basis={basis} onBasis={setPlacement} work={shortcuts} allowBasis={can('EMPLOYEES')} board={activeBoard} select={select} group={me?.dataAccess.EMPLOYEES?.READ === 'ALL' || me?.dataAccess.PAYROLL?.READ === 'ALL'}
            decisions={toDecide.data?.length} priorities={priorities.length > 0 && <nav className="role-priorities" aria-label="Priorities across your role">
              <span><CircleAlert className="size-4" />Across your role</span>
              {priorities.map(({icon:Icon,to,text})=><Link to={to} key={to}><Icon className="size-4 shrink-0"/>{text}<ArrowUpRight className="size-3.5 shrink-0" /></Link>)}
            </nav>} />
          <FormError error={detail.error} />
        </> : (
        ready && <>
          {briefing && welcome}
          <RoleBrief groups={groups} tools={tools} selection={selection} onSelect={selectArea}/>
          {priorities.length>0 && <nav className="role-priorities" aria-label="Priorities">
            <span><CircleAlert className="size-4"/>Needs attention</span>
            {priorities.map(({icon:Icon,to,text})=><Link key={to} to={to}><Icon className="size-4"/>{text}<ArrowUpRight className="size-4"/></Link>)}
          </nav>}
          <FormError error={toDecide.error ?? applicants.error ?? board.error ?? tasks.error}/>
        </>
        )}
      </div>
      {briefing && <TaskDesk date={date} overview={can('ATTENDANCE') && hasPeople ? o : undefined} calendarLoading={can('ATTENDANCE') && overview.isPending} tiles={tiles} work={work} pinned={pinned} clear={clear} />}
      {!briefing && can('ATTENDANCE') && overview.isPending && <CycleDeskSkeleton />}
      {!briefing && can('ATTENDANCE') && hasPeople && o && <CycleDesk overview={o} date={date} />}
      <FormError error={overview.error} />
      <FormError error={org.error} />
      {!ready ? <ManageWorkspaceSkeleton label="Loading your role's pages" /> : !briefing && (
        <div className="grid min-w-0 grid-flow-row-dense gap-4 md:grid-cols-2 xl:grid-cols-4">
          {tiles.map((t) => <div key={t.key} className={cn('home-tile min-w-0', t.span === 2 && 'md:col-span-2', tiles.length === 1 && t.span === 2 && 'xl:col-span-4', (tiles.length === 2 || pairWithPages) && 'xl:col-span-2')}>{t.node}</div>)}
          {showDirectory && <div className={cn('min-w-0', pairWithPages ? 'xl:col-span-2' : 'md:col-span-2 xl:col-span-4')}>
            <RolePages work={work} />
          </div>}
        </div>
      )}
      {showAnalytics && !activeBoard && <EmploymentMixSkeleton label="Loading employment mix" />}
      {showAnalytics && !org.isError && activeBoard && activeBoard.level !== 'NONE' && (
        <EmploymentMix board={activeBoard} basis={basis} peopleHref={orgLinks.peopleHref}>
          <OrganisationBoard key={activeBoard.company?.id ?? 0} compact light board={activeBoard} limit={activeBoard.level === 'COMPANY' ? 6 : 5} {...orgLinks} moreHref={`/manage/organisation-dashboard?basis=${basis}${activeBoard.company ? '&company='+activeBoard.company.id : ''}`} companyHref={activeBoard.level === 'COMPANY' ? (id) => `/manage/organisation-dashboard?company=${id}&basis=${basis}` : undefined} />
        </EmploymentMix>
      )}
      {ready && !briefing && <AllClear items={clear} />}
    </div>
  )
}

// Workspace navigation grows with the role's links; it must never inherit the fixed height of summary widgets.
function RolePages({ work }: { work: Shortcut[] }) {
  return (
    <section className="home-panel h-full min-w-0 p-5 @container">
      <CardTitle title="Your role's pages" />
      <nav id="role-pages" aria-label="Your role's pages" className="mt-2 grid min-w-0 gap-x-4 grid-cols-1 @md:grid-cols-2 @3xl:grid-cols-3 @5xl:grid-cols-4">
          {work.map(item => <QuickLink key={item.to} {...item} />)}
      </nav>
    </section>
  )
}

const REMEMBER_KEY = 'hrms.manage.layout'
type Remembered = { decisions: boolean; month: boolean; payroll: boolean; raised: boolean; offers: boolean }
function readRemembered(): Remembered {
  try {
    const v = JSON.parse(window.localStorage.getItem(REMEMBER_KEY) ?? '{}') as Partial<Remembered>
    return { decisions: v.decisions !== false, month: v.month === true, payroll: v.payroll === true, raised: v.raised !== false, offers: v.offers === true }
  } catch {
    return { decisions: true, month: false, payroll: false, raised: true, offers: false }
  }
}
function remember(value: Remembered) {
  try { window.localStorage.setItem(REMEMBER_KEY, JSON.stringify(value)) } catch { /* storage blocked: the default order loads */ }
}
