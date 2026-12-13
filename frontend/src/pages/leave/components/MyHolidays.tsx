import { useQuery } from '@tanstack/react-query'
import { CalendarPlus } from 'lucide-react'
import { useState } from 'react'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { MyHolidayListNameSkeleton, MyHolidaysSkeleton } from '@/components/skeletons/leave/MyHolidaysSkeleton'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { cn, formatDate, todayDay } from '@/lib/utils'
import { HOLIDAY_PORTION, segment, SEGMENTS, toneOf } from '@/pages/attendance/components/labels'
import type { Application, Balance } from './labels'

// My holidays (the user, 2026-11-24): the holidays of the employee's own holiday list - not every company's calendar. The
// automatic ones are days off; an on-application one (a restricted / election holiday) is theirs to apply for from its
// leave type's balance: Apply, then Waiting / Taken - approved, the day is a holiday for them.
export function MyHolidays({ balances, applications, onApply }: { balances: Balance[] | undefined; applications: Application[] | undefined; onApply: (typeId: number, date: Date) => void }) {
  const thisYear = todayDay().getUTCFullYear()
  const [year, setYear] = useState(thisYear)
  const mine = useQuery(orpc.attendance.holidays.mine.queryOptions({ input: { year } }))
  const today = todayDay()
  const m = mine.data
  const [filter, setFilter] = useState('all')
  const upcoming = m?.holidays.filter(h => h.date >= today) ?? []
  const next = upcoming[0]
  const visible = filter === 'upcoming' ? upcoming : filter === 'optional'
    ? m?.holidays.filter(h => h.mode === 'ON_APPLICATION') ?? [] : m?.holidays ?? []
  const daysAway = next ? Math.round((next.date.getTime() - today.getTime()) / 86400000) : 0
  // their leave taking the holiday (waiting or approved), and what is left of its type
  const takenOn = (typeId: number, date: Date) =>
    applications?.find((a) => a.leaveType.id === typeId && a.fromDate <= date && a.toDate >= date && (a.status === 'PENDING' || a.status === 'APPROVED'))
  const left = (typeId: number) => balances?.find((b) => b.leaveType.id === typeId)?.available ?? 0
  return (
    <section className="space-y-3 surface-card p-4 shadow-card sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-light tracking-tight">Holidays</h2>
          <p className="text-xs text-muted-foreground">
            {!m ? (
              <>
                Your holiday list: <MyHolidayListNameSkeleton />
              </>
            ) : m.holidayList ? (
              `Your holiday list: ${m.holidayList.name}`
            ) : (
              'You have no holiday list yet - HR gives one.'
            )}
            {m?.next && ` · ${m.next.holidayList.name} from ${formatDate(m.next.from)}`}
          </p>
        </div>
        <div className={SEGMENTS}>
          {[thisYear, thisYear + 1].map((y) => (
            <button key={y} type="button" aria-pressed={year === y} onClick={() => { setYear(y); setFilter('all') }} className={segment(year === y)}>
              {y}
            </button>
          ))}
        </div>
      </div>
      <FormError error={mine.error} />
      {mine.isPending && <MyHolidaysSkeleton label="Loading your holidays" />}
      {m && !m.holidays.length && <p className="py-2 text-sm text-muted-foreground">No holidays in {year} on your list yet.</p>}
      {m && m.holidays.length > 0 && (
        <>
          {next && (
            <div className="ess-holiday flex flex-wrap items-center gap-5 rounded-3xl bg-hero p-5 text-hero-foreground">
              <div className="flex min-w-0 flex-1 basis-52 items-center gap-4">
                <div className="rounded-full bg-gold px-4 py-3 text-center text-sm text-gold-foreground">
                  {next.date.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' })}
                  <span className="block text-3xl font-light">{next.date.getUTCDate()}</span>
                </div>
                <div key={next.id} className="ess-reveal min-w-0">
                  <p className="text-sm text-gold">{daysAway ? `In ${daysAway} day${daysAway === 1 ? '' : 's'}` : 'Today'}</p>
                  <h3 className="text-2xl font-light tracking-tight [overflow-wrap:anywhere]">{next.name}</h3>
                  <p className="text-sm">{next.date.toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' })} · {next.mode === 'AUTOMATIC' ? HOLIDAY_PORTION[next.portion] : 'Optional holiday'}</p>
                </div>
              </div>
              <div className="grid w-full max-w-sm grid-cols-7 gap-1 text-center text-xs" aria-hidden>
                {Array.from({ length: 7 }, (_, i) => {
                  const day = new Date(next.date.getTime() + (i - (next.date.getUTCDay() + 6) % 7) * 86400000)
                  return (
                    <div key={i} className={cn('rounded-full py-3', day.getTime() === next.date.getTime() ? 'bg-gold text-gold-foreground' : 'bg-white/10')}>
                      {day.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}
                      <span className="mt-2 block text-base">{day.getUTCDate()}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          <div className={SEGMENTS}>
            {['all', 'upcoming', 'optional'].map(key => (
              <button type="button" key={key} aria-pressed={filter === key} onClick={() => setFilter(key)} className={segment(filter === key)}>
                {key === 'all' ? 'All' : key === 'upcoming' ? 'Upcoming' : 'Optional'}
              </button>
            ))}
          </div>
          {!visible.length && <p role="status" className="py-3 text-sm text-muted-foreground">No {filter} holidays in {year}.</p>}
          <ul className="divide-y text-sm">
            {visible.map((h) => {
              const past = h.date < today
              const applied = h.leaveType ? takenOn(h.leaveType.id, h.date) : undefined
              return (
                <li key={h.id} className={cn('flex flex-wrap items-center justify-between gap-2 py-2', past && !applied && 'opacity-60')}>
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium tabular-nums">{formatDate(h.date)}</span>
                    <span>{h.name}</span>
                    <Pill tone={toneOf(h.category.tone)}>{h.category.name}</Pill>
                    <span className="text-xs text-muted-foreground">
                      {h.mode === 'AUTOMATIC'
                        ? HOLIDAY_PORTION[h.portion]
                        : `Optional · ${h.leaveType?.code} · ${left(h.leaveType!.id)} left${h.allowHalfDay ? ' · half day allowed' : ''}`}
                    </span>
                  </span>
                  {h.mode === 'ON_APPLICATION' && h.leaveType && (
                    <span className="flex items-center gap-2">
                      {applied ? (
                        <Pill tone={applied.status === 'APPROVED' ? 'positive' : 'info'}>{applied.status === 'APPROVED' ? 'Taken' : 'Waiting'}</Pill>
                      ) : left(h.leaveType.id) > 0 ? (
                        <Button variant="secondary" size="sm" onClick={() => onApply(h.leaveType!.id, h.date)}>
                          <CalendarPlus /> Apply
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">No {h.leaveType.code} left</span>
                      )}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}
