import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useSearchParams } from 'react-router'
import { FormError } from '@/components/FormError'
import { TodayCardSkeleton } from '@/components/skeletons/common/TodayCardSkeleton'
import { TodayCard } from '@/components/TodayCard'
import { Button } from '@/components/ui/button'
import { InfoTip } from '@/components/InfoTip'
import { MapPin } from 'lucide-react'
import { client, orpc } from '@/lib/orpc'
import './personal-attendance.css'
import { MyAttendance } from './components/MyAttendance'

// My attendance (everyone): one's own days from the biometric punches and one's shift changes. Others' attendance and the
// setup are pages of their own in the menu since 2026-11-22 (the user) - Team attendance, Attendance setup.
// Links from before that (/attendance?tab=...) go on to them.
const OLD_TABS: Record<string, string> = {
  team: '/ess/team-attendance',
  department: '/ess/team-attendance?view=department',
  all: '/manage/team-attendance?view=all',
  roster: '/manage/attendance-setup?part=roster',
  setup: '/manage/attendance-setup',
}

export function MyAttendancePage() {
  const overview = useQuery(orpc.attendance.overview.queryOptions())
  const [params] = useSearchParams()
  const moved = OLD_TABS[params.get('tab') ?? '']
  if (moved) return <Navigate to={moved} replace />
  // today's card, one line (attendance-today in personal-attendance.css)
  const today = overview.data ? <TodayCard className="attendance-today" today={overview.data.today} /> : !overview.error && <TodayCardSkeleton className="attendance-today" label="Loading today's attendance" />

  return (
    // page-compact: drawn at 80% on a laptop / desktop (the user, 2026-12-11 - index.css)
    <div className="page-compact personal-attendance space-y-4">
      {/* no title row on a laptop (the user, 2026-12-16): from lg today's card sits in the cycle card's top row, and from
          xl - where AppLayout's menu names the page - the title is for screen readers only. Narrower, the title and
          today's card keep their row (a tablet's cycle row has no room for the card). */}
      <div className="flex flex-wrap items-center justify-between gap-3 xl:contents">
        <h1 className="page-title xl:sr-only">My attendance</h1>
        <div className="contents lg:hidden">{today}</div>
      </div>
      {overview.data?.mobileSite && <MobileAttendance site={overview.data.mobileSite} />}
      {overview.data?.trackedDuty && (
        <p className="surface-card flex items-center gap-2 px-4 py-3 text-sm">
          <MapPin className="size-5 shrink-0" />
          {overview.data.trackedDuty.session ? 'You are on tracked duty. Punch out in the RashmiOne app.' : 'Your punches are tracked duty: punch in and out in the RashmiOne app.'}
        </p>
      )}
      <FormError error={overview.error} />
      <MyAttendance today={<div className="hidden lg:contents">{today}</div>} />
    </div>
  )
}

function MobileAttendance({ site }: { site: NonNullable<Awaited<ReturnType<typeof client.attendance.overview>>['mobileSite']> }) {
  const cache = useQueryClient()
  const punch = useMutation({
    mutationFn: async (direction: 'IN' | 'OUT') => {
      if (!navigator.geolocation) throw new Error('Open this page over HTTPS in a browser with location support.')
      const position = await new Promise<GeolocationPosition>((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(resolve, error => reject(new Error(error.code === 1
          ? 'Allow location access in your browser settings and try again.'
          : 'Location unavailable. Check GPS and try again.')), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }),
      )
      const { latitude, longitude, accuracy } = position.coords
      return client.attendance.punches.mobile({ direction, latitude, longitude, accuracyMeters: accuracy, capturedAt: new Date(position.timestamp) })
    },
    retry: false,
    onSuccess: () => void cache.invalidateQueries({ queryKey: orpc.attendance.key() }),
  })
  return (
    <section aria-label="Mobile attendance" className="surface-card px-4 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <MapPin className="size-5 shrink-0" />
          <div className="min-w-0">
            <div className="flex items-center gap-1">
              <span className="truncate font-medium">{site.name}</span>
              <InfoTip label="How location is used" className="size-9">
                Each punch checks your current location once. We save the site, distance and accuracy, without your coordinates.
              </InfoTip>
            </div>
            <p className="text-xs text-muted-foreground">{site.radiusMeters} m radius · {site.timezone}</p>
          </div>
        </div>
        <div className="flex gap-2 max-sm:w-full">
          {(['IN', 'OUT'] as const).map(direction => (
            <Button key={direction} className="min-h-10 flex-1" variant={direction === 'IN' ? 'gold' : 'outline'}
              disabled={punch.isPending} onClick={() => punch.mutate(direction)}>
              {punch.isPending && punch.variables === direction ? 'Locating…' : direction === 'IN' ? 'Punch in' : 'Punch out'}
            </Button>
          ))}
        </div>
      </div>
      <FormError error={punch.error} />
      {punch.data && <p role="status" className="mt-2 text-sm font-medium">{punch.data.direction === 'IN' ? 'In' : 'Out'} recorded at {punch.data.time}</p>}
    </section>
  )
}
