import { FormError } from '@/components/FormError'
import { HomeWeekBarsSkeleton } from '@/components/skeletons/home/HomeWidgetsSkeleton'
import { cn, toDateInput } from '@/lib/utils'
import { hours, type Overview, STATUS } from '@/pages/attendance/components/labels'
import { CardTitle, CornerLink, TILE } from './HomeParts'
import { WEEKDAY_SHORT, weekOf } from './home-labels'
import { useMyDays } from './useMyDays'

// Bars encode time only. Attendance exceptions and leave are marked separately.
const FULL = 600 // a 10-hour day fills the bar

export function HomeWeek({ overview, selected, choose }: { overview: Overview; selected: string; choose: (date: string) => void }) {
  const my = useMyDays(overview)
  const today = overview.today
  const week = weekOf(today.date)
  const days = week.map((date) => {
    const isToday = date.getTime() === today.date.getTime()
    const d = my.days.find((x) => x.date.getTime() === date.getTime())
    const minutes = isToday ? (today.outAt ? today.workedMinutes : 0) : (d?.workedMinutes ?? 0)
    const status = isToday ? today.status : (d?.status ?? null)
    const planned = isToday ? today.planned : (d?.planned ?? null)
    // A missing calculated Out does not prove current presence; incomplete evidence keeps its missed-punch tone.
    return { date, isToday, future: date > today.date, minutes, status, planned }
  })
  const total = days.reduce((n, d) => n + d.minutes, 0)
  const worked = days.filter((d) => d.minutes > 0).length
  const active = days.find(d => toDateInput(d.date) === selected)
  const detail = (d: typeof days[number]) => d.minutes ? hours(d.minutes) : d.status ? STATUS[d.status].label : d.planned === 'WEEKLY_OFF' ? 'Weekly off' : d.planned === 'HOLIDAY' ? 'Holiday' : d.future ? 'Upcoming' : 'No hours recorded'
  return (
    <section className={TILE}>
      <CardTitle title="My week" action={<CornerLink to="/ess/attendance" label="Open my attendance" />} />
      <div className="mt-1 flex items-end gap-3">
        <span className="text-[42px] leading-none font-light tabular-nums">{my.pending ? '—' : (total / 60).toFixed(1)}<span className="ml-1 text-xl">h</span></span>
        <span className="pb-1 text-xs leading-tight text-muted-foreground">Worked this week{worked > 0 && <><br />{hours(Math.round(total / worked))} a day</>}</span>
      </div>
      <FormError error={my.error} />
      {my.pending ? (
        <HomeWeekBarsSkeleton />
      ) : (
        <div className="ess-week" role="group" aria-label="Daily hours">
          <div className="mb-2 flex items-center justify-between gap-1 text-xs text-muted-foreground" aria-live="polite">
            <span>{active ? active.date.toLocaleDateString('en-IN', {weekday:'short', day:'numeric', month:'short', timeZone:'UTC'}) : 'This week'}</span>
            <span className="ess-week-status" key={selected}>{active ? detail(active) : 'Select a day'}</span>
          </div>
          <div className="ess-bars">
            {days.map((d,i) => {
              const key = toDateInput(d.date)
              const short = d.status === 'ABSENT' || d.status === 'MISSED_PUNCH'
              const height = d.minutes ? Math.max(8, Math.min(100, d.minutes / FULL * 100)) : 0
              return <button type="button" key={key} aria-pressed={selected === key}
                aria-label={WEEKDAY_SHORT[i] + ' · ' + detail(d)} onClick={() => choose(key)}>
                <span className="ess-track">
                  {height > 0 && <span className="home-rise" style={{height: height+'%', animationDelay: i*55+'ms'}} />}
                </span>
                <span className={cn('size-1.5 rounded-full', short ? 'bg-destructive/65' : d.status === 'LEAVE' ? 'bg-gold' : 'bg-foreground/30')} />
                <span className="text-xs">{WEEKDAY_SHORT[i]}</span>
              </button>
            })}
          </div>
        </div>
      )}
    </section>
  )
}
