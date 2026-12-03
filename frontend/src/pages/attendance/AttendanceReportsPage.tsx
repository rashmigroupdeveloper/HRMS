import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router'
import { usePortal } from '@/hooks/usePortal'
import { orpc } from '@/lib/orpc'
import { AttendanceReportView } from './components/AttendanceReportView'
import { CrextioErrorCard } from './components/CrextioErrorCard'

export function AttendanceReportsPage() {
  const overview = useQuery(orpc.attendance.overview.queryOptions())
  const { to } = usePortal()

  return (
    <div className="crextio-page space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Time &amp; shifts</p>
          <h1 className="mt-0.5 text-2xl font-medium tracking-tight sm:text-3xl">Attendance reports</h1>
          <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground max-sm:hidden">
            Stored work-date register, exception drilldown, and raw biometric audit.
          </p>
        </div>
        <Link
          data-interactive="true"
          className="crextio-glass-card inline-flex min-h-9 items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          to={to('/team-attendance')}
        >
          <ArrowLeft className="size-3.5 text-muted-foreground" aria-hidden />
          <span className="sm:hidden">Team</span>
          <span className="hidden sm:inline">Team attendance</span>
        </Link>
      </header>
      <CrextioErrorCard error={overview.error} onRetry={() => void overview.refetch()} title="Could not reach the attendance service" />
      <AttendanceReportView overview={overview.data} overviewFailed={overview.isError} />
    </div>
  )
}
