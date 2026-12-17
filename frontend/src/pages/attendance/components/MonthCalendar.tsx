import { Landscape } from '@/components/layout/Landscape'
import { WorkRhythm } from './WorkRhythm'
import { useQuery } from '@tanstack/react-query'
import { ChartNoAxesColumn, ChevronLeft, ChevronRight, Fingerprint, Lock, Pencil } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { FormError } from '@/components/FormError'
import { Pill } from '@/components/Pill'
import { PunchesSkeleton } from '@/components/skeletons/attendance/PunchesSkeleton'
import { Button } from '@/components/ui/button'
import { orpc } from '@/lib/orpc'
import { cn, formatDoneBy, todayDay } from '@/lib/utils'
import { coversText, CYCLE_STATS, dayHalves, dayLetter, dayMark, dayName, hours, MONTHS, MONTH_BARS, type DayShade, type Month, type MonthDay, NOT_TRACKED_DAY_NOTE, REGULARIZED, sameDay, shadeLabel, shadeOf, STATUS, TOTAL_LABELS, WEEKDAYS, splitFill } from './labels'

// One employee's month as a calendar (Monday-first weeks): each day's status, in / out times and shift; the totals above.
// The chosen day's details (the shift and its times, in / out, worked, late / early, every punch and its machine, HR's
// correction) sit BESIDE the calendar when there is room (a card the width of the page), under it when there is not (a
// drawer, a phone). They open on today, so the day is seen without a click. `actions(day)`: what the viewer can do on a
// day (HR's correction, asking for a change).

// `disabled`: the loading placeholder shows the picker without letting it move. `range`: the attendance month's days (RML's
// 26th to 25th - 2026-11-22). The pill says that range; a month that starts on the 1st says its name. `locked`: nothing in it changes.
export function MonthPicker({
  year,
  month,
  onChange,
  disabled,
  range,
  locked,
}: {
  year: number
  month: number
  onChange: (year: number, month: number) => void
  disabled?: boolean
  range?: { from: Date; to: Date }
  locked?: boolean
}) {
  const move = (step: number) => {
    const d = new Date(Date.UTC(year, month - 1 + step, 1))
    onChange(d.getUTCFullYear(), d.getUTCMonth() + 1)
  }
  const sameMonth = range && range.from.getUTCFullYear() === range.to.getUTCFullYear() && range.from.getUTCMonth() === range.to.getUTCMonth()
  const dayMonth = (d: Date, withYear = false) => d.toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: withYear ? 'numeric' : undefined })
  const crossYear = !!range && range.from.getUTCFullYear() !== range.to.getUTCFullYear()
  const label = !range || (range.from.getUTCDate() === 1 && sameMonth) ? `${MONTHS[month - 1]} ${year}` : `${dayMonth(range.from, crossYear)} – ${dayMonth(range.to, crossYear)}`
  return (
    <div className="inline-flex h-9 max-w-full items-center rounded-full bg-background">
      <Button variant="ghost" size="icon-lg" className="rounded-full hover:bg-card" aria-label="Previous month" disabled={disabled} onClick={() => move(-1)}>
        <ChevronLeft />
      </Button>
      <span className="inline-flex min-w-0 items-center justify-center gap-1 px-0.5 text-sm font-medium whitespace-nowrap tabular-nums">
        {label}
        {locked && <Lock className="size-3.5 shrink-0 text-muted-foreground" aria-label="Locked" />}
      </span>
      <Button variant="ghost" size="icon-lg" className="rounded-full hover:bg-card" aria-label="Next month" disabled={disabled} onClick={() => move(1)}>
        <ChevronRight />
      </Button>
    </div>
  )
}

