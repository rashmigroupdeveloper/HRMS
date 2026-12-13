import { ArrowUpRight, CalendarDays } from 'lucide-react'
import { Link } from 'react-router'
import { Skeleton } from '@/components/ui/skeleton'
import { cn, toDateInput } from '@/lib/utils'
import { hours, STATUS, type MonthDay } from '@/pages/attendance/components/labels'
import { shortDay, WEEKDAY_SHORT } from './home-labels'
import { TILE } from './HomeParts'

function dayLabel(d: MonthDay) {
  if (!d.employed) return 'Outside employment'
  if (d.firstHalf && d.secondHalf && d.firstHalf !== d.secondHalf) {
    return STATUS[d.firstHalf].label + ' / ' + STATUS[d.secondHalf].label
  }
  if (d.status) return STATUS[d.status].label
  if (d.planned === 'HOLIDAY') return 'Holiday'
  if (d.planned === 'WEEKLY_OFF') return 'Weekly off'
  return d.inAt ? 'Punched in' : 'Scheduled'
}

export function HomeCalendar({ days, today, selected, selectedDay, choose }: {
  days: MonthDay[] | undefined
  today: Date
  selected: string
  selectedDay: MonthDay | undefined
  choose: (date: string) => void
}) {
  const current = selectedDay ?? days?.find(d => toDateInput(d.date) === selected)
  return <section className={cn(TILE, 'ess-calendar')}>
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-xl">Attendance calendar</h2>
      <button type="button" onClick={() => choose(toDateInput(today))} className="min-h-9 rounded-full bg-surface-2 px-3 text-xs hover:bg-gold-soft">Today</button>
    </div>
    <div className="ess-calendar-body">
      <div className="grid grid-cols-7 text-center text-xs tabular-nums">
        {WEEKDAY_SHORT.map(d => <span className="pb-1.5 text-muted-foreground" key={d}>{d}</span>)}
        {days ? days.map((d,i) => {
          const key = toDateInput(d.date)
          const issue = [d.firstHalf,d.secondHalf].some(s => s === 'ABSENT' || s === 'MISSED_PUNCH')
          return <button type="button" key={key} aria-label={shortDay(d.date) + ' · ' + dayLabel(d)}
            aria-current={+d.date === +today ? 'date' : undefined} aria-pressed={key === selected}
            style={i === 0 ? {gridColumnStart:(d.date.getUTCDay()+6)%7+1} : undefined}
            className={cn('ess-date', !d.employed || d.date > today ? 'text-muted-foreground' : 'font-medium')}
            onClick={() => choose(key)}>
            {d.date.getUTCDate()}
            <span aria-hidden className={cn('absolute bottom-1 size-1 rounded-full', !d.employed ? '' : issue ? 'bg-destructive' : d.status === 'LEAVE' ? 'bg-gold' : d.workedMinutes ? 'bg-positive' : d.planned !== 'WORK' && 'bg-foreground/35')} />
          </button>
        }) : Array.from({length:35},(_,i) => <Skeleton key={i} className="m-auto my-2 size-5 rounded-full" />)}
      </div>
      {current ? <div className="ess-day-detail" aria-live="polite">
        <div key={+current.date} className="ess-day-copy">
          <p className="flex items-center gap-2 text-xs"><CalendarDays size={15} aria-hidden />{shortDay(current.date)}</p>
          <p className="mt-2 text-xl leading-tight tracking-tight">{dayLabel(current)}</p>
          {current.employed && <p className="mt-1 text-xs leading-relaxed">{current.holiday ?? (current.planned === 'WORK' ? current.shift?.name : null)}</p>}
          {current.inAt && <p className="mt-2 text-xs tabular-nums">{current.inAt} – {current.outAt ?? 'No out punch'}{current.outAt && ' · ' + hours(current.workedMinutes)}</p>}
        </div>
        <Link to="/ess/attendance" className="inline-flex min-h-9 items-center gap-1 text-xs font-medium hover:underline">My attendance <ArrowUpRight aria-hidden size={15}/></Link>
      </div> : days ? <p className="ess-day-detail text-sm">This date is outside the current attendance cycle.</p> : <Skeleton className="min-h-24 rounded-2xl" />}
    </div>
  </section>
}
