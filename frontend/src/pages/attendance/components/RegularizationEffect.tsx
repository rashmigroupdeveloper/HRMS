import { Skeleton } from '@/components/ui/skeleton'
import { cn, formatDate } from '@/lib/utils'
import { EFFECT_LABELS, hours, type RequestEffect, STATUS } from './labels'

// What a regularization / on-duty time would make of its day (the user, 2026-12-16; redesigned 2026-12-17 - it was cards
// inside a card with large pills): one quiet table - the shift and what the machines have on top, then the day now and
// the day with the time, each half as a chip in the calendar's day colours, and the in / out with the hours. A dry run
// of the real calculation, shown to the employee before sending and to the approver while it waits. `resultPending`:
// the result is being worked out. (drawn too by RegularizationEffectSkeleton - change both together)
export function RegularizationEffect({ effect, resultPending = false, noResult }: { effect: RequestEffect; resultPending?: boolean; noResult?: string }) {
  const { shift, punched, planned, holiday } = effect
  const punchedText = punched.inAt && punched.outAt ? `${punched.inAt}–${punched.outAt}` : punched.inAt ? `In ${punched.inAt}, no out` : punched.outAt ? `Out ${punched.outAt}, no in` : punched.punchCount ? 'No in and out' : 'No punch'
  return (
    <div className="overflow-hidden rounded-2xl border border-border/70 text-sm">
      <EffectFacts shift={`${shift.start}–${shift.end}${planned !== 'WORK' ? ` · ${planned === 'HOLIDAY' ? (holiday ?? 'Holiday') : 'Weekly off'}` : ''}`} punched={punchedText} />
      <EffectHead />
      <EffectRow title={EFFECT_LABELS.now} day={effect.now} empty="Not worked out yet" />
      <EffectRow title={EFFECT_LABELS.result} day={effect.result} empty={noResult ?? 'Give the time'} pending={resultPending} strong />
      {/* why a rule decided the day as it would be - the line the calendar's day shows */}
      {!resultPending && effect.result?.note && <p className="border-t border-border/70 px-3 py-2 text-xs break-words text-muted-foreground">{effect.result.note}</p>}
      {/* the time moves the month's late count: another day can gain or lose a half by "every Nth late" - never hidden */}
      {!resultPending && effect.alsoChanges.length > 0 && (
        <div role="alert" className="space-y-0.5 border-t border-border/70 bg-warning/10 px-3 py-2 text-xs text-warning-ink">
          <p className="font-medium">{EFFECT_LABELS.also}</p>
          <ul>
            {effect.alsoChanges.map((c) => (
              <li key={c.date.getTime()}>
                {formatDate(c.date)}: {halvesWords(c.from)} → {halvesWords(c.to)}
                {c.note && ` (${c.note})`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// the table's columns: the row's name, the two halves, the in / out - on a phone the in / out goes under the halves
// (shared with the skeleton)
export const EFFECT_GRID = 'grid grid-cols-[4.75rem_minmax(0,1fr)_minmax(0,1fr)] items-center gap-x-2 gap-y-1 px-3 sm:grid-cols-[6.5rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.25fr)]'
const TIME_CELL = 'col-span-2 col-start-2 min-w-0 text-xs leading-tight tabular-nums sm:col-span-1 sm:col-start-auto'

// the top line: the shift and what the machines have
export function EffectFacts({ shift, punched }: { shift: React.ReactNode; punched: React.ReactNode }) {
  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-1 bg-surface-2/60 px-3 py-2 text-xs">
      <div className="flex items-baseline gap-1.5">
        <dt className="text-muted-foreground">{EFFECT_LABELS.shift}</dt>
        <dd className="font-medium tabular-nums">{shift}</dd>
      </div>
      <div className="flex items-baseline gap-1.5">
        <dt className="text-muted-foreground">{EFFECT_LABELS.punched}</dt>
        <dd className="font-medium tabular-nums">{punched}</dd>
      </div>
    </dl>
  )
}

export function EffectHead() {
  return (
    <div className={cn(EFFECT_GRID, 'border-b border-border/70 py-1.5 text-xs text-muted-foreground')} aria-hidden>
      <span />
      <span>{EFFECT_LABELS.first}</span>
      <span>{EFFECT_LABELS.second}</span>
      <span className="hidden sm:block">{EFFECT_LABELS.time}</span>
    </div>
  )
}

function EffectRow({ title, day, empty, pending = false, strong = false }: { title: string; day: RequestEffect['now']; empty: string; pending?: boolean; strong?: boolean }) {
  return (
    <div className={cn(EFFECT_GRID, 'py-1.5', strong && 'border-t border-border/70 bg-surface-2/40')}>
      <span className={cn('text-xs', strong ? 'font-semibold text-foreground' : 'font-medium text-muted-foreground')}>{title}</span>
      {pending ? (
        <EffectRowBars label="Working out the day" />
      ) : day ? (
        <>
          <HalfChip status={day.firstHalf} label={EFFECT_LABELS.first} />
          <HalfChip status={day.secondHalf} label={EFFECT_LABELS.second} />
          <span className={TIME_CELL}>
            {day.inAt && day.outAt ? (
              <>
                <span className="font-medium sm:block">
                  {day.inAt}–{day.outAt}
                </span>
                <span className="text-muted-foreground">
                  <span className="sm:hidden"> · </span>
                  {hours(day.workedMinutes)}
                </span>
                {day.lateMinutes > 0 && <span className="text-negative-ink"> · {day.lateMinutes}m late</span>}
              </>
            ) : day.inAt ? (
              <span className="text-muted-foreground">In {day.inAt}, no out</span>
            ) : (
              <span className="text-muted-foreground">No in and out</span>
            )}
          </span>
        </>
      ) : (
        <span className="col-span-3 text-xs text-muted-foreground">{empty}</span>
      )}
    </div>
  )
}

// a half's status as a small chip in its calendar day colour (index.css: a soft tint, the word in the deep colour)
function HalfChip({ status, label }: { status: keyof typeof STATUS; label: string }) {
  return (
    <span aria-label={`${label}: ${STATUS[status].label}`} className={cn('inline-flex h-6 w-fit max-w-full items-center truncate rounded-md px-2 text-xs font-semibold', STATUS[status].cell)}>
      {STATUS[status].label}
    </span>
  )
}

// a row's values while they load, in the row's own cells (its name stays real); `label`: announced when it loads alone
export function EffectRowBars({ label }: { label?: string }) {
  return (
    <span role={label ? 'status' : undefined} aria-label={label} className="contents">
      <Skeleton className="h-6 w-16 rounded-md" />
      <Skeleton className="h-6 w-16 rounded-md" />
      <span className={cn(TIME_CELL, 'flex gap-1 sm:block sm:space-y-1')}>
        <Skeleton className="h-3 w-20 rounded-full" />
        <Skeleton className="h-3 w-12 rounded-full" />
      </span>
    </span>
  )
}

// "first half absent, second half present" / "present" when both are the same
const halvesWords = (d: { firstHalf: keyof typeof STATUS; secondHalf: keyof typeof STATUS }) =>
  d.firstHalf === d.secondHalf ? STATUS[d.firstHalf].label.toLowerCase() : `first half ${STATUS[d.firstHalf].label.toLowerCase()}, second half ${STATUS[d.secondHalf].label.toLowerCase()}`