// The month summary, in the shape of the Crextio salary calendar (crextio-011 desktop, crextio-025 phone):
// one light hours figure, three segments — present, absent, leave — and the other counts as quiet figures, on one line.
// Change MonthSkeleton's summary together with this.
export function MonthTotals({ totals }: { totals: Month['totals'] }) {
  const parts = [
    { ...MONTH_BARS[0], value: totals.present },
    { ...MONTH_BARS[1], value: totals.absent },
    { ...MONTH_BARS[2], value: totals.leave },
  ]
  const peak = Math.max(...parts.map((part) => part.value), 0)
  const quiet = [
    [TOTAL_LABELS[1], totals.halfDay],
    [TOTAL_LABELS[3], totals.missedPunch],
    [TOTAL_LABELS[5], totals.onDuty],
    [TOTAL_LABELS[6], totals.late],
  ] as const
  // Personal attendance pairs these figures with the daily hours chart.
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
      <p className="flex shrink-0 items-baseline gap-1.5">
        <span className="text-2xl leading-none font-light tracking-tight tabular-nums">{totals.workedMinutes ? hours(totals.workedMinutes) : '0h'}</span>
        <span className="text-xs text-muted-foreground">worked</span>
      </p>
      <div className="grid min-w-64 flex-1 grid-cols-3 gap-3" role="img" aria-label={parts.map((part) => `${part.label} ${part.value}`).join(', ')}>
        {parts.map((part) => (
          <div key={part.label} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-xs text-muted-foreground">{part.label}</span>
              <span className="text-xs font-medium tabular-nums">{part.value}</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div
                className={cn('h-full rounded-full', part.value > 0 && part.bar)}
                style={{ width: peak > 0 ? `${(part.value / peak) * 100}%` : '0%' }}
              />
            </div>
          </div>
        ))}
      </div>
      <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {quiet.map(([label, value]) => (
          <div key={label} className="flex items-center gap-1.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={cn('tabular-nums', value ? 'font-medium text-foreground' : 'text-muted-foreground')}>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

// the marks used in the cells, in the colours of the cells (the shared attendance day colours - index.css): `day` - a
// whole day's colour (its cell's data-day), `halves` - a day drawn half and half (2026-11-22 / 2026-11-23); every colour
// has its own letter, so a colour is never the only sign (the user, 2026-12-16)
const LEGEND: { mark: string; label: string; cell?: string; day?: DayShade | 'WORK' | 'OUTSIDE'; halves?: [DayShade, DayShade] }[] = [
  { mark: 'P', label: 'Present by punches', day: 'PRESENT' },
  { mark: REGULARIZED.short, label: 'Regularized', day: 'REGULARIZED' },
  { mark: 'OD', label: 'On duty', day: 'ON_DUTY' },
  // (2026-11-22) a leave shows its type's code
  { mark: 'CL', label: 'On leave (its type)', day: 'LEAVE' },
  { mark: 'H', label: 'Holiday', cell: 'u-hatch', day: 'HOLIDAY' },
  { mark: 'WO', label: 'Weekly off', cell: 'u-hatch', day: 'WEEKLY_OFF' },
  { mark: 'A', label: 'Absent', day: 'ABSENT' },
  { mark: 'MP', label: 'Missed punch', day: 'MISSED_PUNCH' },
  { mark: 'R | P', label: 'First half | second half', halves: ['REGULARIZED', 'PRESENT'] },
  { mark: 'P | WO', label: 'Half day + half off', halves: ['PRESENT', 'WEEKLY_OFF'] },
  { mark: 'NS', label: 'Past day not settled', cell: 'u-hatch !text-muted-foreground', day: 'WORK' },
  { mark: ' ', label: 'Scheduled / not in yet', day: 'WORK' },
  { mark: ' ', label: 'Before joining / after leaving', day: 'OUTSIDE' },
]

// What the marks in the cells mean (also under the loading placeholder's calendar)
export function MonthLegend({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <details open={!collapsed} className="group text-xs text-muted-foreground">
      <summary className="min-h-9 cursor-pointer py-2 font-medium text-foreground focus-visible:rounded-md focus-visible:outline-2 focus-visible:outline-ring">Attendance key</summary>
      <ul className="flex flex-wrap gap-x-3 gap-y-2 pb-1">
      {LEGEND.map(({ mark, label, cell, day, halves }) => (
        <li key={`${mark}-${label}`} className="flex items-center gap-1.5">
          <span aria-hidden data-day={day} className={cn('grid h-5 min-w-6 place-items-center rounded-md px-1 font-semibold', day && day !== 'WORK' && day !== 'OUTSIDE' ? `day-${day}` : day !== 'OUTSIDE' && 'text-foreground', cell)} style={halves ? { background: splitFill(...halves) } : undefined}>
            {mark}
          </span>
          {label}
        </li>
      ))}
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="font-semibold text-negative-ink">
          +12m
        </span>
        late by
      </li>
      <li className="flex items-center gap-1.5">
        <Pencil aria-hidden className="size-3" />
        corrected by HR
      </li>
      </ul>
    </details>
  )
}

// the day the details open on: today in this month, else the last day worked out, else the first day employed
function firstChoice(days: MonthDay[], today: Date) {
  return days.find((d) => sameDay(d.date, today) && d.employed) ?? days.findLast((d) => d.employed && d.status) ?? days.find((d) => d.employed) ?? null
}

export function MonthCalendar({ data, actions, personal, initialDay }: { initialDay?: Date; personal?: boolean; data: Month; actions?: (day: MonthDay) => React.ReactNode }) {
  const today = todayDay()
  const [picked, setPicked] = useState<Date | null>(initialDay ?? null)
  const panelRef = useRef<HTMLElement>(null)
  // the picked day of THIS month (after a month change it falls back to the first choice). A day before joining does not open.
  const open = data.days.find((d) => picked && sameDay(d.date, picked) && d.employed) ?? firstChoice(data.days, today)
  // on a phone (and in the month drawer) the day's card sits under the month, so bring it up when a day is CLICKED - never
  // for the day it opens on (`initialDay`), which would scroll the drawer to its bottom as it opens (the user, 2026-12-17)
  const revealDay = () => {
    panelRef.current?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }
  const clicked = useRef(false)
  useEffect(() => {
    if (!clicked.current) return
    clicked.current = false
    revealDay()
  }, [picked])
  // blank cells before the 1st (the grid starts on Monday)
  const lead = data.days[0] ? (data.days[0].date.getUTCDay() + 6) % 7 : 0
  const selectedIndex = open ? data.days.indexOf(open) + lead : -1
  const selection = useRef<HTMLDivElement>(null)
  const calendarGrid = useRef<HTMLDivElement>(null)
  const previousSelection = useRef<DOMRect | null>(null)
  const movement = useRef<Animation | null>(null)
  const openDate = open?.date.getTime()
  useEffect(() => {
    const grid = calendarGrid.current
    if (!grid) return
    // A phone rotation or a resized drawer changes cell geometry; finish any old movement.
    const observer = new ResizeObserver(() => movement.current?.cancel())
    observer.observe(grid)
    return () => observer.disconnect()
  }, [])
  const pick = (date: Date) => {
    if (open && sameDay(open.date, date)) {
      if (personal) revealDay()
      return
    }
    previousSelection.current = selection.current?.getBoundingClientRect() ?? null
    movement.current?.cancel()
    clicked.current = true
    setPicked(date)
  }
  useLayoutEffect(() => {
    const element = selection.current
    const before = previousSelection.current
    previousSelection.current = null
    if (!element || !before || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const after = element.getBoundingClientRect()
    // the measured rectangles are screen pixels; a page drawn smaller (page-compact) moves in its own, larger pixels
    const zoom = element.currentCSSZoom || 1
    const animation = element.animate([
      { transform: `translate(${(before.x - after.x) / zoom}px, ${(before.y - after.y) / zoom}px) scale(${before.width / after.width}, ${before.height / after.height})` },
      { transform: 'none' },
    ], { duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' })
    movement.current = animation
    return () => animation.cancel()
  }, [openDate])
  const flagged = personal ? data.days.filter(day => day.employed && day.date <= today &&
    [day.status, day.firstHalf, day.secondHalf].some(status => status === 'ABSENT' || status === 'MISSED_PUNCH')) : []
  const todayRecord = personal && data.days.find(day => day.employed && sameDay(day.date, today))
  const reviewIndex = open ? flagged.indexOf(open) : -1
  const review = (step: number) => {
    const start = reviewIndex < 0 && step < 0 ? 0 : reviewIndex
    pick(flagged[(start + step + flagged.length) % flagged.length].date)
  }
  const totals = data.totals
  const [showHours, setShowHours] = useState(false)
  const hasHours = personal && !!open && data.days.some(day => day.workedMinutes > 0)
  return (
    <div className="@container">
      {/* the cycle's figures and the calendar's tools (Today, Daily hours, Review) on one line (the user, 2026-12-16:
          compact - it was a block of big figures and a row of tools). Change MonthSkeleton's strip together with this. */}
      {personal && (
        <div className="cycle-bar">
          <dl className="cycle-stats">
            <div className="cycle-hours">
              <dt>{TOTAL_LABELS[7]}</dt>
              <dd>{totals.workedMinutes ? hours(totals.workedMinutes) : '0h'}</dd>
            </div>
            {CYCLE_STATS.map((stat) => (
              <div key={stat.key} data-zero={totals[stat.key] ? undefined : ''}>
                <dt><span aria-hidden className={cn('cycle-dot', stat.dot)} />{stat.label}</dt>
                <dd>{totals[stat.key]}</dd>
              </div>
            ))}
          </dl>
          {open && (todayRecord || hasHours || flagged.length > 0) && (
            <div className="cycle-tools">
              {todayRecord && <button type="button" onClick={() => pick(todayRecord.date)} aria-pressed={open === todayRecord}>Today</button>}
              {hasHours && <button type="button" className="cycle-toggle" aria-expanded={showHours} onClick={() => setShowHours(!showHours)}>
                <ChartNoAxesColumn aria-hidden /> Daily hours
              </button>}
              {flagged.length > 0 && <div className="cycle-review" role="group" aria-label="Review absences and missed punches">
                {flagged.length > 1 && <button type="button" aria-label="Previous flagged day" onClick={() => review(-1)}><ChevronLeft /></button>}
                <button type="button" onClick={() => review(1)}>
                  {reviewIndex < 0 ? `Review ${flagged.length} ${flagged.length === 1 ? 'day' : 'days'}` : `Review · ${reviewIndex + 1} of ${flagged.length}`}
                </button>
                {flagged.length > 1 && <button type="button" aria-label="Next flagged day" onClick={() => review(1)}><ChevronRight /></button>}
              </div>}
            </div>
          )}
        </div>
      )}
      {personal && <h3 className="sr-only">Calendar</h3>}
      {data.days.length > 0 && !data.days.some((day) => day.employed) && <p className="mb-3 rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted-foreground">This period is outside your employment dates. Choose another month to see attendance.</p>}
      <div className="cycle-layout grid gap-3 @4xl:grid-cols-[minmax(0,1fr)_20rem] @4xl:items-start @4xl:gap-5">
        <div className="relative z-10 min-w-0 space-y-2">
          {/* the daily hours above the calendar, so the day panel stays beside it */}
          {hasHours && showHours && open && <WorkRhythm days={data.days} open={open} pick={pick} />}
          <div className="cycle-weekdays grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground sm:gap-1.5">
            {WEEKDAYS.map((w) => (
              <span key={w.key}>{w.short}</span>
            ))}
          </div>
          <div ref={calendarGrid} data-calendar={personal ? "personal" : undefined} className="relative grid grid-cols-7 gap-1 sm:gap-1.5">
            {selectedIndex >= 0 && <div ref={selection} aria-hidden className="pointer-events-none absolute inset-0 z-10 rounded-lg outline-2 -outline-offset-2 outline-foreground sm:rounded-xl" style={{ gridColumn: `${selectedIndex % 7 + 1} / ${selectedIndex % 7 + 2}`, gridRow: `${Math.floor(selectedIndex / 7) + 1} / ${Math.floor(selectedIndex / 7) + 2}`, transformOrigin: 'top left' }} />}
            {Array.from({ length: lead }, (_, i) => (
              <span key={`lead-${i}`} />
            ))}
            {data.days.map((day) => {
              const isToday = sameDay(day.date, today)
              const isOpen = !!open && sameDay(day.date, open.date)
              const future = day.date > today
              const status = day.status ? STATUS[day.status] : null
              // today before the checkout: "at work"
              const atWork = isToday && !!day.inAt && !day.outAt
              // a weekly off or a holiday - by the day's status, or (a day not worked out yet) by the plan
              const kind = day.status ?? (day.employed ? day.planned : null)
              const off = kind === 'WEEKLY_OFF' || kind === 'HOLIDAY'
              // the day's mark, always in the middle of the cell: the status, or the planned off / holiday
              // a day to come on approved leave / on duty shows it (2026-11-22); a past uncomputed working day shows NS
              const ahead = !status && !off && day.employed ? day.covers.find((c) => c.status !== 'PRESENT') : undefined
              // each half's colour: its status, or "regularized" when it is present by an approved regularization and not by
              // the punches (the user, 2026-12-16)
              const firstShade = shadeOf(day, 'FIRST')
              const secondShade = shadeOf(day, 'SECOND')
              // halves that differ: half and half, the first half on the left (2026-11-23), each half's mark in its own half
              // (2026-12-16), in the shared day colours
              const split = !atWork && firstShade && secondShade && firstShade !== secondShade ? splitFill(firstShade, secondShade) : null
              // a day with nothing worked out yet: still shows its date and shift, hatched like an off day so it is not a blank
              const noResult = day.employed && !isToday && !atWork && !split && !off && !status && !ahead
              const unsettledPastWork = noResult && !future
              const mark = atWork ? 'In' : status || ahead ? dayMark(day) : kind === 'WEEKLY_OFF' ? 'WO' : kind === 'HOLIDAY' ? 'H' : unsettledPastWork ? 'NS' : null
              const shiftCode = !status && !off && day.employed ? day.shift?.code : null
              const times = day.inAt ? `${day.inAt}${day.outAt ? `–${day.outAt}` : ''}` : null
              // (a holiday before joining / after leaving is not this person's: its box stays empty)
              const line = times ?? (day.employed ? day.holiday : null) ?? shiftCode
              // the whole day's colour when its halves agree (else `split`): its status / "regularized", an approved leave or
              // on duty to come, the planned off day - or none yet (WORK: a plain outlined cell)
              const whole: DayShade | 'WORK' = atWork ? 'PRESENT' : ahead ? ahead.status : firstShade && firstShade === secondShade ? firstShade : kind && kind !== 'HALF_DAY' && kind !== 'WORK' ? kind : 'WORK'
              return (
                <button
                  key={day.date.toISOString()}
                  type="button"
                  // a day outside the employment dates is a light empty box (OUTSIDE - the user, 2026-12-17)
                  data-day={!day.employed ? 'OUTSIDE' : split ? undefined : whole}
                  disabled={!day.employed}
                  aria-pressed={isOpen}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={`${day.date.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}: ${!day.employed ? 'Outside employment' : atWork ? 'At work' : status?.label ?? ahead?.label ?? (off ? (kind === 'HOLIDAY' ? 'Holiday' : 'Weekly off') : future ? 'Scheduled' : isToday ? 'Not in yet' : 'Not settled yet')}${firstShade && secondShade && firstShade !== secondShade ? `; first half ${shadeLabel(firstShade)}, second half ${shadeLabel(secondShade)}` : firstShade === 'REGULARIZED' ? ` (${REGULARIZED.label.toLowerCase()})` : ''}`}
                  onClick={() => pick(day.date)}
                  style={split ? { background: split } : undefined}
                  className={cn(
                    'relative flex min-h-12 min-w-0 cursor-pointer flex-col items-stretch overflow-hidden rounded-lg p-1 text-left text-xs transition-shadow enabled:hover:shadow-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring/60 disabled:cursor-not-allowed sm:min-h-18 sm:rounded-xl sm:px-2 sm:py-1.5',
                    // the colour is the cell's data-day (or its two halves' gradient) - the shared day colours; here its text
                    !day.employed ? 'text-muted-foreground' : noResult ? 'u-hatch text-muted-foreground' : 'text-foreground',
                    // an off day is hatched as well as coloured (a second sign beside its colour and letter)
                    !split && off && 'u-hatch',
                  )}
                >
                  {/* three rows (2026-11-27): the date (and month) top left with HR's pencil in the corner, the mark in the
                      middle, the times / holiday / shift centred at the bottom */}
                  <span className={cn('flex min-w-0 items-center gap-1', day.correction && 'pr-3.5')}>
                    <span
                      className={cn(
                        'grid h-6 shrink-0 place-items-center text-sm font-semibold tabular-nums',
                        // (an off day's date in the text colour too: on its day colour the muted grey was lost - 2026-12-16)
                        isOpen ? 'w-6 rounded-full bg-gold text-gold-foreground' : isToday ? 'w-6 rounded-full bg-hero text-hero-foreground' : (noResult || !day.employed) && 'font-medium text-muted-foreground',
                      )}
                    >
                      {day.date.getUTCDate()}
                    </span>
                    {(day.date.getUTCDate() === 1 || day === data.days[0]) && <span className="day-month truncate text-xs font-normal text-muted-foreground">{day.date.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short' })}</span>}
                    {/* how late: at the end of the date's row on every day, so the status below is only the status (2026-12-16) */}
                    {day.lateMinutes > 0 && <span className="day-late ml-auto hidden shrink-0 text-xs font-medium text-negative-ink tabular-nums sm:inline">+{day.lateMinutes}m</span>}
                    {day.lateMinutes > 0 && <span aria-hidden className="ml-auto size-1.5 shrink-0 rounded-full bg-destructive sm:hidden" />}
                  </span>
                  {day.correction && (
                    <span title="Corrected by HR" className="absolute top-1.5 right-1 sm:top-2 sm:right-2">
                      <Pencil aria-label="Corrected by HR" className="size-3" />
                    </span>
                  )}
                  <span className="day-mark flex min-w-0 flex-1 items-center justify-center gap-1">
                    {/* a day drawn half and half: each half's mark in its own half, in its colour */}
                    {mark && split && (
                      <span className="grid w-full grid-cols-2 items-center">
                        {dayHalves(day).map((half, i) => {
                          const shade = i === 0 ? firstShade : secondShade
                          return <span key={i} className="min-w-0 text-center font-semibold whitespace-nowrap sm:text-sm" style={shade ? { color: dayLetter(shade) } : undefined}>{half}</span>
                        })}
                      </span>
                    )}
                    {mark && !split && (
                      <>
                        {/* the status as its code - P, A, WO - never the word (the user, 2026-12-16) */}
                        <span className="font-semibold sm:text-sm" style={whole !== 'WORK' && !atWork ? { color: dayLetter(whole) } : undefined}>{mark}</span>
                      </>
                    )}
                    {!mark && shiftCode && <span className="truncate text-foreground/70 sm:hidden">{shiftCode}</span>}
                  </span>
                  {/* My attendance keeps the row on a day without times, so every day's code sits at the same height */}
                  {(line || personal) && <span className={cn('hidden truncate text-center tabular-nums sm:block', !times && !day.holiday && 'text-foreground/70')}>{line ?? '\u00a0'}</span>}
                </button>
              )
            })}
          </div>
          <MonthLegend collapsed={personal} />
        </div>
        {open && <DayPanel personal={personal} ref={panelRef} day={open} employeeCode={data.employee.employeeCode} actions={actions?.(open)} />}
      </div>
    </div>
  )
}

// The chosen day: its shift with the times, the numbers, every punch and the machine it came from, HR's correction
function DayPanel({ personal, ref, day, employeeCode, actions }: { personal?: boolean; ref?: React.Ref<HTMLElement>; day: MonthDay; employeeCode: string; actions?: React.ReactNode }) {
  return (
    <section ref={ref} aria-label="The day's details" className="pointer-events-none relative z-0 min-w-0 rounded-3xl bg-hero p-4 text-hero-foreground shadow-card sm:p-5 @4xl:sticky @4xl:top-[calc(6rem/var(--page-zoom,1))]">
      <div className="pointer-events-auto">
        <DayDetails personal={personal} key={`${employeeCode}:${day.date.toISOString()}`} day={day} employeeCode={employeeCode} actions={actions} />
      </div>
    </section>
  )
}

function DayDetails({ personal, day, employeeCode, actions }: { personal?: boolean; day: MonthDay; employeeCode: string; actions?: React.ReactNode }) {
  const punches = useQuery({ ...orpc.attendance.days.punches.queryOptions({ input: { employeeCode, date: day.date } }), enabled: day.punchCount > 0 })
  // the day carries the shift's name; the times come from the shift list (open to every employee)
  const shifts = useQuery(orpc.attendance.shifts.list.queryOptions({ input: {} }))
  const shift = day.shift?.id ? shifts.data?.find((s) => s.id === day.shift?.id) : undefined
  const status = day.status ? STATUS[day.status] : null
  const isToday = sameDay(day.date, todayDay())
  const atWork = isToday && !!day.inAt && !day.outAt
  const plannedStatus = day.planned === 'WEEKLY_OFF' || day.planned === 'HOLIDAY' ? STATUS[day.planned] : null
  const cover = day.covers.find((c) => c.status !== 'PRESENT')
  const state = atWork ? { label: 'At work', tone: 'positive' as const } : status ?? (cover ? STATUS[cover.status] : plannedStatus)
  const future = day.date > todayDay()
  // (a half-day holiday says which half - 2026-11-24)
  const kind = day.holiday ? `Holiday${day.holidayHalf ? ` (${day.holidayHalf === 'FIRST' ? 'first' : 'second'} half)` : ''} - ${day.holiday}` : day.planned === 'WEEKLY_OFF' ? 'Weekly off' : null
  // the two halves when they differ (2026-11-22)
  const halves = day.firstHalf && day.secondHalf && day.firstHalf !== day.secondHalf ? { first: STATUS[day.firstHalf], second: STATUS[day.secondHalf] } : null
  // approved leave / regularization / on duty on the day (2026-11-22)
  const covered = coversText(day)
  const emptyDay = personal && !day.inAt && !day.outAt && !day.punchCount && !day.workedMinutes && !day.lateMinutes && !day.earlyMinutes
  const restDay = emptyDay && !halves && (state === STATUS.WEEKLY_OFF || state === STATUS.HOLIDAY)
  const numbers: [string, string, string?][] = [
    ['First in', day.inAt ?? '—'],
    ['Last out', day.outAt ?? '—'],
    ['Worked', hours(day.workedMinutes)],
    ['Late in', day.lateMinutes ? `${day.lateMinutes}m` : '—', day.lateMinutes ? 'font-medium text-hero-foreground' : undefined],
    ['Early out', day.earlyMinutes ? `${day.earlyMinutes}m` : '—', day.earlyMinutes ? 'font-medium text-hero-foreground' : undefined],
    ['Punches', String(day.punchCount || '—')],
  ]
  return (
    <div className="attendance-day-content space-y-4 [&_[role=alert]]:bg-card [&_[role=alert]]:text-negative-ink">
      <div className="flex items-start gap-3">
        <div className="grid w-12 shrink-0 place-items-center rounded-2xl bg-hero-foreground/10 py-1">
          <span className="text-xl leading-7 font-light tabular-nums">{day.date.getUTCDate()}</span>
          <span className="text-xs text-hero-foreground/70">{day.date.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short' })}</span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {state ? <Pill tone={state.tone} className="bg-hero-foreground/10 text-hero-foreground">{state.label}</Pill> : <Pill tone="neutral" className="bg-hero-foreground/10 text-hero-foreground">{future ? 'Scheduled' : isToday ? 'Not in yet' : 'Not settled yet'}</Pill>}
            {day.correction && (
              <Pill tone="info">
                <Pencil className="size-3" /> Corrected
              </Pill>
            )}
            {/* present by an approved regularization, not by the punches (2026-12-16) - the whole day, or which half */}
            {day.regularized.length > 0 && (
              <Pill tone="neutral" className="day-REGULARIZED">
                {REGULARIZED.label}
                {day.regularized.length === 1 && ` · ${day.regularized[0] === 'FIRST' ? 'first' : 'second'} half`}
              </Pill>
            )}
          </div>
          {halves && (
            <p className="mt-1 text-xs">
              First half <strong>{halves.first.label}</strong> · second half <strong>{halves.second.label}</strong>
            </p>
          )}
          {covered.length > 0 && <p className="mt-1 text-xs font-medium">{covered.join(' · ')}</p>}
          <p className="mt-1 truncate text-xs text-hero-foreground/70">{dayName(day.date)}</p>
        </div>
      </div>

      <FormError error={shifts.error} />

      {restDay && <div className="cycle-landscape"><Landscape /></div>}
      {/* the shift: what the day is measured against */}
      {!(restDay && kind === state?.label) && <div className="rounded-xl bg-hero-foreground/5 px-3 py-2.5 text-sm">
        {kind ? (
          <p className="font-medium">{kind}</p>
        ) : (
          <>
            <p className="flex items-baseline justify-between gap-2">
              <span className="truncate font-medium">{day.shift ? `${day.shift.name} shift` : 'No shift'}</span>
              {shift && (
                <span className="shrink-0 tabular-nums">
                  {shift.start}–{shift.end}
                </span>
              )}
            </p>
            <p className="text-xs text-hero-foreground/70">
              {day.rostered ? 'Roster change' : (day.pattern ?? 'Schedule')}
              {/* a half day: only the first half is worked, no break (e.g. Saturday) */}
              {day.halfDay ? ` · half day - first half only${shift ? `, to ${shift.halfSplit ?? 'the middle'}` : ''}` : shift && ` · break ${shift.breakMinutes}m`}
              {/* the rules the day is judged by (the attendance policy - 2026-11-22) */}
              {day.policy && ` · ${day.policy.name} policy, in until ${day.policy.lateInLimitMinutes}m after the start / out from ${day.policy.earlyOutLimitMinutes}m before the end`}
            </p>
          </>
        )}
      </div>}

      {emptyDay ? (!restDay && !future && <p className="text-sm text-hero-foreground/80">No punches recorded.</p>) : <dl className="grid grid-cols-3 gap-2 text-sm">
        {numbers.map(([label, value, ink], index) => personal && index >= 3 && value === '—' ? null : (
          <div key={label} className="min-w-0">
            <dt className="truncate text-xs text-hero-foreground/70">{label}</dt>
            <dd className={cn('tabular-nums', ink)}>{value}</dd>
          </div>
        ))}
      </dl>}

      {/* every punch of the day, with the machine it came from */}
      {day.punchCount > 0 && (
        <div>
          <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-hero-foreground/70">
            <Fingerprint className="size-3.5" aria-hidden /> Punches
          </p>
          <FormError error={punches.error} />
          {punches.isError && <Button variant="secondary" size="sm" onClick={() => void punches.refetch()}>Retry punches</Button>}
          {punches.data ? (
            <ol className="divide-y divide-hero-foreground/10 rounded-xl bg-hero-foreground/5 px-3">
              {punches.data.map((p, i) => (
                <li key={p.at.toISOString()} className="flex items-baseline gap-3 py-1.5 text-sm">
                  <span className="w-4 text-xs text-hero-foreground/70 tabular-nums">{i + 1}</span>
                  <span className="font-medium tabular-nums">{p.time}</span>
                  <span className="text-xs text-hero-foreground/70">{p.direction === 'IN' ? 'In' : p.direction === 'OUT' ? 'Out' : p.direction === 'UNKNOWN' ? 'Unknown' : 'Historical'}</span>
                  <span className="min-w-0 flex-1 truncate text-right text-xs text-hero-foreground/70" title={p.device ?? undefined}>
                    {p.device ?? '—'}
                  </span>
                </li>
              ))}
            </ol>
          ) : punches.isPending ? (
            <PunchesSkeleton count={day.punchCount} label="Loading punches" />
          ) : null}
        </div>
      )}

      {/* why a policy rule made a half absent, e.g. "3rd late this month - first half absent" - amber; that the day counts
          present because their attendance is not tracked (2026-11-27) - calm, it is no penalty */}
      {day.note && <p className={cn('rounded-xl px-3 py-2 text-xs', day.note === NOT_TRACKED_DAY_NOTE ? 'bg-hero-foreground/10 text-hero-foreground/80' : 'bg-warning/20 text-hero-foreground')}>{day.note}</p>}
      {day.correction && (
        <p className="rounded-xl bg-hero-foreground/5 px-3 py-2 text-xs">
          Corrected:{' '}
          <strong>
            {[day.correction.firstHalf && `first half ${STATUS[day.correction.firstHalf].label.toLowerCase()}`, day.correction.secondHalf && `second half ${STATUS[day.correction.secondHalf].label.toLowerCase()}`]
              .filter(Boolean)
              .join(', ')}
          </strong>{' '}
          {formatDoneBy(day.correction.at, day.correction.by)} - {day.correction.reason}
          {day.autoStatus && <span className="text-hero-foreground/70"> (the punches gave {STATUS[day.autoStatus].label.toLowerCase()})</span>}
        </p>
      )}
      {actions}
    </div>
  )
}
