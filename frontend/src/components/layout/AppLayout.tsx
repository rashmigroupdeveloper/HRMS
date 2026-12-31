import { AnnouncementPopup } from './AnnouncementPopup'
import { Appearance } from './Appearance'
import { WorkspaceSearch } from './WorkspaceSearch'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useQuery } from '@tanstack/react-query'
import { ArrowRightLeft, BadgeIndianRupee, Banknote, CalendarCheck, CalendarDays, ChartPie, CheckCheck, Contact, FilePenLine, House, Network, UserPlus, Users, UsersRound, Megaphone, BedDouble, Building2, ChartColumn, ChevronDown, CirclePause, ClipboardCheck, Cpu, DoorOpen, FileText, GitBranch, HandCoins, History, KeyRound, Landmark, Laptop, ListChecks, LogOut, MailX, Menu, MessageSquareText, Palette, Settings2, ShieldCheck, Timer, UserRound, UtensilsCrossed, Wallet, WalletMinimal } from 'lucide-react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { AccountSkeleton, NavItemsSkeleton } from '@/components/skeletons/common/HeaderSkeleton'
import { useAccess } from '@/hooks/useAccess'
import { useCurrentUser } from '@/hooks/useCurrentUser'
import { orpc } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { portalOf, SELF_SERVICE, SELF_SERVICE_NAME, writeActiveRole } from '@/lib/active-role'
import { RoleOptions } from './RoleOptions'
import { MorePanel } from './MorePanel'
import { byGroup, GROUP_TINT, isCurrent, type NavItem } from './nav'

