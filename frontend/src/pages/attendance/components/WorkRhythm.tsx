import { useLayoutEffect, useRef, useState } from 'react'
import { formatDate, todayDay } from '@/lib/utils'
import { hours, STATUS, type MonthDay } from './labels'

// Each column is a day in the actual cycle. The calendar owns selection and its detail panel.
export function WorkRhythm({ days, open, pick }: { days: MonthDay[]; open: MonthDay; pick: (date: Date) => void }) {
  const [preview, setPreview] = useState<MonthDay | null>(null)
  const active = preview && days.includes(preview) ? preview : open
  const selected = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const button = selected.current
    const strip = button?.parentElement
    if (!button || !strip) return
    const center = () => {
      strip.scrollLeft = button.offsetLeft - (strip.clientWidth - button.offsetWidth) / 2
    }
    center()
    const observer = new ResizeObserver(center)
    observer.observe(strip)
    return () => observer.disconnect()
  }, [open])
  const peak = Math.max(60, ...days.map(d => d.workedMinutes ?? 0))
  const caption = (d: MonthDay) => [
    formatDate(d.date), d.status ? STATUS[d.status].label : d.planned === 'WEEKLY_OFF' || d.planned === 'HOLIDAY' ? STATUS[d.planned].label : d.date > todayDay() ? 'Scheduled' : 'No record',
    d.workedMinutes ? hours(d.workedMinutes) : null,
  ].filter(Boolean).join(' · ')
  return (
    <div className="cycle-chart min-w-0">
      <div className="ess-rhythm min-w-0 rounded-3xl bg-hero px-4 py-3 text-hero-foreground">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 className="text-sm font-medium">Hours by date</h3>
          <p className="text-xs text-gold tabular-nums">{caption(active)}</p>
        </div>
        <div className="relative mt-2 flex overflow-x-auto" onMouseLeave={() => setPreview(null)}>
          {days.map((day, i) => (
            <button key={day.date.getTime()} ref={day === open ? selected : null} type="button" aria-label={caption(day)} aria-pressed={day === open}
              disabled={!day.employed} onMouseEnter={() => setPreview(day)} onFocus={() => setPreview(day)}
              onBlur={() => setPreview(null)} onClick={() => { setPreview(null); pick(day.date) }}
              className="flex min-w-8 sm:min-w-6 flex-1 flex-col items-center gap-1 rounded-full py-1 text-xs tabular-nums hover:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold disabled:opacity-30">
              <span aria-hidden className="ess-column">
                <span style={{ height: (day.workedMinutes ? Math.max(11, day.workedMinutes / peak * 100) : 0) + '%', animationDelay: i * 12 + 'ms' }} />
              </span>
              <span aria-hidden>{day.date.getUTCDate()}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
