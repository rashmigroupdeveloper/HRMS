import { ArrowUpRight, ChevronLeft, ChevronRight, Info } from 'lucide-react'
import { Skeleton } from '@/components/ui/skeleton'
import { CYCLE_CALENDAR_TITLE, CYCLE_COUNTS, PEOPLE_LEGEND, WEEKDAY_LETTERS } from '@/pages/home/components/home-labels'

// Mirrors the home panels' real rows and value slots. Section headings and actions remain in the loaded containers.
export function HomeRequestRowsSkeleton({ dark = false }: { dark?: boolean }) {
  return <div role="status" aria-label="Loading requests" className="mt-2 divide-y divide-current/10">{Array.from({ length: 3 }, (_, i) => <div key={i} className="flex min-h-12 items-center gap-2.5 py-1.5"><Skeleton className={`size-8 shrink-0 rounded-full ${dark ? 'bg-hero-foreground/10' : ''}`} /><div className="min-w-0 flex-1 space-y-2"><Skeleton className={`h-3.5 w-36 rounded ${dark ? 'bg-hero-foreground/10' : ''}`} /><Skeleton className={`h-3 w-64 max-w-full rounded ${dark ? 'bg-hero-foreground/10' : ''}`} /></div></div>)}</div>
}
export function HomeLeaveSkeleton() {
  return <div role="status" aria-label="Loading your leave balances" className="mt-1 space-y-2.5">{Array.from({ length: 3 }, (_, i) => <div key={i}><div className="flex items-end justify-between gap-3"><Skeleton className="h-3.5 w-28 rounded" /><Skeleton className="h-6 w-8 rounded" /></div><Skeleton className="mt-1.5 h-1.5 w-full rounded-full" /></div>)}</div>
}
// People today's body: the in / total number, the split bar, its legend (real words) and the people rows
export function HomeAttendanceSkeleton({ dark = false, figures = true }: { dark?: boolean; figures?: boolean }) {
  const bar = dark ? 'bg-hero-foreground/10' : ''
  return <div role="status" aria-label="Loading attendance overview">
    {figures && <>
      <div className="mt-2 flex items-end justify-between gap-3"><Skeleton className={`h-9 w-20 rounded ${bar}`} /><p className={`pb-1 text-right text-xs ${dark ? 'text-hero-foreground/70' : 'text-muted-foreground'}`}>punched in<br />“not in yet” is not absent</p></div>
      <Skeleton className={`mt-2 h-2 w-full rounded-full ${bar}`} />
      <div className={`mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs ${dark ? 'text-hero-foreground/70' : 'text-muted-foreground'}`}>{PEOPLE_LEGEND.map(label => <span key={label} className="inline-flex items-center gap-1.5"><Skeleton className={`h-3 w-4 rounded ${bar}`} />{label}</span>)}</div>
    </>}
    <h3 className={`text-xs font-medium ${figures ? 'mt-3' : 'mt-4'}`}>Worth a look</h3>
    <div className="mt-1 space-y-0.5">{Array.from({ length: 2 }, (_, i) => <div key={i} className="flex min-h-10 items-center gap-2.5 py-1"><Skeleton className={`size-8 shrink-0 rounded-full ${bar}`} /><div className="flex-1 space-y-1.5"><Skeleton className={`h-3.5 w-28 rounded ${bar}`} /><Skeleton className={`h-3 w-36 rounded ${bar}`} /></div></div>)}</div>
  </div>
}

export function CycleDeskSkeleton() {
  return (
    <section role="status" aria-label="Loading the attendance cycle" className="home-panel home-panel-dark min-w-0 p-4 text-hero-foreground">
      <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3">
        <div><Skeleton className="h-7 w-48 rounded bg-hero-foreground/10" /><Skeleton className="mt-1 h-4 w-56 rounded bg-hero-foreground/10" /></div>
        <CycleDeskFiguresSkeleton />
      </div>
      <div className="mt-2 px-1"><div className="flex h-6 items-center"><Skeleton className="h-1.5 w-full rounded-full bg-hero-foreground/10" /></div><div className="mt-1 flex justify-between"><Skeleton className="h-4 w-12 bg-hero-foreground/10" /><Skeleton className="h-4 w-20 bg-hero-foreground/10" /><Skeleton className="h-4 w-12 bg-hero-foreground/10" /></div></div>
      <div className="mt-1 flex min-h-9 items-center"><Skeleton className="h-4 w-40 bg-hero-foreground/10" /></div>
    </section>
  )
}

// The role home's attendance cycle calendar (TaskDesk's AttendanceCalendar) while attendance.overview loads: its place in
// the tasks block is kept from the first paint, so the page list beside it never moves when the calendar arrives.
export function CycleCalendarSkeleton({ label }: { label: string }) {
  const bar = 'bg-hero-foreground/10'
  return (
    <section role="status" aria-label={label} className="home-panel home-panel-dark cycle-calendar min-w-0 p-5 text-hero-foreground">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-1 text-xl">{CYCLE_CALENDAR_TITLE} <span className="inline-grid size-7 place-items-center text-hero-muted"><Info aria-hidden className="size-4" /></span></h2>
        <span className="grid size-9 place-items-center rounded-full bg-white/10"><ArrowUpRight aria-hidden className="size-4" /></span>
      </div>
      <p className="my-3 flex items-baseline gap-2 text-sm text-hero-foreground/80"><Skeleton className={`h-9 w-10 self-center rounded ${bar}`} />days until close</p>
      <div className="mt-2 px-1"><div className="flex h-6 items-center"><Skeleton className={`h-1.5 w-full rounded-full ${bar}`} /></div><div className="mt-1 flex justify-between"><Skeleton className={`h-4 w-12 ${bar}`} /><Skeleton className={`h-4 w-16 ${bar}`} /><Skeleton className={`h-4 w-12 ${bar}`} /></div></div>
      <div className="mt-4 flex items-center justify-between border-t border-white/15 pt-3">
        <Skeleton className={`h-5 w-28 ${bar}`} />
        <div className="flex gap-1 opacity-30"><span className="grid size-9 place-items-center"><ChevronLeft aria-hidden className="size-4" /></span><span className="grid size-9 place-items-center"><ChevronRight aria-hidden className="size-4" /></span></div>
      </div>
      <div className="cycle-days">
        {WEEKDAY_LETTERS.map((letter, i) => <span key={i}>{letter}</span>)}
        {Array.from({ length: 35 }, (_, i) => <span key={'day' + i}><Skeleton className={`size-4 rounded-full ${bar}`} /></span>)}
      </div>
    </section>
  )
}

export function CycleDeskFiguresSkeleton() {
  return (
    <div role="status" aria-label="Loading who is in today" className="grid grid-cols-3 gap-x-5 sm:gap-x-8">
      {CYCLE_COUNTS.map((label) => (
        <div key={label}><p className="text-xs text-hero-foreground/80">{label}</p><Skeleton className="mt-1 h-8 w-12 rounded bg-hero-foreground/10" /></div>
      ))}
    </div>
  )
}

export function HomeRoleSkeleton({ dark = false }: { dark?: boolean }) {
  return <section role="status" aria-label="Loading your workspace" className={`home-panel min-h-64 space-y-4 p-4 sm:p-5 ${dark ? 'home-panel-dark text-hero-foreground' : ''}`}><h2 className="text-lg font-medium">Your workspace</h2><HomeRequestRowsSkeleton dark={dark} /></section>
}
