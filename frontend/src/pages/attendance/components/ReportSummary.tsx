import { Skeleton } from '@/components/ui/skeleton'
import type { client } from '@/lib/orpc'
import { cn } from '@/lib/utils'
import { AttendanceRingGauge } from './CrextioAttendanceCharts'
import { hours, STATUS } from './labels'
import { REPORT_SUMMARY_NOTE } from './report-labels'

type ReportData = Awaited<ReturnType<typeof client.attendance.reports.list>>
type ExceptionKind = 'ANY' | 'LATE' | 'EARLY' | 'ABSENT' | 'MISSED_PUNCH'

// Crextio Gradient-Shell Analytics Hero for Attendance Reports.
// Shared directly with AttendanceReportsSkeleton (`loading` prop) so loading and loaded layouts stay aligned 1:1.
export function ReportSummary({
  summary,
  breakdown,
  mode,
  activeException,
  onSelectException,
  loading = false,
}: {
  summary?: ReportData['summary']
  breakdown?: ReportData['breakdown']
  mode?: 'DETAIL' | 'EXCEPTIONS'
  activeException?: ExceptionKind
  onSelectException?: (kind: Exclude<ExceptionKind, 'ANY'>) => void
  loading?: boolean
}) {
  const days = summary?.days ?? 0
  const people = summary?.people ?? 0
  const workedMinutes = summary?.workedMinutes ?? 0

  const countStatus = (key: keyof typeof STATUS) => breakdown?.statuses.find((s) => s.status === key)?.count ?? 0
  const presentCount = countStatus('PRESENT') + countStatus('ON_DUTY')
  const halfDayCount = countStatus('HALF_DAY')
  const absentCount = countStatus('ABSENT')
  const missedCount = countStatus('MISSED_PUNCH')
  const leaveOffCount = countStatus('LEAVE') + countStatus('WEEKLY_OFF') + countStatus('HOLIDAY')
  const cleanPct = days > 0 ? Math.round((presentCount / days) * 100) : 0

  const exceptionCards: { key: Exclude<ExceptionKind, 'ANY'>; label: string; value?: number; dot: string }[] = [
    { key: 'LATE', label: 'Late arrivals', value: summary?.late, dot: 'bg-warning' },
    { key: 'EARLY', label: 'Early departures', value: summary?.early, dot: 'bg-warning' },
    { key: 'ABSENT', label: 'Absent days', value: summary?.absent, dot: 'bg-destructive' },
    { key: 'MISSED_PUNCH', label: 'Missed punches', value: summary?.missedPunch, dot: 'bg-destructive' },
  ]

  const distribution = [
    { label: 'Present / OD', value: presentCount, cls: 'bg-positive' },
    { label: 'Half day', value: halfDayCount, cls: 'bg-[var(--crextio-accent)]' },
    { label: 'Leave / Off', value: leaveOffCount, cls: 'bg-muted-foreground/30' },
    { label: 'Absent / MP', value: absentCount + missedCount, cls: 'bg-destructive' },
  ].filter((d) => d.value > 0)

  return (
    <section className="crextio-shell crextio-enter">
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Left Dark Surface */}
        <div className="crextio-dark-surface min-w-0 flex flex-col justify-between gap-4 p-5 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full bg-hero-foreground/10 px-2.5 py-1 text-[11px] font-medium text-hero-foreground">
              Stored day register
            </span>
            {loading ? (
              <Skeleton className="h-4 w-20 rounded-full bg-hero-foreground/10" />
            ) : (
              <span className="text-xs text-hero-muted tabular-nums">
                {people.toLocaleString('en-IN')} {people === 1 ? 'person' : 'people'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-4">
            {loading ? (
              <div className="grid size-36 shrink-0 place-items-center sm:size-40">
                <Skeleton className="size-32 rounded-full bg-hero-foreground/10" />
              </div>
            ) : (
              <AttendanceRingGauge
                valueLabel={`${cleanPct}%`}
                subLabel="present / OD"
                total={Math.max(days, 1)}
                ariaLabel={`${cleanPct}% of ${days} matching days are Present or On duty`}
                segments={[
                  { label: 'Present / OD', value: presentCount, strokeClass: 'stroke-[var(--crextio-accent)]' },
                  { label: 'Half day', value: halfDayCount, strokeClass: 'stroke-warning' },
                  { label: 'Absent / MP', value: absentCount + missedCount, strokeClass: 'stroke-destructive' },
                  { label: 'Leave / Off', value: leaveOffCount, strokeClass: 'stroke-hero-foreground/20' },
                ]}
              />
            )}

            <div className="min-w-0 flex-1 space-y-1.5">
              <p className="text-xs text-hero-muted">Matching days</p>
              {loading ? (
                <Skeleton className="h-10 w-24 rounded-xl bg-hero-foreground/10" />
              ) : (
                <p className="crextio-display text-hero-foreground">{days.toLocaleString('en-IN')}</p>
              )}
              <p className="text-xs text-hero-muted tabular-nums">
                {loading ? (
                  <Skeleton className="mt-1 inline-block h-3.5 w-24 rounded bg-hero-foreground/10" />
                ) : (
                  <>{workedMinutes ? hours(workedMinutes) : '0h'} worked</>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hero-foreground/10 pt-3 text-xs text-hero-muted tabular-nums">
            <span>Punches: {loading ? '—' : (summary?.punches ?? 0).toLocaleString('en-IN')}</span>
            <span>
              Late {loading ? '—' : `${summary?.lateMinutes ?? 0}m`} · Early {loading ? '—' : `${summary?.earlyMinutes ?? 0}m`}
            </span>
          </div>
        </div>

        {/* Right Glass Cards */}
        <div className="crextio-glass flex flex-col justify-between gap-4 p-4 sm:p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-foreground">Exception &amp; period overview</h2>
              <p className="text-xs text-muted-foreground">{REPORT_SUMMARY_NOTE}</p>
            </div>
            {mode === 'EXCEPTIONS' && activeException && activeException !== 'ANY' && onSelectException && (
              <button
                type="button"
                onClick={() => onSelectException(activeException)}
                className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-foreground hover:bg-surface-2/80"
              >
                Show all days
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {exceptionCards.map((card) => {
              const active = mode === 'EXCEPTIONS' && activeException === card.key
              return (
                <button
                  key={card.key}
                  type="button"
                  disabled={loading || !onSelectException}
                  aria-pressed={active}
                  data-interactive={!loading && !!onSelectException}
                  data-active={active}
                  onClick={() => onSelectException?.(card.key)}
                  className="crextio-glass-card flex flex-col justify-between gap-2 p-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
                >
                  <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate font-medium">{card.label}</span>
                    <span className={cn('size-2 shrink-0 rounded-full', card.dot)} aria-hidden />
                  </span>
                  {loading ? (
                    <Skeleton className="h-7 w-14 rounded-lg" />
                  ) : (
                    <span className="text-2xl leading-none font-medium tracking-tight text-foreground tabular-nums">
                      {(card.value ?? 0).toLocaleString('en-IN')}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="space-y-1.5">
            {loading ? (
              <Skeleton className="h-2.5 w-full rounded-full" />
            ) : (
              <>
                <div className="flex h-2.5 w-full gap-1 overflow-hidden rounded-full bg-surface-2" role="img" aria-label="Stored attendance status split">
                  {distribution.length === 0 ? (
                    <span className="h-full flex-1 bg-surface-2" />
                  ) : (
                    distribution.map((d) => (
                      <span key={d.label} className={cn('crextio-bar-fill h-full rounded-full', d.cls)} style={{ flex: `${d.value} 1 0%` }} />
                    ))
                  )}
                </div>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                  {distribution.map((d) => (
                    <li key={d.label} className="inline-flex items-center gap-1.5">
                      <span className={cn('size-2 rounded-full', d.cls)} aria-hidden />
                      <span className="font-medium text-foreground tabular-nums">{d.value.toLocaleString('en-IN')}</span> {d.label}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