// App shell in the old HRMS style: brand left, pill navigation in the middle (dark pill = current page), the
// logged-in employee on the right. Nothing is ever cut off:
//   - wide screens (1280px and up - 2026-11-22, the menu got longer): the everyday pages in the pill, the others under
//     "More" - a panel of them in groups with icons and a find box (MorePanel, 2026-12-14; dark while one of them is
//     open); the employee's chip opens My profile / Change password / Log out;
//   - narrow screens: the brand and a Menu button that opens every page in a side sheet (the More pages in their groups).
export function AppLayout() {
  const me = useCurrentUser()
  const { can } = useAccess()
  const navigate = useNavigate()
  const location = useLocation()
  const { pathname } = location
  const queryClient = useQueryClient()
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const navRef = useRef<HTMLDivElement>(null)
  const activeRole = me.data?.availableRoles.find((role) => role.id === me.data.activeRoleId)?.name ?? SELF_SERVICE_NAME
  // the choice being switched to: Employee self-service (SELF_SERVICE) or one of the roles given
  const switchingRole = me.data && [{ id: SELF_SERVICE, name: SELF_SERVICE_NAME }, ...me.data.availableRoles].find(
    (role) => role.id === location.state?.switchRoleTo && role.id !== (me.data.activeRoleId ?? SELF_SERVICE),
  )
  const switchingRoleId = switchingRole?.id
  useEffect(() => {
    if (switchingRoleId === undefined) return
    // Keep the old role in force until the transition commits. The fresh document clears all
    // cached records and in-flight reads before the new role's data is shown.
    const timer = window.setTimeout(() => {
      writeActiveRole(switchingRoleId === SELF_SERVICE ? null : switchingRoleId)
      window.location.replace(typeof location.state?.switchTo === 'string' ? location.state.switchTo : '/')
    }, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220)
    return () => window.clearTimeout(timer)
  }, [switchingRoleId, location.state])
  // what waits for my decision (2026-11-20) - shown next to Approvals
  const ats = useQuery({ ...orpc.accounts.ats.status.queryOptions(), enabled: !!me.data && !me.data.mustChangePassword, refetchInterval: 60_000 })
  const waiting = useQuery({ ...orpc.approvals.countToDecide.queryOptions(), refetchInterval: 120_000 })
  // whether they have a team or an HOD department (the overview's sizes) - their team's pages, in both portals
  const attendance = useQuery(orpc.attendance.overview.queryOptions())
  // the menu waits for both, so an item does not pop in after the others
  const menuReady = Boolean(me.data) && !attendance.isPending

  const logout = useMutation(
    orpc.accounts.logout.mutationOptions({
      onSettled: () => {
        writeActiveRole(null)
        queryClient.clear()
        void navigate('/login', { replace: true })
      },
    }),
  )

  // Two portals, two menus (2026-11-25) - the menu follows this tab's choice in the account menu; a page of the other
  // portal shows the switch screen instead (RequirePortal)
  const portal = portalOf(me.data?.activeRoleId)
  const home = `/${portal}`
  const team = (attendance.data?.teamSize ?? 0) > 0 || (attendance.data?.departmentSize ?? 0) > 0
  // the everyday pages
  const mainItems: NavItem[] =
    portal === 'ess'
      ? [
          { to: home, label: 'Home', end: true, icon: House },
          // their own attendance; their team's and HOD department's on a page of its own (2026-11-22)
          { to: '/ess/attendance', label: 'My attendance', icon: CalendarCheck },
          // one's missed-punch and on-duty requests and their history, in the header (the user, 2026-12-16)
          { to: '/ess/regularizations', label: 'My regularizations', short: 'Regularizations', icon: FilePenLine },
          ...(team ? [{ to: '/ess/team-attendance', label: 'Team attendance', icon: UsersRound }] : []),
          // their own leave, their holidays and their team's - switched between on the leave pages (2026-11-22)
          { to: '/ess/leave', label: 'Leave', icon: CalendarDays, also: ['/ess/team-leave', '/ess/holidays'] },
          { to: '/ess/pay-career', label: 'Pay & career', icon: BadgeIndianRupee, also: ['/ess/it-declaration'] },
          // the company directory and org chart (2026-11-21)
          { to: '/ess/employees', label: 'People', icon: Contact },
          // an HOD: the employees whose HOD they are (BACKLOG 3e)
          ...((me.data?.hodPosts ?? 0) > 0 ? [{ to: '/ess/my-department', label: 'My department', icon: Network }, { to: '/ess/organisation-dashboard', label: 'Workforce', icon: ChartPie }] : []),
          // the steps named to them (manager, HOD) and their own requests
          { to: '/ess/approvals', label: 'Approvals', count: waiting.data, icon: CheckCheck },
        ]
      : [
          { to: home, label: 'Home', end: true, icon: House },
          // HR's employee records and joiners & leavers (the directory and org chart are self-service's People - 2026-11-25)
          ...(can('EMPLOYEES') ? [{ to: '/manage/employees', label: 'Employees', icon: Users }] : []),
          ...(can('EMPLOYEES') || can('PAYROLL') || (me.data?.hodPosts ?? 0) > 0 || me.data?.isSuperAdmin ? [{ to: '/manage/organisation-dashboard', label: 'Workforce', short: 'Workforce', icon: ChartPie }] : []),
          ...(can('PAYROLL') || can('PAYROLL_MONTH_LOCK') ? [{ to: '/manage/payroll', label: 'Payroll', icon: Wallet }] : []),
          ...(can('ONBOARDING') ? [{ to: '/manage/onboarding', label: 'Onboarding', icon: UserPlus, also: ['/manage/approved-vacancies'] }] : []),
          // the role's records plus one's own team (the user, 2026-11-25)
          ...(can('ATTENDANCE') || team ? [{ to: '/manage/team-attendance', label: 'Attendance', icon: CalendarCheck }] : []),
          ...(can('LEAVE') || team ? [{ to: '/manage/team-leave', label: 'Leave', icon: CalendarDays }] : []),
          ...(can('JOB_CHANGE_REQUEST', 'WRITE') || can('SALARY_CHANGE_REQUEST', 'WRITE') || can('EMPLOYEES') ? [{ to: '/manage/pay-career', label: 'Pay & career', icon: BadgeIndianRupee }] : []),
          // the role's approval steps and the requests raised for others
          { to: '/manage/approvals', label: 'Approvals', count: waiting.data, icon: CheckCheck },
        ]
  // the other pages - under "More" on wide screens, in groups (nav.ts), each with an icon and what it is for; inside a
  // group the most used first (the user, 2026-12-14 - keep this order when adding a page)
  const moreItems: NavItem[] =
    portal === 'ess'
      ? [
          { to: '/ess/overtime', label: 'Overtime', group: 'time', icon: Timer, hint: 'Your working-day overtime' },
          // Travel budgets is hidden from the menu and search until it is shown again (the user, 2026-12-23).
          // The pages stay at /ess/travel-budgets and /ess/budget-approvals.
          { to: '/ess/loans', label: 'Loans & advances', short: 'Loans', group: 'money', icon: HandCoins, hint: 'Ask for a loan or an advance' },
          { to: '/ess/leave-encashments', label: 'Leave encashment', short: 'Encashment', group: 'money', icon: Wallet, hint: 'Turn leave balance into pay' },
          { to: '/ess/assets', label: 'My equipment', short: 'Equipment', group: 'facilities', icon: Laptop, hint: 'What the company issued to you' },
          { to: '/ess/announcements', label: 'Announcements', short: 'Notices', group: 'facilities', icon: Megaphone, hint: 'Notices for you from the company' },
          { to: '/ess/exits', label: 'My exit', group: 'lifecycle', icon: DoorOpen, hint: 'Resign and follow your exit' },
          ...(team ? [
            { to: '/ess/probation-reviews', label: 'Probation reviews', short: 'Probation', group: 'team' as const, icon: ClipboardCheck, hint: 'Evaluate your team' },
            { to: '/ess/attendance-reports', label: 'Attendance reports', short: 'Reports', group: 'team' as const, icon: ChartColumn, hint: "Your team's attendance" },
          ] : []),
          ...(me.data?.canMasterControl ? [{ to: '/ess/master-control', label: 'Master Control', short: 'Master', group: 'setup' as const, icon: Cpu, hint: 'Technical health and jobs' }] : []),
        ]
      : [
          // the tasks given to me (Joining tasks), or all of them (Onboarding)
          ...(can('JOINING_TASKS') || can('ONBOARDING') || can('JOINING_TASK_TYPES') ? [{ to: '/manage/joining-tasks', label: 'Joining checklist', short: 'Checklist', group: 'lifecycle' as const, icon: ListChecks, hint: 'Tasks before and after joining' }] : []),
          ...(can('EXIT_MANAGEMENT') ? [{ to: '/manage/exits', label: 'Exits & handovers', short: 'Exits', group: 'lifecycle' as const, icon: DoorOpen, hint: 'Resignations, clearance, letters' }] : []),
          ...(can('PROBATION_REVIEWS') ? [{ to: '/manage/probation-reviews', label: 'Probation reviews', short: 'Probation', group: 'lifecycle' as const, icon: ClipboardCheck, hint: 'Training and probation decisions' }] : []),
          ...(can('EMPLOYEES') ? [{ to: '/manage/layoffs', label: 'Lay offs & return', short: 'Lay offs', group: 'lifecycle' as const, icon: CirclePause, hint: 'Lay-off periods and return to work' }] : []),
          ...(can('EXIT_INTERVIEWS') ? [{ to: '/manage/exit-feedback', label: 'Private exit feedback', short: 'Feedback', group: 'lifecycle' as const, icon: MessageSquareText, hint: 'Exit interview answers' }] : []),
          ...(can('ATTENDANCE') || team ? [{ to: '/manage/attendance-reports', label: 'Attendance reports', short: 'Reports', group: 'time' as const, icon: ChartColumn, hint: 'Muster, exceptions and exports' }] : []),
          ...(can('OVERTIME') ? [{ to: '/manage/overtime', label: 'Working-day overtime', short: 'Overtime', group: 'time' as const, icon: Timer, hint: 'Overtime policy and register' }] : []),
          // paying the approved runs (payroll stage 6 slice 2) - often finance's, apart from payroll
          ...(can('PAYROLL_PAYMENTS') ? [{ to: '/manage/salary-payments', label: 'Salary payments', short: 'Payments', group: 'money' as const, icon: Banknote, hint: 'Pay approved runs in batches' }] : []),
          // Travel budgets is hidden from the menu and search until it is shown again (the user, 2026-12-23).
          // The pages stay at /manage/travel-budgets and /manage/budget-approvals.
          ...(can('PAYROLL') ? [{ to: '/manage/loans', label: 'Loans & advances', short: 'Loans', group: 'money' as const, icon: HandCoins, hint: 'Loans, instalments and recovery' }] : []),
          // what the approved runs must deposit to PF, ESIC, professional tax and LWF (payroll stage 6 slice 3)
          ...(can('STATUTORY_DEPOSITS') ? [{ to: '/manage/statutory-deposits', label: 'Statutory deposits', short: 'Deposits', group: 'money' as const, icon: Landmark, hint: 'PF, ESIC, PT, LWF and TDS challans' }] : []),
          // people whose payroll is done outside HRMS (the user, 2026-12-31)
          ...(can('PAYROLL_OUTSIDE') ? [{ to: '/manage/payroll/outside', label: 'Paid outside HRMS', short: 'Outside', group: 'money' as const, icon: WalletMinimal, hint: 'People kept out of the pay runs' }] : []),
          ...(can('LEAVE_ENCASHMENT') ? [{ to: '/manage/leave-encashments', label: 'Leave encashment', short: 'Encashment', group: 'money' as const, icon: Wallet, hint: 'Leave balance paid out' }] : []),
          ...(can('ASSETS') ? [{ to: '/manage/assets', label: 'Assets & custody', short: 'Assets', group: 'facilities' as const, icon: Laptop, hint: 'Equipment issued and returned' }] : []),
          ...(can('CANTEEN') ? [{ to: '/manage/canteen', label: 'Canteen', group: 'facilities' as const, icon: UtensilsCrossed, hint: 'Meal usage and deductions' }] : []),
          ...(can('ANNOUNCEMENTS') ? [{ to: '/manage/announcements', label: 'Announcements', short: 'Notices', group: 'facilities' as const, icon: Megaphone, hint: 'Post notices for employees' }] : []),
          ...(can('GUEST_HOUSE') ? [{ to: '/manage/guest-house', label: 'Guest house', short: 'Guest house', group: 'facilities' as const, icon: BedDouble, hint: 'Stay charges for payroll' }] : []),
          // everyone's salary and the salary setup (the user, 2026-12-19)
          ...(can('SALARIES') || can('SALARY_SETUP') ? [{ to: '/manage/salaries', label: 'Salaries', group: 'money' as const, icon: BadgeIndianRupee, hint: "Everyone's salary, components, structures" }] : []),
          ...(can('ORGANIZATION') || can('HOD_APPOINTMENTS') ? [{ to: '/manage/organization', label: 'Organization', group: 'setup' as const, icon: Building2, hint: 'Companies, plants, departments, HODs' }] : []),
          ...(can('LETTER_TEMPLATES') ? [{ to: '/manage/letter-templates', label: 'Letter templates', short: 'Templates', group: 'setup' as const, icon: FileText, hint: 'LOI, offer, payslip and other letters' }] : []),
          ...(can('ATTENDANCE_SETUP') ? [{ to: '/manage/attendance-setup', label: 'Attendance setup', short: 'Setup', group: 'setup' as const, icon: Settings2, hint: 'Shifts, policies, holidays, punches' }] : []),
          ...(can('ACCESS') ? [{ to: '/manage/access', label: 'Roles & access', short: 'Access', group: 'setup' as const, icon: ShieldCheck, hint: 'Roles, data access and logins' }] : []),
          ...(can('EMAIL_SETTINGS') ? [{ to: '/manage/email-settings', label: 'E-mail settings', short: 'E-mails', group: 'setup' as const, icon: MailX, hint: 'Switch e-mails off; addresses never e-mailed' }] : []),
          ...(can('APPROVAL_CHAINS') ? [{ to: '/manage/approval-chains', label: 'Approval rules', short: 'Rules', group: 'setup' as const, icon: GitBranch, hint: 'Who approves each request' }] : []),
          ...(can('CHANGE_HISTORY') ? [{ to: '/manage/change-history', label: 'History', group: 'setup' as const, icon: History, hint: 'Every change - who and when' }] : []),
          ...(me.data?.canMasterControl ? [{ to: '/manage/master-control', label: 'Master Control', short: 'Master', group: 'setup' as const, icon: Cpu, hint: 'Technical health and jobs' }] : []),
        ]
  // a single set-up page needs no menu
  const allPills = moreItems.length === 1 ? [...mainItems, ...moreItems] : mainItems
  const setupItems = moreItems.length === 1 ? [] : moreItems
  // the pills that do not fit beside the account go under "More" as its first group (the user, 2026-12-16 - Home was
  // scrolled out of the bar); Home always stays in the bar. `fit` = how many pills fit, measured from a hidden copy.
  const [fit, setFit] = useState(Infinity)
  const pillItems = allPills.slice(0, Math.max(1, fit))
  const menuItems = [...allPills.slice(Math.max(1, fit)).map((item) => ({ ...item, group: 'main' as const })), ...setupItems]
  const slotRef = useRef<HTMLDivElement>(null)
  const measureRef = useRef<HTMLDivElement>(null)
  const pillsKey = allPills.map((item) => `${item.label}${item.count ?? ''}`).join('|')
  const hasSetup = setupItems.length > 0
  useLayoutEffect(() => {
    const slot = slotRef.current, measure = measureRef.current
    if (!slot || !measure) return
    const work = () => {
      // the copy: every pill, then "More"; the bar's padding is 2 x 6px and its gaps 2px
      const widths = Array.from(measure.children, (child) => (child as HTMLElement).offsetWidth)
      const moreWidth = widths.pop() ?? 0
      const room = slot.clientWidth - 12
      const upTo = (n: number) => widths.slice(0, n).reduce((sum, w) => sum + w + 2, 0)
      if (upTo(widths.length) + (hasSetup ? moreWidth : -2) <= room) return setFit(widths.length)
      let n = widths.length - 1
      while (n > 1 && upTo(n) + moreWidth > room) n--
      setFit(n)
    }
    work()
    const observer = new ResizeObserver(work)
    observer.observe(slot)
    observer.observe(measure)
    return () => observer.disconnect()
  }, [pillsKey, hasSetup, menuReady])

  const pill = (active: boolean) =>
    cn(
      'nav-control relative isolate flex shrink-0 items-center gap-1 rounded-full px-2.5 py-2 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring/50 2xl:px-3',
      active ? 'text-hero-foreground' : 'text-muted-foreground hover:bg-surface-2 hover:text-foreground',
    )
  const sheetLink = (active: boolean) =>
    cn('nav-control flex items-center gap-3 rounded-2xl px-4 py-3 text-[15px] font-medium transition-colors', active ? 'bg-hero text-hero-foreground' : 'hover:bg-surface-2')

  // Never leave the current page's pill cut off at the edge of the (scrollable) pill bar.
  useEffect(() => {
    const bar = navRef.current
    const current = bar?.querySelector('.nav-active-surface')?.parentElement
    if (!bar || !current) return
    const left = current.offsetLeft, right = left + current.offsetWidth
    if (right > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = right - bar.clientWidth + 8
    else if (left < bar.scrollLeft) bar.scrollLeft = Math.max(0, left - 8)
  }, [pathname, menuReady])

  const activeSurface = <span aria-hidden className="nav-active-surface pointer-events-none absolute inset-0 -z-10 rounded-full bg-hero" />

  return (
    <>
      {switchingRole && (
        <div role="status" aria-live="polite" className="role-transition fixed inset-0 z-[100] grid place-items-center bg-background/95 backdrop-blur-sm">
          <div className="flex items-center gap-4 px-6">
            <span className="role-transition-mark grid size-12 shrink-0 place-items-center rounded-full bg-gold-soft text-foreground"><ArrowRightLeft aria-hidden className="size-5" /></span>
            <div><p className="text-xs text-muted-foreground">Switching role</p><p className="role-transition-name mt-1 text-xl font-medium">{switchingRole.name}</p></div>
          </div>
        </div>
      )}
    <div inert={!!switchingRole} className="flex min-h-svh flex-col">
      <header data-portal={portal} className="app-header sticky top-0 z-30 bg-background/90 backdrop-blur-sm">
        <div className="flex w-full items-center gap-2 px-4 py-3 sm:gap-3 sm:px-6 lg:px-8 lg:py-4">
          <Link to={home} aria-label="RashmiOne Home" className="flex shrink-0 items-center gap-2.5 rounded-full">
            <span aria-hidden className="relative grid size-9 place-items-center rounded-full bg-hero text-sm font-bold text-hero-foreground">
              R
              <span className="absolute right-1.5 bottom-1.5 size-1.5 rounded-full bg-gold" />
            </span>
            {/* the name only where the page pills still fit beside it (a laptop shows the mark alone) */}
            <span className="hidden text-[15px] font-semibold tracking-tight 2xl:inline">RashmiOne</span>
          </Link>

          {/* narrow screens: the brand only - the page's own title is right below */}
          <span className="min-w-0 flex-1 truncate text-[15px] max-[365px]:invisible font-semibold tracking-tight xl:hidden">RashmiOne</span>

          {/* the everyday pages that fit, then "More" with the rest - never cut off; the slot is the room there is */}
          <div ref={slotRef} className="relative hidden min-w-0 flex-1 justify-center xl:flex">
          {/* the hidden copy the fit is measured from (same pill classes, so the same widths at every breakpoint) */}
          {menuReady && (
            <div ref={measureRef} aria-hidden inert className="pointer-events-none invisible absolute top-0 left-0 flex gap-0.5">
              {allPills.map((item) => (
                <span key={item.to} className={pill(false)}>
                  {item.label}
                  {!!item.count && <span className="rounded-full px-1.5 text-xs font-semibold tabular-nums">{item.count}</span>}
                </span>
              ))}
              <span className={pill(false)}>More<span className="rounded-full px-1.5 text-xs font-semibold tabular-nums">{waiting.data || ""}</span><ChevronDown className="size-4" /></span>
            </div>
          )}
          <nav aria-label="Primary" className="relative hidden min-w-0 items-center gap-0.5 rounded-full bg-card p-1.5 shadow-float xl:flex">
            {/* (relative: the pills' offsets, used to keep the current one in view, count from here) */}
            <div ref={navRef} className="relative flex min-w-0 items-center gap-0.5 overflow-x-auto rounded-full [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {/* the items follow the access - bars until accounts.me answers (the page below loads at the same time) */}
            {!menuReady && <NavItemsSkeleton />}
            {menuReady && pillItems.map((item) => (
              <NavLink key={item.to} to={item.to} viewTransition end={item.end} className={pill(isCurrent(item, pathname))}>
                {isCurrent(item, pathname) && activeSurface}
                {item.label}
                {!!item.count && <span className="rounded-full bg-gold px-1.5 text-xs font-semibold text-gold-foreground tabular-nums">{item.count}</span>}
              </NavLink>
            ))}
            </div>
            {menuReady && menuItems.length > 0 && (
              <MorePanel items={menuItems} pathname={pathname} triggerClassName={pill(menuItems.some((item) => isCurrent(item, pathname)))} activeSurface={activeSurface} />
            )}
          </nav>
          </div>

          {menuReady && <WorkspaceSearch key={me.data?.activeRoleId ?? 'ess'} pages={[...mainItems, ...moreItems]} workspace={activeRole} team={team} />}
          {!me.data && <AccountSkeleton />}
          {me.data && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`Switch workspace or manage account: ${activeRole}`}
                  className="nav-control nav-dropdown hidden shrink-0 items-center gap-2.5 rounded-full bg-card py-1.5 pr-3 pl-1.5 text-left shadow-card transition-colors outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/50 xl:flex"
                >
                  <span className="grid size-7 place-items-center rounded-full bg-gold-soft text-xs font-semibold">{me.data.name.slice(0, 1)}</span>
                  <span className="max-w-36 text-sm leading-tight">
                    <span className="block truncate font-medium">{me.data.name}</span>
                    <span className="block truncate text-xs text-muted-foreground">Switch workspace</span>
                  </span>
                  <ChevronDown className="size-4 text-muted-foreground" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" sideOffset={10} className="nav-popup w-52 rounded-2xl p-1.5 shadow-float ring-0">
                  <RoleOptions />
                  {ats.data?.start && <DropdownMenuItem className="rounded-xl px-3 py-2" onClick={() => { if (ats.data?.start) window.location.assign(ats.data.start) }}>
                    <UsersRound /> Open ATS
                  </DropdownMenuItem>}
                  <DropdownMenuSeparator />
                  {/* one's own profile is Employee self-service */}
                  {portal === 'ess' && (
                    <DropdownMenuItem className="rounded-xl px-3 py-2" onClick={() => void navigate('/ess/me')}>
                      <UserRound /> My profile
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem className="rounded-xl px-3 py-2" onClick={() => setAppearanceOpen(true)}>
                    <Palette className="size-4" aria-hidden /> Appearance
                  </DropdownMenuItem>
                  <DropdownMenuItem className="rounded-xl px-3 py-2" onClick={() => void navigate('/change-password')}>
                    <KeyRound /> Change password
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="rounded-xl px-3 py-2" disabled={logout.isPending} onClick={() => logout.mutate({})}>
                    <LogOut /> Log out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <div className="min-w-0 xl:hidden">
                <DropdownMenu>
                  <DropdownMenuTrigger aria-label={`Switch role: ${activeRole}`} className="nav-control nav-dropdown flex h-10 max-w-44 items-center gap-1.5 rounded-full bg-card px-3 text-sm shadow-card outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <ArrowRightLeft aria-hidden className="size-4 shrink-0" /><span className="hidden min-[440px]:inline">Workspace</span><ChevronDown aria-hidden className="size-4 shrink-0" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={8} className="nav-popup w-60 max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 shadow-float ring-0">
                    <RoleOptions />
                  {ats.data?.start && <DropdownMenuItem className="rounded-xl px-3 py-2" onClick={() => { if (ats.data?.start) window.location.assign(ats.data.start) }}>
                    <UsersRound /> Open ATS
                  </DropdownMenuItem>}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="nav-control flex h-10 shrink-0 items-center gap-2 rounded-full bg-card px-4 text-sm font-medium shadow-card transition-colors outline-none hover:bg-surface-2 focus-visible:ring-2 focus-visible:ring-ring/50 xl:hidden"
              >
                <Menu className="size-4" aria-hidden />
                Menu
              </button>
            </>
          )}
        </div>
      </header>

      {/* narrow screens: every page, then the account */}
      {me.data && (
        <Sheet open={menuOpen} onOpenChange={setMenuOpen}>
          <SheetContent side="right" className="sheet-travel gap-0 overflow-y-auto border-0 bg-background">
            <SheetHeader className="flex-row items-center gap-3 p-5 pr-14">
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-gold-soft text-sm font-semibold">{me.data.name.slice(0, 1)}</span>
              <div className="min-w-0">
                <SheetTitle className="truncate">{me.data.name}</SheetTitle>
                <SheetDescription>{me.data.employeeCode}</SheetDescription>
              </div>
            </SheetHeader>
            {/* the everyday pages, then the others in their groups (as the More panel shows them) */}
            <nav aria-label="All pages" className="flex flex-col gap-1 px-3 pb-3">
              {mainItems.map((item) => (
                <NavLink key={item.to} to={item.to} viewTransition end={item.end} onClick={() => setMenuOpen(false)} className={sheetLink(isCurrent(item, pathname))}>
                  {item.label}
                {!!item.count && <span className="ml-auto rounded-full bg-gold px-1.5 text-xs font-semibold text-gold-foreground tabular-nums">{item.count}</span>}
                </NavLink>
              ))}
              {byGroup(moreItems).map((g) => (
                <section key={g.key} aria-label={g.title} className="flex flex-col gap-1">
                  <h3 className="px-4 pt-3 pb-0.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.title}</h3>
                  {g.items.map((item) => {
                    const Icon = item.icon
                    const active = isCurrent(item, pathname)
                    return (
                      <NavLink key={item.to} to={item.to} viewTransition onClick={() => setMenuOpen(false)} className={cn(sheetLink(active), 'py-2')}>
                        <span aria-hidden className={cn('grid size-8 shrink-0 place-items-center rounded-xl', active ? 'bg-hero-foreground/15' : GROUP_TINT[item.group ?? 'setup'])}>{Icon && <Icon className="size-4" />}</span>
                        {item.label}
                      </NavLink>
                    )
                  })}
                </section>
              ))}
            </nav>
            <div className="mt-auto flex flex-col gap-1 border-t border-border px-3 py-3">
              {portal === 'ess' && (
                <NavLink to="/ess/me" onClick={() => setMenuOpen(false)} className={({ isActive }) => sheetLink(isActive)}>
                  <UserRound className="size-4" aria-hidden /> My profile
                </NavLink>
              )}
              <button type="button" className={sheetLink(false)} onClick={() => { setMenuOpen(false); setAppearanceOpen(true) }}>
                <Palette className="size-4" aria-hidden /> Appearance
              </button>
              <NavLink to="/change-password" onClick={() => setMenuOpen(false)} className={({ isActive }) => sheetLink(isActive)}>
                <KeyRound className="size-4" aria-hidden /> Change password
              </NavLink>
              <button type="button" disabled={logout.isPending} onClick={() => logout.mutate({})} className={cn(sheetLink(false), 'text-left disabled:opacity-50')}>
                <LogOut className="size-4" aria-hidden /> Log out
              </button>
            </div>
          </SheetContent>
        </Sheet>
      )}

      <main data-ess={portal === 'ess' && pathname !== home && pathname !== home + '/' ? 'workspace' : undefined} className="w-full min-w-0 flex-1 px-4 pt-4 pb-12 sm:px-6 lg:px-8 lg:pt-5">
        <Appearance key={me.data?.employeeCode} employeeCode={me.data?.employeeCode} open={appearanceOpen} onOpenChange={setAppearanceOpen}>
          <Outlet />
        </Appearance>
      </main>
      {/* a new announcement, once on this device, before anything else (2026-12-16) */}
      <AnnouncementPopup />
    </div>
    </>
  )
}
