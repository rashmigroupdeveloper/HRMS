import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Pin, Search } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { Input } from '@/components/ui/input'
import { CycleRuler } from '@/components/CycleRuler'
import { cycleBounds } from '@/lib/cycle'
import { cn, formatDate, toDateInput } from '@/lib/utils'
import type { Overview } from '@/pages/attendance/components/labels'
import { addDays, daysBetween } from './home-labels'
import { QuickLink, type Shortcut } from './QuickLink'

import type { usePinnedPages } from './usePinnedPages'

function RoleDirectory({ work, pinned }: { work: Shortcut[]; pinned: ReturnType<typeof usePinnedPages> }) {
  const [search, setSearch] = useState('')
  const pages = work.filter(w => (w.title + ' ' + w.text).toLowerCase().includes(search.trim().toLowerCase()))
  return <section id="role-pages" className="home-panel min-w-0 p-5">
    <h2 className="flex items-center justify-between text-xl">Your pages <span className="text-sm text-muted-foreground">{work.length}</span></h2>
    <label className="relative my-3 flex items-center">
      <Search className="absolute left-3 size-4 text-muted-foreground" />
      <Input type="search" value={search} onChange={e=>setSearch(e.target.value)} aria-label="Search role pages" placeholder="Find a page" className="h-9 rounded-full pl-9"/>
    </label>
    <nav aria-label="Your role's pages" className="role-links max-h-80 divide-y divide-border/60 overflow-y-auto">
      {pages.map(item => {
        const active = pinned.pins.includes(item.to)
        return <div className="grid grid-cols-[1fr_auto] items-center" key={item.to}>
          <QuickLink {...item} />
          <button aria-label={'Pin ' + item.title} aria-pressed={active} onClick={()=>pinned.toggle(item.to)}
            className="grid size-9 place-items-center rounded-full text-muted-foreground hover:bg-surface-2 aria-pressed:bg-gold aria-pressed:text-gold-foreground">
            <Pin className={cn('size-4', active && 'fill-current')} />
          </button>
        </div>
      })}
      {!pages.length && <p className="py-4 text-sm">No matching pages. <button className="underline" onClick={()=>setSearch('')}>Clear search</button></p>}
    </nav>
    <p className="mt-3 text-xs text-muted-foreground">Your last two pins appear in Daily work.</p>
  </section>
}

function AttendanceCalendar({ overview, date }: { overview: Overview; date: Date }) {
  const [offset, setOffset] = useState(0)
  const start = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth()+offset, 1))
  const first = addDays(start, -((start.getUTCDay()+6)%7))
  const { year, month } = overview.currentMonth
  const { from, to } = cycleBounds(year, month, overview.cycleStartDay)
  const days = daysBetween(date,to)
  const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth()+1, 0))
  const view = overview.canSeeAll ? 'all' : overview.departmentSize ? 'department' : 'team'
  const url = '/manage/team-attendance?view=' + view
  return <section className="home-panel home-panel-dark cycle-calendar min-w-0 p-5 text-hero-foreground">
    <div className="flex items-center justify-between gap-2">
      <h2 className="text-xl">Attendance cycle</h2>
      <Link to={url} aria-label="Open attendance" className="grid size-9 place-items-center rounded-full bg-white/10 hover:bg-white/20"><ArrowUpRight className="size-4" /></Link>
    </div>
    <p className="my-3 flex items-baseline gap-2 text-sm text-hero-foreground/80"><span className="text-4xl font-light text-gold">{Math.max(days,0)}</span>{days === 1 ? 'day until close' : 'days until close'}</p>
    <CycleRuler from={from} to={to} today={date} compact />
    <div className="mt-4 flex items-center justify-between border-t border-white/15 pt-3">
      <button className="text-sm hover:underline" onClick={()=>setOffset(0)} title="Return to this month">{start.toLocaleDateString('en-IN',{month:'long',year:'numeric',timeZone:'UTC'})}</button>
      <div className="flex gap-1">
        <button className="grid size-9 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30" aria-label="Previous month" disabled={offset<=-12} onClick={()=>setOffset(offset-1)}><ChevronLeft className="size-4"/></button>
        <button className="grid size-9 place-items-center rounded-full hover:bg-white/10 disabled:opacity-30" aria-label="Next month" disabled={offset>=0} onClick={()=>setOffset(offset+1)}><ChevronRight className="size-4"/></button>
      </div>
    </div>
    <div key={offset} className="cycle-days brief-value">
      {['M','T','W','T','F','S','S'].map((label,i)=><span key={i}>{label}</span>)}
      {Array.from({length:daysBetween(first,last)+1},(_,i)=>{
        const day = addDays(first,i)
        if (day.getUTCMonth() !== start.getUTCMonth()) return <span key={i} />
        const num = day.getUTCDate()
        if (day>date) return <span key={i} className={day.getTime()===to.getTime()?'cycle-end':''}>{num}</span>
        return <Link key={i} aria-current={day.getTime()===date.getTime()?'date':undefined} aria-label={'Attendance for '+formatDate(day)}
          to={url+'&date='+toDateInput(day)}>{num}</Link>
      })}
    </div>
    <p className="mt-2 text-xs text-hero-foreground/70">Select a date to review attendance.</p>
  </section>
}

export function TaskDesk({ date, overview, work, pinned, tiles, clear }: {
  date: Date
  overview?: Overview
  work: Shortcut[]
  pinned: ReturnType<typeof usePinnedPages>
  tiles: { key:string; node:ReactNode }[]
  clear: { label:string; to:string }[]
}) {
  return <section id="tasks" aria-labelledby="tasks-heading" className="task-desk">
    <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="tasks-heading" className="text-3xl font-normal tracking-tight">Tasks and deadlines</h2>
      <p className="text-xs text-muted-foreground">Across your role · {formatDate(date)}</p>
    </div>
    <div className="task-columns">
      {overview && <AttendanceCalendar overview={overview} date={date} />}
      <div className="home-panel task-agenda min-w-0 divide-y divide-border/70 px-5">
        {tiles.map(tile=><div key={tile.key} className="task-entry">{tile.node}</div>)}
        {!tiles.length && !clear.length && <Link to="/manage/approvals" className="flex items-center justify-between py-5">Review your requests <ArrowUpRight className="size-4"/></Link>}
      </div>
      <RoleDirectory work={work} pinned={pinned} />
    </div>
        {clear.length>0 && <div className="task-clear">
          <h3 className="text-sm font-medium">Up to date</h3>
          <div className="flex flex-wrap gap-2">{clear.map(item=><Link key={item.to} to={item.to} className="flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-2 text-xs hover:underline"><Check className="size-3" />{item.label}</Link>)}</div>
        </div>}

  </section>
}
