import { Pill, type Tone } from '@/components/Pill'
import { hours, NOT_TRACKED_DAY_NOTE, type Overview, STATUS } from '@/pages/attendance/components/labels'
import { CardTitle, CornerLink, TILE } from './HomeParts'
import { MY_DAY_NOTE, MY_DAY_TILES, shortDay, span } from './home-labels'
import { useNow } from './useNow'

// Shift progress uses scheduled hours. On days without a shift the dial shows the IST clock.
type Today = Overview['today']

// approved leave / on duty for the whole day
const awayAllDay = (t: Today) => (t.covers.length === 2 && t.covers[0]!.label === t.covers[1]!.label && t.covers[0]!.status !== 'PRESENT' ? t.covers[0]! : null)
const notTracked = (t: Today) => t.notTracked || !!t.note?.includes(NOT_TRACKED_DAY_NOTE)

function headline(t: Today): { label: string; tone: Tone } {
  if (notTracked(t)) return { label: 'Not tracked', tone: 'neutral' }
  if (t.status) return { label: STATUS[t.status].label, tone: STATUS[t.status].tone }
  if (t.inAt && !t.outAt) return { label: 'Out unconfirmed', tone: 'warning' }
  const away = awayAllDay(t)
  if (away) return away.status === 'LEAVE' ? { label: 'On leave', tone: 'gold' } : { label: 'On duty', tone: 'positive' }
  if (t.planned === 'HOLIDAY') return { label: 'Holiday', tone: 'info' }
  if (t.planned === 'WEEKLY_OFF') return { label: 'Weekly off', tone: 'neutral' }
  return { label: 'Not in yet', tone: 'neutral' }
}

function dayOff(t: Today) {
  if (t.inAt || t.outAt) return null
  if (notTracked(t)) return 'Attendance is not tracked'
  const away = awayAllDay(t)
  if (away) return away.label || (away.status === 'LEAVE' ? 'On leave' : 'On duty')
  if (t.planned === 'HOLIDAY') return t.holiday || 'Holiday'
  if (t.planned === 'WEEKLY_OFF') return 'No shift scheduled'
  return null
}

const R = 67
const CIRCUMFERENCE = 2 * Math.PI * R

export function HomeToday({ overview }: { overview: Overview }) {
  const t = overview.today
  const now = useNow()
  const top = headline(t)
  const off = dayOff(t)
  const shift = !off && !notTracked(t) ? t.shiftHours : null
  const start = shift?.startsAt.getTime() ?? 0
  const end = shift?.endsAt.getTime() ?? 0
  const share = shift && end > start ? Math.min(1, Math.max(0, (now.getTime() - start) / (end - start))) : 0
  const where = !shift ? null : now.getTime() < start ? `starts in ${span((start - now.getTime()) / 60_000)}` : now.getTime() < end ? `ends in ${span((end - now.getTime()) / 60_000)}` : 'over for today'
  const time = now.toLocaleTimeString('en-GB', { timeZone:'Asia/Kolkata', hour:'2-digit', minute:'2-digit' })
  const [hour, minute] = time.split(':').map(Number)
  const clock = ((hour! % 12) * 60 + minute!) / 720
  const arc = shift ? share : clock
  const facts = [
    [MY_DAY_TILES[1], t.outAt ?? '—'],
    [MY_DAY_TILES[2], t.outAt ? hours(t.workedMinutes) : '—'],
    ['Late', t.lateMinutes > 0 ? `${t.lateMinutes}m` : '—'],
  ] as const
  return (
    <section className={TILE}>
      <CardTitle title="Today" sub={shortDay(t.date)} action={<div className="flex items-center gap-2">{(!shift || off || t.inAt || t.status === 'MISSED_PUNCH') && <Pill tone={top.tone}>{top.label}</Pill>}<CornerLink to="/ess/attendance" label="Open my attendance" /></div>} />
      <div className="ess-clock">
        <svg viewBox="0 0 176 176" aria-hidden className="size-full">
          {Array.from({length:60},(_,i) => <path key={i} transform={`rotate(${i*6} 88 88)`} d={i%5 ? 'M88 5v4' : 'M88 3v8'} stroke="currentColor" strokeWidth={i%5 ? 1 : 2} opacity={i%5 ? .25 : .65} />)}
          <circle cx="88" cy="88" r={R} fill="none" stroke="currentColor" strokeWidth="12" opacity=".06" />
          <g transform="rotate(-90 88 88)">
            <circle cx="88" cy="88" r={R} fill="none" stroke="var(--gold)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${CIRCUMFERENCE * arc} ${CIRCUMFERENCE}`} className="home-ring" />
            <circle cx={88 + R * Math.cos(2*Math.PI*arc)} cy={88 + R * Math.sin(2*Math.PI*arc)} r="4" fill="var(--hero)" className="ess-marker" />
          </g>
        </svg>
        <div className="absolute inset-0 grid place-content-center text-center">
          <span className="text-[32px] font-light leading-none tracking-tight tabular-nums">{!shift ? time : t.inAt ?? '—'}</span>
          <span className="mt-1 text-xs text-muted-foreground">{!shift ? 'Time in India' : t.inAt ? MY_DAY_TILES[0] : top.label}</span>
        </div>
      </div>
      {off ? <p className="text-center text-sm">{off}</p> :
        <dl className="grid grid-cols-3 divide-x divide-border text-center">
          {facts.map(([label,value]) => <div key={label}>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="text-sm font-medium tabular-nums">{value}</dd>
          </div>)}
        </dl>}
      {!off && <p className="mt-2 text-center text-xs text-muted-foreground">
        {shift ? <>{t.shift?.name ?? 'Shift'} {shift.start} – {shift.end} · {where}</> : t.inAt ? MY_DAY_TILES[0] + ' · ' + t.inAt : t.holidayHalf && t.holiday ? t.holiday : MY_DAY_NOTE}
      </p>}
    </section>
  )
}
