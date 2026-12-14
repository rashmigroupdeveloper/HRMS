import { AccessDenied } from '@/components/RouteGuards'
import { useQuery } from '@tanstack/react-query'
import './team-attendance.css'
import { useAccess } from '@/hooks/useAccess'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { SETUP_ICONS, SETUP_PARTS } from './components/labels'
import { ChevronDown, Settings2, ArrowUpRight } from 'lucide-react'
import { Link, Navigate, useSearchParams } from 'react-router'
import { SegmentedControl } from '@/components/SegmentedControl'
import { usePortal } from '@/hooks/usePortal'
import { TeamAttendanceSkeleton } from '@/components/skeletons/attendance/TeamAttendanceSkeleton'
import { orpc } from '@/lib/orpc'
import { CrextioErrorCard } from './components/CrextioErrorCard'
import { type TeamView, teamViews } from './components/labels'
import { PeopleView } from './components/PeopleView'

// Team attendance (its own menu item since 2026-11-22 - the user): others' attendance - a manager's reporting tree, the
// employees whose HOD they are (view only) and everyone (Attendance: View). (The roster is in the attendance setup.)
// A switch between the views the viewer has (only when there are two or more); the open one is in the address
// (?view=all). Nobody to see: explain the missing access. The backend checks every call.
const SUBTITLE: Record<TeamView, string> = {
  team: 'Full team includes your direct reports and everyone who reports through them.',
  department: 'The employees whose HOD you are: who is in today, and their month.',
  all: 'Check daily punches or review an attendance cycle.',
}

export function TeamAttendancePage() {
  const overview = useQuery(orpc.attendance.overview.queryOptions())
  const { to, portal } = usePortal()
  const { can } = useAccess()
  const [params, setParams] = useSearchParams()
  const o = overview.data
  const views = o ? teamViews(o) : []
  const asked = params.get('view')
  const view = views.find(([value]) => value === asked)?.[0] ?? views[0]?.[0]
  // the roster moved to the attendance setup (2026-11-22)
  if (asked === 'roster') return <Navigate to="/manage/attendance-setup?part=roster" replace />
  // nobody to see: one's own attendance (self-service), or the role portal's home
  if (o && !view) return <AccessDenied />
  // before the views are known: the asked one's line (the first view's otherwise)
  const subtitle = SUBTITLE[(view ?? asked ?? 'team') as TeamView] ?? SUBTITLE.team

  return (
    <div className="crextio-page space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="page-title">{portal === 'manage' ? 'Attendance' : 'Team attendance'}</h1>
          <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground max-sm:hidden">{subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {o && view && views.length > 1 && (
            <SegmentedControl
              tone="hero"
              label="Whose attendance"
              value={view}
              onChange={(value) => setParams({ view: value }, { replace: true })}
              options={views.map(([value, label]) => ({ value, label }))}
            />
          )}
          {portal === 'manage' && can('ATTENDANCE_SETUP') && (
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex h-9 items-center gap-2 rounded-full bg-hero px-4 text-sm text-hero-foreground">
                <Settings2 className="size-4" /> Attendance tools <ChevronDown className="size-4" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {SETUP_PARTS.map(([key, label]) => {
                  const Icon = SETUP_ICONS[key]
                  return <DropdownMenuItem key={key} render={<Link to={`/manage/attendance-setup?part=${key}`} />}>
                    <Icon /> {key === 'punches' ? 'Punches & imports' : label}
                  </DropdownMenuItem>
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Link
            to={to('/attendance-reports')}
            data-interactive="true"
            className="crextio-glass-card inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="hidden sm:inline">Attendance reports</span><span className="sm:hidden">Reports</span>
            <ArrowUpRight className="size-3.5 text-muted-foreground" aria-hidden />
          </Link>
        </div>
      </header>
      <CrextioErrorCard error={overview.error} onRetry={() => void overview.refetch()} title="Could not reach the attendance service" />
      {!o && !overview.error && <TeamAttendanceSkeleton label="Loading team attendance" team={(asked ?? 'team') === 'team'} />}
      {o && view && (
        <>
          {/* a key per view: each starts afresh (its own day, search and company) */}
          {view === 'team' && <PeopleView key="team" scope="TEAM" canEdit={o.canEdit} />}
          {view === 'department' && <PeopleView key="department" scope="DEPARTMENT" canEdit={o.canEdit} />}
          {view === 'all' && <PeopleView key="all" scope="ALL" canEdit={o.canEdit} />}
        </>
      )}
    </div>
  )
}
