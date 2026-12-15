import { Megaphone } from 'lucide-react'
import { cn, initialsOf } from '@/lib/utils'

// The small pieces every announcement view shares (the popup of the app frame, the home tile, both announcements
// pages), so they look alike: the gold lines of the charcoal notice block, the gold megaphone mark, a day as a small
// calendar block and who posted it. The block's colours are .notice-hero / .notice-lines in index.css.

export function NoticeLines() {
  return (
    <svg aria-hidden className="notice-lines" viewBox="0 0 640 200" preserveAspectRatio="none">
      {Array.from({ length: 16 }, (_, i) => (
        <path key={i} d={`M0 ${192 - i * 5} C210 ${198 + i * 3} 290 ${-85 + i * 9} 460 ${36 + i * 6} S605 ${190 - i * 7} 670 ${124 - i * 7}`} />
      ))}
    </svg>
  )
}

export function NoticeMark({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn('grid size-10 shrink-0 place-items-center rounded-full bg-gold text-gold-foreground', className)}>
      <Megaphone className="size-[45%]" />
    </span>
  )
}

const DAY_TONE = {
  light: 'bg-surface-2 text-foreground',
  gold: 'bg-gold-soft text-gold-foreground',
  dark: 'bg-hero-foreground/10 text-hero-foreground',
} as const

// A day as a small calendar block: the day large, the month under it - at the top of its row (self-center to centre it)
export function DayBlock({ date, tone = 'light', className }: { date: Date; tone?: keyof typeof DAY_TONE; className?: string }) {
  return (
    <span className={cn('flex w-12 shrink-0 flex-col items-center justify-center self-start rounded-2xl py-1.5', DAY_TONE[tone], className)}>
      <span className="text-xl leading-none font-light tabular-nums">{date.getUTCDate()}</span>
      <span className="mt-1 text-xs leading-none font-medium uppercase opacity-70">{date.toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'short' })}</span>
    </span>
  )
}

// Who posted it: their initials in a small round mark, then the name
export function Poster({ name, dark = false, className }: { name: string; dark?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5', className)}>
      <span
        aria-hidden
        className={cn(
          'grid size-6 shrink-0 place-items-center rounded-full text-[0.625rem] font-semibold',
          dark ? 'bg-hero-foreground/15 text-hero-foreground' : 'bg-gold-soft text-gold-foreground',
        )}
      >
        {initialsOf(name)}
      </span>
      <span className="truncate">{name}</span>
    </span>
  )
}
